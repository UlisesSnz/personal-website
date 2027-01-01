import { CloseIcon, EditIcon, RefreshIcon } from "@sanity/icons";
import Link from "next/link";
import { useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { defaultRehypePlugins, Streamdown } from "streamdown";
import { getChatMessageRecommendations, getChatMessageSources, getChatMessageText } from "@/agent/chat-messages";
import CanaryPromptInput from "./CanaryPromptInput";
import styles from "./CanaryChat.module.css";

const markdownElements = ["p", "strong", "em", "ul", "ol", "li", "code", "br"];
const markdownPlugins = [defaultRehypePlugins.sanitize];
const markdownComponents = { strong: "strong", em: "em" };

function focusEditInput(input) {
  input?.focus();
}

export default function CanaryChatMessages({ messages, busy, hasError, failedMessageId, rateLimited, filtered, onRetry, onReplace }) {
  const t = useTranslations("CanaryAssistant");
  const [edit, setEdit] = useState(null);
  const restoreEditFocus = useRef(false);

  if (!messages.length && !busy && !hasError) return null;

  const errorMessage = hasError ? t(rateLimited ? "chatRateLimited" : filtered ? "chatFiltered" : "chatNoReply") : null;
  const errorStyle = rateLimited || filtered ? "mt-1 text-right text-xs font-medium text-red-700 dark:text-red-300" : "sr-only";

  function focusEditButton(button) {
    if (button && restoreEditFocus.current) {
      restoreEditFocus.current = false;
      button.focus();
    }
  }

  return (
    <section className="space-y-3">
      <div role="log" aria-label={t("conversation")}>
        <ol className="flex flex-col gap-3">
          {messages.map((message) => {
            const text = getChatMessageText(message);
            if (!text) return null;
            const sources = getChatMessageSources(message);
            const recommendations = getChatMessageRecommendations(message);
            const streaming = busy && message === messages.at(-1);

            const failed = message.id === failedMessageId;
            const editing = failed && edit?.messageId === message.id;

            return (
              <li key={message.id} className={styles.messageRow} data-role={message.role} data-editing={editing}>
                {editing ? (
                  <div className="w-full">
                    <CanaryPromptInput
                      canSend={Boolean(edit.text.trim())}
                      draft={edit.text}
                      inputRef={focusEditInput}
                      label={t("chatEdit")}
                      onDraftChange={(value) => setEdit({ messageId: message.id, text: value })}
                      onSend={async () => {
                        if (await onReplace(edit.text)) setEdit((current) => current === edit ? null : current);
                      }}
                    >
                      <button
                        type="button"
                        className={styles.messageAction}
                        aria-label={t("chatCancelEdit")}
                        title={t("chatCancelEdit")}
                        onClick={() => {
                          restoreEditFocus.current = true;
                          setEdit(null);
                        }}
                      >
                        <CloseIcon aria-hidden="true" />
                      </button>
                    </CanaryPromptInput>
                  </div>
                ) : (
                  <div className={styles.message}>
                    <span className={message.role === "user" ? "sr-only" : "mb-1 block text-xs font-semibold"}>
                      {t(message.role === "user" ? "you" : "bug")}
                    </span>
                    {message.role === "user" ? (
                      <p className="whitespace-pre-wrap text-sm leading-6">{text}</p>
                    ) : (
                      <Streamdown
                        allowedElements={markdownElements}
                        className="space-y-2 text-sm leading-6"
                        components={markdownComponents}
                        controls={false}
                        isAnimating={streaming}
                        mode={streaming ? "streaming" : "static"}
                        rehypePlugins={markdownPlugins}
                        skipHtml
                        unwrapDisallowed
                      >
                        {text}
                      </Streamdown>
                    )}
                    {sources.length > 0 && (
                      <div className={styles.sources}>
                        <h3 className="text-xs font-semibold">{t("chatSources")}</h3>
                        <ul aria-label={t("chatSources")}>
                          {sources.map(({ title, url }) => (
                            <li key={url}>
                              <Link className="text-xs underline underline-offset-2" href={url} prefetch={false}>{title}</Link>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {recommendations.length > 0 && (
                      <div className={styles.sources}>
                        <h3 className="text-xs font-semibold">{t("chatRecommendations")}</h3>
                        <ul aria-label={t("chatRecommendations")} className="space-y-2">
                          {recommendations.map(({ data: { kind, title, url, reason } }) => (
                            <li key={url} className="text-xs leading-relaxed">
                              <Link className="font-medium underline underline-offset-2" href={url} prefetch={false}>{title}</Link>
                              <span className="ml-2">{t(kind === "article" ? "chatRecommendedPost" : "chatRecommendedProject")}</span>
                              <p>{reason}</p>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                )}
                {failed && (
                  <>
                    <p role="alert" className={errorStyle}>{errorMessage}</p>
                    {!editing && (
                      <div className="mt-0.5 flex gap-0.5">
                        <button type="button" className={styles.messageAction} aria-label={t("chatRetry")} title={t("chatRetry")} onClick={onRetry}>
                          <RefreshIcon aria-hidden="true" />
                        </button>
                        <button
                          ref={focusEditButton}
                          type="button"
                          className={styles.messageAction}
                          aria-label={t("chatEdit")}
                          title={t("chatEdit")}
                          onClick={() => setEdit({ messageId: message.id, text })}
                        >
                          <EditIcon aria-hidden="true" />
                        </button>
                      </div>
                    )}
                  </>
                )}
              </li>
            );
          })}
        </ol>
      </div>
      {busy && <p role="status" className="text-sm text-dark/70 dark:text-light/70">{t("responding")}</p>}
      {errorMessage && !failedMessageId && (
        <p role="alert" className={errorStyle}>{errorMessage}</p>
      )}
    </section>
  );
}
