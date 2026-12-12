import NextAuth from "next-auth";
import { createAuthOptions } from "../../../../server/auth.js";
import { createRateLimiter } from "../../../../server/rate-limit.js";

const nextAuth = typeof NextAuth === "function" ? NextAuth : NextAuth.default;
const passwordLoginLimiter = createRateLimiter({ max: 20, windowMs: 10 * 60_000 });
const passwordErrorStatuses = { SessionActive: 409, RegistrationPending: 409, AccessDisabled: 403, AccountLocked: 429,
  ServiceUnavailable: 503, SheetsQuotaExceeded: 503 };

function passwordError(request, code, status, headers) {
  const url = new URL("/", process.env.NEXTAUTH_URL || request.url);
  url.searchParams.set("error", code);
  const responseHeaders = new Headers(headers);
  responseHeaders.set("Cache-Control", "no-store");
  responseHeaders.delete("Location");
  return Response.json({ url: url.href, error: code, code }, { status, headers: responseHeaders });
}

async function auth(request, context) {
  if (!process.env.NEXTAUTH_SECRET) {
    return Response.json({ error: "Konfigurasi autentikasi belum tersedia." }, { status: 503 });
  }
  const { nextauth: segments = [] } = await context.params;
  const isPasswordCallback = request.method === "POST" && segments.join("/") === "callback/password";
  if (isPasswordCallback && passwordLoginLimiter.isLimited(request)) {
    return passwordError(request, "RateLimited", 429);
  }
  const response = await nextAuth(request, context, createAuthOptions());
  if (!isPasswordCallback || response.status === 200) return response;
  const location = response.headers.get("Location") || (await response.clone().json().catch(() => null))?.url;
  const code = location && new URL(location, request.url).searchParams.get("error");
  if (code === "InvalidCredentials" || Object.hasOwn(passwordErrorStatuses, code)) {
    return passwordError(request, code, passwordErrorStatuses[code] ?? 401, response.headers);
  }
  return response;
}

export { auth as GET, auth as POST };
