export function setFocusTheme(running, mobileOnly = false, animate = false) {
  const root = document.documentElement;
  const active = running && (!mobileOnly || window.matchMedia("(max-width: 767px)").matches);
  if ((root.dataset.focusActive === "true") === active) return;

  function apply() {
    if (active) root.dataset.focusActive = "true";
    else delete root.dataset.focusActive;
    const themeColor = document.querySelector('meta[name="theme-color"]');
    if (themeColor) themeColor.content = window.getComputedStyle(root).getPropertyValue("--bg-card").trim();
  }

  if (animate && !document.hidden && document.startViewTransition &&
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    document.startViewTransition(apply);
  } else {
    apply();
  }
}
