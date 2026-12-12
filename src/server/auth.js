import Google from "next-auth/providers/google";
import Credentials from "next-auth/providers/credentials";
import { createDemoStore, demoEnabled, demoProfile, demoProfiles } from "./demo.js";
import { createFocura, isAppError, SESSION_AGE } from "./focura.js";
import { resolveClientIp } from "./rate-limit.js";
import { sheets } from "./sheets.js";

const googleProvider = typeof Google === "function" ? Google : Google.default;
const credentialsProvider = typeof Credentials === "function" ? Credentials : Credentials.default;

// Several App Router entry points share one writer in the single-instance pilot.
const storeKey = Symbol.for("focura.store");
const key = Symbol.for("focura.service");
const options = {
  masterEmail: demoEnabled ? demoProfile.email : process.env.FOCURA_MASTER_EMAIL,
  demo: demoEnabled,
};

function resolveFocura() {
  const existing = globalThis[key];
  if (demoEnabled) {
    // Jika server dev lama sudah terlanjur menyimpan instance tanpa storeKey, pertahankan agar sesi demo aktif tidak hilang.
    if (existing && !globalThis[storeKey]) return existing;
    const store = (globalThis[storeKey] ??= createDemoStore());
    if (existing && typeof existing.profile === "function" && typeof existing.revokeAccountSessions === "function") return existing;
    return (globalThis[key] = createFocura(store, options));
  }
  if (existing && typeof existing.profile === "function" && typeof existing.revokeAccountSessions === "function") return existing;
  return (globalThis[key] = createFocura(sheets, options));
}

export const focura = resolveFocura();

export const googleConfigured = Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
const errorPath = demoEnabled ? "/" : "/masuk-admin";

function providers() {
  if (demoEnabled) {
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
    credentials: { role: { type: "text" }, identifier: { type: "text" }, password: { type: "password" } },
    async authorize(credentials, req) {
      try {
        const clientIp = resolveClientIp(req);
        const focuraSessionId = await focura.startPasswordSession(credentials?.role, credentials?.identifier, credentials?.password, { clientIp });
        return { id: focuraSessionId, focuraSessionId };
      } catch (error) {
        if (isAppError(error)) throw new Error(error.code || "InvalidCredentials");
        console.error("Pemeriksaan login NIS/NIP gagal.", error.code || error.name);
        throw new Error("ServiceUnavailable");
      }
    },
  })];
  if (googleConfigured) list.push(googleProvider({ clientId: process.env.GOOGLE_CLIENT_ID, clientSecret: process.env.GOOGLE_CLIENT_SECRET }));
  return list;
}

const authOptions = {
  secret: process.env.NEXTAUTH_SECRET,
  pages: { signIn: "/", error: demoEnabled ? "/" : "/masuk-admin" },
  session: { strategy: "jwt", maxAge: SESSION_AGE },
  callbacks: {
    async jwt({ token, account }) {
      return account ? { focuraSessionId: account.focuraSessionId } : token;
    },
    async session({ session, token }) {
      try {
        const { actor } = await focura.context(token.focuraSessionId);
        return { expires: session.expires, user: actor };
      } catch (error) {
        if (!isAppError(error)) console.error("Pemeriksaan sesi gagal.", error.code || error.name);
        return {};
      }
    },
    redirect({ url, baseUrl }) {
      const target = URL.canParse(url, baseUrl) ? new URL(url, baseUrl) : null;
      return target?.origin === baseUrl ? target.href : baseUrl;
    },
    async signIn({ account, profile, user }) {
      if (account?.provider === "password") {
        account.focuraSessionId = user.focuraSessionId;
        return true;
      }
      if (account?.provider !== (demoEnabled ? "demo" : "google")) return false;
      try {
        account.focuraSessionId = await focura.startSession(demoEnabled ? demoProfiles[user.id] : profile);
        return true;
      } catch (error) {
        if (isAppError(error)) {
          if (error.code === "SessionActive") return `${errorPath}?error=SessionActive`;
          if (error.code === "SheetsQuotaExceeded") return `${errorPath}?error=SheetsQuotaExceeded`;
          if (error.code === "PasswordLoginOnly") return "/?error=PasswordLoginOnly";
          return error.message.includes("belum lengkap") ? "/?error=AccessIncomplete" : false;
        }
        console.error("Pemeriksaan akses Google gagal.", error.code || error.name);
        return "/?error=ServiceUnavailable";
      }
    },
  },
  events: {
    async signOut({ token }) {
      await focura.endSession(token?.focuraSessionId);
    },
  },
};

export function createAuthOptions() {
  return { ...authOptions, providers: providers() };
}
