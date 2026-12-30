"use client";

import Image from "next/image";
import { useEffect, useEffectEvent, useState } from "react";
import {
  CANARY_ACTION_NAMES,
  DEFAULT_CANARY_SIZE,
  getCanaryActionConfig,
  getCanaryFrameSrc,
  normalizeCanaryAction,
} from "@/lib/canary/canaryActions";

// Keep the small sprite images mounted across actions so a transition never
// replaces a decoded frame with a newly mounted, still-loading image.
const canaryFrames = CANARY_ACTION_NAMES.flatMap((action) => {
  const config = getCanaryActionConfig(action);
  return Array.from({ length: config.frames }, (_, frameIndex) => ({
    action,
    frameIndex,
    src: getCanaryFrameSrc(action, frameIndex),
    style: config.frameStyles?.[frameIndex] || {},
  }));
});

const CanarySprite = ({
  action = "idle",
  alt = "Canary",
  className = "",
  loading = "eager",
  onActionEnd,
  preloadAllActions = true,
  preloadActions,
  reducedMotion = false,
  size = DEFAULT_CANARY_SIZE,
}) => {
  const normalizedAction = normalizeCanaryAction(action);
  const config = getCanaryActionConfig(normalizedAction);
  const actionFrames = canaryFrames.filter((frame) => frame.action === normalizedAction);
  const mountedFrames = preloadAllActions
    ? canaryFrames
    : canaryFrames.filter(({ action }) => (
        action === normalizedAction || preloadActions?.includes(action)
      ));
  const [loadedFrames, setLoadedFrames] = useState(() => new Set());
  const isActionReady = actionFrames
    .every((frame) => loadedFrames.has(frame.src));
  const [frameState, setFrameState] = useState({
    action: normalizedAction,
    frameIndex: 0,
  });
  const [previousAction, setPreviousAction] = useState(normalizedAction);

  if (previousAction !== normalizedAction) {
    setPreviousAction(normalizedAction);
    // A quick return to an action can happen before the intervening action advances.
    if (frameState.action === normalizedAction && frameState.frameIndex > 0) {
      setFrameState({ action: normalizedAction, frameIndex: 0 });
    }
  }

  const frameIndex =
    frameState.action === normalizedAction ? frameState.frameIndex : 0;
  const lastFrameSrc = getCanaryFrameSrc(frameState.action, frameState.frameIndex);
  const fallbackFrame = loadedFrames.has(lastFrameSrc)
    && mountedFrames.some(({ src }) => src === lastFrameSrc)
    ? frameState
    : mountedFrames.find((frame) => loadedFrames.has(frame.src)) || {
        action: preloadAllActions ? "idle" : normalizedAction,
        frameIndex: 0,
      };
  const displayedAction = isActionReady ? normalizedAction : fallbackFrame.action;
  const displayedFrameIndex = isActionReady
    ? (reducedMotion ? 0 : frameIndex)
    : fallbackFrame.frameIndex;
  const notifyActionEnd = useEffectEvent((completedAction) => onActionEnd?.(completedAction));

  useEffect(() => {
    if (!isActionReady || reducedMotion || config.frames <= 1) {
      return undefined;
    }

    let currentFrame = 0;
    const interval = window.setInterval(() => {
      const nextFrame = currentFrame + 1;
      if (nextFrame === config.frames && !config.loop) {
        window.clearInterval(interval);
        notifyActionEnd(normalizedAction);
        return;
      }

      currentFrame = nextFrame % config.frames;
      setFrameState({ action: normalizedAction, frameIndex: currentFrame });
    }, 1000 / config.fps);

    return () => window.clearInterval(interval);
  }, [
    config.fps,
    config.frames,
    config.loop,
    isActionReady,
    normalizedAction,
    reducedMotion,
  ]);

  return (
    <span
      className={`relative block shrink-0 overflow-visible ${className}`}
      style={{
        width: size,
        height: size,
      }}
    >
      {mountedFrames.map((frame) => {
        const isVisibleFrame =
          frame.action === displayedAction &&
          frame.frameIndex === displayedFrameIndex;

        return (
          <Image
            key={frame.src}
            src={frame.src}
            alt={isVisibleFrame ? alt : ""}
            aria-hidden={!isVisibleFrame}
            width={size}
            height={size}
            unoptimized
            loading={loading}
            onLoad={() =>
              setLoadedFrames((current) => {
                if (current.has(frame.src)) return current;
                return new Set(current).add(frame.src);
              })
            }
            draggable={false}
            className={`absolute inset-0 h-full w-full select-none object-contain ${
              isVisibleFrame ? "opacity-100" : "opacity-0"
            }`}
            sizes={`${size}px`}
            style={{
              imageRendering: "pixelated",
              ...frame.style,
            }}
          />
        );
      })}
    </span>
  );
};

export default CanarySprite;
