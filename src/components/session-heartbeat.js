"use client";

import { useEffect } from "react";
import { SESSION_TOUCH_MS } from "../constants/session.js";
import { getActiveSession } from "../services/auth.js";

export default function SessionHeartbeat() {
  useEffect(() => {
    const interval = setInterval(() => {
      if (document.visibilityState === "visible") void getActiveSession().catch(() => {});
    }, SESSION_TOUCH_MS);
    return () => clearInterval(interval);
  }, []);
  return null;
}
