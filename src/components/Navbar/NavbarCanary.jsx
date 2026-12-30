"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { useTranslations } from "next-intl";
import CanarySprite from "@/components/Canary/CanarySprite";
import { ChatBubbleIcon, CollapseIcon } from "@/components/Shared/Icons";
import CanaryPanel from "./CanaryPanel";
import CanaryPromptInput from "./CanaryPromptInput";
import styles from "./CanaryAssistant.module.css";

const reducedMotionQuery = "(prefers-reduced-motion: reduce)";
const headerActions = ["idle", "happy"];

function subscribeToReducedMotion(onChange) {
  const mediaQuery = window.matchMedia(reducedMotionQuery);
  mediaQuery.addEventListener("change", onChange);
  return () => mediaQuery.removeEventListener("change", onChange);
}

export default function NavbarCanary({ label, menuOpen, onOpenPanel }) {
  const t = useTranslations("CanaryAssistant");
  const panelId = useId();
  const headerButton = useRef(null);
  const floating = useRef(null);
  const composerButton = useRef(null);
  const panelButton = useRef(null);
  const floatingInput = useRef(null);
  const nextFocus = useRef(null);
  const [headerTriggerClipped, setHeaderTriggerClipped] = useState(false);
  const [composerOpen, setComposerOpen] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [playingHappy, setPlayingHappy] = useState(false);
  const reducedMotion = useSyncExternalStore(
    subscribeToReducedMotion,
    () => window.matchMedia(reducedMotionQuery).matches,
    () => true,
  );
  const showFloating = headerTriggerClipped && !panelOpen && !menuOpen;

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
    const footer = document.getElementById("site-footer");
    if (!showFloating || !launcher || !footer) return;

    let frame = null;
    let footerInset = 0;

    function updatePosition() {
      frame = null;
      const inset = Math.max(0, window.innerHeight - footer.getBoundingClientRect().top);
      if (inset === footerInset) return;

      footerInset = inset;
      launcher.style.setProperty("--canary-footer-inset", `${inset}px`);
    }

    function scheduleUpdate() {
      if (frame === null) frame = window.requestAnimationFrame(updatePosition);
    }

    const resizeObserver = new ResizeObserver(scheduleUpdate);
    resizeObserver.observe(document.body);
    resizeObserver.observe(footer);
    window.addEventListener("resize", scheduleUpdate);
    window.addEventListener("scroll", scheduleUpdate, { passive: true });
    updatePosition();

    return () => {
      resizeObserver.disconnect();
      window.removeEventListener("resize", scheduleUpdate);
      window.removeEventListener("scroll", scheduleUpdate);
      if (frame !== null) window.cancelAnimationFrame(frame);
    };
  }, [showFloating]);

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
    nextFocus.current = "input";
    setComposerOpen(true);
  }

  function minimizeComposer() {
    nextFocus.current = "composer";
    setComposerOpen(false);
  }

  function openPanel() {
    onOpenPanel();
    setPanelOpen(true);
  }

  function closePanel({ restoreFocus = true } = {}) {
    nextFocus.current = restoreFocus ? "panel" : null;
    setPanelOpen(false);
  }

  const launcherCanary = (
    <CanarySprite alt="" preloadAllActions={false} reducedMotion={reducedMotion} size={24} />
  );
  const composerTrigger = (
    <button
      ref={composerButton}
      type="button"
      className={`${styles.iconButton} ${styles.launcherButton}`}
      aria-expanded={false}
      aria-label={t("expandComposer")}
      title={t("expandComposer")}
      onClick={expandComposer}
    >
      {launcherCanary}
    </button>
  );
  const panelTrigger = (
    <button
      ref={panelButton}
      type="button"
      className={`${styles.iconButton} ${styles.launcherButton}`}
      aria-haspopup="dialog"
      aria-label={t("openPanel")}
      title={t("openPanel")}
      onClick={openPanel}
    >
      <ChatBubbleIcon aria-hidden="true" />
    </button>
  );

  return (
    <>
      <button
        ref={headerButton}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={panelOpen}
        aria-controls={panelOpen ? panelId : undefined}
        className={`${styles.headerTrigger} inline-flex select-none items-center gap-1.5 whitespace-nowrap rounded-full py-1.5 pl-[7px] pr-3 text-xs font-semibold text-dark dark:text-light`}
        onClick={openPanel}
        onPointerEnter={(event) => {
          if (!reducedMotion && event.pointerType !== "touch") setPlayingHappy(true);
        }}
        onPointerLeave={() => setPlayingHappy(false)}
        onFocus={(event) => {
          if (!reducedMotion && event.currentTarget.matches(":focus-visible")) setPlayingHappy(true);
        }}
        onBlur={() => setPlayingHappy(false)}
      >
        <CanarySprite
          action={!reducedMotion && playingHappy ? "happy" : "idle"}
          alt=""
          className="-scale-x-100 lg:!h-[22px] lg:!w-[22px]"
          onActionEnd={() => setPlayingHappy(false)}
          preloadAllActions={false}
          preloadActions={reducedMotion ? undefined : headerActions}
          reducedMotion={reducedMotion || headerTriggerClipped}
          size={24}
        />
        {label}
      </button>

      {showFloating && (
        <div
          ref={floating}
          data-expanded={composerOpen}
          className={`${styles.floating} fixed z-40 rounded-[1.75rem] ${composerOpen ? "w-[31rem]" : "w-[4.875rem]"}`}
          onKeyDown={(event) => {
            if (event.key === "Escape" && composerOpen) {
              event.stopPropagation();
              minimizeComposer();
            }
          }}
        >
          {composerOpen ? (
            <CanaryPromptInput
              compact
              draft={draft}
              inputRef={floatingInput}
              onDraftChange={setDraft}
              leading={launcherCanary}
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
          id={panelId}
          draft={draft}
          onClose={closePanel}
          onDraftChange={setDraft}
          reducedMotion={reducedMotion}
        />
      )}
    </>
  );
}
