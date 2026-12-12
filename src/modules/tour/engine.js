import { hasValidConsent } from "../../constants/consent.js";
import { getHomePath, getNextOnboardingStep, safeReturnPath } from "../../constants/onboarding.js";
import { getTourStepsForUser } from "../../constants/tour-steps.js";
import { api } from "../../services/auth.js";
import { escapeHtml } from "../../utils/ui.js";

export const TOUR_STORAGE_KEY = "focura:tour";
const SAFE_EVENTS = ["click", "mousedown", "pointerdown", "submit", "change", "input"];
const FOCUSABLE_SELECTOR = 'button:not(:disabled), input:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])';

let routeNavigator = null;
let studentSectionSwitcher = null;
let activeController = null;

export function registerTourNavigator(fn) {
  routeNavigator = typeof fn === "function" ? fn : null;
}

export function registerStudentSectionSwitcher(fn) {
  studentSectionSwitcher = typeof fn === "function" ? fn : null;
}

export function readTourState() {
  try {
    const raw = window.sessionStorage.getItem(TOUR_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || parsed.active !== true) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function writeTourState(state) {
  try {
    window.sessionStorage.setItem(TOUR_STORAGE_KEY, JSON.stringify(state));
  } catch { }
}

export function clearTourState() {
  try {
    window.sessionStorage.removeItem(TOUR_STORAGE_KEY);
  } catch { }
}

export function seedTourState({ user, source = "onboarding", returnTo = null, stepIndex = 0 }) {
  const steps = getTourStepsForUser(user);
  if (!steps.length) return null;
  const clamped = Math.max(0, Math.min(steps.length - 1, Number(stepIndex) || 0));
  const state = {
    active: true,
    role: user.role,
    stepIndex: clamped,
    source: source === "sidebar" ? "sidebar" : "onboarding",
    returnTo: returnTo ? safeReturnPath(returnTo, getHomePath(user)) : null,
    hideTutorial: Boolean(user.tutorial_hidden),
  };
  writeTourState(state);
  return state;
}

function parseRoute(route) {
  const url = new URL(route, window.location.origin);
  return { pathname: url.pathname, search: url.search, hash: url.hash };
}

function currentPathWithHash() {
  return window.location.pathname + window.location.search + window.location.hash;
}

function prefersReducedMotion() {
  return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
}

function isElementVisible(el) {
  if (!el || !el.isConnected) return false;
  const style = window.getComputedStyle(el);
  if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

function isContentBusy(target) {
  const container = target?.closest?.("[aria-busy]");
  if (container?.getAttribute("aria-busy") === "true") return true;
  const monitorContent = document.getElementById("monitor-content");
  if (monitorContent?.getAttribute("aria-busy") === "true") return true;
  return false;
}

function waitForTarget(selector, timeoutMs = 2200, signal) {
  return new Promise((resolve) => {
    if (!selector || signal?.aborted) {
      resolve(null);
      return;
    }
    const findReady = () => {
      const candidates = [...document.querySelectorAll(selector)];
      return candidates.find((el) => isElementVisible(el) && !isContentBusy(el)) || null;
    };
    const immediate = findReady();
    if (immediate) {
      resolve(immediate);
      return;
    }

    let settled = false;
    let timer = null;
    let poll = null;
    const observer = new MutationObserver(() => check());

    const done = (el) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      clearInterval(poll);
      observer.disconnect();
      signal?.removeEventListener("abort", onAbort);
      resolve(el);
    };

    const check = () => {
      const el = findReady();
      if (el) done(el);
    };

    const onAbort = () => done(null);
    signal?.addEventListener("abort", onAbort, { once: true });
    observer.observe(document.body, { childList: true, subtree: true, attributes: true });
    poll = setInterval(check, 80);
    timer = setTimeout(() => {
      // Pada akhir timeout, terima elemen walau aria-busy masih menempel jika elemennya sudah terlihat.
      const fallback = [...document.querySelectorAll(selector)].find((el) => isElementVisible(el)) || null;
      done(fallback);
    }, timeoutMs);
  });
}

function getFocusableElements(container) {
  if (!container) return [];
  return [...container.querySelectorAll(FOCUSABLE_SELECTOR)].filter(
    (el) => !el.hidden && el.offsetParent !== null,
  );
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

export function stopActiveTour({ clearStorage = false } = {}) {
  if (activeController) {
    activeController.destroy();
    activeController = null;
  }
  if (clearStorage) clearTourState();
}

export function startInteractiveTour({ user, source = "onboarding", returnTo = null, stepIndex = 0, resume = false }) {
  const steps = getTourStepsForUser(user);
  if (!steps.length) {
    clearTourState();
    return null;
  }

  stopActiveTour({ clearStorage: false });

  let state;
  if (resume) {
    const saved = readTourState();
    if (saved && saved.role === user.role) {
      state = {
        ...saved,
        stepIndex: Math.max(0, Math.min(steps.length - 1, Number(saved.stepIndex) || 0)),
        hideTutorial: Boolean(saved.hideTutorial),
      };
    }
  }
  if (!state) {
    state = seedTourState({ user, source, returnTo, stepIndex });
  } else {
    writeTourState(state);
  }

  const abortController = new AbortController();
  const { signal } = abortController;

  let currentStepCleanup = null;
  let currentTarget = null;
  let saving = false;
  let confirmOpen = false;
  let stepToken = 0;
  let rafId = 0;

  document.documentElement.dataset.focuraTour = "active";

  const layer = document.createElement("div");
  layer.className = "tour-layer";
  layer.innerHTML = `
    <div class="tour-backdrop" aria-hidden="true"></div>
    <div class="tour-spotlight" hidden aria-hidden="true"></div>
    <div class="tour-shield" aria-hidden="true"></div>
    <div class="tour-popover" role="dialog" aria-modal="true" aria-labelledby="tour-popover-title" aria-describedby="tour-popover-desc" tabindex="-1">
      <div class="tour-arrow" aria-hidden="true"></div>
      <div class="tour-popover-head">
        <span class="tour-step-badge" id="tour-step-badge"></span>
        <button type="button" class="btn tour-skip-btn" data-tour-action="open-skip">Lewati tutorial</button>
      </div>
      <div class="tour-popover-body">
        <h2 id="tour-popover-title" class="tour-popover-title"></h2>
        <p id="tour-popover-desc" class="tour-popover-desc"></p>
        <label class="tour-hide-option" id="tour-hide-wrap" hidden>
          <input type="checkbox" id="tour-hide-checkbox" />
          <span>Jangan tampilkan tutorial ini lagi</span>
        </label>
        <p class="workspace-feedback tour-feedback" id="tour-feedback" role="alert" hidden></p>
        <div class="tour-popover-actions">
          <button type="button" class="btn btn-outline tour-prev-btn" data-tour-action="prev">Kembali</button>
          <button type="button" class="btn btn-primary tour-next-btn" data-tour-action="next">
            <span class="btn-spinner" aria-hidden="true"></span>
            <span id="tour-next-label">Lanjut</span>
          </button>
        </div>
      </div>
    </div>
    <div class="tour-confirm-backdrop" id="tour-confirm-backdrop" hidden>
      <div class="tour-confirm-dialog" role="alertdialog" aria-modal="true" aria-labelledby="tour-confirm-title" aria-describedby="tour-confirm-desc" tabindex="-1">
        <h2 id="tour-confirm-title">Lewati tutorial?</h2>
        <p id="tour-confirm-desc">Kamu tetap bisa membuka tur panduan ini kapan saja melalui tombol Lihat Tutorial di sidebar.</p>
        <label class="tour-hide-option" for="tour-confirm-hide-checkbox">
          <input type="checkbox" id="tour-confirm-hide-checkbox" />
          <span>Jangan tampilkan tutorial ini lagi</span>
        </label>
        <p class="workspace-feedback tour-feedback" id="tour-confirm-feedback" role="alert" hidden></p>
        <div class="tour-popover-actions">
          <button type="button" class="btn btn-outline" data-tour-action="cancel-skip">Lanjutkan tur</button>
          <button type="button" class="btn btn-primary" data-tour-action="confirm-skip">
            <span class="btn-spinner" aria-hidden="true"></span>
            <span id="tour-confirm-label">Ya, lewati</span>
          </button>
        </div>
      </div>
    </div>
    <div class="visually-hidden" id="tour-live-region" aria-live="polite" aria-atomic="true"></div>
  `;
  document.body.append(layer);

  const backdropEl = layer.querySelector(".tour-backdrop");
  const spotlightEl = layer.querySelector(".tour-spotlight");
  const popoverEl = layer.querySelector(".tour-popover");
  const arrowEl = layer.querySelector(".tour-arrow");
  const badgeEl = layer.querySelector("#tour-step-badge");
  const titleEl = layer.querySelector("#tour-popover-title");
  const descEl = layer.querySelector("#tour-popover-desc");
  const hideWrapEl = layer.querySelector("#tour-hide-wrap");
  const hideCheckboxEl = layer.querySelector("#tour-hide-checkbox");
  const feedbackEl = layer.querySelector("#tour-feedback");
  const prevBtn = layer.querySelector(".tour-prev-btn");
  const nextBtn = layer.querySelector(".tour-next-btn");
  const nextLabelEl = layer.querySelector("#tour-next-label");
  const skipBtn = layer.querySelector(".tour-skip-btn");
  const confirmBackdropEl = layer.querySelector("#tour-confirm-backdrop");
  const confirmDialogEl = layer.querySelector(".tour-confirm-dialog");
  const confirmHideCheckboxEl = layer.querySelector("#tour-confirm-hide-checkbox");
  const confirmFeedbackEl = layer.querySelector("#tour-confirm-feedback");
  const confirmCancelBtn = layer.querySelector('[data-tour-action="cancel-skip"]');
  const confirmOkBtn = layer.querySelector('[data-tour-action="confirm-skip"]');
  const confirmLabelEl = layer.querySelector("#tour-confirm-label");
  const liveRegionEl = layer.querySelector("#tour-live-region");

  // Mode aman: blokir interaksi langsung pada elemen halaman di luar layer tur.
  function safeModeInterceptor(event) {
    if (event.target instanceof Node && layer.contains(event.target)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }
  for (const eventName of SAFE_EVENTS) {
    document.addEventListener(eventName, safeModeInterceptor, { capture: true, signal });
  }

  function runCleanup() {
    if (typeof currentStepCleanup === "function") {
      try { currentStepCleanup(); } catch { }
    }
    currentStepCleanup = null;
  }

  function setError(message) {
    const targetEl = confirmOpen ? confirmFeedbackEl : feedbackEl;
    if (!message) {
      feedbackEl.hidden = true;
      feedbackEl.textContent = "";
      confirmFeedbackEl.hidden = true;
      confirmFeedbackEl.textContent = "";
      return;
    }
    targetEl.textContent = message;
    targetEl.dataset.tone = "error";
    targetEl.hidden = false;
  }

  function setBusy(busy) {
    saving = busy;
    for (const control of [prevBtn, nextBtn, skipBtn, hideCheckboxEl, confirmCancelBtn, confirmOkBtn, confirmHideCheckboxEl]) {
      control.disabled = busy || (control === prevBtn && state.stepIndex === 0);
    }
    nextBtn.classList.toggle("is-loading", busy && !confirmOpen);
    confirmOkBtn.classList.toggle("is-loading", busy && confirmOpen);
    if (busy) {
      if (confirmOpen) confirmLabelEl.textContent = "Menyimpan...";
      else nextLabelEl.textContent = "Menyimpan...";
    } else {
      confirmLabelEl.textContent = "Ya, lewati";
      nextLabelEl.textContent = state.stepIndex === steps.length - 1 ? "Selesai" : "Lanjut";
    }
  }

  function openSkipConfirm() {
    if (saving || confirmOpen) return;
    confirmOpen = true;
    setError("");
    confirmHideCheckboxEl.checked = state.hideTutorial;
    confirmBackdropEl.hidden = false;
    confirmOkBtn.focus();
  }

  function closeSkipConfirm() {
    if (saving || !confirmOpen) return;
    confirmOpen = false;
    setError("");
    confirmBackdropEl.hidden = true;
    nextBtn.focus();
  }

  async function finishTour() {
    if (saving) return;
    setBusy(true);
    setError("");
    try {
      const updatedUser = await api("me/tutorial", "POST", { hidden: state.hideTutorial });
      Object.assign(user, updatedUser);
      const mergedUser = user;
      const { source: tourSource, returnTo: tourReturnTo } = state;
      destroy();
      clearTourState();

      if (tourSource === "sidebar") {
        const dest = safeReturnPath(tourReturnTo, getHomePath(mergedUser));
        navigateToRoute(dest, { replace: true });
        return;
      }

      const nextStep = getNextOnboardingStep(mergedUser);
      const home = getHomePath(mergedUser);
      if (nextStep === home && window.location.pathname === home) {
        if (mergedUser.role === "student" && studentSectionSwitcher) {
          studentSectionSwitcher("beranda", { syncHash: true, push: false });
        }
        return;
      }
      navigateToRoute(nextStep, { replace: true });
    } catch (error) {
      if (error?.redirecting) return;
      setBusy(false);
      setError(error?.message || "Gagal menyimpan status tutorial. Silakan coba lagi.");
    }
  }

  function navigateToRoute(route, { replace = false } = {}) {
    const parsed = parseRoute(route);
    if (parsed.pathname === window.location.pathname) {
      if (user.role === "student" && studentSectionSwitcher) {
        const sectionId = parsed.hash.replace(/^#/, "") || "beranda";
        studentSectionSwitcher(sectionId, { syncHash: true, push: false });
        return false;
      }
      if (parsed.hash !== window.location.hash) {
        window.history.replaceState(null, "", route);
      }
      return false;
    }
    if (routeNavigator) {
      routeNavigator(route, { replace });
      return true;
    }
    if (replace) window.location.replace(route);
    else window.location.assign(route);
    return true;
  }

  function positionSpotlightAndPopover() {
    const step = steps[state.stepIndex];
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const pad = 8;
    const margin = 12;
    const isMobile = vw < 768;

    popoverEl.classList.remove("is-centered", "is-sheet", "is-sheet-top");
    popoverEl.removeAttribute("data-placement");
    popoverEl.style.left = "";
    popoverEl.style.top = "";
    popoverEl.style.right = "";
    popoverEl.style.bottom = "";
    arrowEl.style.left = "";
    arrowEl.style.top = "";

    const target = currentTarget && isElementVisible(currentTarget) ? currentTarget : null;
    if (!target) {
      spotlightEl.hidden = true;
      backdropEl.classList.add("is-dimmed");
      popoverEl.classList.add("is-centered");
      arrowEl.hidden = true;
      return;
    }

    const rect = target.getBoundingClientRect();
    const spotLeft = Math.max(4, rect.left - pad);
    const spotTop = Math.max(4, rect.top - pad);
    const spotWidth = Math.min(vw - spotLeft - 4, rect.width + pad * 2);
    const spotHeight = Math.min(vh - spotTop - 4, rect.height + pad * 2);

    backdropEl.classList.remove("is-dimmed");
    spotlightEl.hidden = false;
    spotlightEl.style.left = `${spotLeft}px`;
    spotlightEl.style.top = `${spotTop}px`;
    spotlightEl.style.width = `${Math.max(0, spotWidth)}px`;
    spotlightEl.style.height = `${Math.max(0, spotHeight)}px`;

    if (isMobile) {
      popoverEl.classList.add("is-sheet");
      if (rect.top > vh * 0.55) {
        popoverEl.classList.add("is-sheet-top");
      }
      arrowEl.hidden = true;
      return;
    }

    const popRect = popoverEl.getBoundingClientRect();
    const gap = 14;
    const preferred = step.placement && step.placement !== "auto" ? step.placement : "bottom";
    const order = [preferred, "bottom", "top", "right", "left"].filter((v, i, arr) => arr.indexOf(v) === i);

    const fits = {
      bottom: rect.bottom + gap + popRect.height + margin <= vh,
      top: rect.top - gap - popRect.height - margin >= 0,
      right: rect.right + gap + popRect.width + margin <= vw,
      left: rect.left - gap - popRect.width - margin >= 0,
    };

    const chosen = order.find((side) => fits[side]);
    if (!chosen) {
      popoverEl.classList.add("is-sheet");
      arrowEl.hidden = true;
      return;
    }

    let left = margin;
    let top = margin;
    const targetCenterX = rect.left + rect.width / 2;
    const targetCenterY = rect.top + rect.height / 2;

    if (chosen === "bottom") {
      top = rect.bottom + gap;
      left = clamp(targetCenterX - popRect.width / 2, margin, vw - popRect.width - margin);
    } else if (chosen === "top") {
      top = rect.top - gap - popRect.height;
      left = clamp(targetCenterX - popRect.width / 2, margin, vw - popRect.width - margin);
    } else if (chosen === "right") {
      left = rect.right + gap;
      top = clamp(targetCenterY - popRect.height / 2, margin, vh - popRect.height - margin);
    } else if (chosen === "left") {
      left = rect.left - gap - popRect.width;
      top = clamp(targetCenterY - popRect.height / 2, margin, vh - popRect.height - margin);
    }

    popoverEl.dataset.placement = chosen;
    popoverEl.style.left = `${Math.round(left)}px`;
    popoverEl.style.top = `${Math.round(top)}px`;
    arrowEl.hidden = false;

    if (chosen === "bottom" || chosen === "top") {
      const arrowLeft = clamp(targetCenterX - left, 22, popRect.width - 22);
      arrowEl.style.left = `${Math.round(arrowLeft)}px`;
    } else {
      const arrowTop = clamp(targetCenterY - top, 22, popRect.height - 22);
      arrowEl.style.top = `${Math.round(arrowTop)}px`;
    }
  }

  function scheduleReposition() {
    if (rafId) cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(() => {
      rafId = 0;
      if (!signal.aborted) positionSpotlightAndPopover();
    });
  }

  window.addEventListener("resize", scheduleReposition, { passive: true, signal });
  window.addEventListener("scroll", scheduleReposition, { passive: true, capture: true, signal });

  async function renderStep(index) {
    const token = ++stepToken;
    runCleanup();
    setError("");
    state.stepIndex = Math.max(0, Math.min(steps.length - 1, index));
    writeTourState(state);

    const step = steps[state.stepIndex];
    const parsed = parseRoute(step.route);

    // Jika rute halaman berbeda (mis. /bk -> /bk/siswa), navigasi client-side tanpa full reload.
    if (parsed.pathname !== window.location.pathname) {
      popoverEl.hidden = true;
      spotlightEl.hidden = true;
      backdropEl.classList.add("is-dimmed");
      navigateToRoute(step.route, { replace: false });
      return;
    }

    // Jika pada ruang siswa (#section), pindah panel secara client-side.
    if (user.role === "student" && studentSectionSwitcher) {
      const sectionId = parsed.hash.replace(/^#/, "") || "beranda";
      studentSectionSwitcher(sectionId, { syncHash: true, push: false });
    }

    if (typeof step.onEnter === "function") {
      try {
        currentStepCleanup = await step.onEnter();
      } catch { }
    }
    if (token !== stepToken || signal.aborted) return;

    const isFirst = state.stepIndex === 0;
    const isLast = state.stepIndex === steps.length - 1;
    badgeEl.textContent = `${state.stepIndex + 1} dari ${steps.length}`;
    titleEl.textContent = step.title;
    descEl.textContent = step.description;
    prevBtn.disabled = isFirst || saving;
    nextLabelEl.textContent = isLast ? "Selesai" : "Lanjut";

    const showHideCheckbox = isFirst || isLast;
    hideWrapEl.hidden = !showHideCheckbox;
    hideCheckboxEl.checked = state.hideTutorial;

    delete popoverEl.dataset.ready;
    popoverEl.style.visibility = "hidden";
    popoverEl.hidden = false;
    currentTarget = await waitForTarget(step.target, 2200, signal);
    if (token !== stepToken || signal.aborted) return;

    if (currentTarget) {
      const mobile = window.innerWidth <= 640;
      currentTarget.scrollIntoView({
        behavior: mobile || prefersReducedMotion() ? "auto" : "smooth",
        block: mobile ? "start" : "center",
        inline: "nearest",
      });
      // Beri ruang bagi scroll sebelum mengukur bounding rect.
      await new Promise((r) => setTimeout(r, mobile || prefersReducedMotion() ? 40 : 220));
      if (token !== stepToken || signal.aborted) return;
      if (mobile) {
        const rect = currentTarget.getBoundingClientRect();
        if (rect.top < 16) {
          window.scrollBy({ top: rect.top - 16, behavior: "auto" });
          await new Promise((r) => requestAnimationFrame(r));
          if (token !== stepToken || signal.aborted) return;
        }
      }
    }

    positionSpotlightAndPopover();
    popoverEl.style.visibility = "";
    popoverEl.dataset.ready = String(state.stepIndex);
    liveRegionEl.textContent = `Langkah ${state.stepIndex + 1} dari ${steps.length}: ${step.title}. ${step.description}`;
    nextBtn.focus();
  }

  hideCheckboxEl.addEventListener("change", () => {
    state.hideTutorial = hideCheckboxEl.checked;
    confirmHideCheckboxEl.checked = state.hideTutorial;
    writeTourState(state);
  }, { signal });

  confirmHideCheckboxEl.addEventListener("change", () => {
    state.hideTutorial = confirmHideCheckboxEl.checked;
    hideCheckboxEl.checked = state.hideTutorial;
    writeTourState(state);
  }, { signal });

  layer.addEventListener("click", (event) => {
    const button = event.target.closest("[data-tour-action]");
    if (!button || saving) return;
    const action = button.dataset.tourAction;
    if (action === "prev" && state.stepIndex > 0) {
      void renderStep(state.stepIndex - 1);
    } else if (action === "next") {
      if (state.stepIndex === steps.length - 1) void finishTour();
      else void renderStep(state.stepIndex + 1);
    } else if (action === "open-skip") {
      openSkipConfirm();
    } else if (action === "cancel-skip") {
      closeSkipConfirm();
    } else if (action === "confirm-skip") {
      void finishTour();
    }
  }, { signal });

  // Navigasi keyboard & focus trap di dalam tooltip / dialog konfirmasi.
  document.addEventListener("keydown", (event) => {
    if (signal.aborted) return;

    const activeDialog = confirmOpen ? confirmDialogEl : popoverEl;
    if (event.key === "Tab") {
      const focusables = getFocusableElements(activeDialog);
      if (!focusables.length) {
        event.preventDefault();
        activeDialog.focus();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (!activeDialog.contains(document.activeElement)) {
        event.preventDefault();
        first.focus();
        return;
      }
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
      return;
    }

    if (saving) return;

    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      if (confirmOpen) closeSkipConfirm();
      else void finishTour();
      return;
    }

    if (confirmOpen) return;

    if (event.key === "ArrowRight") {
      event.preventDefault();
      if (state.stepIndex < steps.length - 1) void renderStep(state.stepIndex + 1);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      if (state.stepIndex > 0) void renderStep(state.stepIndex - 1);
    }
  }, { capture: true, signal });

  function destroy() {
    abortController.abort();
    if (rafId) cancelAnimationFrame(rafId);
    runCleanup();
    layer.remove();
    delete document.documentElement.dataset.focuraTour;
    if (activeController?.destroy === destroy) activeController = null;
  }

  activeController = { destroy, renderStep };
  void renderStep(state.stepIndex);
  return activeController;
}

export function resumeOrStartTourForUser(user) {
  const steps = getTourStepsForUser(user);
  if (!steps.length) {
    clearTourState();
    return false;
  }
  const saved = readTourState();
  if (saved && saved.role === user.role) {
    startInteractiveTour({ user, resume: true });
    return true;
  }
  if (!user.tutorial_completed_at && !user.tutorial_hidden && user.welcome_seen_at && hasValidConsent(user)) {
    startInteractiveTour({ user, source: "onboarding", stepIndex: 0 });
    return true;
  }
  return false;
}

export function replayTourFromSidebar(user) {
  if (activeController || document.documentElement.dataset.focuraTour === "active") return false;
  const steps = getTourStepsForUser(user);
  if (!steps.length) return false;
  startInteractiveTour({
    user,
    source: "sidebar",
    returnTo: currentPathWithHash(),
    stepIndex: 0,
  });
  return true;
}

// Ekspor helper untuk pengujian otomatis/unit.
export { escapeHtml };
