"use client";

import { DotLottieReact, setWasmUrl } from "@lottiefiles/dotlottie-react";
import Image from "next/image";
import { useEffect, useState } from "react";

if (typeof window !== "undefined") {
  setWasmUrl(new URL("@lottiefiles/dotlottie-web/dotlottie-player.wasm", import.meta.url).href);
}

const flowerFallbackDelay = 3000;
let useStillFlower = false;

export default function CanaryFlower({
  position = 0.5,
  onReady,
  reducedMotion = false,
  seed = 0,
  size = 42,
}) {
  const [player, setPlayer] = useState(null);
  const [animationFailed, setAnimationFailed] = useState(() => useStillFlower);
  const still = reducedMotion || animationFailed;

  useEffect(() => {
    if (still) {
      onReady?.(seed);
      return;
    }

    let hasReportedReady = false;
    function useFallback() {
      if (hasReportedReady) return;
      useStillFlower = true;
      setAnimationFailed(true);
    }

    const timeout = window.setTimeout(useFallback, flowerFallbackDelay);
    const handleRender = ({ currentFrame }) => {
      // The animation starts at scale zero. Loading the file alone does not
      // mean that the flower is visible; wait for the fully grown frame.
      if (!hasReportedReady && player.totalFrames > 0 && currentFrame >= player.totalFrames - 1) {
        hasReportedReady = true;
        window.clearTimeout(timeout);
        onReady?.(seed);
      }
    };

    player?.addEventListener("render", handleRender);
    player?.addEventListener("loadError", useFallback);
    player?.addEventListener("renderError", useFallback);
    if (player?.isLoaded) handleRender({ currentFrame: player.currentFrame });

    return () => {
      window.clearTimeout(timeout);
      player?.removeEventListener("render", handleRender);
      player?.removeEventListener("loadError", useFallback);
      player?.removeEventListener("renderError", useFallback);
    };
  }, [onReady, player, seed, still]);

  return (
    <div
      aria-hidden="true"
      className="canary-flower-anchor"
      style={{
        "--canary-flower-position": position,
        "--canary-flower-size": `${size}px`,
      }}
    >
      {still ? (
        <Image src="/canary/flower-still.png" alt="" width={size} height={size} unoptimized />
      ) : (
        <DotLottieReact
          src="/canary/flower.lottie"
          autoplay
          loop={false}
          dotLottieRefCallback={setPlayer}
        />
      )}
    </div>
  );
}
