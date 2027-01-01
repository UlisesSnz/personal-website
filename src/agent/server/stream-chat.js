import "server-only";

import { APICallError, consumeStream, convertToModelMessages, createUIMessageStreamResponse, streamText, toUIMessageStream } from "ai";
import { CHAT_RATE_LIMITED, MAX_CHAT_HISTORY_MESSAGES, MAX_CHAT_MESSAGE_LENGTH } from "@/agent/chat-messages";
import { isSupportedLocale } from "@/i18n/config";
import { getAgentChatInstructions } from "./instructions";
import { getAgentChatMode, getAgentChatModel } from "./model";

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
  if (mode === "unavailable") {
    return Response.json({ error: "Chat is unavailable." }, { status: 503 });
  }
  if (mode === "unconfigured") {
    return Response.json({ error: "Cloudflare AI Gateway is not configured." }, { status: 503 });
  }

  const body = await readChatBody(request).catch(() => null);
  const { locale, messages } = body ?? {};
  if (!isSupportedLocale(locale) || !Array.isArray(messages)
    || messages.length > MAX_CHAT_HISTORY_MESSAGES || messages.at(-1)?.role !== "user"
    || !messages.every(isChatMessage)) {
    return Response.json({ error: "Invalid chat messages or locale." }, { status: 400 });
  }

  const textMessages = messages.map(({ role, parts: [part] }) => ({
    role,
    parts: [{ type: "text", text: part.text }],
  }));
  const requestId = mode === "live" ? crypto.randomUUID() : undefined;
  const source = process.env.NODE_ENV === "development" ? "bug-local" : "bug-production";
  const result = streamText({
    model: await getAgentChatModel({ mode, locale }),
    instructions: await getAgentChatInstructions({ locale, mode, signal: request.signal }),
    messages: await convertToModelMessages(textMessages),
    abortSignal: request.signal,
    maxOutputTokens: 1024,
    maxRetries: 0,
    timeout: 30_000,
    headers: requestId ? {
      "cf-aig-metadata": JSON.stringify({ source, requestId }),
    } : undefined,
    onEnd({ finishReason, response, totalUsage }) {
      if (requestId) {
        const metadata = {
          requestId,
          finishReason,
          outputTokens: totalUsage.outputTokens,
          reasoningTokens: totalUsage.outputTokenDetails.reasoningTokens,
          gatewayRequestId: response.headers?.["cf-aig-request-id"],
          gatewayLogId: response.headers?.["cf-aig-log-id"],
        };
        console.info(`[Bug chat] Cloudflare response finished. ${JSON.stringify(metadata)}`);
      }
    },
    onError({ error }) {
      const metadata = {
        requestId,
        statusCode: APICallError.isInstance(error) ? error.statusCode : undefined,
      };
      console.error(`[Bug chat] Response failed. ${JSON.stringify(metadata)}`);
    },
  });

  return createUIMessageStreamResponse({
    stream: toUIMessageStream({
      stream: result.stream,
      sendReasoning: false,
      onError(error) {
        if (APICallError.isInstance(error) && error.statusCode === 429) return CHAT_RATE_LIMITED;
        return "An error occurred.";
      },
    }),
    consumeSseStream: consumeStream,
  });
}
