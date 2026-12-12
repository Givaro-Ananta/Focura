import { AsyncLocalStorage } from "node:async_hooks";
import { isIP } from "node:net";

export const clientConnection = (globalThis[Symbol.for("focura.clientConnection")] ??= new AsyncLocalStorage());

export function parseTrustedProxyCount(value = process.env.TRUSTED_PROXY_COUNT) {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : 0;
}

function headerValue(headers, name) {
  if (!headers) return "";
  if (typeof headers.get === "function") return headers.get(name) || "";
  const key = Object.keys(headers).find((k) => k.toLowerCase() === name.toLowerCase());
  const raw = key ? headers[key] : "";
  return Array.isArray(raw) ? raw.join(", ") : String(raw || "");
}

export function resolveClientIp(request, { trustedProxyCount = parseTrustedProxyCount() } = {}) {
  const directIp = clientConnection.getStore() || request?.socket?.remoteAddress || request?.ip;
  if (trustedProxyCount > 0) {
    const forwarded = headerValue(request?.headers, "x-forwarded-for")
      .split(",")
      .map((part) => part.trim());
    const candidate = forwarded.at(-trustedProxyCount);
    if (candidate && isIP(candidate)) return candidate;
  }
  return directIp || "direct";
}

export function createRateLimiter({
  max = 60,
  windowMs = 10 * 60_000,
  maxKeys = 5000,
  now = Date.now,
  trustedProxyCount,
} = {}) {
  const buckets = new Map();

  function isLimited(request) {
    const ip = resolveClientIp(request, trustedProxyCount === undefined ? {} : { trustedProxyCount });
    const time = now();
    const recent = (buckets.get(ip) || []).filter((at) => time - at < windowMs);
    if (recent.length >= max) return true;
    if (!buckets.has(ip) && buckets.size >= maxKeys) {
      for (const [key, list] of buckets) {
        if (!list.some((at) => time - at < windowMs)) buckets.delete(key);
      }
      if (buckets.size >= maxKeys) return true;
    }
    recent.push(time);
    buckets.set(ip, recent);
    return false;
  }

  return { isLimited, reset: () => buckets.clear() };
}
