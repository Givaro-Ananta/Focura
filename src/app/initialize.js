"use client";

import { useEffect } from "react";
import { initializeApp } from "../modules/student/app.js";
import { setupDropdowns } from "../utils/dropdowns.js";

export default function Initialize() {
  useEffect(() => {
    const root = document.getElementById("focura");
    const stopDropdowns = setupDropdowns(root);
    function initialize() {
      const button = root.querySelector("#btn-google-login");
      if (!button || button.dataset.initialized) return;
      button.dataset.initialized = "true";
      void initializeApp();
    }
    initialize();
    // A refresh of the server-rendered shell can replace its HTML without remounting this component.
    const observer = new MutationObserver(initialize);
    observer.observe(root, { childList: true });

    const loadingEl = document.getElementById("workspace-loading");
    let loadingTimer = null;
    let loadingObserver = null;
    const handleReload = () => window.location.reload();
    let reloadButton = null;

    if (loadingEl) {
      loadingTimer = setTimeout(() => {
        loadingTimer = null;
        if (!document.getElementById("workspace-loading")) return;
        const loadingText = document.getElementById("workspace-loading-text");
        if (loadingText) {
          loadingText.textContent = "Masih memuat, mohon tunggu sebentar...";
        }
        reloadButton = document.getElementById("workspace-loading-reload");
        if (reloadButton) {
          reloadButton.hidden = false;
          reloadButton.addEventListener("click", handleReload);
        }
      }, 8000);

      loadingObserver = new MutationObserver(() => {
        if (!document.getElementById("workspace-loading")) {
          if (loadingTimer) {
            clearTimeout(loadingTimer);
            loadingTimer = null;
          }
          loadingObserver.disconnect();
        }
      });
      loadingObserver.observe(document.body, { childList: true, subtree: true });
    }

    return () => {
      if (loadingTimer) clearTimeout(loadingTimer);
      loadingObserver?.disconnect();
      reloadButton?.removeEventListener("click", handleReload);
      root?.dispatchEvent(new CustomEvent("focura:cleanup"));
      observer.disconnect();
      stopDropdowns();
    };
  }, []);
  return null;
}
