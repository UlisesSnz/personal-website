import "server-only";

import { APICallError, consumeStream, convertToModelMessages, createUIMessageStreamResponse, isStepCount, streamText, toUIMessageStream } from "ai";
import { CHAT_RATE_LIMITED, MAX_CHAT_HISTORY_MESSAGES, MAX_CHAT_MESSAGE_LENGTH } from "@/agent/chat-messages";
import { isSupportedLocale } from "@/i18n/config";
import { isLocaleEnabled } from "@/i18n/runtime";
import { dateRoutingInstructions, getAgentChatInstructions, routingInstructions, turnInstructions } from "./instructions";
import { getAgentChatMode, getAgentChatModel } from "./model";
import { createSiteContext } from "./site-context";

const MAX_REQUEST_BYTES = 300 * 1024;
const standaloneYear = /(?<![\p{L}\p{N}])(?:18|19|20|21)\d{2}(?![\p{L}\p{N}])/gu;
const yearCue = /\b(?:en|in|since|desde|until|hasta|ano|año|year)\s+(?:(?:el|the)\s+)?[*_` ]*$/iu;
const numericUnit = /^\s*(?:[×x%€$]|\b(?:px|kb|mb|gb|hz|usd|mxn|pixels?|píxeles)\b|\.\d)/iu;

async function readChatBody(request) {
  const decoder = new TextDecoder();
  let bytes = 0;
  let json = "";

  for await (const chunk of request.body ?? []) {
    bytes += chunk.byteLength;
    if (bytes > MAX_REQUEST_BYTES) return null;
    json += decoder.decode(chunk, { stream: true });
  }

  return JSON.parse(json + decoder.decode());
}

function isChatMessage(message) {
  const { id, role, parts } = message ?? {};
  const part = parts?.[0];

  return typeof id === "string" && id.length > 0 && id.length <= 128
    && (role === "user" || role === "assistant")
    && Array.isArray(parts) && parts.length === 1 && part?.type === "text"
    && typeof part.text === "string" && part.text.length <= MAX_CHAT_MESSAGE_LENGTH
    && part.text.trim().length > 0;
}

export async function streamAgentChat(request) {
  const mode = getAgentChatMode();
  const requestId = crypto.randomUUID();
  const startedAt = performance.now();
  const headers = { "x-bug-request-id": requestId };

  function logOutcome(level, outcome, details) {
    console[level](`[Bug chat] ${JSON.stringify({
      requestId,
      outcome,
      durationMs: Math.round(performance.now() - startedAt),
      ...details,
    })}`);
  }

  if (mode === "unavailable") {
    return Response.json({ error: "Chat is unavailable." }, { status: 503, headers });
  }
  if (mode === "unconfigured") {
    return Response.json({ error: "Cloudflare AI Gateway is not configured." }, { status: 503, headers });
  }

  const body = await readChatBody(request).catch(() => null);
  const { locale, messages } = body ?? {};
  if (!isSupportedLocale(locale) || (mode === "live" && !isLocaleEnabled(locale)) || !Array.isArray(messages)
    || messages.length > MAX_CHAT_HISTORY_MESSAGES || messages.at(-1)?.role !== "user"
    || !messages.every(isChatMessage)) {
    return Response.json({ error: "Invalid chat messages or locale." }, { status: 400, headers });
  }

  const textMessages = messages.map(({ role, parts: [part] }) => ({
    role,
    parts: [{ type: "text", text: part.text }],
  }));
  const source = process.env.NODE_ENV === "development" ? "bug-local" : "bug-production";
  const site = mode === "live" ? createSiteContext(locale, textMessages) : null;
  const modelMessages = await convertToModelMessages(textMessages);
  const replyInstructions = async () => {
    const instructions = await getAgentChatInstructions({ locale, mode, signal: request.signal, topic: site?.topic });
    return site?.checkInReply
      ? `${instructions}\n\nThe chat will show the brief answer to the visitor's social check-in separately. Answer the substantive request only.`
      : instructions;
  };
  const siteReply = (finishReason) => {
    if (!site || (finishReason !== "stop" && finishReason !== "tool-calls")) return undefined;
    const reply = site.reply ?? (site.hasContext ? undefined : site.clarification);
    return reply && site.checkInReply ? `${reply}\n\n${site.checkInReply}` : reply;
  };
  const result = streamText({
    model: await getAgentChatModel({ mode, locale }),
    instructions: site ? `${turnInstructions} Chat language: ${locale === "es" ? "Spanish" : "English"}.` : await replyInstructions(),
    messages: site ? modelMessages.slice(-1) : modelMessages,
    abortSignal: request.signal,
    maxOutputTokens: 1024,
    maxRetries: 0,
    timeout: 30_000,
    ...(site && {
      headers: { "cf-aig-metadata": JSON.stringify({ source, requestId }) },
      tools: { classify_turn: site.turnTool, get_site_context: site.tool, verify_site_dates: site.dateTool },
      activeTools: ["classify_turn"],
      stopWhen: [isStepCount(3), ({ steps }) => steps.length === 1
        ? site.intent !== "request"
        : !site.hasContext || Boolean(site.reply)],
      prepareStep: async ({ stepNumber, steps, responseMessages }) => {
        if (stepNumber === 0) return { temperature: 0 };
        if (stepNumber === 1) {
          return {
            activeTools: site.requestsDates ? ["verify_site_dates"] : ["get_site_context"],
            instructions: site.requestsDates ? dateRoutingInstructions : routingInstructions,
            messages: [...modelMessages, ...steps[0].response.messages],
            temperature: 0,
          };
        }
        const projectAnswer = site.topic === "project_details";
        const finalMessages = site.checkInReply
          ? [
              ...(projectAnswer ? [] : modelMessages.slice(0, -1)),
              { role: "user", content: site.request },
              ...steps.at(-1).response.messages,
            ]
          : projectAnswer ? [...modelMessages.slice(-1), ...responseMessages] : undefined;
        return {
          activeTools: [],
          toolChoice: "none",
          instructions: await replyInstructions(),
          ...(projectAnswer ? { temperature: 0 } : {}),
          ...(finalMessages ? { messages: finalMessages } : {}),
        };
      },
    }),
    onEnd({ finishReason, response, text, totalUsage, steps }) {
      if (mode !== "live") return;

      const reply = siteReply(finishReason);
      const finalReason = reply ? "stop" : finishReason;
      const outcome = !(reply || text.trim() || site.supplement) ? "empty_reply" : finalReason === "stop" ? "completed" : "incomplete_reply";
      logOutcome(outcome === "completed" ? "info" : "warn", outcome, {
        finishReason: finalReason,
        modelCalls: steps.length,
        outputTokens: totalUsage.outputTokens,
        reasoningTokens: totalUsage.outputTokenDetails.reasoningTokens,
        gatewayRequestId: response.headers?.["cf-aig-request-id"],
        gatewayLogId: response.headers?.["cf-aig-log-id"],
      });
    },
    onAbort({ reason }) {
      const outcome = request.signal.aborted ? "client_abort" : reason?.name === "TimeoutError" ? "timeout" : "aborted";
      logOutcome(outcome === "client_abort" ? "info" : "warn", outcome);
    },
    onError({ error }) {
      const upstream = APICallError.isInstance(error) ? error : undefined;
      logOutcome("error", upstream?.statusCode === 429 ? "rate_limited" : "provider_error", {
        statusCode: upstream?.statusCode,
        gatewayRequestId: upstream?.responseHeaders?.["cf-aig-request-id"],
        gatewayLogId: upstream?.responseHeaders?.["cf-aig-log-id"],
      });
    },
  });

  let step = 0;
  let streamedAnswer = false;
  const prose = new Map();
  const missingYear = locale === "es" ? "un año sin confirmar" : "an unverified year";
  const stream = toUIMessageStream({
    stream: result.stream,
    sendReasoning: false,
    onError(error) {
      if (APICallError.isInstance(error) && error.statusCode === 429) return CHAT_RATE_LIMITED;
      return "An error occurred.";
    },
  }).pipeThrough(new TransformStream({
    transform(part, controller) {
      if (part.type.startsWith("tool-") || (site && step < 2 && part.type.startsWith("text-"))) return;
      if (site && (part.type === "text-delta" || part.type === "text-end")) {
        const state = prose.get(part.id) ?? { trailing: "", previous: "" };
        const text = state.trailing + (part.type === "text-delta" ? part.delta : "");
        // Retain a number split across streaming chunks until its full token is available.
        const trailing = part.type === "text-delta" ? (text.match(/\d+$/)?.[0] ?? "") : "";
        const complete = text.slice(0, text.length - trailing.length);
        const delta = (state.previous + complete).replace(standaloneYear, (value, index, raw) => {
          if (index < state.previous.length || !yearCue.test(raw.slice(0, index))
            || numericUnit.test(raw.slice(index + value.length))) return value;
          return missingYear;
        }).slice(state.previous.length);
        if (delta) {
          if (delta.trim()) streamedAnswer = true;
          controller.enqueue({ type: "text-delta", id: part.id, delta });
        }
        if (part.type === "text-delta") {
          prose.set(part.id, { trailing, previous: (state.previous + complete).slice(-100) });
          return;
        }
        prose.delete(part.id);
      }
      if (part.type === "finish-step") step++;
      if (part.type === "finish") {
        const reply = siteReply(part.finishReason);
        const supplement = part.finishReason === "stop"
          ? [site?.supplement, streamedAnswer ? site?.checkInReply : undefined].filter(Boolean).join("\n\n")
          : "";
        if (reply || supplement) {
          const id = "site-reply";
          controller.enqueue({ type: "text-start", id });
          controller.enqueue({ type: "text-delta", id, delta: reply || `\n\n${supplement}` });
          controller.enqueue({ type: "text-end", id });
          part = { ...part, finishReason: "stop" };
        }
        if (site && part.finishReason === "stop") {
          const recommendedUrls = new Set(site.recommendations.map(({ url }) => url));
          for (const { url, title } of site.sources.values()) {
            if (!recommendedUrls.has(url)) controller.enqueue({ type: "source-url", sourceId: url, url, title });
          }
          for (const recommendation of site.recommendations) {
            controller.enqueue({ type: "data-recommendation", id: recommendation.url, data: recommendation });
          }
        }
      }
      controller.enqueue(part);
    },
  }));

  return createUIMessageStreamResponse({ headers, stream, consumeSseStream: consumeStream });
}
