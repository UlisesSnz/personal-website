"use client";

import { useMemo, useRef, useState } from "react";
import { useChat } from "@ai-sdk/react";
import { APICallError, DefaultChatTransport } from "ai";
import { CHAT_RATE_LIMITED, getChatMessageText, MAX_CHAT_HISTORY_MESSAGES, MAX_CHAT_MESSAGE_LENGTH } from "@/agent/chat-messages";

export default function useAgentChat({ locale, mode }) {
  const [draft, setDraft] = useState("");
  const [submissionError, setSubmissionError] = useState(false);
  const sending = useRef(false);
  const transport = useMemo(() => new DefaultChatTransport({
    api: "/api/chat",
    prepareSendMessagesRequest({ messages }) {
      const history = messages.map((message) => ({
        id: message.id,
        role: message.role,
        parts: [{ type: "text", text: getChatMessageText(message).slice(0, MAX_CHAT_MESSAGE_LENGTH) }],
      })).filter(({ parts: [part] }) => part.text.trim());

      return { body: { locale, messages: history.slice(-MAX_CHAT_HISTORY_MESSAGES) } };
    },
  }), [locale]);
  const { messages, status, error, sendMessage } = useChat({
    transport,
    onFinish({ message, finishReason, isAbort, isError }) {
      const incomplete = !finishReason || finishReason === "interrupted";
      if (!isAbort && !isError && (incomplete || !getChatMessageText(message).trim())) {
        setSubmissionError(true);
      }
    },
  });
  const text = draft.trim();
  const busy = status === "submitted" || status === "streaming";
  const enabled = mode === "simulation" || mode === "live";
  const canSend = enabled && !busy && text.length > 0 && text.length <= MAX_CHAT_MESSAGE_LENGTH;
  const rateLimited = APICallError.isInstance(error) ? error.statusCode === 429 : error?.message === CHAT_RATE_LIMITED;

  function sendDraft() {
    if (!canSend || sending.current) return false;

    sending.current = true;
    setDraft("");
    setSubmissionError(false);
    void sendMessage({ text })
      .catch(() => setSubmissionError(true))
      .finally(() => {
        sending.current = false;
      });
    return true;
  }

  return {
    draft,
    setDraft,
    messages,
    busy,
    canSend,
    hasError: Boolean(error) || submissionError,
    rateLimited,
    sendDraft,
  };
}
