"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Chat, useChat } from "@ai-sdk/react";
import { APICallError, DefaultChatTransport, generateId } from "ai";
import { CHAT_RATE_LIMITED, getChatMessageText, MAX_CHAT_HISTORY_MESSAGES, MAX_CHAT_MESSAGE_LENGTH } from "@/agent/chat-messages";
import { initialChatId, readStoredChat, storageKey, storeChat, waitForChatReply, withChatReply } from "./chat-storage";

const emptyChat = { id: initialChatId, messages: [] };

const transport = new DefaultChatTransport({
  api: "/api/chat",
  async prepareSendMessagesRequest({ id, messages, body }) {
    // At this point the SDK has added the user message, but hasn't sent it yet.
    if (!await storeChat(id, messages)) throw new Error("The conversation was replaced.");

    const history = messages.map((message) => ({
      id: message.id,
      role: message.role,
      parts: [{ type: "text", text: getChatMessageText(message).slice(0, MAX_CHAT_MESSAGE_LENGTH) }],
    })).filter(({ parts: [part] }) => part.text.trim());

    return { body: { locale: body?.locale, messages: history.slice(-MAX_CHAT_HISTORY_MESSAGES) } };
  },
});

function createSession({ id, messages }) {
  const result = { incomplete: false };
  const chat = new Chat({
    id,
    messages,
    transport,
    onFinish({ message, finishReason, isAbort, isError }) {
      if (isAbort || isError) return;

      const incomplete = !finishReason || finishReason === "interrupted" || finishReason === "length";
      result.incomplete = incomplete || !getChatMessageText(message).trim();
    },
  });
  return { chat, result };
}

