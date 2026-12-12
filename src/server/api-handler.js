import { getToken as defaultGetToken } from "next-auth/jwt";
import { hasValidConsent } from "../constants/consent.js";
import { isAppError } from "./focura.js";
import { createRateLimiter } from "./rate-limit.js";

const WELCOME_EXEMPT_API = /^me\/(password|welcome)$/;
const CONSENT_EXEMPT_API = /^me\/(password|welcome|consent)$/;

function json(data, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

function sameOrigin(request) {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  const allowed = new Set();
  if (URL.canParse(process.env.NEXTAUTH_URL)) {
    allowed.add(new URL(process.env.NEXTAUTH_URL).origin);
  }
  if (URL.canParse(request.url)) {
    const reqUrl = new URL(request.url);
    allowed.add(reqUrl.origin);
    const host = request.headers.get("x-forwarded-host") || request.headers.get("host");
    const proto = (request.headers.get("x-forwarded-proto") || reqUrl.protocol.replace(/:$/, "")).split(",")[0].trim();
    if (host && proto && URL.canParse(`${proto}://${host}`)) {
      allowed.add(new URL(`${proto}://${host}`).origin);
    }
  }
  return allowed.has(origin);
}

async function readBody(request) {
  const raw = await request.text();
  if (raw.length > 1_000_000) return { error: json({ error: "Data permintaan terlalu besar." }, 413) };
  let body;
  try { body = JSON.parse(raw); } catch { body = null; }
  if (!body || typeof body !== "object" || Array.isArray(body)) return { error: json({ error: "Data permintaan tidak valid." }, 400) };
  return { body };
}

export function createApiHandler({
  focura,
  getToken = defaultGetToken,
  nextAuthSecret = process.env.NEXTAUTH_SECRET,
} = {}) {
  const routes = [
    ["GET", /^central\/overview$/, "admin", (access) => focura.dashboard(access)],
    ["GET", /^central\/views\/(ringkasan|guru-bk|siswa|sekolah|akun)$/, "admin", (access, page, _, query) => focura.centralView(access, page, query.get("school"))],
    ["GET", /^central\/schools\/([^/]+)$/, "admin", (access, id) => focura.dashboard(access, id)],
    ["POST", /^central\/schools$/, "admin", (access, _, body) => focura.saveSchool(access, body)],
    ["PATCH", /^central\/schools\/([^/]+)$/, "admin", (access, id, body) => focura.saveSchool(access, body, id)],
    ["GET", /^schools\/([^/]+)\/classes$/, "admin", (access, id) => focura.classes(access, id)],
    ["POST", /^schools\/([^/]+)\/classes$/, "admin", (access, id, body) => focura.createClass(access, id, body)],
    ["POST", /^central\/accounts$/, "admin", (access, _, body) => focura.saveAccount(access, body)],
    ["PATCH", /^central\/accounts\/([^/]+)$/, "admin", (access, id, body) => focura.saveAccount(access, body, id)],
    ["DELETE", /^central\/accounts$/, "admin", (access, _, __, query) => focura.deleteAccount(access, undefined, query.get("email"))],
    ["DELETE", /^central\/accounts\/([^/]+)$/, "admin", (access, id, _, query) => focura.deleteAccount(access, id, undefined, {
      deleteLearningData: query.get("deleteLearningData") === "1" || query.get("deleteLearningData") === "true",
    })],
    ["POST", /^staff\/registrations\/([^/]+)\/approve$/, ["bk", "admin"], (access, id) => focura.reviewRegistration(access, id, true)],
    ["POST", /^staff\/registrations\/([^/]+)\/reject$/, ["bk", "admin"], (access, id) => focura.reviewRegistration(access, id, false)],
    ["POST", /^staff\/accounts\/([^/]+)\/reset-password$/, ["bk", "admin"], (access, id) => focura.resetPassword(access, id)],
    ["POST", /^staff\/accounts\/([^/]+)\/revoke-sessions$/, ["bk", "admin"], (access, id) => focura.revokeAccountSessions(access, id)],
    ["PATCH", /^bk\/students\/([^/]+)$/, ["bk", "admin"], (access, id, body, query) => focura.updateStudent(access, id, body, query.get("school"))],
    ["POST", /^me\/password$/, ["student", "bk"], (access, _, body) => focura.changePassword(access, body)],
    ["POST", /^me\/welcome$/, ["student", "bk", "admin"], (access) => focura.markWelcomeSeen(access)],
    ["POST", /^me\/tutorial$/, ["student", "bk", "admin"], (access, _, body) => focura.updateTutorial(access, body)],
    ["GET", /^me\/consent$/, ["student", "bk", "admin"], (access) => focura.listConsents(access)],
    ["POST", /^me\/consent$/, ["student", "bk", "admin"], (access, _, body) => focura.saveConsent(access, body)],
    ["PATCH", /^central\/students\/([^/]+)\/class$/, "admin", (access, id, body) => focura.setClass(access, id, body)],
    ["GET", /^central\/student-preview\/learning$/, "admin", (access) => focura.learning(access, true)],
    ["POST", /^central\/student-preview\/learning$/, "admin", (access, _, body) => focura.updateLearning(access, body, true)],
    ["GET", /^central\/student-preview\/modules$/, "admin", (access) => focura.previewModules(access)],
    ["GET", /^bk\/students$/, ["bk", "admin"], (access, _, __, query) => focura.bkStudents(access, query.get("school"))],
    ["GET", /^bk\/summary$/, ["bk", "admin"], (access, _, __, query) => focura.bkSummary(access, query.get("school"))],
    ["POST", /^bk\/survey$/, ["bk", "admin"], (access, _, body, query) => focura.importSurvey(access, body, query.get("school"))],
    ["GET", /^bk\/modules$/, ["bk", "admin"], (access, _, __, query) => focura.modules(access, query.get("school"))],
    ["POST", /^bk\/modules$/, ["bk", "admin"], (access, _, body, query) => focura.saveModule(access, body, undefined, false, query.get("school"))],
    ["PATCH", /^bk\/modules\/([^/]+)$/, ["bk", "admin"], (access, id, body, query) => focura.saveModule(access, body, id, false, query.get("school"))],
    ["DELETE", /^bk\/modules\/([^/]+)$/, ["bk", "admin"], (access, id, _, query) => focura.saveModule(access, null, id, true, query.get("school"))],
    ["GET", /^me\/learning$/, "student", (access) => focura.learning(access)],
    ["POST", /^me\/learning$/, "student", (access, _, body) => focura.updateLearning(access, body)],
    ["GET", /^me\/modules$/, "student", (access) => focura.modules(access)],
  ];

  const publicRoutes = [
    ["GET", /^public\/options$/, () => focura.registrationOptions()],
    ["POST", /^public\/register$/, (body) => focura.register(body)],
    ["POST", /^public\/forgot$/, (body) => focura.requestPasswordReset(body)],
  ];

  const publicLimiter = createRateLimiter({ max: 60, windowMs: 10 * 60_000 });
  const limited = (request) => publicLimiter.isLimited(request);

  async function handlePublic(request, path) {
    const route = publicRoutes.find(([method, pattern]) => method === request.method && pattern.test(path));
    if (!route) return null;
    let body;
    if (request.method !== "GET") {
      if (!sameOrigin(request)) return json({ error: "Asal permintaan tidak valid." }, 403);
      if (limited(request)) return json({ error: "Terlalu banyak permintaan. Coba lagi beberapa menit lagi." }, 429);
      const parsed = await readBody(request);
      if (parsed.error) return parsed.error;
      body = parsed.body;
    }
    return json((await route[2](body)) ?? { ok: true });
  }

  return async function handle(request, context) {
    try {
      const { focura: path } = await context.params;
      const joinedPath = path.join("/");
      const publicResult = await handlePublic(request, joinedPath);
      if (publicResult) return publicResult;
      if (request.method === "POST" && joinedPath === "me/logout") {
        if (!sameOrigin(request)) return json({ error: "Asal permintaan tidak valid." }, 403);
        const secret = nextAuthSecret ?? process.env.NEXTAUTH_SECRET;
        const token = secret ? await getToken({ req: request, secret }) : null;
        await focura.endSession(token?.focuraSessionId);
        return json({ ok: true });
      }
      const route = routes.find(([method, pattern]) => method === request.method && pattern.test(joinedPath));
      if (!route) return json({ error: "Layanan tidak ditemukan." }, 404);
      const [method, pattern, role, action] = route;
      const secret = nextAuthSecret ?? process.env.NEXTAUTH_SECRET;
      const token = secret ? await getToken({ req: request, secret }) : null;
      const access = await focura.context(token?.focuraSessionId);
      if (![].concat(role).includes(access.actor.role)) return json({ error: "Akses ditolak." }, 403);
      if (access.actor.mustChangePassword && !/^me\/password$/.test(joinedPath)) {
        return json({ error: "Buat password baru terlebih dahulu.", code: "PasswordChangeRequired" }, 403);
      }
      if (!access.actor.welcome_seen_at && !WELCOME_EXEMPT_API.test(joinedPath)) {
        return json({ error: "Selesaikan halaman selamat datang terlebih dahulu.", code: "WelcomeRequired" }, 403);
      }
      if (!hasValidConsent(access.actor) && !CONSENT_EXEMPT_API.test(joinedPath)) {
        return json({ error: "Persetujuan pengguna wajib diselesaikan terlebih dahulu.", code: "ConsentRequired" }, 403);
      }
      const url = new URL(request.url);
      let body;
      if (method !== "GET") {
        if (!sameOrigin(request)) return json({ error: "Asal permintaan tidak valid." }, 403);
        if (method !== "DELETE") {
          const parsed = await readBody(request);
          if (parsed.error) return parsed.error;
          body = parsed.body;
        }
      }
      const [, id] = pattern.exec(joinedPath);
      const result = await action(access, id, body, url.searchParams);
      return json(result ?? { ok: true });
    } catch (error) {
      if (isAppError(error)) return json({ error: error.message, ...(error.code ? { code: error.code } : {}) }, error.status);
      console.error("Permintaan Focura gagal.", error.code || error.name);
      return json({ error: "Layanan sementara tidak tersedia. Silakan coba lagi." }, 503);
    }
  };
}
