import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef } from "react";
import { AddIcon, ArrowRightIcon, CloseIcon } from "@sanity/icons";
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
const headerCanarySize = 36;
const flowerSize = 46;

export default function CanaryPanel({
  action,
  chat,
  chatMode,
  Flower,
  flowerPlayDeadline,
  finishedPlayDeadline,
  id,
  mascotOrigin,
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
  const headerMascot = useRef(null);
  const mascotStart = useRef(mascotOrigin);
  const closeButton = useRef(null);
  const confirmation = useRef(null);
  const cancelNewChat = useRef(null);
  const content = useRef(null);
  const followsMessages = useRef(true);
  const input = useRef(null);
  const { messages, busy, hasError } = chat;
  const active = messages.length > 0 || busy;
  const headingId = `${id}-heading`;
  const confirmationTitleId = `${id}-new-chat`;
  const confirmationDescriptionId = `${id}-new-chat-description`;
  const revealFocusedControl = useEffectEvent(() => onClose({ restoreFocus: false }));
  const playingWithFlower = !active && flowerPlayDeadline !== null;
  const {
    pose: play,
    returning,
    beginReturn,
    onFlowerReady,
    captureSleepPosition,
    onApproachMotionEnd,
  } = useCanaryFlowerPlay({
    deadline: playingWithFlower ? flowerPlayDeadline : null,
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
    if (active) {
      onAutomaticWakeEnd();
      return;
    }
    beginReturn(mascotButton.current, { flower, wake: true, automaticWake: true });
  });

  useEffect(() => {
    if (!waking || reducedMotion) return;

    const frame = window.requestAnimationFrame(() => startAutomaticWake());
    return () => window.cancelAnimationFrame(frame);
  }, [active, reducedMotion, waking]);

  function returnMascotToCenter({ finishApproach = false } = {}) {
    if (!active && (playingWithFlower || action === "sleep")) {
      beginReturn(mascotButton.current, { flower, wake: action === "sleep", finishApproach });
    }
  }

  function sendMessage() {
    const start = reducedMotion ? null : mascotButton.current?.getBoundingClientRect();
    if (chat.sendDraft()) {
      mascotStart.current = start;
      followsMessages.current = true;
    }
  }

  useLayoutEffect(() => {
    if (!active) return;

    const start = mascotStart.current;
    const sprite = headerMascot.current;
    if (reducedMotion || !start || !sprite) return;

    let animation;
    const frame = window.requestAnimationFrame(() => {
      mascotStart.current = null;
      const end = sprite.getBoundingClientRect();
      animation = sprite.animate([
        { transform: `translate(${start.left - end.left}px, ${start.top - end.top}px) scale(${start.width / end.width})` },
        { transform: "none" },
      ], { duration: 320, easing: "cubic-bezier(0.22, 1, 0.36, 1)" });
    });

    return () => {
      window.cancelAnimationFrame(frame);
      animation?.cancel();
    };
  }, [active, reducedMotion]);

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

  useLayoutEffect(() => {
    // The dialog needs to be open before its transcript has a scroll height.
    const container = content.current;
    if (panel.current?.open && container && followsMessages.current) {
      container.scrollTop = container.scrollHeight;
    }
  }, [messages, busy, hasError]);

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
        <header className={styles.panelHeader}>
          {active && (
            <>
              <button
                type="button"
                className={`${styles.iconButton} ${styles.panelButton} ${styles.newChatButton}`}
                aria-haspopup="dialog"
                aria-label={t("newChat")}
                title={t("newChat")}
                onClick={() => {
                  confirmation.current?.showModal();
                  cancelNewChat.current?.focus();
                }}
              >
                <AddIcon aria-hidden="true" />
              </button>
              <button type="button" className={`${styles.mascotButton} ${styles.headerMascot}`} aria-label={t("callCanary")} onClick={onMascotClick}>
                <span ref={headerMascot} className={styles.headerSprite}>
                  <CanarySprite
                    action={action}
                    alt=""
                    className={action === "hop" ? "canary-gesture-hop" : undefined}
                    mirrored
                    onActionEnd={onActionEnd}
                    preloadActions={canaryActions}
                    reducedMotion={reducedMotion}
                    size={headerCanarySize}
                  />
                </span>
              </button>
              <h2 id={headingId} className="sr-only">{t("conversation")}</h2>
            </>
          )}
          <button
            ref={closeButton}
            type="button"
            className={`${styles.iconButton} ${styles.panelButton} ${styles.closeButton}`}
            aria-label={t("closePanel")}
            title={t("closePanel")}
            onClick={() => onClose()}
          >
            <CloseIcon aria-hidden="true" />
          </button>
        </header>

        {active ? (
          <div
            ref={content}
            className={`${styles.scrollArea} ${styles.transcript}`}
            onScroll={(event) => {
              const { scrollHeight, clientHeight, scrollTop } = event.currentTarget;
              followsMessages.current = scrollHeight - clientHeight - scrollTop < 32;
            }}
          >
            <div className="mx-auto w-full max-w-[25rem]">
              <CanaryChatMessages
                messages={messages}
                busy={busy}
                hasError={hasError}
                failedMessageId={chat.failedMessageId}
                rateLimited={chat.rateLimited}
                filtered={chat.filtered}
                onRetry={chat.retryFailedMessage}
                onReplace={chat.replaceFailedMessage}
              />
            </div>
          </div>
        ) : (
          <div className={`${styles.scrollArea} ${styles.welcome}`}>
            <div className="mx-auto my-auto w-full max-w-[25rem]">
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
            </div>
          </div>
        )}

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
            onSend={sendMessage}
          />
        </div>
      </div>
      {active && (
        <dialog
          ref={confirmation}
          className={styles.confirmation}
          aria-labelledby={confirmationTitleId}
          aria-describedby={confirmationDescriptionId}
          onCancel={(event) => {
            event.preventDefault();
            event.stopPropagation();
            confirmation.current?.close();
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") event.stopPropagation();
          }}
        >
          <div className={styles.confirmationCard}>
            <h2 id={confirmationTitleId} className="text-base font-semibold">{t("newChat")}</h2>
            <p id={confirmationDescriptionId} className="mt-2 text-sm leading-6">{t("newChatWarning")}</p>
            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <button ref={cancelNewChat} type="button" className={styles.confirmationButton} onClick={() => confirmation.current?.close()}>
                {t("cancelNewChat")}
              </button>
              <button
                type="button"
                className={`${styles.confirmationButton} ${styles.confirmNewChatButton}`}
                onClick={() => {
                  confirmation.current?.close();
                  chat.resetChat();
                  followsMessages.current = true;
                  input.current?.focus({ preventScroll: true });
                }}
              >
                {t("newChat")}
              </button>
            </div>
          </div>
        </dialog>
      )}
    </dialog>
  );
}
