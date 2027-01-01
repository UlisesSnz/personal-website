import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef } from "react";
import { ArrowRightIcon, CloseIcon } from "@sanity/icons";
import { useTranslations } from "next-intl";
import CanaryChatMessages from "@/agent/client/components/CanaryChatMessages";
import CanaryPromptInput from "@/agent/client/components/CanaryPromptInput";
import CanarySprite from "@/components/Canary/CanarySprite";
import CanaryContextBubble from "./CanaryContextBubble";
import styles from "./CanaryAssistant.module.css";
import { mobileNavigationQuery } from "./navigationViewport";
import { canaryActions } from "./useCanaryMotion";
import useCanaryFlowerPlay, { flowerFadeDuration } from "./useCanaryFlowerPlay";

const suggestions = ["projects", "technologies", "contact", "construction"];
const panelActions = [...canaryActions, "fly"];
const canarySize = 56;
const flowerSize = 46;

export default function CanaryPanel({
  action,
  chat,
  chatMode,
  Flower,
  flowerPlayDeadline,
  finishedPlayDeadline,
  id,
  onActionEnd,
  onAutomaticWakeEnd,
  onClose,
  onDraftChange,
  onFlowerApproachChange,
  onInteract,
  onMascotClick,
  onReturnChange,
  onSleepPosition,
  reducedMotion,
  sleepPosition,
  sleepingWithFlower,
  waking,
}) {
  const t = useTranslations("CanaryAssistant");
  const panel = useRef(null);
  const stage = useRef(null);
  const mascotButton = useRef(null);
  const closeButton = useRef(null);
  const content = useRef(null);
  const input = useRef(null);
  const { messages, busy, hasError } = chat;
  const headingId = `${id}-heading`;
  const revealFocusedControl = useEffectEvent(() => onClose({ restoreFocus: false }));
  const playingWithFlower = flowerPlayDeadline !== null;
  const {
    pose: play,
    returning,
    beginReturn,
    onFlowerReady,
    captureSleepPosition,
    onApproachMotionEnd,
  } = useCanaryFlowerPlay({
    deadline: flowerPlayDeadline,
    finishedPlayDeadline,
    sleepPosition,
    reducedMotion,
    stage,
    canarySize,
    flowerSize,
    onApproachChange: onFlowerApproachChange,
    onAutomaticWakeEnd,
    onReturnChange,
    onSleepPosition,
  });
  const sceneControlsAction = playingWithFlower || returning;
  const mascotAction = sceneControlsAction ? play.action : action;
  const showingNightFlower = sleepingWithFlower && !play.flower;
  const nightFlowerSide = play.position < 0.5 ? 1 : -1;
  const nightFlowerPosition = play.settled ? play.position + nightFlowerSide * 0.125 : 0.25;
  const flower = showingNightFlower ? { position: nightFlowerPosition, centered: !play.settled } : play.flower;

  const bindMascot = useCallback((button) => {
    mascotButton.current = button;
    captureSleepPosition(button);
  }, [captureSleepPosition]);

  const startAutomaticWake = useEffectEvent(() => {
    beginReturn(mascotButton.current, { flower, wake: true, automaticWake: true });
  });

  useEffect(() => {
    if (!waking || reducedMotion) return;

    const frame = window.requestAnimationFrame(() => startAutomaticWake());
    return () => window.cancelAnimationFrame(frame);
  }, [reducedMotion, waking]);

  function returnMascotToCenter({ finishApproach = false } = {}) {
    if (playingWithFlower || action === "sleep") {
      beginReturn(mascotButton.current, { flower, wake: action === "sleep", finishApproach });
    }
  }

  useLayoutEffect(() => {
    const container = content.current;
    if (container && (messages.length || busy || hasError)) {
      container.scrollTop = container.scrollHeight;
    }
  }, [messages, busy, hasError]);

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
      onPointerDown={onInteract}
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

        <div ref={content} className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-6 pb-5 pt-2">
          <div className="mx-auto w-full max-w-[25rem]">
            <div className={styles.mascotStage}>
              <CanaryContextBubble />
              <div
                ref={stage}
                className={styles.mascotScene}
                style={{
                  "--canary-sprite-size": `${canarySize}px`,
                  "--canary-flower-fade": `${flowerFadeDuration}ms`,
                }}
              >
                {flower && (
                  <div
                    className={styles.flower}
                    data-centered-lamp={flower.centered || undefined}
                    data-fading={flower.fading || undefined}
                  >
                    <Flower
                      key={flower.seed ?? "sleep"}
                      seed={flower.seed}
                      position={flower.position}
                      reducedMotion={reducedMotion}
                      size={flowerSize}
                      onReady={playingWithFlower ? onFlowerReady : undefined}
                    />
                  </div>
                )}
                <button
                  ref={bindMascot}
                  type="button"
                  className={styles.mascotButton}
                  data-movement={play.travel?.kind}
                  data-frozen={play.frozen || undefined}
                  data-landing={play.landing ? true : undefined}
                  style={{
                    "--canary-position": `${play.position * 100}%`,
                    "--canary-travel-duration": play.travel ? `${play.travel.duration}ms` : undefined,
                    "--canary-step-count": play.travel?.steps,
                    "--canary-landing": play.landing,
                  }}
                  aria-label={t("callCanary")}
                  onClick={() => {
                    returnMascotToCenter();
                    onMascotClick();
                  }}
                  onTransitionEnd={play.travel ? onApproachMotionEnd : undefined}
                >
                  <span
                    className={`${styles.mascot} ${play.travel?.kind === "hop" ? "canary-gesture-hop" : ""}`}
                    onAnimationEnd={play.travel ? onApproachMotionEnd : undefined}
                  >
                    <CanarySprite
                      action={mascotAction}
                      alt=""
                      className={mascotAction === "hop" && !play.travel ? "canary-gesture-hop" : undefined}
                      mirrored={play.facing === -1}
                      onActionEnd={sceneControlsAction ? undefined : onActionEnd}
                      preloadActions={panelActions}
                      reducedMotion={reducedMotion}
                      size={canarySize}
                    />
                  </span>
                </button>
              </div>
            </div>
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
                      onInteract();
                      chat.setDraft(t(key));
                      input.current?.focus({ preventScroll: true });
                    }}
                  >
                    <span>{t(key)}</span>
                    <ArrowRightIcon aria-hidden="true" className="text-primary dark:text-primaryDark" />
                  </button>
                </li>
              ))}
            </ul>
            <CanaryChatMessages
              messages={messages}
              busy={busy}
              hasError={hasError}
              failedMessageId={chat.failedMessageId}
              rateLimited={chat.rateLimited}
              onRetry={chat.retryFailedMessage}
              onReplace={chat.replaceFailedMessage}
            />
          </div>
        </div>

        <div className="mx-auto w-full max-w-[32rem] shrink-0 px-4 pb-4 pt-2">
          {chatMode === "simulation" && (
            <p className="mb-1.5 px-2 text-xs text-dark/70 dark:text-light/70">{t("simulation")}</p>
          )}
          {chatMode === "unconfigured" && (
            <p className="mb-1.5 px-2 text-xs text-dark/70 dark:text-light/70">{t("chatConfigMissing")}</p>
          )}
          <CanaryPromptInput
            canSend={chat.canSend}
            draft={chat.draft}
            inputRef={input}
            onDraftChange={(value) => {
              returnMascotToCenter({ finishApproach: true });
              onDraftChange(value);
            }}
            onInputFocus={onInteract}
            onSend={chat.sendDraft}
          />
        </div>
      </div>
    </dialog>
  );
}
