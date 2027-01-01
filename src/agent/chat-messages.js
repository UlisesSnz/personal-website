export const MAX_CHAT_MESSAGE_LENGTH = 2000;
export const MAX_CHAT_HISTORY_MESSAGES = 21;
export const CHAT_RATE_LIMITED = "CHAT_RATE_LIMITED";

export function getChatMessageText(message) {
  return message.parts
    .filter((part) => part.type === "text")
    .map((part) => part.text)
    .join("");
}
