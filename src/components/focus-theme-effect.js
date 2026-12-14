"use client";

import { useLayoutEffect } from "react";
import { setFocusTheme } from "../utils/focus-theme.js";

export default function FocusThemeEffect({ running }) {
  useLayoutEffect(() => {
    setFocusTheme(running, true);
    return () => setFocusTheme(false);
  }, [running]);

  return null;
}
