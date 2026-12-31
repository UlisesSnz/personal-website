import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { getCanaryPageMessage } from "@/lib/canary/canaryMessages";
import { useCanaryPage } from "./CanaryPageContext";
import styles from "./CanaryAssistant.module.css";

function TimedBubble({ summary, details, duration }) {
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    const timeout = window.setTimeout(() => setVisible(false), duration);
    return () => window.clearTimeout(timeout);
  }, [duration]);

  return (
    <div className={styles.contextBubbleSlot} data-visible={visible} aria-hidden={!visible}>
      <div className={styles.contextBubble} role="status" aria-atomic="true">
        <div className={styles.contextBubbleText}>
          <p>{summary}</p>
          {details.map((detail) => <p key={detail} className={styles.contextFilter}>{detail}</p>)}
        </div>
      </div>
    </div>
  );
}

export default function CanaryContextBubble() {
  const page = useCanaryPage();
  const t = useTranslations("Canary");
  const tFilters = useTranslations("Filters");
  const message = getCanaryPageMessage(page, t, tFilters);
  if (!message) return null;

  const { key, ...content } = message;
  return <TimedBubble key={key} {...content} />;
}
