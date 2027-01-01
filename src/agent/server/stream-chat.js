import "server-only";

import { APICallError, consumeStream, convertToModelMessages, createUIMessageStream, createUIMessageStreamResponse, isStepCount, streamText, toUIMessageStream } from "ai";
import { CHAT_RATE_LIMITED, MAX_CHAT_HISTORY_MESSAGES, MAX_CHAT_MESSAGE_LENGTH } from "@/agent/chat-messages";
import { isSupportedLocale } from "@/i18n/config";
import { isLocaleEnabled } from "@/i18n/runtime";
import { getAgentChatInstructions } from "./instructions";
import { getAgentChatMode, getAgentChatModel } from "./model";
import { createSiteContext, getConversationalReply } from "./site-context";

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
  const conversationalReply = mode === "live" && getConversationalReply(locale, textMessages.at(-1).parts[0].text);
  if (conversationalReply) {
    const stream = createUIMessageStream({
      execute({ writer }) {
        const id = "conversation-reply";
        writer.write({ type: "start" });
        writer.write({ type: "text-start", id });
        writer.write({ type: "text-delta", id, delta: conversationalReply });
        writer.write({ type: "text-end", id });
        writer.write({ type: "finish", finishReason: "stop" });
      },
    });
    logOutcome("info", "completed", { finishReason: "stop" });
    return createUIMessageStreamResponse({ headers, stream });
  }

  const source = process.env.NODE_ENV === "development" ? "bug-local" : "bug-production";
  const site = mode === "live" ? createSiteContext(locale, textMessages) : null;
  const result = streamText({
    model: await getAgentChatModel({ mode, locale }),
    instructions: await getAgentChatInstructions({ locale, mode, signal: request.signal }),
    messages: await convertToModelMessages(textMessages),
    abortSignal: request.signal,
    maxOutputTokens: 1024,
    maxRetries: 0,
    timeout: 30_000,
    ...(site && {
      headers: { "cf-aig-metadata": JSON.stringify({ source, requestId }) },
      tools: { get_site_context: site.tool },
      toolChoice: "required",
      stopWhen: [isStepCount(2), () => Boolean(site.reply)],
      prepareStep: ({ stepNumber, initialInstructions }) => {
        if (stepNumber === 0) return undefined;
        return {
          toolChoice: "none",
          instructions: `${initialInstructions}\nThe tools have finished. Now answer the visitor using the available evidence and the response format above. The chat will display the verified links separately.`,
        };
      },
    }),
    onEnd({ finishReason, response, text, totalUsage }) {
      if (mode !== "live") return;

      const reply = site.reply;
      const finalReason = reply ? "stop" : finishReason;
      const outcome = !(reply || text.trim()) ? "empty_reply" : finalReason === "stop" ? "completed" : "incomplete_reply";
      logOutcome(outcome === "completed" ? "info" : "warn", outcome, {
        finishReason: finalReason,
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

  let routing = Boolean(site);
  const stream = toUIMessageStream({
    stream: result.stream,
    sendReasoning: false,
    onError(error) {
      if (APICallError.isInstance(error) && error.statusCode === 429) return CHAT_RATE_LIMITED;
      return "An error occurred.";
    },
  }).pipeThrough(new TransformStream({
    transform(part, controller) {
      if (part.type.startsWith("tool-") || (routing && part.type.startsWith("text-"))) return;
      if (part.type === "finish-step") routing = false;
      if (part.type === "finish") {
        const reply = site?.reply;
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
