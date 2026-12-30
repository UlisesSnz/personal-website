import { useEffectEvent, useLayoutEffect, useRef } from "react";
import { ArrowRightIcon, CloseIcon } from "@sanity/icons";
import { useTranslations } from "next-intl";
import CanarySprite from "@/components/Canary/CanarySprite";
import CanaryPromptInput from "./CanaryPromptInput";
import styles from "./CanaryAssistant.module.css";
import { mobileNavigationQuery } from "./navigationViewport";

const suggestions = ["projects", "technologies", "contact", "construction"];

export default function CanaryPanel({ id, draft, onClose, onDraftChange, reducedMotion }) {
  const t = useTranslations("CanaryAssistant");
  const panel = useRef(null);
  const closeButton = useRef(null);
  const input = useRef(null);
  const headingId = `${id}-heading`;
  const revealFocusedControl = useEffectEvent(() => onClose({ restoreFocus: false }));

  useLayoutEffect(() => {
    const dialog = panel.current;
    const narrow = window.matchMedia(mobileNavigationQuery);
    let focusFrame = null;

    function updatePresentation() {
      const focused = dialog.contains(document.activeElement)
        ? document.activeElement
        : closeButton.current;

      if (dialog.open) dialog.close();
      if (narrow.matches) dialog.showModal();
      else dialog.show();

      focused?.focus({ preventScroll: true });
    }

    function checkFocus(event) {
      const target = event.target;
      if (!(target instanceof Element) || narrow.matches || dialog.contains(target)) return;

      if (focusFrame !== null) window.cancelAnimationFrame(focusFrame);
      focusFrame = window.requestAnimationFrame(() => {
        focusFrame = null;
        if (!dialog.open || narrow.matches || document.activeElement !== target || !target.matches(":focus-visible")) return;

        const control = target.getBoundingClientRect();
        const overlay = dialog.getBoundingClientRect();
        if (
          !control.width || !control.height || control.left < overlay.left || control.right > overlay.right
          || control.top < overlay.top || control.bottom > overlay.bottom
        ) return;

        const coveringElement = document.elementFromPoint(
          control.left + control.width / 2,
          control.top + control.height / 2,
        );
        if (dialog.contains(coveringElement)) revealFocusedControl();
      });
    }

    updatePresentation();
    narrow.addEventListener("change", updatePresentation);
    document.addEventListener("focusin", checkFocus);
    return () => {
      narrow.removeEventListener("change", updatePresentation);
      document.removeEventListener("focusin", checkFocus);
      if (focusFrame !== null) window.cancelAnimationFrame(focusFrame);
    };
  }, []);

  return (
    <dialog
      id={id}
      ref={panel}
      aria-labelledby={headingId}
      className={`${styles.panel} fixed z-50 m-0 overflow-hidden text-dark dark:text-light`}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !event.currentTarget.matches(":modal")) {
          event.stopPropagation();
          onClose();
        }
      }}
    >
      <div className={styles.panelLayout}>
        <div className="flex shrink-0 justify-end px-4 pt-4">
          <button
            ref={closeButton}
            type="button"
            className={`${styles.iconButton} ${styles.closeButton}`}
            aria-label={t("closePanel")}
            title={t("closePanel")}
            onClick={() => onClose()}
          >
            <CloseIcon aria-hidden="true" />
          </button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-6 py-5">
          <div className="mx-auto mt-4 w-full max-w-[25rem]">
            <CanarySprite
              alt=""
              className="mx-auto -scale-x-100"
              preloadAllActions={false}
              reducedMotion={reducedMotion}
              size={56}
            />
            <h2 id={headingId} className="mx-auto mt-5 text-balance text-center text-2xl font-bold leading-tight tracking-tight sm:text-[1.375rem]">
              <span className="block">{t("greeting")}</span>
              <span className="block">{t("helpQuestion")}</span>
            </h2>

            <ul className={styles.suggestions}>
              {suggestions.map((key) => (
                <li key={key}>
                  <button
                    type="button"
                    onClick={() => {
                      onDraftChange(t(key));
                      input.current?.focus({ preventScroll: true });
                    }}
                  >
                    <span>{t(key)}</span>
                    <ArrowRightIcon aria-hidden="true" className="text-primary dark:text-primaryDark" />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="mx-auto w-full max-w-[32rem] shrink-0 px-4 pb-4 pt-2">
          <CanaryPromptInput draft={draft} inputRef={input} onDraftChange={onDraftChange} />
        </div>
      </div>
    </dialog>
  );
}
