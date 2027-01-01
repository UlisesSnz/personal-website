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
  const { messages, status, error, sendMessage, regenerate } = useChat({
    transport,
    onFinish({ message, finishReason, isAbort, isError }) {
      const incomplete = !finishReason || finishReason === "interrupted" || finishReason === "length";
      if (!isAbort && !isError && (incomplete || !getChatMessageText(message).trim())) {
        setSubmissionError(true);
      }
    },
  });
  const text = draft.trim();
  const busy = status === "submitted" || status === "streaming";
  const enabled = mode === "simulation" || mode === "live";
  const canSend = enabled && !busy && text.length > 0 && text.length <= MAX_CHAT_MESSAGE_LENGTH;
  const hasError = !busy && (Boolean(error) || submissionError);
  const failedMessageId = hasError ? messages.findLast(({ role }) => role === "user")?.id : undefined;
  const rateLimited = APICallError.isInstance(error) ? error.statusCode === 429 : error?.message === CHAT_RATE_LIMITED;

  function submit(request) {
    if (!enabled || busy || sending.current) return false;

    sending.current = true;
    setSubmissionError(false);
    void request()
      .catch(() => setSubmissionError(true))
      .finally(() => {
        sending.current = false;
      });
    return true;
  }

  function sendDraft() {
    if (!canSend) return false;

    return submit(() => {
      setDraft("");
      return sendMessage({ text });
    });
  }

  function retryFailedMessage() {
    if (!failedMessageId) return false;
    return submit(() => regenerate({ messageId: failedMessageId }));
  }

  function replaceFailedMessage(value) {
    const replacement = value.trim();
    if (!failedMessageId || !replacement || replacement.length > MAX_CHAT_MESSAGE_LENGTH) return false;

    return submit(() => sendMessage({ text: replacement, messageId: failedMessageId }));
  }

  return {
    draft,
    setDraft,
    messages,
    busy,
    canSend,
    hasError,
    failedMessageId,
    rateLimited,
    sendDraft,
    retryFailedMessage,
    replaceFailedMessage,
  };
}
