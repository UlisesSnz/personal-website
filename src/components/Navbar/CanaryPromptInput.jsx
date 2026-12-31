import { useTranslations } from "next-intl";
import { ArrowUpIcon } from "@/components/Shared/Icons";
import styles from "./CanaryAssistant.module.css";

export default function CanaryPromptInput({
  children,
  compact = false,
  draft,
  inputRef,
  leading,
  onDraftChange,
  onInputFocus,
}) {
  const t = useTranslations("CanaryAssistant");

  return (
    <form
      className={`${styles.prompt} ${compact ? styles.compactPrompt : styles.panelPrompt}`}
      onSubmit={(event) => event.preventDefault()}
    >
      {leading}
      <textarea
        ref={inputRef}
        rows={compact ? 1 : 2}
        aria-label={t("prompt")}
        className="block min-w-0 flex-1 resize-none bg-transparent text-sm leading-6 outline-none placeholder:text-dark/60 dark:placeholder:text-light/60 lg:text-base"
        placeholder={t("prompt")}
        value={draft}
        onChange={(event) => onDraftChange(event.target.value)}
        onFocus={onInputFocus}
      />
      <div className={`flex shrink-0 items-center ${compact ? "gap-1" : "justify-end"}`}>
        <button type="submit" className={styles.sendButton} aria-label={t("send")} disabled>
          <ArrowUpIcon aria-hidden="true" />
        </button>
        {compact && <span aria-hidden="true" className={styles.promptDivider} />}
        {children}
      </div>
    </form>
  );
}
