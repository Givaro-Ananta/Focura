import { getCsrfToken, signIn, signOut } from "next-auth/react";

const DEVICE_STORAGE_KEY = "focura_device";
const DEVICE_COOKIE_AGE = 365 * 24 * 60 * 60;
const DEVICE_ID_PATTERN = /^[a-f0-9]{32}$/i;

function readDeviceCookie() {
  if (typeof document === "undefined") return "";
  const match = document.cookie.match(/(?:^|;\s*)focura_device=([^;]+)/);
  if (!match) return "";
  try {
    return decodeURIComponent(match[1]).trim();
  } catch {
    return match[1].trim();
  }
}

function writeDeviceCookie(id) {
  if (typeof document === "undefined") return;
  const secure = typeof window !== "undefined" && window.location?.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${DEVICE_STORAGE_KEY}=${encodeURIComponent(id)}; Path=/; Max-Age=${DEVICE_COOKIE_AGE}; SameSite=Lax${secure}`;
}

export function getOrCreateDeviceId() {
  if (typeof window === "undefined") return "";
  let id = "";
  try {
    const stored = window.localStorage?.getItem(DEVICE_STORAGE_KEY)?.trim() || "";
    if (DEVICE_ID_PATTERN.test(stored)) id = stored.toLowerCase();
  } catch {
    // Abaikan jika localStorage tidak tersedia.
  }
  if (!id) {
    const fromCookie = readDeviceCookie();
    if (DEVICE_ID_PATTERN.test(fromCookie)) id = fromCookie.toLowerCase();
  }
  if (!id) {
    const bytes = new Uint8Array(16);
    if (globalThis.crypto?.getRandomValues) {
      globalThis.crypto.getRandomValues(bytes);
    } else {
      for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    }
    id = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  }
  try {
    window.localStorage?.setItem(DEVICE_STORAGE_KEY, id);
  } catch {
    // Abaikan jika localStorage tidak tersedia.
  }
  writeDeviceCookie(id);
  return id;
}

async function readJson(response) {
  const body = await response.text();
  if (!body) return {};
  try {
    return JSON.parse(body);
  } catch {
    return {};
  }
}

export async function getActiveSession() {
  const response = await fetch("/api/auth/session", { cache: "no-store", credentials: "same-origin" });
  const data = await readJson(response);
  if (!response.ok) throw new Error(data.error || "Sesi tidak dapat diperiksa.");
  return data.user || null;
}

export async function loginUser(provider, callbackUrl, options = {}) {
  const deviceId = options.deviceId !== undefined ? options.deviceId : getOrCreateDeviceId();
  if (provider !== "password") return signIn(provider, { callbackUrl, ...options });
  const csrfToken = await getCsrfToken();
  const payload = { ...options, callbackUrl, csrfToken: csrfToken || "", json: "true" };
  if (deviceId) payload.deviceId = deviceId;
  else delete payload.deviceId;
  const response = await fetch("/api/auth/callback/password", {
    method: "POST",
    credentials: "same-origin",
    body: new URLSearchParams(payload),
  });
  const result = await readJson(response);
  let target = null;
  if (result.url) {
    try {
      target = new URL(result.url, window.location.href);
    } catch {
      target = null;
    }
  }
  const csrfError = target?.searchParams.get("csrf") === "true" ? "Callback" : null;
  const error = result.code || result.error || target?.searchParams.get("error") || csrfError || (!response.ok ? "ServiceUnavailable" : null);
  return {
    ok: response.ok && !error,
    status: response.status,
    error,
    retryAfterMinutes: result.retryAfterMinutes,
    url: response.ok && !error ? target?.href || null : null,
  };
}

function signOutPath() {
  const demo = document.getElementById("focura")?.dataset.demo === "true";
  const admin = document.body.dataset.focuraRole === "admin";
  return !demo && admin ? "/masuk-admin" : "/";
}

export async function logoutUser() {
  const endpoint = "/api/me/logout";
  const onPageHide = () => navigator.sendBeacon?.(endpoint);
  window.addEventListener("pagehide", onPageHide, { once: true });
  try {
    const result = await signOut({ callbackUrl: signOutPath(), redirect: false });
    if (result?.error || !result?.url) throw new Error(result?.error || "Gagal keluar. Coba lagi.");
    window.location.assign(result.url);
  } finally {
    window.removeEventListener("pagehide", onPageHide);
  }
}

export async function api(path, method = "GET", body) {
  const response = await fetch("/api/" + path, {
    method, cache: "no-store", ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
  });
  const data = await readJson(response);
  if (response.status === 401) {
    window.location.replace(`${signOutPath()}?error=SessionExpired`);
    throw Object.assign(new Error("Sesi telah berakhir. Mengarahkan ke halaman masuk…"), { status: 401, redirecting: true });
  }
  if (!response.ok) throw Object.assign(new Error(data.error || "Permintaan tidak dapat diproses."), { status: response.status });
  return data;
}
