/**
 * Helper bersama untuk memantau status koneksi online/offline di browser.
 */

export function isBrowserOffline() {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}

export function subscribeOfflineStatus(callback, signal) {
  if (typeof window === "undefined") return () => {};
  const onOffline = () => callback(true);
  const onOnline = () => callback(false);
  callback(isBrowserOffline());
  const options = signal ? { signal } : undefined;
  window.addEventListener("offline", onOffline, options);
  window.addEventListener("online", onOnline, options);
  return () => {
    window.removeEventListener("offline", onOffline);
    window.removeEventListener("online", onOnline);
  };
}
