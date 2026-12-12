"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { initializeApp } from "../modules/app.js";
import { registerTourNavigator, stopActiveTour } from "../modules/tour/engine.js";
import { setupDropdowns } from "../utils/dropdowns.js";

export default function Initialize({ workspace = "", section = "" }) {
  const router = useRouter();

  useEffect(() => {
    registerTourNavigator((route, { replace = false } = {}) => {
      if (replace) router.replace(route);
      else router.push(route);
    });
    return () => {
      registerTourNavigator(null);
    };
  }, [router]);

  useEffect(() => {
    const root = document.getElementById("focura");
    const stopDropdowns = setupDropdowns(root);
    function initialize() {
      const button = root.querySelector("#btn-google-login");
      if (!button || button.dataset.initialized === `${workspace}:${section}`) return;
      button.dataset.initialized = `${workspace}:${section}`;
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
        if (!loadingEl.isConnected || loadingEl.hidden) return;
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
        if (!loadingEl.isConnected || loadingEl.hidden) {
          if (loadingTimer) {
            clearTimeout(loadingTimer);
            loadingTimer = null;
          }
          loadingObserver.disconnect();
        }
      });
      loadingObserver.observe(loadingEl, { attributes: true, attributeFilter: ["hidden"] });
    }

    return () => {
      if (loadingTimer) clearTimeout(loadingTimer);
      loadingObserver?.disconnect();
      reloadButton?.removeEventListener("click", handleReload);
      stopActiveTour({ clearStorage: false });
      root?.dispatchEvent(new CustomEvent("focura:cleanup"));
      observer.disconnect();
      stopDropdowns();
    };
  }, [workspace, section]);
  return null;
}
