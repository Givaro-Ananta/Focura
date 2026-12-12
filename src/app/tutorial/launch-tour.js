"use client";

import { useEffect } from "react";
import { seedTourState } from "../../modules/tour/engine.js";

export default function LaunchTour({ user, targetRoute, fromSidebar = false, returnTo = null }) {
  useEffect(() => {
    seedTourState({
      user,
      source: fromSidebar ? "sidebar" : "onboarding",
      returnTo,
      stepIndex: 0,
    });
    window.location.replace(targetRoute);
  }, [fromSidebar, returnTo, targetRoute, user]);

  return (
    <div className="workspace-loading" role="status" aria-live="polite">
      <div className="workspace-loading-group">
        <img src="/assets/svg/logo-focura.svg" alt="" width="56" height="56" />
        <p>Menyiapkan tur panduan Focura...</p>
      </div>
      <span className="loading-spinner" aria-hidden="true"></span>
    </div>
  );
}
