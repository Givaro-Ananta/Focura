const DEVICE_COOKIE = "focura_device";
const issuedCookie = /^(?:__Secure-)?next-auth\.session-token(?:\.\d+)?=[^;]+/;

export function readDeviceIdFromRequest(request) {
  const fromCookies = request?.cookies?.get?.(DEVICE_COOKIE)?.value;
  if (typeof fromCookies === "string" && fromCookies.trim()) {
    return fromCookies.trim();
  }
  const cookieHeader = typeof request?.headers?.get === "function"
    ? request.headers.get("cookie")
    : request?.headers?.cookie;
  if (typeof cookieHeader !== "string" || !cookieHeader) return undefined;
  const match = cookieHeader.match(/(?:^|;\s*)focura_device=([^;]+)/);
  if (!match) return undefined;
  try {
    return decodeURIComponent(match[1]).trim() || undefined;
  } catch {
    return match[1].trim() || undefined;
  }
}

export function hasIssuedSessionCookie(response) {
  const cookies = response?.headers?.getSetCookie?.() ?? [];
  return cookies.some((cookie) => issuedCookie.test(cookie) && !/;\s*Max-Age=0\b/i.test(cookie));
}

export async function finalizeAuthResponse(response, login, endSession) {
  const sessionId = login?.createdSessionId;
  if (!sessionId) return response;
  let hasError = !response || response.status >= 400 || !hasIssuedSessionCookie(response);
  if (!hasError) {
    const location = response.headers.get("Location") || (await response.clone().json().catch(() => null))?.url;
    if (location) {
      try {
        hasError = Boolean(new URL(location, "https://focura.local").searchParams.get("error"));
      } catch {
        hasError = false;
      }
    }
  }
  if (hasError && typeof endSession === "function") {
    try {
      await endSession(sessionId);
    } catch (error) {
      console.error("Pencabutan sesi yatim setelah kegagalan respons login gagal.", error?.code || error?.name);
    }
  }
  return response;
}
