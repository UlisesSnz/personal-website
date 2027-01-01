import "server-only";

import { simulateReadableStream } from "ai";
import { createCloudflareChatModel, getCloudflareChatConfig } from "./cloudflare-model";

const simulatedReplies = {
  es: [
    "¡Recibí tu mensaje! ",
    "Esta es una respuesta simulada de Bug. ",
    "Puedes enviar otro mensaje para seguir probando el chat.",
  ],
  en: [
    "I got your message! ",
    "This is a simulated reply from Bug. ",
    "You can send another message to keep testing the chat.",
  ],
};

export function getAgentChatMode() {
  const isDevelopment = process.env.NODE_ENV === "development";
  const isVercelProduction = process.env.NODE_ENV === "production" && process.env.VERCEL_ENV === "production";

  if (!isDevelopment && !isVercelProduction) return "unavailable";
  if (process.env.BUG_CHAT_MODE !== "live") return isDevelopment ? "simulation" : "unavailable";
  if (getCloudflareChatConfig()) return "live";
  return isDevelopment ? "unconfigured" : "unavailable";
}

export async function getAgentChatModel({ mode, locale }) {
  if (mode === "live") {
    const config = getCloudflareChatConfig();
    if (!config) throw new Error("Cloudflare AI Gateway is not configured.");
    return createCloudflareChatModel(config);
  }

  const { MockLanguageModelV4 } = await import("ai/test");
  const textId = "simulated-reply";

  return new MockLanguageModelV4({
    doStream: async () => ({
      stream: simulateReadableStream({
        initialDelayInMs: 160,
        chunkDelayInMs: 260,
        chunks: [
          { type: "text-start", id: textId },
          ...simulatedReplies[locale].map((delta) => ({ type: "text-delta", id: textId, delta })),
          { type: "text-end", id: textId },
          {
            type: "finish",
            finishReason: { unified: "stop", raw: undefined },
            usage: {
              inputTokens: { total: undefined, noCache: undefined, cacheRead: undefined, cacheWrite: undefined },
              outputTokens: { total: undefined, text: undefined, reasoning: undefined },
            },
          },
        ],
      }),
    }),
  });
}
