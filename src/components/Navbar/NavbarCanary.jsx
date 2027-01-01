"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import dynamic from "next/dynamic";
import { useLocale, useTranslations } from "next-intl";
import CanaryPromptInput from "@/agent/client/components/CanaryPromptInput";
import useAgentChat from "@/agent/client/use-agent-chat";
import CanarySprite from "@/components/Canary/CanarySprite";
import { ChatBubbleIcon, CollapseIcon } from "@/components/Shared/Icons";
import useCanaryMotion, { canaryActions } from "./useCanaryMotion";
import styles from "./CanaryAssistant.module.css";

const reducedMotionQuery = "(prefers-reduced-motion: reduce)";
const headerActions = ["idle", "happy"];
const CanaryPanel = dynamic(() => import("./CanaryPanel"));
const CanaryFlower = dynamic(() => import("@/components/Canary/CanaryFlower"));

function subscribeToReducedMotion(onChange) {
  const mediaQuery = window.matchMedia(reducedMotionQuery);
  mediaQuery.addEventListener("change", onChange);
  return () => mediaQuery.removeEventListener("change", onChange);
}

export default function NavbarCanary({ chatMode, label, menuOpen, mode, onOpenPanel }) {
  const t = useTranslations("CanaryAssistant");
  const locale = useLocale();
  const chat = useAgentChat({ locale, mode: chatMode });
  const panelId = useId();
  const headerButton = useRef(null);
  const floating = useRef(null);
  const composerButton = useRef(null);
  const panelButton = useRef(null);
  const floatingInput = useRef(null);
  const floatingMascot = useRef(null);
  const nextFocus = useRef(null);
  const [headerTriggerClipped, setHeaderTriggerClipped] = useState(false);
  const [composerOpen, setComposerOpen] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const [mascotOrigin, setMascotOrigin] = useState(null);
  const [playingHappy, setPlayingHappy] = useState(false);
  const reducedMotion = useSyncExternalStore(
    subscribeToReducedMotion,
    () => window.matchMedia(reducedMotionQuery).matches,
    () => true,
  );
  const showFloating = headerTriggerClipped && !panelOpen && !menuOpen;
  const headerAction = playingHappy && !reducedMotion ? "happy" : "idle";
  const {
    action,
    waking,
    flowerPlayDeadline,
    finishedPlayDeadline,
    sleepPosition,
    sleepingWithFlower,
    edit,
    interact,
    clickMascot,
    endGesture,
    finishAutomaticWake,
    rememberSleepPosition,
    setApproachingFlower,
    setReturningToCenter,
  } = useCanaryMotion({
    mode,
    panelOpen: panelOpen && !chat.messages.length && !chat.busy,
    reducedMotion,
    visible: showFloating || panelOpen,
  });

  useEffect(() => {
    const trigger = headerButton.current;
    if (!trigger) return;

    const observer = new IntersectionObserver(([entry]) => {
      const clipped = entry.intersectionRatio < 0.5
        && entry.boundingClientRect.top < (entry.rootBounds?.top ?? 0);

      if (!clipped && floating.current?.contains(document.activeElement)) {
        nextFocus.current = "header";
      }
      setHeaderTriggerClipped(clipped);
    }, { threshold: 0.5 });

    observer.observe(trigger);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    const launcher = floating.current;
    if (!showFloating || !launcher) return;

    const footer = document.getElementById("site-footer");
    const viewport = composerOpen ? window.visualViewport : null;

    let frame = null;

    function updatePosition() {
      frame = null;
      const layoutHeight = window.innerHeight;
      const visibleViewport = viewport?.scale === 1 ? viewport : null;
      const visibleTop = visibleViewport?.offsetTop ?? 0;
      const visibleHeight = visibleViewport?.height ?? layoutHeight;
      const viewportInset = Math.max(0, layoutHeight - visibleTop - visibleHeight);
      const footerInset = footer ? Math.max(0, layoutHeight - footer.getBoundingClientRect().top) : 0;
      const maximumBottom = visibleHeight < layoutHeight
        ? `${layoutHeight - visibleTop - launcher.getBoundingClientRect().height}px`
        : "100%";

      launcher.style.setProperty("--canary-viewport-inset", `${viewportInset}px`);
      launcher.style.setProperty("--canary-footer-inset", `${footerInset}px`);
      launcher.style.setProperty("--canary-max-bottom", maximumBottom);
    }

    function scheduleUpdate() {
      if (frame === null) frame = window.requestAnimationFrame(updatePosition);
    }

    const resizeObserver = new ResizeObserver(scheduleUpdate);
    resizeObserver.observe(document.body);
    if (footer) resizeObserver.observe(footer);
    if (viewport) resizeObserver.observe(launcher);
    viewport?.addEventListener("resize", scheduleUpdate);
    viewport?.addEventListener("scroll", scheduleUpdate);
    window.addEventListener("resize", scheduleUpdate);
    window.addEventListener("scroll", scheduleUpdate, { passive: true });
    updatePosition();

    return () => {
      resizeObserver.disconnect();
      viewport?.removeEventListener("resize", scheduleUpdate);
      viewport?.removeEventListener("scroll", scheduleUpdate);
      window.removeEventListener("resize", scheduleUpdate);
      window.removeEventListener("scroll", scheduleUpdate);
      if (frame !== null) window.cancelAnimationFrame(frame);
    };
  }, [composerOpen, showFloating]);

  useLayoutEffect(() => {
    if (!nextFocus.current) return;

    const floatingTargets = {
      input: floatingInput.current,
      composer: composerButton.current,
      panel: panelButton.current ?? floatingInput.current,
    };
    const target = showFloating ? floatingTargets[nextFocus.current] : headerButton.current;

    nextFocus.current = null;
    target?.focus({ preventScroll: true });
  }, [composerOpen, panelOpen, showFloating]);

  function expandComposer() {
    clickMascot();
    nextFocus.current = "input";
    setComposerOpen(true);
  }

  function minimizeComposer() {
    interact();
    nextFocus.current = "composer";
    setComposerOpen(false);
  }

  function openPanel(origin = null) {
    interact();
    onOpenPanel();
    setMascotOrigin(origin);
    setPanelOpen(true);
  }

  function closePanel({ restoreFocus = true } = {}) {
    if (restoreFocus) interact();
    nextFocus.current = restoreFocus ? "panel" : null;
    setPanelOpen(false);
  }

  function changeDraft(value) {
    edit();
    chat.setDraft(value);
  }

  const launcherCanary = (
    <CanarySprite
      action={action}
      alt=""
      className={action === "hop" ? "canary-gesture-hop" : undefined}
      onActionEnd={endGesture}
      preloadActions={canaryActions}
      reducedMotion={reducedMotion}
      size={24}
    />
  );
  const capsuleFlower = sleepingWithFlower && (
    <CanaryFlower position={0.05} reducedMotion={reducedMotion} size={20} />
  );
  const composerTrigger = (
    <div className="relative grid shrink-0">
      {capsuleFlower}
      <button
        ref={composerButton}
        type="button"
        className={`${styles.iconButton} ${styles.launcherButton} ${styles.mascotButton}`}
        aria-expanded={false}
        aria-label={t("expandComposer")}
        title={t("expandComposer")}
        onClick={expandComposer}
      >
        {launcherCanary}
      </button>
    </div>
  );
  const panelTrigger = (
    <button
      ref={panelButton}
      type="button"
      className={`${styles.iconButton} ${styles.launcherButton}`}
      aria-haspopup="dialog"
      aria-label={t("openPanel")}
      title={t("openPanel")}
      onClick={() => openPanel()}
    >
      <ChatBubbleIcon aria-hidden="true" />
    </button>
  );

  return (
    <>
      <button
        ref={headerButton}
        type="button"
        disabled={menuOpen}
        aria-haspopup="dialog"
        aria-expanded={panelOpen}
        aria-controls={panelOpen ? panelId : undefined}
        className={`${styles.headerTrigger} inline-flex select-none items-center gap-1.5 whitespace-nowrap rounded-full py-1.5 pl-[7px] pr-3 text-xs font-semibold text-dark dark:text-light`}
        onClick={() => openPanel()}
        onPointerOver={(event) => {
          if (
            !reducedMotion &&
            event.pointerType === "mouse" &&
            !event.currentTarget.contains(event.relatedTarget)
          ) {
            setPlayingHappy(true);
          }
        }}
      >
        <CanarySprite
          action={headerAction}
          alt=""
          className="lg:!h-[22px] lg:!w-[22px]"
          mirrored
          onActionEnd={() => setPlayingHappy(false)}
          preloadActions={reducedMotion ? undefined : headerActions}
          paused={headerAction === "idle"}
          reducedMotion={reducedMotion}
          size={24}
        />
        {label}
      </button>

      {showFloating && (
        <div
          ref={floating}
          data-expanded={composerOpen}
          className={`${styles.floating} fixed z-40 rounded-[1.75rem] ${composerOpen ? "w-[31rem]" : "w-[4.875rem]"}`}
          onPointerDown={interact}
          onKeyDown={(event) => {
            if (event.key === "Escape" && composerOpen) {
              event.stopPropagation();
              minimizeComposer();
            }
          }}
        >
          {composerOpen ? (
            <CanaryPromptInput
              canSend={chat.canSend}
              compact
              draft={chat.draft}
              inputRef={floatingInput}
              onDraftChange={changeDraft}
              onInputFocus={interact}
              onSend={() => {
                const origin = !reducedMotion && !chat.messages.length
                  ? floatingMascot.current?.getBoundingClientRect()
                  : null;
                if (chat.sendDraft()) openPanel(origin);
              }}
              leading={(
                <div className="relative grid shrink-0">
                  {capsuleFlower}
                  <button
                    ref={floatingMascot}
                    type="button"
                    className={styles.mascotButton}
                    aria-label={t("callCanary")}
                    onClick={clickMascot}
                  >
                    {launcherCanary}
                  </button>
                </div>
              )}
            >
              <button
                type="button"
                className={styles.iconButton}
                aria-label={t("collapseComposer")}
                title={t("collapseComposer")}
                onClick={minimizeComposer}
              >
                <CollapseIcon aria-hidden="true" />
              </button>
            </CanaryPromptInput>
          ) : (
            <div className={`${styles.collapsedLauncher} text-dark dark:text-light`}>
              {composerTrigger}
              {panelTrigger}
            </div>
          )}
        </div>
      )}

      {panelOpen && (
        <CanaryPanel
          action={action}
          chat={chat}
          chatMode={chatMode}
          Flower={CanaryFlower}
          flowerPlayDeadline={flowerPlayDeadline}
          finishedPlayDeadline={finishedPlayDeadline}
          sleepingWithFlower={sleepingWithFlower}
          id={panelId}
          mascotOrigin={mascotOrigin}
          onActionEnd={endGesture}
          onAutomaticWakeEnd={finishAutomaticWake}
          onClose={closePanel}
          onDraftChange={changeDraft}
          onFlowerApproachChange={setApproachingFlower}
          onInteract={interact}
          onMascotClick={clickMascot}
          onReturnChange={setReturningToCenter}
          onSleepPosition={rememberSleepPosition}
          reducedMotion={reducedMotion}
          sleepPosition={sleepPosition}
          waking={waking}
        />
      )}
    </>
  );
}
