import { createHash } from "node:crypto";

// KEBIJAKAN: sesi berakhir setelah 10 menit tanpa aktivitas tercatat.
export const SESSION_IDLE_MS = 10 * 60_000;
// KEBIJAKAN: sesi baru yang belum pernah terkonfirmasi tidak berlaku setelah 2 menit.
export const UNCONFIRMED_SESSION_TTL_MS = 2 * 60_000;
// Toleransi selisih jam kecil antar-instance serverless.
export const SESSION_CLOCK_SKEW_MS = 30_000;

export function sessionTimestamp(value) {
  const time = typeof value === "string" && /^\d+$/.test(value.trim()) ? Number(value) : value;
  return Number.isSafeInteger(time) && time > 0 ? time : 0;
}

export function isSessionConfirmed(session) {
  if (!session) return false;
  if (Object.hasOwn(session, "confirmedAt")) {
    return sessionTimestamp(session.confirmedAt) > 0;
  }
  // Kompatibilitas mundur: baris lama tanpa field confirmedAt dianggap terkonfirmasi bila lastSeenAt ada.
  return sessionTimestamp(session.lastSeenAt) > 0;
}

export function hashDeviceId(deviceId) {
  if (typeof deviceId !== "string") return undefined;
  const trimmed = deviceId.trim();
  if (!trimmed || trimmed.length > 128) return undefined;
  return createHash("sha256").update(trimmed).digest("hex");
}

export function activeSessionUntil(
  session,
  now,
  idleMs = SESSION_IDLE_MS,
  unconfirmedTtlMs = UNCONFIRMED_SESSION_TTL_MS,
) {
  if (!session || session.revokedAt) return 0;
  const expiresAt = sessionTimestamp(session.expiresAt);
  if (!expiresAt || expiresAt <= now) return 0;
  const confirmed = isSessionConfirmed(session);
  const reference = confirmed
    ? sessionTimestamp(session.lastSeenAt ?? session.startedAt)
    : sessionTimestamp(session.startedAt ?? session.lastSeenAt);
  if (!reference || reference > now + SESSION_CLOCK_SKEW_MS) return 0;
  const boundedRef = Math.min(reference, now);
  const windowMs = confirmed ? idleMs : Math.min(idleMs, unconfirmedTtlMs);
  const until = Math.min(expiresAt, boundedRef + windowMs);
  return until > now ? until : 0;
}

export function enforceSingleSession(env = process.env) {
  const vercelHost = URL.canParse(env.NEXTAUTH_URL) && new URL(env.NEXTAUTH_URL).hostname.endsWith(".vercel.app");
  const onVercel = env.VERCEL === "1" || Boolean(env.VERCEL_ENV) || vercelHost;
  return env.SINGLE_SESSION_ENFORCEMENT === undefined
    ? !(onVercel && env.NODE_ENV === "production")
    : env.SINGLE_SESSION_ENFORCEMENT === "on";
}
