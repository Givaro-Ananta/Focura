import Google from "next-auth/providers/google";
import Credentials from "next-auth/providers/credentials";
import { createDemoStore, demoEnabled, demoProfile, demoProfiles } from "./demo.js";
import { createFocura, isAppError, SESSION_AGE } from "./focura.js";
import { readDeviceIdFromRequest } from "./login-response.js";
import { resolveClientIp } from "./rate-limit.js";
import { enforceSingleSession } from "./session-policy.js";
import { sheets } from "./sheets.js";

const googleProvider = typeof Google === "function" ? Google : Google.default;
const credentialsProvider = typeof Credentials === "function" ? Credentials : Credentials.default;

// Several App Router entry points share one writer in the single-instance pilot.
const storeKey = Symbol.for("focura.store");
const key = Symbol.for("focura.service");
const options = {
  masterEmail: demoEnabled ? demoProfile.email : process.env.FOCURA_MASTER_EMAIL,
  demo: demoEnabled,
  singleSession: enforceSingleSession(),
  sessionScope: URL.canParse(process.env.NEXTAUTH_URL) ? new URL(process.env.NEXTAUTH_URL).origin : undefined,
};

function resolveFocura() {
  const existing = globalThis[key];
  if (demoEnabled) {
    // Jika server dev lama sudah terlanjur menyimpan instance tanpa storeKey, pertahankan agar sesi demo aktif tidak hilang.
    if (existing && !globalThis[storeKey]) return existing;
    const store = (globalThis[storeKey] ??= createDemoStore());
    if (typeof existing?.createPasswordSession === "function") return existing;
    return (globalThis[key] = createFocura(store, options));
  }
  if (typeof existing?.createPasswordSession === "function") return existing;
  return (globalThis[key] = createFocura(sheets, options));
}

export const focura = resolveFocura();

export const googleConfigured = Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
function providers(login, service, isDemo) {
  if (isDemo) {
    return [credentialsProvider({ id: "demo", name: demoProfile.name, credentials: { demoAccount: { type: "text" } },
      authorize(credentials) {
        const id = credentials?.demoAccount || "admin";
        if (!Object.hasOwn(demoProfiles, id)) return null;
        const { email, name } = demoProfiles[id];
        return { id, email, name };
      },
    })];
  }
  const list = [credentialsProvider({
    id: "password",
    name: "NIS/NIP",
    credentials: {
      role: { type: "text" },
      identifier: { type: "text" },
      password: { type: "password" },
      deviceId: { type: "text" },
    },
    async authorize(credentials, req) {
      try {
        const clientIp = resolveClientIp(req);
        const deviceId = credentials?.deviceId || readDeviceIdFromRequest(req) || login.deviceId;
        const session = await service.createPasswordSession(
          credentials?.role,
          credentials?.identifier,
          credentials?.password,
          { id: login.id, clientIp, deviceId },
        );
        login.createdSessionId = session.id;
        return {
          id: session.id,
          focuraSessionId: session.id,
          expiresAt: session.expiresAt,
          accountId: session.accountId,
        };
      } catch (error) {
        if (isAppError(error)) {
          if (error.retryAfterMinutes) login.retryAfterMinutes = error.retryAfterMinutes;
          throw new Error(error.code || "InvalidCredentials");
        }
        console.error("Pemeriksaan login NIS/NIP gagal.", error?.response?.data?.error?.message || error?.code || error?.name);
        throw new Error("ServiceUnavailable");
      }
    },
  })];
  if (googleConfigured) list.push(googleProvider({ clientId: process.env.GOOGLE_CLIENT_ID, clientSecret: process.env.GOOGLE_CLIENT_SECRET }));
  return list;
}

const baseAuthOptions = {
  secret: process.env.NEXTAUTH_SECRET,
  pages: { signIn: "/", error: demoEnabled ? "/" : "/masuk-admin" },
  session: { strategy: "jwt", maxAge: SESSION_AGE },
  callbacks: {
    redirect({ url, baseUrl }) {
      const target = URL.canParse(url, baseUrl) ? new URL(url, baseUrl) : null;
      return target?.origin === baseUrl ? target.href : baseUrl;
    },
  },
};

export function createAuthOptions(login = {}, { service = focura, demo = demoEnabled } = {}) {
  return {
    ...baseAuthOptions,
    pages: { signIn: "/", error: demo ? "/" : "/masuk-admin" },
    providers: providers(login, service, demo),
    callbacks: {
      ...baseAuthOptions.callbacks,
      jwt({ token, user, account }) {
        if (!account) return token;
        const issued = account.focuraSession || user;
        return {
          focuraSessionId: issued?.focuraSessionId || issued?.id || login.id,
          expiresAt: issued?.expiresAt,
          accountId: issued?.accountId,
        };
      },
      async signIn({ account, profile, user }) {
        if (account?.provider === "password") return Boolean(user?.focuraSessionId);
        if (account?.provider !== (demo ? "demo" : "google")) return false;
        try {
          const session = await service.createSession(demo ? demoProfiles[user.id] : profile, {
            id: login.id,
            deviceId: login.deviceId,
          });
          login.createdSessionId = session.id;
          account.focuraSession = {
            focuraSessionId: session.id,
            expiresAt: session.expiresAt,
            accountId: session.accountId,
          };
          return true;
        } catch (error) {
          const known = isAppError(error);
          if (!known) console.error("Pemeriksaan akses Google gagal.", error?.response?.data?.error?.message || error?.code || error?.name);
          const publicError = known && error.code === "PasswordLoginOnly";
          const code = known
            ? error.code || (error.message.includes("belum lengkap") ? "AccessIncomplete" : "AccessDenied")
            : "ServiceUnavailable";
          const params = new URLSearchParams({ error: code });
          if (error.retryAfterMinutes) params.set("retryAfterMinutes", String(error.retryAfterMinutes));
          return `${publicError || demo ? "/" : "/masuk-admin"}?${params}`;
        }
      },
      async session({ session, token }) {
        try {
          const { actor } = await service.context(token?.focuraSessionId);
          return { expires: session.expires, user: actor };
        } catch (error) {
          if (!isAppError(error)) console.error("Pemeriksaan sesi gagal.", error?.response?.data?.error?.message || error?.code || error?.name);
          return {};
        }
      },
    },
    events: {
      async signOut({ token }) {
        try {
          await service.endSession(token?.focuraSessionId);
        } catch (error) {
          login.signOutError = error;
          throw error;
        }
      },
    },
  };
}
