"use client";

import { useSyncExternalStore } from "react";
import CanarySprite from "@/components/Canary/CanarySprite";

const reducedMotionQuery = "(prefers-reduced-motion: reduce)";

function subscribeToReducedMotion(onChange) {
  const mediaQuery = window.matchMedia(reducedMotionQuery);
  mediaQuery.addEventListener("change", onChange);
  return () => mediaQuery.removeEventListener("change", onChange);
}

export default function NavbarCanary() {
  const reducedMotion = useSyncExternalStore(
    subscribeToReducedMotion,
    () => window.matchMedia(reducedMotionQuery).matches,
    () => true,
  );

  return (
    <span className="inline-flex select-none rounded-full bg-gradient-to-r from-[#a45ee0] via-[#bb5da9] to-[#6c8deb] p-px">
      <span className="flex items-center gap-1.5 whitespace-nowrap rounded-full bg-light py-[5px] pl-1.5 pr-2.5 text-xs font-semibold text-dark dark:bg-dark dark:text-light">
        <CanarySprite
          alt=""
          className="-scale-x-100 lg:!h-[22px] lg:!w-[22px]"
          loading="lazy"
          preloadAllActions={false}
          reducedMotion={reducedMotion}
          size={24}
        />
        Pregunta a Bug
      </span>
    </span>
  );
}
