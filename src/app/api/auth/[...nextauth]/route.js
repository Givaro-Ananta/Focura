import NextAuth from "next-auth";
import { randomUUID } from "node:crypto";
import { createAuthOptions, focura } from "../../../../server/auth.js";
import { finalizeAuthResponse, readDeviceIdFromRequest } from "../../../../server/login-response.js";
import { createRateLimiter } from "../../../../server/rate-limit.js";

const nextAuth = typeof NextAuth === "function" ? NextAuth : NextAuth.default;
const passwordLoginLimiter = createRateLimiter({ max: 20, windowMs: 10 * 60_000 });
const passwordErrorStatuses = { SessionActive: 409, RegistrationPending: 409, AccessDisabled: 403, AccountLocked: 429,
  ServiceUnavailable: 503, SheetsQuotaExceeded: 503 };

function passwordError(request, code, status, headers, retryAfterMinutes) {
  const url = new URL("/", process.env.NEXTAUTH_URL || request.url);
  url.searchParams.set("error", code);
  const responseHeaders = new Headers(headers);
  responseHeaders.set("Cache-Control", "no-store");
  responseHeaders.delete("Location");
  return Response.json({ url: url.href, error: code, code, retryAfterMinutes }, { status, headers: responseHeaders });
}

async function auth(request, context) {
  if (!process.env.NEXTAUTH_SECRET) {
    return Response.json({ error: "Konfigurasi autentikasi belum tersedia." }, { status: 503 });
  }
  const { nextauth: segments = [] } = await context.params;
  const isCallback = segments[0] === "callback";
  const isPasswordCallback = request.method === "POST" && segments.join("/") === "callback/password";
  if (isPasswordCallback && passwordLoginLimiter.isLimited(request)) {
    return passwordError(request, "RateLimited", 429);
  }
  const login = isCallback ? { id: randomUUID(), deviceId: readDeviceIdFromRequest(request) } : {};
  let response;
  try {
    response = await nextAuth(request, context, createAuthOptions(login));
  } catch (error) {
    if (login.createdSessionId) {
      await focura.endSession(login.createdSessionId).catch(() => {});
    }
    console.error("Proses autentikasi gagal.", error?.code || error?.name);
    if (isPasswordCallback) {
      return passwordError(request, "ServiceUnavailable", 503);
    }
    const url = new URL("/masuk-admin", process.env.NEXTAUTH_URL || request.url);
    url.searchParams.set("error", "ServiceUnavailable");
    return Response.redirect(url);
  }
  if (login.signOutError) {
    return Response.json({ error: "Sesi belum dapat diakhiri. Coba keluar lagi." },
      { status: 503, headers: { "Cache-Control": "no-store" } });
  }
  if (isCallback) {
    response = await finalizeAuthResponse(response, login, (id) => focura.endSession(id));
  }
  if (!isPasswordCallback) return response;
  const location = response.headers.get("Location") || (await response.clone().json().catch(() => null))?.url;
  const code = location && new URL(location, request.url).searchParams.get("error");
  if (code === "InvalidCredentials" || code === "CredentialsSignin" || Object.hasOwn(passwordErrorStatuses, code)) {
    const normalized = code === "CredentialsSignin" ? "InvalidCredentials" : code;
    return passwordError(request, normalized, passwordErrorStatuses[normalized] ?? 401, response.headers, login.retryAfterMinutes);
  }
  return response;
}

export { auth as GET, auth as POST };
