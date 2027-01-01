import { useTranslations } from "next-intl";
import { ArrowUpIcon } from "@/components/Shared/Icons";
import { MAX_CHAT_MESSAGE_LENGTH } from "@/agent/chat-messages";
import styles from "./CanaryChat.module.css";

export default function CanaryPromptInput({
  canSend,
  children,
  compact = false,
  draft,
  inputRef,
  label,
  leading,
  onDraftChange,
  onInputFocus,
  onSend,
}) {
  const t = useTranslations("CanaryAssistant");

  return (
    <form
      className={`${styles.prompt} ${compact ? styles.compactPrompt : styles.panelPrompt}`}
      onSubmit={(event) => {
        event.preventDefault();
        if (canSend) onSend();
      }}
    >
      {leading}
      <textarea
        ref={inputRef}
        rows={compact ? 1 : 2}
        aria-label={label ?? t("prompt")}
        className="block min-w-0 flex-1 resize-none bg-transparent text-sm leading-6 outline-none placeholder:text-dark/60 dark:placeholder:text-light/60 lg:text-base"
        placeholder={t("prompt")}
        value={draft}
        maxLength={MAX_CHAT_MESSAGE_LENGTH}
        onChange={(event) => onDraftChange(event.target.value)}
        onFocus={onInputFocus}
        onKeyDown={(event) => {
          if (canSend && event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            event.currentTarget.form?.requestSubmit();
          }
        }}
      />
      <div className={`flex shrink-0 items-center ${compact ? styles.compactActions : "justify-end"}`}>
        <button type="submit" className={styles.sendButton} aria-label={t("send")} disabled={!canSend}>
          <ArrowUpIcon aria-hidden="true" />
        </button>
        {compact && <span aria-hidden="true" className={styles.promptDivider} />}
        {children}
      </div>
    </form>
  );
}
