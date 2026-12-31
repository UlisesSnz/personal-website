"use client";

import { useEffect, useState } from "react";

const systemThemeQuery = "(prefers-color-scheme: dark)";

function applyTheme(theme) {
  document.documentElement.classList.toggle("dark", theme === "dark");
}

export default function useThemeSwitcher() {
  const [mode, setMode] = useState("");

  useEffect(() => {
    const systemTheme = window.matchMedia(systemThemeQuery);

    function syncTheme() {
      const preference = window.localStorage.getItem("theme");
      const theme = preference === "light" || preference === "dark"
        ? preference
        : systemTheme.matches ? "dark" : "light";

      applyTheme(theme);
      setMode(theme);
    }

    function syncStoredTheme(event) {
      if (event.key === "theme" || event.key === null) syncTheme();
    }

    syncTheme();
    systemTheme.addEventListener("change", syncTheme);
    window.addEventListener("storage", syncStoredTheme);
    return () => {
      systemTheme.removeEventListener("change", syncTheme);
      window.removeEventListener("storage", syncStoredTheme);
    };
  }, []);

  function selectTheme(theme) {
    window.localStorage.setItem("theme", theme);
    applyTheme(theme);
    setMode(theme);
  }

  return [mode, selectTheme];
}
