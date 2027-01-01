import "server-only";

import { APICallError, consumeStream, convertToModelMessages, createUIMessageStreamResponse, isStepCount, streamText, toUIMessageStream } from "ai";
import { CHAT_RATE_LIMITED, MAX_CHAT_HISTORY_MESSAGES, MAX_CHAT_MESSAGE_LENGTH } from "@/agent/chat-messages";
import { isSupportedLocale } from "@/i18n/config";
import { isLocaleEnabled } from "@/i18n/runtime";
import { getAgentChatInstructions, routingInstructions, turnInstructions } from "./instructions";
import { getAgentChatMode, getAgentChatModel } from "./model";
import { createSiteContext } from "./site-context";

const MAX_REQUEST_BYTES = 300 * 1024;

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
  const replyInstructions = () => getAgentChatInstructions({ locale, mode, signal: request.signal });
  const siteReply = (finishReason) => {
    if (!site || (finishReason !== "stop" && finishReason !== "tool-calls")) return undefined;
    return site.reply ?? (site.hasContext ? undefined : site.clarification);
  };
  const result = streamText({
    model: await getAgentChatModel({ mode, locale }),
    instructions: site ? turnInstructions : await replyInstructions(),
    messages: site ? modelMessages.slice(-1) : modelMessages,
    abortSignal: request.signal,
    maxOutputTokens: 1024,
    maxRetries: 0,
    timeout: 30_000,
    ...(site && {
      headers: { "cf-aig-metadata": JSON.stringify({ source, requestId }) },
      tools: { classify_turn: site.turnTool, get_site_context: site.tool },
      activeTools: ["classify_turn"],
      stopWhen: [isStepCount(3), ({ steps }) => steps.length === 1
        ? site.intent !== "request"
        : !site.hasContext || Boolean(site.reply)],
      prepareStep: async ({ stepNumber, steps }) => {
        if (stepNumber === 0) return { temperature: 0 };
        if (stepNumber === 1) {
          return {
            activeTools: ["get_site_context"],
            instructions: routingInstructions,
            messages: [...modelMessages, ...steps[0].response.messages],
            temperature: 0,
          };
        }
        return {
          activeTools: [],
          toolChoice: "none",
          instructions: await replyInstructions(),
        };
      },
    }),
    onEnd({ finishReason, response, text, totalUsage, steps }) {
      if (mode !== "live") return;

      const reply = siteReply(finishReason);
      const finalReason = reply ? "stop" : finishReason;
      const outcome = !(reply || text.trim()) ? "empty_reply" : finalReason === "stop" ? "completed" : "incomplete_reply";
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
      if (part.type === "finish-step") step++;
      if (part.type === "finish") {
        const reply = siteReply(part.finishReason);
        if (reply) {
          const id = "site-reply";
          controller.enqueue({ type: "text-start", id });
          controller.enqueue({ type: "text-delta", id, delta: reply });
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
