import { useTranslations } from "next-intl";
import { getChatMessageText } from "@/agent/chat-messages";
import styles from "./CanaryChat.module.css";

export default function CanaryChatMessages({ messages, busy, hasError, rateLimited }) {
  const t = useTranslations("CanaryAssistant");

  if (!messages.length && !busy && !hasError) return null;

  return (
    <section className="mt-6 space-y-3">
      <div role="log" aria-label={t("conversation")}>
        <ol className="flex flex-col gap-3">
          {messages.map((message) => {
            const text = getChatMessageText(message);
            if (!text) return null;

            return (
              <li key={message.id} className={styles.message} data-role={message.role}>
                <span className="block text-xs font-semibold">{t(message.role === "user" ? "you" : "bug")}</span>
                <p className="mt-1 whitespace-pre-wrap text-sm leading-6">{text}</p>
              </li>
            );
          })}
        </ol>
      </div>
      {busy && <p role="status" className="text-sm text-dark/70 dark:text-light/70">{t("responding")}</p>}
      {hasError && (
        <p role="alert" className="text-sm font-medium text-red-700 dark:text-red-300">
          {t(rateLimited ? "chatRateLimited" : "chatError")}
        </p>
      )}
    </section>
  );
}
