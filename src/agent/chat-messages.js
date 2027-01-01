export const MAX_CHAT_MESSAGE_LENGTH = 2000;
export const MAX_CHAT_HISTORY_MESSAGES = 21;
export const CHAT_RATE_LIMITED = "CHAT_RATE_LIMITED";

const sourcePath = /^\/(?:es|en)\/(?:about|contact|curriculum(?:\/file-[a-f0-9]+-pdf)?|(?:projects|blog)\/[^\s/?#\\]+)$/;
const recommendationSection = { article: "blog", project: "projects" };

function isPublicSourceUrl(url) {
  return typeof url === "string" && sourcePath.test(url)
    && new URL(url, "https://example.com").pathname === url;
}

export function getChatMessageText(message) {
  return message.parts
    .filter((part) => part.type === "text")
    .map((part) => part.text)
    .join("");
}

export function getChatReplyIssue(message, finishReason) {
  if (finishReason === "content-filter") return "filtered";
  return finishReason === "stop" && getChatMessageText(message).trim() ? null : "incomplete";
}

export function getChatMessageSources({ role, parts }) {
  if (role !== "assistant" || !Array.isArray(parts)) return [];

  return parts.flatMap((part) => {
    if (part?.type !== "source-url" || typeof part.title !== "string" || !part.title.trim()
      || !isPublicSourceUrl(part.url)) return [];

    return [{ type: "source-url", sourceId: part.url, url: part.url, title: part.title }];
  });
}

export function getChatMessageRecommendations({ role, parts }) {
  if (role !== "assistant" || !Array.isArray(parts)) return [];

  return parts.flatMap((part) => {
    if (part?.type !== "data-recommendation" || !part.data) return [];
    const { kind, title, url, reason } = part.data;
    if ((kind !== "article" && kind !== "project") || !isPublicSourceUrl(url)
      || url.split("/")[2] !== recommendationSection[kind] || url.split("/").length !== 4
      || typeof title !== "string" || !title.trim() || title.length > 160
      || typeof reason !== "string" || !reason.trim() || reason.length > 260) return [];

    return [{ type: "data-recommendation", id: url, data: { kind, title, url, reason } }];
  });
}