export default function useAgentChat({ locale, mode }) {
  const [draft, setDraft] = useState("");
  const [submissionError, setSubmissionError] = useState(false);
  const [initialized, setInitialized] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [remoteBusy, setRemoteBusy] = useState(false);
  const submission = useRef(null);
  const resetting = useRef(false);
  const waiting = useRef(null);
  const sharedSnapshot = useRef(null);
  const [session, setSession] = useState(() => createSession(emptyChat));
  const currentSession = useRef(session);
  const { messages, status, error } = useChat({ chat: session.chat });

  const replaceChat = useCallback((stored) => {
    const previous = currentSession.current.chat;
    const next = createSession(stored);
    waiting.current?.abort();
    submission.current = null;
    sharedSnapshot.current = stored.snapshot ?? null;
    currentSession.current = next;
    setSession(next);
    setSubmissionError(false);
    setSubmitting(false);
    setRemoteBusy(false);
    void previous.stop();
  }, []);

  const syncChat = useCallback((waitForPeer = false) => {
    const stored = readStoredChat() ?? emptyChat;
    const current = currentSession.current.chat;
    if (stored.id !== current.id) {
      replaceChat(stored);
    } else if (submission.current?.running) {
      return;
    } else {
      current.messages = stored.messages;
      current.clearError();
      setSubmissionError(false);
      sharedSnapshot.current = stored.snapshot ?? null;
    }

    waiting.current?.abort();
    if (!waitForPeer && stored.messages.at(-1)?.role !== "user") {
      setRemoteBusy(false);
      return;
    }

    const controller = new AbortController();
    waiting.current = controller;
    setRemoteBusy(true);
    // A closed tab releases its lock even if it couldn't save a final response.
    void waitForChatReply(stored.id, controller.signal).then(() => {
      if (controller.signal.aborted) return;
      const latest = readStoredChat();
      const target = currentSession.current.chat;
      if (latest?.id === target.id) {
        target.messages = latest.messages;
        sharedSnapshot.current = latest.snapshot;
      }
    }).catch(() => {}).finally(() => {
      if (!controller.signal.aborted) setRemoteBusy(false);
    });
  }, [replaceChat]);

  useEffect(() => {
    const controller = new AbortController();
    window.addEventListener("storage", (event) => {
      if (event.key === storageKey || event.key === null) syncChat();
    }, { signal: controller.signal });

    queueMicrotask(() => {
      if (controller.signal.aborted) return;
      syncChat();
      setInitialized(true);
    });

    return () => {
      controller.abort();
      waiting.current?.abort();
      submission.current = null;
      void currentSession.current.chat.stop();
    };
  }, [syncChat]);

  const text = draft.trim();
  const busy = remoteBusy || status === "submitted" || status === "streaming";
  const enabled = mode === "simulation" || mode === "live";
  const canSend = initialized && enabled && !busy && !submitting && text.length > 0 && text.length <= MAX_CHAT_MESSAGE_LENGTH;
  const hasError = enabled && !busy && (Boolean(error) || submissionError || messages.at(-1)?.role === "user");
  const failedMessageId = hasError ? messages.findLast(({ role }) => role === "user")?.id : undefined;
  const rateLimited = APICallError.isInstance(error) ? error.statusCode === 429 : error?.message === CHAT_RATE_LIMITED;

  function submit(request, retryId) {
    if (!initialized || !enabled || busy || submission.current || resetting.current) return false;

    const { chat: target, result } = currentSession.current;
    const active = { running: false };
    submission.current = active;
    setSubmitting(true);

    return withChatReply(target.id, async (available) => {
      if (submission.current !== active) return false;
      const stored = readStoredChat();
      if (!available || (stored && stored.id !== target.id)) {
        syncChat(!available);
        return false;
      }

      // Use the last saved history if a peer finished before its storage event arrived.
      const peerUpdated = stored && stored.snapshot !== sharedSnapshot.current;
      if (peerUpdated) {
        target.messages = stored.messages;
        sharedSnapshot.current = stored.snapshot;
      }
      const retryTarget = peerUpdated ? target.messages.at(-1) : target.messages.findLast(({ role }) => role === "user");
      if (retryId && retryTarget?.id !== retryId) return false;

      active.running = true;
      result.incomplete = false;
      setSubmissionError(false);
      try {
        await request(target, { body: { locale } });
      } catch {
        result.incomplete = true;
      }

      if (submission.current === active) {
        setSubmissionError(result.incomplete);
        const history = target.messages;
        const pending = (target.error || result.incomplete) && history.at(-1)?.role === "assistant";
        // Keep the user's turn so an incomplete reply can be retried after a reload.
        await storeChat(target.id, pending ? history.slice(0, -1) : history);
        if (submission.current === active) sharedSnapshot.current = readStoredChat()?.snapshot ?? null;
      }
      return true;
    }).catch(() => {
      if (submission.current === active) setSubmissionError(true);
      return false;
    }).finally(() => {
      if (submission.current === active) {
        submission.current = null;
        setSubmitting(false);
      }
    });
  }

  function sendDraft() {
    if (!canSend) return false;

    return Boolean(submit((target, options) => {
      setDraft((current) => current === draft ? "" : current);
      return target.sendMessage({ text }, options);
    }));
  }

  function retryFailedMessage() {
    if (!failedMessageId) return false;
    return submit((target, options) => target.regenerate({ messageId: failedMessageId, ...options }), failedMessageId);
  }

  function replaceFailedMessage(value) {
    const replacement = value.trim();
    if (!failedMessageId || !replacement || replacement.length > MAX_CHAT_MESSAGE_LENGTH) return false;
    return submit((target, options) => target.sendMessage({ text: replacement, messageId: failedMessageId }, options), failedMessageId);
  }

  async function resetChat() {
    if (resetting.current) return;

    resetting.current = true;
    submission.current = null;
    setSubmitting(true);
    setDraft("");
    const previous = currentSession.current.chat;
    const id = generateId();
    try {
      if (await storeChat(id, [], previous.id)) replaceChat({ id, messages: [], snapshot: readStoredChat()?.snapshot });
      else syncChat();
    } finally {
      resetting.current = false;
      setSubmitting(false);
    }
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
    resetChat,
    retryFailedMessage,
    replaceFailedMessage,
  };
}
