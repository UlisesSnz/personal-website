import { getChatMessageRecommendations, getChatMessageSources, getChatMessageText } from "../chat-messages.js";

export const storageKey = "bug-chat:v1";
export const initialChatId = "initial";

export function readStoredChat() {
  try {
    const snapshot = window.localStorage.getItem(storageKey);
    const chat = JSON.parse(snapshot);
    if (typeof chat?.id !== "string" || !Array.isArray(chat.messages)) return null;

    const messages = chat.messages.filter((message) => (
      typeof message?.id === "string"
      && (message.role === "user" || message.role === "assistant")
      && typeof message.text === "string"
    )).map(({ id, role, text, sources, recommendations }) => ({
      id,
      role,
      parts: [
        { type: "text", text },
        ...getChatMessageSources({ role, parts: sources }),
        ...getChatMessageRecommendations({ role, parts: recommendations }),
      ],
    }));

    return { id: chat.id, messages, snapshot };
  } catch {
    return null;
  }
}

export async function storeChat(id, messages, expectedId = id) {
  function write() {
    try {
      const current = readStoredChat();
      // Check the active chat and write in the same lock so resets win over old replies.
      if (current && current.id !== expectedId) return false;

      const transcript = messages.map((message) => {
        const sources = getChatMessageSources(message);
        const recommendations = getChatMessageRecommendations(message);
        return {
          id: message.id,
          role: message.role,
          text: getChatMessageText(message),
          ...(sources.length > 0 && { sources }),
          ...(recommendations.length > 0 && { recommendations }),
        };
      }).filter(({ text }) => text.trim());

      window.localStorage.setItem(storageKey, JSON.stringify({ id, messages: transcript }));
    } catch {
      // The conversation remains usable in memory if browser storage is unavailable.
    }
    return true;
  }

  try {
    if (navigator.locks) return await navigator.locks.request(storageKey, write);
  } catch {
    // Some browser contexts restrict Web Locks even when the API is present.
  }
  return write();
}

function replyLock(id) {
  return `${storageKey}:reply:${id}`;
}

export async function withChatReply(id, submit) {
  return navigator.locks
    ? navigator.locks.request(replyLock(id), { ifAvailable: true }, (lock) => submit(Boolean(lock)))
    : submit(true);
}

export async function waitForChatReply(id, signal) {
  await navigator.locks?.request(replyLock(id), { mode: "shared", signal }, () => {});
}
