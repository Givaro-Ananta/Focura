"use client";

import { useLayoutEffect } from "react";
import { setFocusTheme } from "../utils/focus-theme.js";

export default function FocusThemeSeed({ timer }) {
  const running = Boolean(timer?.deadline && timer.deadline > timer.serverNow);
  useLayoutEffect(() => {
    setFocusTheme(running, true);
    return () => setFocusTheme(false);
  }, [running]);

  // Apply the server snapshot ahead of the route markup, before hydration.
  return <script dangerouslySetInnerHTML={{ __html: `(${setFocusTheme.toString()})(${running},true)` }} />;
}
