import { createHmac, randomBytes, randomInt, randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { APP_CONFIG } from "../constants/config.js";
import { CONSENT_VERSION, getConsentItemsForUser } from "../constants/consent.js";
import { driveLinks, JAKARTA, PRIORITIES, rplActivityCount, SURVEY_ITEMS } from "../constants/learning-rules.js";
import { sessionActiveMessage, SESSION_TOUCH_MS } from "../constants/session.js";
import {
  activeSessionUntil,
  hashDeviceId,
  isSessionConfirmed,
  SESSION_IDLE_MS,
  sessionTimestamp,
  UNCONFIRMED_SESSION_TTL_MS,
} from "./session-policy.js";

export const SESSION_AGE = 8 * 60 * 60;
export { SESSION_IDLE_MS, UNCONFIRMED_SESSION_TTL_MS };
const SESSION_RETENTION_MS = 7 * 86_400_000;
const SESSION_PRUNE_INTERVAL_MS = 60 * 60_000;
// KEBIJAKAN: pencatatan hingga 15 menit setelah tenggat masih dihitung; selebihnya sesi dibuang.
const FOCUS_COMPLETION_GRACE_MS = 15 * 60_000;
const RESET_REQUEST_COOLDOWN_MS = 10 * 60_000;
const ROLES = ["admin", "bk", "student"];
const BARRIERS = APP_CONFIG.barriersList.map(({ id }) => id);
const dayKey = new Intl.DateTimeFormat("sv-SE", { timeZone: JAKARTA });
const errorKind = Symbol.for("focura.requestError");
const schoolRole = (role) => role === "bk" || role === "student";
const scryptAsync = promisify(scrypt);
const MAX_ATTEMPTS = 5;
const LOCK_MS = 15 * 60_000;
const IDENTIFIER = /^[A-Za-z0-9._-]{3,30}$/;
const TEMP_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
const COMMON_PASSWORDS = new Set([
  "12345678", "123456789", "1234567890", "87654321",
  "password", "password1", "password123",
  "qwerty12", "qwerty123", "qwertyui",
  "abcdefgh", "abc12345", "iloveyou",
  "admin123", "focura123", "siswa123",
  "00000000", "11111111",
]);
const identifierField = { student: "nis", bk: "nip" };
let decoyHash;
const localConsentSalt = randomBytes(32);

function pseudonymizeUserId(userId) {
  // KEBIJAKAN: retensi bukti persetujuan dan nilai garam pseudonimisasi perlu keputusan hukum sebelum produksi.
  const salt = process.env.FOCURA_CONSENT_PSEUDONYM_SALT || process.env.NEXTAUTH_SECRET || localConsentSalt;
  return `anon-${createHmac("sha256", salt).update(userId).digest("hex")}`;
}

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await scryptAsync(password, salt, 64);
  return `s1$${salt.toString("base64")}$${key.toString("base64")}`;
}

async function verifyPassword(password, stored, decoy) {
  const [version, salt, key] = String(stored).split("$");
  const saltBytes = Buffer.from(salt || "", "base64");
  const expected = Buffer.from(key || "", "base64");
  if (version !== "s1" || saltBytes.length !== 16 || expected.length !== 64) {
    if (decoy) await verifyPassword(password, decoy);
    return false;
  }
  const actual = await scryptAsync(password, saltBytes, expected.length);
  return timingSafeEqual(actual, expected);
}

export class AppError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
    this[errorKind] = true;
  }
}

export function isAppError(error) {
  return error?.[errorKind] === true;
}

export function emailAddress(value) {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function requireValue(condition, message, status = 400, code) {
  if (!condition) throw new AppError(status, message, code);
}

function text(value, limit, required = true) {
  requireValue(typeof value === "string" && value.trim().length <= limit && (!required || value.trim()), "Isian tidak valid.");
  return value.trim();
}

function newClassRecord(classes, schoolId, name) {
  name = name.trim().replace(/\s+/g, " ");
  requireValue(!classes.some((entry) => entry.schoolId === schoolId &&
    entry.name.trim().replace(/\s+/g, " ").toLowerCase() === name.toLowerCase()), "Nama kelas sudah digunakan.", 409);
  return { id: randomUUID(), name, schoolId };
}

function validEmail(email) {
  return email.length <= 254 && /^[^\s@]+@[^\s@]+$/.test(email);
}

function googleEmail(profile) {
  const email = emailAddress(profile?.email);
  requireValue(profile?.email_verified === true && validEmail(email) && profile.sub, "Email Google belum terverifikasi.", 403);
  return email;
}

function publicAccount({ id, fullName, email, role, schoolId, classId, nis, nip, enabled, lastLoginAt, registrationPending, registrationRejected, mustChangePassword, resetRequestedAt, passwordHash, welcome_seen_at = null, tutorial_completed_at = null, tutorial_hidden = false }) {
  return { id, fullName, email, role, schoolId, classId, nis, nip, enabled, lastLoginAt, registrationPending, registrationRejected,
    mustChangePassword: mustChangePassword === true, resetRequestedAt, hasPassword: Boolean(passwordHash),
    welcome_seen_at: welcome_seen_at ?? null,
    tutorial_completed_at: tutorial_completed_at ?? null,
    tutorial_hidden: tutorial_hidden === true };
}

function identifierValue(value) {
  const code = typeof value === "string" ? value.trim() : "";
  requireValue(IDENTIFIER.test(code), "NIS/NIP harus 3–30 karakter berupa huruf, angka, titik, garis bawah, atau tanda hubung.");
  return code;
}

function passwordValue(value, { nis, nip, email } = {}) {
  requireValue(
    typeof value === "string" && value.length <= 128 && value.trim().length >= 8,
    "Password harus 8–128 karakter dan tidak boleh hanya spasi.",
  );
  const normalized = value.trim().toLowerCase();
  requireValue(!COMMON_PASSWORDS.has(normalized), "Password terlalu umum. Gunakan kombinasi yang lebih kuat.");
  const forbidden = [nis, nip, email]
    .filter((item) => typeof item === "string" && item.trim())
    .map((item) => item.trim().toLowerCase());
  requireValue(!forbidden.includes(normalized), "Password tidak boleh sama dengan NIS, NIP, atau email akun.");
  return value;
}

function sameIdentifier(entry, role, code) {
  const field = identifierField[role];
  return entry.role === role && typeof entry[field] === "string" && entry[field].toLowerCase() === code.toLowerCase();
}

function checkTeacherRegistration(account) {
  requireValue(!account?.registrationRejected, "Pendaftaran Guru BK ditolak oleh Admin.", 403, "RegistrationRejected");
}

function liveSession(session, time, idleTimeoutMs = SESSION_IDLE_MS) {
  return activeSessionUntil(session, time, idleTimeoutMs) > 0;
}

function learningData(records, time) {
  const newestFirst = (kind) => records.filter((record) => record.kind === kind && !record.deleted)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const focus = newestFirst("focus");
  const tasks = newestFirst("task");
  const reflections = newestFirst("reflection");
  const activity = Array.from({ length: 7 }, (_, index) => ({
    date: dayKey.format(time - (6 - index) * 86_400_000), minutes: 0, sessions: 0, doneTasks: 0, active: false,
  }));
  const days = new Map(activity.map((day) => [day.date, day]));
  for (const record of [...focus, ...tasks, ...reflections, ...newestFirst("barriers")]) {
    for (const at of [record.createdAt, record.updatedAt].filter(Boolean)) {
      const day = days.get(dayKey.format(Date.parse(at)));
      if (day) day.active = true;
    }
  }
  for (const record of tasks.filter((task) => task.completed && task.completedAt)) {
    const day = days.get(dayKey.format(Date.parse(record.completedAt)));
    if (day) {
      day.doneTasks++;
      day.active = true;
    }
  }
  const focusSessions = focus.map(({ id, durationMinutes, topic, createdAt }) => ({
    id, durationMinutes, topic,
    completedAt: new Date(createdAt).toLocaleString("id-ID", { timeZone: JAKARTA }),
    day: new Date(createdAt).toLocaleDateString("id-ID", { weekday: "short", timeZone: JAKARTA }),
  }));
  for (const session of focus) {
    const day = days.get(dayKey.format(Date.parse(session.createdAt)));
    if (day) {
      day.minutes += session.durationMinutes;
      day.sessions++;
    }
  }
  const timer = records.find((record) => record.kind === "focusTimer");
  const result = {
    tasks: tasks.map(({ id, title, priority, completed, createdAt, sourceDate }) => ({
      id, title, priority, completed, createdAt: sourceDate || new Date(createdAt).toLocaleDateString("id-ID", { timeZone: JAKARTA }),
    })),
    focusSessions,
    reflections: reflections.map(({ id, learned, feeling, improvement, createdAt }) => ({
      id, learned, feeling, improvement, date: new Date(createdAt).toLocaleString("id-ID", { timeZone: JAKARTA }),
    })),
    selectedBarriers: records.find((record) => record.kind === "barriers")?.selectedBarriers || [],
    activity,
    timer: timer ? {
      id: timer.id, topic: timer.topic, taskId: timer.taskId, durationMinutes: timer.durationMinutes,
      deadline: timer.deadline, remainingMs: timer.remainingMs, version: timer.version, serverNow: time,
    } : null,
  };
  return { ...result, rplCount: rplActivityCount(result) };
}

function studySummary(records) {
  const tasks = records.filter((entry) => entry.kind === "task" && !entry.deleted);
  const focusSessions = records.filter((entry) => entry.kind === "focus");
  const reflections = records.filter((entry) => entry.kind === "reflection");
  const selectedBarriers = records.find((entry) => entry.kind === "barriers")?.selectedBarriers || [];
  return {
    tasks: tasks.length,
    doneTasks: tasks.filter((entry) => entry.completed).length,
    focusCount: focusSessions.length,
    reflectionCount: reflections.length,
    rplCount: rplActivityCount({ tasks, focusSessions, reflections, selectedBarriers }),
  };
}

function schoolModules(records, schoolId) {
  const scoped = records.filter((record) => record.schoolId === schoolId);
  const defaults = new Map(APP_CONFIG.defaultModules.map((record) => [record.id, record]));
  const modules = new Map(defaults);
  for (const record of scoped) modules.set(record.moduleId, record);
  return [...modules].flatMap(([id, { title, category, description, editUrl, deleted }]) => {
    const links = driveLinks(editUrl);
    if (deleted || !links) return [];
    const builtIn = defaults.get(id);
    // Keep the bundled PDF when a school edits only the module metadata.
    const previewUrl = links.editUrl === driveLinks(builtIn?.editUrl)?.editUrl ? builtIn.previewUrl : links.previewUrl;
    return [{ id, title, category, description, editUrl: links.editUrl, previewUrl }];
  });
}

function importRows(rows, seen, parse, key) {
  requireValue(Array.isArray(rows) && rows.length > 0 && rows.length <= 500, "Impor harus berisi 1–500 baris.");
  const report = { imported: 0, duplicates: 0, failed: 0, errors: [] };
  const records = [];
  rows.forEach((row, index) => {
    const number = Number.isSafeInteger(row?.row) && row.row >= 2 ? row.row : index + 2;
    try {
      requireValue(row && typeof row === "object" && !Array.isArray(row), "Struktur baris tidak valid.");
      const record = parse(row);
      const identity = key(record);
      if (seen.has(identity)) {
        report.duplicates++;
        return;
      }
      seen.add(identity);
      records.push(record);
      report.imported++;
    } catch (error) {
      if (!isAppError(error)) throw error;
      report.failed++;
      report.errors.push({ row: number, message: error.message });
    }
  });
  return { records, report };
}

function taskKey({ title, priority }) {
  return JSON.stringify([title.trim().replace(/\s+/g, " ").toLocaleLowerCase("id-ID"), priority]);
}

function updateTimer(input, own, time, create, owner) {
  if (input.action === "startFocus") {
    requireValue(typeof input.requestId === "string" &&
      /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(input.requestId), "Identitas sesi tidak valid.");
    const id = `focus:${owner}:${input.requestId}`;
    if (own.some((record) => record.id === id)) return [];
    requireValue(!own.some((record) => record.kind === "focusTimer"), "Sudah ada latihan fokus yang aktif. Muat ulang untuk membukanya.", 409);
    const { durationMinutes, taskId } = input;
    requireValue(Number.isInteger(durationMinutes) && durationMinutes >= 1 && durationMinutes <= 180, "Durasi fokus harus 1–180 menit.");
    const target = own.find((record) => record.id === taskId && record.kind === "task" && !record.deleted && !record.completed);
    requireValue(taskId == null || taskId === "" || target, "Pilih tugas aktif dari akunmu.");
    const topic = target?.title || text(input.topic ?? "", 300, false) || "Sesi Latihan Fokus Mandiri";
    return [create("focusTimer", { id, durationMinutes, topic, taskId: target?.id ?? null,
      deadline: time + durationMinutes * 60_000, remainingMs: null, version: 0 })];
  }
  const record = own.find((entry) => entry.id === input.id);
  const doneKind = input.action === "recordFocus" ? "focus" : input.action === "resetFocus" ? "focusDiscarded" : null;
  if ((doneKind && record?.kind === doneKind) ||
      (input.action === "recordFocus" && record?.kind === "focusDiscarded" && record.discardedAsLate)) return [];
  requireValue(record?.kind === "focusTimer", "Latihan fokus tidak ditemukan.", 404);
  requireValue(record.version === input.version, "Latihan fokus sudah berubah. Muat ulang untuk melanjutkan.", 409);
  const { deadline, remainingMs, version, ...fields } = record;
  switch (input.action) {
    case "pauseFocus":
      requireValue(deadline > time, "Timer sudah dijeda atau sudah habis.", 409);
      return [{ ...fields, deadline: null, remainingMs: deadline - time, version: version + 1 }];
    case "resumeFocus":
      requireValue(remainingMs > 0, "Timer belum dijeda.", 409);
      return [{ ...fields, deadline: time + remainingMs, remainingMs: null, version: version + 1 }];
    case "resetFocus":
      return [{ ...fields, kind: doneKind }];
    case "recordFocus":
      requireValue(deadline && time >= deadline, "Selesaikan durasi latihan sebelum mencatat sesi.", 409);
      if (time - deadline > FOCUS_COMPLETION_GRACE_MS) {
        return [{ ...fields, kind: "focusDiscarded", discardedAsLate: true }];
      }
      return [{ ...fields, kind: doneKind, createdAt: new Date(deadline).toISOString() }];
  }
}

export function createFocura(store, {
  masterEmail = "", now = Date.now, demo = false, consentVersion = CONSENT_VERSION,
  idleTimeoutMs = SESSION_IDLE_MS, singleSession = true, sessionScope,
} = {}) {
  let pendingWrite = Promise.resolve();
  let lastSessionPruneAt = -Infinity;
  const master = emailAddress(masterEmail);
  const loginLocks = new Map();
  const readFresh = (...tables) => store.readFresh ? store.readFresh(...tables) : store.read(...tables);

  function lockKeyFor(role, code, clientIp = "direct") {
    return `${role}:${String(code || "").toLowerCase()}:${clientIp || "direct"}`;
  }

  function clearLocksForAccount(account) {
    const field = identifierField[account?.role];
    const code = field ? String(account[field] || "").toLowerCase() : "";
    if (!code) return;
    const prefix = `${account.role}:${code}:`;
    for (const key of loginLocks.keys()) {
      if (key.startsWith(prefix)) loginLocks.delete(key);
    }
  }

  function latestConsentFor(records, userId) {
    return records.reduce((latest, entry) => entry.user_id === userId &&
      (!latest || (entry.accepted_at || "") >= (latest.accepted_at || "")) ? entry : latest, null);
  }

  function consentFields(latest, role) {
    const valid = Boolean(latest?.consent_version === consentVersion && (!latest.user_role || latest.user_role === role));
    return {
      consent_version: latest?.consent_version ?? null,
      consent_accepted_at: valid ? latest.accepted_at : null,
      latest_consent: latest ? {
        user_id: latest.user_id,
        consent_version: latest.consent_version,
        accepted_at: latest.accepted_at,
        consent_items: latest.consent_items || {},
      } : null,
    };
  }

  function serialize(operation) {
    const result = pendingWrite.then(operation);
    pendingWrite = result.catch(() => {});
    return result;
  }

  function sessionPruneChanges(sessions, time) {
    if (time - lastSessionPruneAt < SESSION_PRUNE_INTERVAL_MS) return null;
    const cutoff = time - SESSION_RETENTION_MS;
    return sessions
      .filter((session) => session.expiresAt < cutoff || (session.revokedAt && session.revokedAt < cutoff))
      .map((session) => ["Sesi", session, "delete"]);
  }

  function loginAccount(profile, email, Akun, allowed) {
    const account = Akun.find((entry) => entry.email === email);
    const linked = Akun.find((entry) => entry.googleSub === profile.sub);
    requireValue(!linked || linked.id === account?.id, "Hubungi Admin untuk memperbarui email akun.", 403);
    requireValue(!account?.googleSub || account.googleSub === profile.sub, "Akses akun tidak tersedia.", 403);
    requireValue(!account || account.role === "admin" || demo, "Akun ini masuk dengan NIS/NIP dan password.", 403, "PasswordLoginOnly");
    checkTeacherRegistration(account);
    requireValue(!account?.registrationPending, "Pendaftaran menunggu persetujuan.", 409);
    requireValue(allowed.has(email), "Email belum diizinkan Admin.", 403);
    if (!account && email === master) {
      return { id: randomUUID(), email, role: "admin", enabled: true, fullName: profile.name || email,
        welcome_seen_at: null, tutorial_completed_at: null, tutorial_hidden: false };
    }
    requireValue(account && ROLES.includes(account.role) && (!schoolRole(account.role) || account.schoolId), "Peran atau penugasan akun belum lengkap.", 403);
    requireValue(account.enabled, "Akses akun tidak tersedia.", 403);
    return account;
  }

  async function context(sessionId) {
    requireValue(sessionId, "Silakan masuk.", 401);
    return serialize(async () => {
      let { Akun, Sesi, Consents = [] } = await store.read("Akun", "Sesi", "Consents");
      const time = now();
      let session = Sesi.find((entry) => entry.id === sessionId);
      if (!session && store.readFresh) {
        ({ Sesi = [] } = await readFresh("Sesi"));
        session = Sesi.find((entry) => entry.id === sessionId);
      }
      let actor = session && Akun.find((account) => account.id === session.accountId);
      if (session && !actor && store.readFresh) {
        ({ Akun = [] } = await readFresh("Akun"));
        actor = Akun.find((account) => account.id === session.accountId);
      }
      let emails = new Set();
      if (actor?.role === "admin") {
        emails = await store.emails();
        if (!emails.has(actor.email)) {
          emails = await store.emails({ fresh: true });
        }
      }
      requireValue(actor?.enabled && ROLES.includes(actor.role) && !actor.registrationPending && !actor.registrationRejected && (!schoolRole(actor.role) || actor.schoolId) &&
        (actor.role !== "admin" || emails.has(actor.email)) && (!session.sessionScope || session.sessionScope === sessionScope) &&
        liveSession(session, time, idleTimeoutMs), "Sesi sudah berakhir atau akses akun dinonaktifkan.", 401);
      const prune = sessionPruneChanges(Sesi, time);
      const changes = [...(prune ?? [])];
      const needsConfirm = !isSessionConfirmed(session);
      const lastActivity = sessionTimestamp(session.lastSeenAt ?? session.startedAt);
      const needsTouch = time - lastActivity >= SESSION_TOUCH_MS;
      if (needsConfirm || needsTouch) {
        if (needsConfirm) session.confirmedAt = time;
        if (needsTouch || !sessionTimestamp(session.lastSeenAt)) session.lastSeenAt = time;
        changes.push(["Sesi", session]);
      }
      if (changes.length) await store.write(changes);
      if (prune) lastSessionPruneAt = time;
      const latest = latestConsentFor(Consents, actor.id);
      return {
        actor: { ...publicAccount(actor), welcome_seen_at: session.welcomeSeenAt ?? null, ...consentFields(latest, actor.role) },
        session, emails, accounts: Akun, sessions: Sesi,
      };
    });
  }

  function allow(access, ...roles) {
    requireValue(roles.includes(access.actor.role), "Akses ditolak.", 403);
  }

  function bkSchoolId(access, requestedSchoolId) {
    allow(access, "bk", "admin");
    if (access.actor.role === "bk") {
      requireValue(!requestedSchoolId || requestedSchoolId === access.actor.schoolId,
        "Sekolah berada di luar penugasan Guru BK.", 403);
      return access.actor.schoolId;
    }
    requireValue(requestedSchoolId, "Pilih sekolah untuk membuka ruang Guru BK.", 403);
    return requestedSchoolId;
  }

  async function verifyAdminSchool(access, schoolId) {
    if (access.actor.role !== "admin") return;
    const { Sekolah } = await store.read("Sekolah");
    requireValue(Sekolah.some(({ id }) => id === schoolId), "Sekolah tidak ditemukan.", 404);
  }

  function learningOwner(access, preview) {
    allow(access, preview ? "admin" : "student");
    return preview ? `admin-preview:${access.actor.id}` : access.actor.id;
  }

  function revoke(sessions, accountId, excludeSessionId = null) {
    const time = now();
    return sessions
      .filter((session) => session.accountId === accountId && !session.revokedAt && session.id !== excludeSessionId)
      .map((session) => ["Sesi", { ...session, revokedAt: time }]);
  }

  async function readSessionsForLogin() {
    if (demo) {
      const { Sesi = [] } = await readFresh("Sesi");
      return { sessions: Sesi, error: null };
    }
    try {
      const { Sesi = [] } = await readFresh("Sesi");
      return { sessions: Sesi, error: null };
    } catch (error) {
      console.error("Pengecekan sesi aktif dilewati karena pembacaan Sesi gagal (fail-open).", error?.code || error?.message || error?.name);
      return { sessions: [], error };
    }
  }

  async function revokeWrittenSession(writtenSession) {
    try {
      const { Sesi = [] } = await readFresh("Sesi");
      const current = Sesi.find((entry) => entry.id === writtenSession.id);
      if (current && !current.revokedAt) {
        await store.write([["Sesi", { ...current, revokedAt: now() }]]);
      }
    } catch (cleanupError) {
      console.error("Pencabutan sesi setelah kegagalan login gagal.", cleanupError?.code || cleanupError?.message || cleanupError?.name);
    }
  }

  async function openSession(account, sessions, updates, {
    id = randomUUID(), deviceId, deviceHash, lockedUntil = 0, sessionCheckError = null, afterWrite,
  } = {}) {
    const time = now();
    requireValue(lockedUntil <= time, "Terlalu banyak percobaan. Coba lagi nanti atau minta reset password.", 429, "AccountLocked");
    const resolvedDeviceHash = deviceHash || hashDeviceId(deviceId) || undefined;
    let prune = null;
    let revokes = [];
    if (!sessionCheckError) {
      try {
        prune = sessionPruneChanges(sessions, time);
        const pruned = new Set((prune ?? []).map(([, session]) => session.id));
        let blockedUntil = 0;
        for (const entry of sessions) {
          if (entry.id === id || entry.accountId !== account.id || entry.revokedAt || pruned.has(entry.id)) continue;
          const until = activeSessionUntil(entry, time, idleTimeoutMs);
          const sameScope = !entry.sessionScope || entry.sessionScope === sessionScope;
          if (!until) {
            revokes.push(["Sesi", { ...entry, revokedAt: time }]);
          } else if (!demo && sameScope && (!entry.deviceHash || !resolvedDeviceHash || entry.deviceHash === resolvedDeviceHash)) {
            revokes.push(["Sesi", { ...entry, revokedAt: time }]);
          } else if (!demo && singleSession && sameScope) {
            blockedUntil = Math.max(blockedUntil, until);
          }
        }
        if (blockedUntil > time) {
          const retryAfterMinutes = Math.ceil((blockedUntil - time) / 60_000);
          throw Object.assign(new AppError(409, sessionActiveMessage(retryAfterMinutes), "SessionActive"), { retryAfterMinutes });
        }
      } catch (error) {
        if (isAppError(error) && error.code === "SessionActive") throw error;
        console.error("Pengecekan sesi aktif gagal, melanjutkan login (fail-open).", error?.code || error?.message || error?.name);
        prune = null;
        revokes = [];
      }
    }
    const session = {
      id,
      accountId: account.id,
      startedAt: time,
      lastSeenAt: time,
      confirmedAt: null,
      ...(resolvedDeviceHash ? { deviceHash: resolvedDeviceHash } : {}),
      ...(sessionScope ? { sessionScope } : {}),
      expiresAt: time + SESSION_AGE * 1000,
      welcomeSeenAt: null,
    };
    await store.write([["Akun", { ...account, ...updates, lastLoginAt: time }], ...revokes, ...(prune ?? []), ["Sesi", session]]);
    if (prune) lastSessionPruneAt = time;
    if (typeof afterWrite === "function") {
      try {
        await afterWrite(session);
      } catch (error) {
        await revokeWrittenSession(session);
        throw error;
      }
    }
    return session;
  }

  function createPasswordSession(role, identifier, password, { id, clientIp = "direct", deviceId, deviceHash, afterWrite } = {}) {
    return serialize(async () => {
      const invalid = () => new AppError(401, "NIS/NIP atau password salah.", "InvalidCredentials");
      const code = typeof identifier === "string" ? identifier.trim() : "";
      if ((role !== "student" && role !== "bk") || !IDENTIFIER.test(code) ||
        typeof password !== "string" || !password || password.length > 128) throw invalid();
      const { Akun } = await readFresh("Akun");
      const account = Akun.find((entry) => sameIdentifier(entry, role, code));
      const time = now();
      decoyHash ??= hashPassword(randomUUID());
      const fallbackHash = await decoyHash;
      const matches = await verifyPassword(password, account?.passwordHash || fallbackHash, fallbackHash);
      const lockKey = lockKeyFor(role, code, clientIp);
      const lockState = loginLocks.get(lockKey);
      if (!account?.passwordHash || !matches) {
        if (account?.passwordHash && !(lockState?.lockedUntil > time)) {
          const attempts = (lockState?.attempts || 0) + 1;
          const locked = attempts >= MAX_ATTEMPTS;
          loginLocks.set(lockKey, { attempts: locked ? 0 : attempts, lockedUntil: locked ? time + LOCK_MS : 0 });
          if (loginLocks.size > 10_000) loginLocks.clear();
        }
        throw invalid();
      }
      requireValue(!account.registrationPending, "Pendaftaranmu menunggu persetujuan.", 409, "RegistrationPending");
      requireValue(account.enabled && !account.registrationRejected && account.schoolId,
        "Akses akun tidak tersedia. Hubungi Guru BK atau Admin.", 403, "AccessDisabled");
      const lockedUntil = lockState?.lockedUntil ?? 0;
      requireValue(lockedUntil <= time, "Terlalu banyak percobaan. Coba lagi nanti atau minta reset password.", 429, "AccountLocked");
      const { sessions: Sesi, error: sessionCheckError } = await readSessionsForLogin();
      const session = await openSession(account, Sesi, { failedAttempts: 0, lockedUntil: 0 }, {
        id, deviceId, deviceHash, lockedUntil, sessionCheckError, afterWrite,
      });
      loginLocks.delete(lockKey);
      return session;
    });
  }

  function createSession(profile, options = {}) {
    return serialize(async () => {
      const email = googleEmail(profile);
      const [allowed, { Akun }] = await Promise.all([store.emails({ fresh: true }), readFresh("Akun")]);
      const account = loginAccount(profile, email, Akun, allowed);
      const { sessions: Sesi, error: sessionCheckError } = await readSessionsForLogin();
      return openSession(account, Sesi, { googleSub: profile.sub }, { ...options, sessionCheckError });
    });
  }

  function protectedAccountEmails(access) {
    return [master, access.actor.email].filter(Boolean);
  }

  async function dashboard(access, schoolId, page) {
    allow(access, "admin", "bk");
    const { actor, accounts, sessions, emails } = access;
    const central = actor.role === "admin";
    if (!central) requireValue(!schoolId || schoolId === actor.schoolId, "Sekolah berada di luar penugasan Guru BK.", 403);
    const scope = central ? schoolId : actor.schoolId;
    const includeStudents = !page || page === "siswa";
    const includeTeachers = central && (!page || page === "guru-bk");
    const { Sekolah, Kelas = [], Belajar = [] } = await store.read("Sekolah", ...(includeStudents ? ["Kelas", "Belajar"] : []));
    const active = new Set(sessions.filter((session) => liveSession(session, now(), idleTimeoutMs)).map((session) => session.accountId));
    const schools = Sekolah.filter((school) => !scope || school.id === scope);
    if (scope) requireValue(schools.length, "Sekolah tidak ditemukan.", 404);
    const members = accounts.filter((entry) => !entry.registrationPending && !entry.registrationRejected &&
      (!scope || entry.schoolId === scope) && (entry.role === "student" || (central && entry.role === "bk")));
    const names = new Map(Sekolah.map(({ id, name }) => [id, name]));
    const classesList = Kelas.filter((entry) => !scope || entry.schoolId === scope).map(({ id, name, schoolId }) => ({ id, name, schoolId }));
    const classes = new Map(classesList.map((entry) => [entry.id, entry]));
    const studentClass = (entry) => {
      const grade = classes.get(entry.classId);
      return grade?.schoolId === entry.schoolId ? grade : null;
    };
    const isActive = (entry) => entry.enabled && active.has(entry.id);
    const pendingFor = (role) => accounts.filter((entry) => entry.registrationPending && entry.role === role &&
      (!scope || entry.schoolId === scope)).map((entry) => ({ ...publicAccount(entry), school: names.get(entry.schoolId),
      kelas: studentClass(entry)?.name || "Belum Memiliki Kelas" }));
    const schoolsList = schools.map(({ id, name }) => ({ id, name }));
    function statistics() {
      return schoolsList.map(({ id, name }) => {
        const teachers = members.filter((row) => row.schoolId === id && row.role === "bk");
        const students = members.filter((row) => row.schoolId === id && row.role === "student");
        return { id, name, teachers: teachers.length, activeTeachers: teachers.filter(isActive).length,
          students: students.length, activeStudents: students.filter(isActive).length };
      });
    }
    if (page === "ringkasan") return { stats: statistics() };

    // KEBIJAKAN: Daftar siswa individual untuk layanan BK (nama, NIS, status, progres) tetap ditampilkan
    // berdasarkan persetujuan wajib akses guru/BK (data_visibility), bukan persetujuan opsional evaluasi teranonimkan.
    // Perlu ditinjau pihak sekolah dan hukum sebelum produksi.
    const learningByOwner = Map.groupBy(Belajar, (entry) => entry.owner);
    const rows = members.filter((entry) => entry.role === "student" ? includeStudents : includeTeachers).map((entry) => {
      const { id, fullName, email, schoolId, classId, nis, nip, lastLoginAt, resetRequestedAt } = entry;
      const profile = { ...(central ? publicAccount(entry) : { id, fullName, email, schoolId, classId, nis, nip, lastLoginAt, resetRequestedAt, role: entry.role }),
        school: names.get(schoolId), active: isActive(entry) };
      if (entry.role !== "student") return profile;
      const grade = studentClass(entry);
      return { ...profile, classId: grade?.id ?? null, kelas: grade?.name || "Belum Memiliki Kelas",
        ...studySummary(learningByOwner.get(entry.id) || []) };
    });
    const teachers = rows.filter((row) => row.role === "bk");
    const students = rows.filter((row) => row.role === "student");
    if (page === "guru-bk") return { teachers, schools: schoolsList, registrations: pendingFor("bk") };
    if (page === "siswa") return { students, schools: schoolsList, classes: classesList, registrations: pendingFor("student") };
    const result = { students, schools: schoolsList };
    if (central) Object.assign(result, {
      teachers,
      stats: statistics(),
      ...(scope ? {} : { accounts: accounts.filter(({ role }) => ROLES.includes(role)).map(publicAccount),
        pendingEmails: [...emails].filter((email) => !accounts.some((entry) => entry.email === email)), classes: classesList }),
    });
    return result;
  }

  return {
    context,
    dashboard,

    async bkStudents(access, requestedSchoolId) {
      return dashboard(access, bkSchoolId(access, requestedSchoolId), "siswa");
    },

    async bkSummary(access, requestedSchoolId) {
      const schoolId = bkSchoolId(access, requestedSchoolId);
      const { Sekolah, Belajar, Angket, Consents = [] } = await store.read("Sekolah", "Belajar", "Angket", "Consents");
      const school = Sekolah.find(({ id }) => id === schoolId);
      requireValue(school, "Sekolah tidak ditemukan.", 404);
      const allIds = new Set(access.accounts.filter((account) => account.role === "student" && account.schoolId === schoolId &&
        !account.registrationPending && !account.registrationRejected).map(({ id }) => id));
      const consentedIds = new Set([...allIds].filter((id) => latestConsentFor(Consents, id)?.consent_items?.anonymized_evaluation === true));
      const learning = Map.groupBy(Belajar.filter(({ owner }) => consentedIds.has(owner)), ({ owner }) => owner);
      const totals = { students: allIds.size, activeLearners: 0, rplAchieved: 0, doneTasks: 0, focusCount: 0, reflectionCount: 0 };
      const barriers = Object.fromEntries(BARRIERS.map((id) => [id, 0]));
      let barrierRespondents = 0;
      for (const records of learning.values()) {
        const summary = studySummary(records);
        if (summary.rplCount > 0) totals.activeLearners++;
        if (summary.rplCount >= 3) totals.rplAchieved++;
        for (const key of ["doneTasks", "focusCount", "reflectionCount"]) totals[key] += summary[key];
        const choices = new Set(records.find(({ kind }) => kind === "barriers")?.selectedBarriers || []);
        if (choices.size) barrierRespondents++;
        for (const id of choices) if (Object.hasOwn(barriers, id)) barriers[id]++;
      }
      const responses = Angket.filter((row) => row.schoolId === schoolId);
      const survey = Object.fromEntries(Object.keys(SURVEY_ITEMS).map((key) => [key, [0, 0, 0, 0, 0]]));
      for (const { answers } of responses) {
        for (const key of Object.keys(survey)) survey[key][answers[key] - 1]++;
      }
      return {
        school: school.name,
        totals,
        barriers,
        barrierRespondents,
        survey,
        surveyRespondents: responses.length,
        evaluationConsent: { consented: consentedIds.size, total: allIds.size },
      };
    },

    importSurvey(access, { rows, preview = false }, requestedSchoolId) {
      const schoolId = bkSchoolId(access, requestedSchoolId);
      return serialize(async () => {
        await verifyAdminSchool(access, schoolId);
        requireValue(typeof preview === "boolean", "Pilihan pratinjau tidak valid.");
        const { Angket } = await store.read("Angket");
        const seen = new Set(Angket.filter((entry) => entry.schoolId === schoolId).map(({ code }) => code));
        const { records, report } = importRows(rows, seen, (row) => {
          const code = text(row.code, 64).toLowerCase();
          requireValue(/^[a-z0-9_-]+$/.test(code), "Kode respons hanya boleh berisi huruf, angka, garis bawah, atau tanda hubung.");
          const answers = {};
          for (const key of Object.keys(SURVEY_ITEMS)) {
            const answer = row[key];
            requireValue((typeof answer === "number" || typeof answer === "string") && /^[1-5]$/.test(String(answer).trim()),
              `Jawaban ${key} harus berupa angka bulat 1–5.`);
            answers[key] = Number(answer);
          }
          return { id: randomUUID(), schoolId, code, answers };
        }, ({ code }) => code);
        if (!preview) await store.write(records.map((record) => ["Angket", record]));
        return report;
      });
    },

    async modules(access, requestedSchoolId) {
      const schoolId = access.actor.role === "student" ? access.actor.schoolId : bkSchoolId(access, requestedSchoolId);
      await verifyAdminSchool(access, schoolId);
      const { Modul } = await store.read("Modul");
      return schoolModules(Modul, schoolId);
    },

    previewModules(access) {
      allow(access, "admin");
      return schoolModules([], null);
    },

    saveModule(access, input, moduleId, deleted = false, requestedSchoolId) {
      const schoolId = bkSchoolId(access, requestedSchoolId);
      return serialize(async () => {
        await verifyAdminSchool(access, schoolId);
        const { Modul } = await store.read("Modul");
        const existing = moduleId && schoolModules(Modul, schoolId).find((record) => record.id === moduleId);
        requireValue(!moduleId || existing, "Modul tidak ditemukan.", 404);
        const previous = Modul.find((record) => record.schoolId === schoolId && record.moduleId === moduleId);
        const id = previous?.id || randomUUID();
        const links = deleted ? null : driveLinks(input.editUrl);
        requireValue(deleted || links, "Masukkan tautan berkas Google Drive, Docs, Sheets, atau Slides yang valid.");
        const fields = deleted ? { deleted: true } : { title: text(input.title, 160), category: text(input.category ?? "", 80, false),
          description: text(input.description, 1500), editUrl: links.editUrl };
        await store.write([["Modul", { ...previous, id, moduleId: moduleId || id, schoolId, ...fields }]]);
      });
    },

    async centralView(access, page, schoolId) {
      allow(access, "admin");
      if (["ringkasan", "guru-bk", "siswa"].includes(page)) return dashboard(access, schoolId, page);

      const { Sekolah, Kelas = [] } = await store.read("Sekolah", ...(page === "sekolah" ? ["Kelas"] : []));
      const schools = Sekolah.map(({ id, name }) => ({ id, name }));
      if (page === "sekolah") return { schools, classes: Kelas.map(({ id, name, schoolId }) => ({ id, name, schoolId })) };
      const activeIds = new Set(access.sessions.filter((session) => liveSession(session, now(), idleTimeoutMs)).map((session) => session.accountId));
      const accounts = access.accounts.filter(({ role }) => ROLES.includes(role))
        .map((account) => ({ ...publicAccount(account), emailAllowed: access.emails.has(account.email), active: account.enabled && activeIds.has(account.id) }));
      const existing = new Set(access.accounts.map(({ email }) => email));
      const pendingEmails = [...access.emails].filter((email) => !existing.has(email));
      const protectedEmails = protectedAccountEmails(access).filter((email) => existing.has(email) || access.emails.has(email));
      return { schools, accounts, pendingEmails, protectedEmails };
    },

    async registrationOptions() {
      const { Sekolah, Kelas } = await store.read("Sekolah", "Kelas");
      return { schools: Sekolah.map(({ id, name }) => ({ id, name,
        classes: Kelas.filter((entry) => entry.schoolId === id).map((entry) => ({ id: entry.id, name: entry.name })) })) };
    },

    register(input) {
      return serialize(async () => {
        requireValue(input && typeof input === "object", "Data pendaftaran tidak valid.");
        const { role } = input;
        requireValue(role === "student" || role === "bk", "Pilih peran siswa atau Guru BK.");
        const label = role === "student" ? "NIS" : "NIP";
        const code = identifierValue(input.identifier);
        const fullName = text(input.fullName, 120);
        passwordValue(input.password, { [identifierField[role]]: code });
        const passwordHash = await hashPassword(input.password);
        const { Akun, Sekolah, Kelas } = await readFresh("Akun", "Sekolah", "Kelas");
        requireValue(typeof input.schoolId === "string" && Sekolah.some(({ id }) => id === input.schoolId), "Pilih sekolah yang valid.");
        let classId = null;
        if (role === "student" && input.classId) {
          requireValue(Kelas.some((entry) => entry.id === input.classId && entry.schoolId === input.schoolId), "Pilih kelas yang valid.");
          classId = input.classId;
        }
        const existing = Akun.find((entry) => sameIdentifier(entry, role, code));
        if (existing) {
          passwordValue(input.password, existing);
          requireValue(!existing.passwordHash && !existing.registrationPending,
            `${label} sudah terdaftar. Silakan masuk, atau gunakan Lupa password jika perlu.`, 409);
          requireValue(existing.enabled !== false && !existing.registrationRejected,
            "Akun ini dinonaktifkan. Hubungi Guru BK atau Admin.", 403);
          requireValue(!existing.schoolId || existing.schoolId === input.schoolId,
            `${label} ini sudah terdata di sekolah lain. Hubungi Guru BK atau Admin.`, 409);
          const claimedClass = !existing.classId && Boolean(classId);
          await store.write([["Akun", { ...existing, schoolId: input.schoolId, classId: existing.classId || classId, claimedClass, passwordHash,
            mustChangePassword: false, registrationPending: true, claimed: true }]]);
          return;
        }
        await store.write([["Akun", { id: randomUUID(), role, [identifierField[role]]: code, fullName, schoolId: input.schoolId,
          classId, enabled: false, registrationPending: true, passwordHash,
          mustChangePassword: false, welcome_seen_at: null, tutorial_completed_at: null, tutorial_hidden: false }]]);
      });
    },

    requestPasswordReset(input) {
      return serialize(async () => {
        const role = input?.role;
        const code = typeof input?.identifier === "string" ? input.identifier.trim() : "";
        if ((role !== "student" && role !== "bk") || !IDENTIFIER.test(code)) return;
        const { Akun } = await store.read("Akun");
        const account = Akun.find((entry) => sameIdentifier(entry, role, code));
        const time = now();
        if (account?.passwordHash && account.enabled && !account.registrationPending && !account.registrationRejected &&
            (account.resetRequestedAt == null || time - account.resetRequestedAt >= RESET_REQUEST_COOLDOWN_MS)) {
          await store.write([["Akun", { ...account, resetRequestedAt: time }]]);
        }
      });
    },

    reviewRegistration(access, id, approve) {
      allow(access, "admin", "bk");
      return serialize(async () => {
        const { Akun } = await store.read("Akun");
        const account = Akun.find((entry) => entry.id === id);
        if (!account) return;
        requireValue(account.role === "student" || account.role === "bk", "Pendaftaran tidak ditemukan.", 404);
        if (access.actor.role === "bk") {
          requireValue(account.role === "student" && account.schoolId === access.actor.schoolId,
            "Pendaftaran berada di luar penugasan Guru BK.", 403);
        }
        requireValue(account.registrationPending, "Pendaftaran ini sudah diputuskan.", 409);
        const { passwordHash, claimed, claimedClass, ...rest } = account;
        if (approve === true) {
          requireValue(account.schoolId, "Pendaftaran belum memiliki sekolah.", 409);
          await store.write([["Akun", { ...rest, passwordHash, registrationPending: false, enabled: true }]]);
          return;
        }
        // Akun yang sudah ada sebelumnya hanya kehilangan password baru; pendaftaran murni dihapus.
        if (claimedClass) rest.classId = null;
        await store.write(claimed ? [["Akun", { ...rest, registrationPending: false }]] : [["Akun", account, "delete"]]);
      });
    },

    resetPassword(access, id) {
      allow(access, "admin", "bk");
      return serialize(async () => {
        const { Akun, Sesi } = await store.read("Akun", "Sesi");
        const account = Akun.find((entry) => entry.id === id);
        requireValue(account && (account.role === "student" || account.role === "bk"), "Akun tidak ditemukan.", 404);
        if (access.actor.role === "bk") {
          requireValue(account.role === "student" && account.schoolId === access.actor.schoolId,
            "Akun berada di luar penugasan Guru BK.", 403);
        }
        requireValue(account.enabled && !account.registrationPending,
          "Setujui atau aktifkan akun ini sebelum mengatur ulang password.", 409);
        const temporaryPassword = Array.from({ length: 10 }, () => TEMP_ALPHABET[randomInt(TEMP_ALPHABET.length)]).join("");
        const { resetRequestedAt, ...rest } = account;
        clearLocksForAccount(account);
        await store.write([["Akun", { ...rest, passwordHash: await hashPassword(temporaryPassword),
          mustChangePassword: true, failedAttempts: 0, lockedUntil: 0 }], ...revoke(Sesi, id)]);
        return { temporaryPassword };
      });
    },

    revokeAccountSessions(access, id) {
      allow(access, "admin", "bk");
      return serialize(async () => {
        const { Akun, Sesi } = await readFresh("Akun", "Sesi");
        const account = Akun.find((entry) => entry.id === id);
        requireValue(account, "Akun tidak ditemukan.", 404);
        if (access.actor.role === "bk") {
          requireValue(account.role === "student" && account.schoolId === access.actor.schoolId,
            "Akun berada di luar penugasan Guru BK.", 403);
        } else {
          requireValue(account.id !== access.actor.id, "Gunakan tombol Keluar untuk mengakhiri sesi Anda sendiri.", 403);
        }
        const changes = revoke(Sesi, id);
        if (changes.length) await store.write(changes);
        return { revoked: changes.length };
      });
    },

    updateStudent(access, id, input, requestedSchoolId) {
      const schoolId = bkSchoolId(access, requestedSchoolId);
      return serialize(async () => {
        await verifyAdminSchool(access, schoolId);
        const { Akun, Kelas } = await readFresh("Akun", "Kelas");
        const student = Akun.find((entry) => entry.id === id && entry.role === "student");
        requireValue(student && student.schoolId === schoolId, "Siswa tidak ditemukan.", 404);
        requireValue(student.enabled && !student.registrationPending && !student.registrationRejected, "Akun siswa belum aktif.", 409);
        let { nis, classId = null } = student;
        if (input.nis !== undefined) {
          nis = input.nis === null ? null : identifierValue(input.nis);
          requireValue(!nis || !Akun.some((entry) => entry.id !== id && sameIdentifier(entry, "student", nis)), "NIS sudah digunakan.", 409);
        }
        if (input.classId !== undefined) {
          requireValue(!input.classId || Kelas.some((entry) => entry.id === input.classId && entry.schoolId === schoolId),
            "Kelas harus berada di sekolah siswa.");
          classId = input.classId || null;
        }
        await store.write([["Akun", { ...student, nis, classId }]]);
      });
    },

    changePassword(access, input) {
      allow(access, "student", "bk");
      return serialize(async () => {
        const { Akun, Sesi } = await store.read("Akun", "Sesi");
        const account = Akun.find((entry) => entry.id === access.actor.id);
        requireValue(account, "Akun tidak ditemukan.", 404);
        passwordValue(input?.newPassword, { nis: account.nis, nip: account.nip, email: account.email });
        requireValue(typeof input.currentPassword === "string" && account.passwordHash &&
          await verifyPassword(input.currentPassword, account.passwordHash), "Password saat ini salah.", 403);
        requireValue(input.newPassword !== input.currentPassword, "Password baru harus berbeda dari password saat ini.");
        clearLocksForAccount(account);
        await store.write([
          ["Akun", { ...account, passwordHash: await hashPassword(input.newPassword), mustChangePassword: false }],
          ...revoke(Sesi, account.id, access.session?.id),
        ]);
      });
    },

    markWelcomeSeen(access) {
      allow(access, "student", "bk", "admin");
      return serialize(async () => {
        const { Akun, Sesi, Consents = [] } = await store.read("Akun", "Sesi", "Consents");
        const account = Akun.find((entry) => entry.id === access.actor.id);
        const session = Sesi.find((entry) => entry.id === access.session?.id);
        requireValue(account && session, "Akun atau sesi tidak ditemukan.", 404);
        const latest = latestConsentFor(Consents, account.id);
        if (session.welcomeSeenAt) {
          return { ...publicAccount(account), welcome_seen_at: session.welcomeSeenAt, ...consentFields(latest, account.role) };
        }
        const seenAt = new Date(now()).toISOString();
        const updatedAccount = { ...account, welcome_seen_at: seenAt };
        const updatedSession = { ...session, welcomeSeenAt: seenAt };
        await store.write([["Akun", updatedAccount], ["Sesi", updatedSession]]);
        return { ...publicAccount(updatedAccount), welcome_seen_at: seenAt, ...consentFields(latest, account.role) };
      });
    },

    updateTutorial(access, input) {
      allow(access, "student", "bk", "admin");
      return serialize(async () => {
        requireValue(typeof input?.hidden === "boolean", "Pilihan visibilitas tutorial tidak valid.");
        const { Akun, Consents = [] } = await store.read("Akun", "Consents");
        const account = Akun.find((entry) => entry.id === access.actor.id);
        requireValue(account, "Akun tidak ditemukan.", 404);
        const updated = {
          ...account,
          tutorial_completed_at: account.tutorial_completed_at || new Date(now()).toISOString(),
          tutorial_hidden: input.hidden,
        };
        await store.write([["Akun", updated]]);
        const latest = latestConsentFor(Consents, account.id);
        return { ...publicAccount(updated), welcome_seen_at: access.session?.welcomeSeenAt ?? null, ...consentFields(latest, account.role) };
      });
    },

    async listConsents(access) {
      allow(access, "student", "bk", "admin");
      const { Consents = [] } = await store.read("Consents");
      const history = Consents
        .filter((entry) => entry.user_id === access.actor.id)
        .sort((a, b) => String(b.accepted_at || "").localeCompare(String(a.accepted_at || "")))
        .map(({ user_id, user_role, consent_version, accepted_at, consent_items }) => ({
          user_id, user_role, consent_version, accepted_at, consent_items: consent_items || {},
        }));
      return { current_version: consentVersion, consents: history };
    },

    saveConsent(access, input) {
      allow(access, "student", "bk", "admin");
      return serialize(async () => {
        requireValue(input && typeof input === "object" && !Array.isArray(input), "Data persetujuan tidak valid.");
        requireValue(input.version === consentVersion, "Versi persetujuan telah diperbarui. Muat ulang halaman untuk meninjau teks terbaru.", 409);
        requireValue(input.items && typeof input.items === "object" && !Array.isArray(input.items), "Pilihan butir persetujuan tidak valid.");
        const { Akun, Sesi } = await store.read("Akun", "Sesi");
        const time = now();
        const account = Akun.find((entry) => entry.id === access.actor.id);
        const session = Sesi.find((entry) => entry.id === access.session?.id && entry.accountId === account?.id);
        requireValue(account?.role === access.actor.role && liveSession(session, time, idleTimeoutMs),
          "Silakan masuk kembali sebelum menyimpan persetujuan.", 401);
        const visibleItems = getConsentItemsForUser(account, time);
        const consentItems = {};
        for (const item of visibleItems) {
          const accepted = input.items[item.id] === true;
          if (item.required) {
            requireValue(accepted, "Semua butir persetujuan wajib harus dicentang terlebih dahulu.");
          }
          consentItems[item.id] = accepted;
        }
        const record = {
          id: randomUUID(),
          user_id: access.actor.id,
          user_role: access.actor.role,
          consent_version: consentVersion,
          accepted_at: new Date(time).toISOString(),
          consent_items: consentItems,
        };
        await store.write([["Consents", record]]);
        return { ...access.actor, ...consentFields(record, access.actor.role) };
      });
    },

    createPasswordSession,

    async startPasswordSession(role, identifier, password, options) {
      return (await createPasswordSession(role, identifier, password, options)).id;
    },

    deleteAccount(access, id, address, { deleteLearningData = false } = {}) {
      allow(access, "admin");
      return serialize(async () => {
        requireValue(typeof deleteLearningData === "boolean", "Pilihan penghapusan data belajar tidak valid.");
        const emailWithoutProfile = emailAddress(address);
        const tablesToRead = ["Akun"];
        if (id) {
          tablesToRead.push("Sesi");
          if (deleteLearningData) tablesToRead.push("Belajar", "Consents");
        }
        const { Akun, Sesi = [], Belajar = [], Consents = [] } = await store.read(...tablesToRead);
        const account = Akun.find((entry) => id ? entry.id === id : entry.email === emailWithoutProfile);
        if (id && !account) return;
        requireValue(id || !account, "Email sudah memiliki profil akun. Muat ulang daftar akun.", 409);
        const email = account?.email ?? emailWithoutProfile;
        requireValue(account ? !email || validEmail(email) : validEmail(email), "Email tidak valid.");
        requireValue(!protectedAccountEmails(access).includes(email) && account?.id !== access.actor.id, "Akun sendiri dan akun Admin dilindungi.", 403);
        if (email) await store.removeEmail(email);
        if (!account) return;
        const changes = [["Akun", account, "delete"], ...revoke(Sesi, id)];
        if (deleteLearningData) {
          for (const entry of Belajar) {
            if (entry.owner === id) changes.push(["Belajar", entry, "delete"]);
          }
          const pseudonym = pseudonymizeUserId(id);
          for (const entry of Consents) {
            if (entry.user_id === id) changes.push(["Consents", { ...entry, user_id: pseudonym }]);
          }
        }
        await store.write(changes);
      });
    },

    createSession,

    async startSession(profile, options) {
      return (await createSession(profile, options)).id;
    },

    endSession(id) {
      if (!id) return;
      return serialize(async () => {
        const { Sesi } = await readFresh("Sesi");
        const session = Sesi.find((entry) => entry.id === id);
        if (session && !session.revokedAt) await store.write([["Sesi", { ...session, revokedAt: now() }]]);
      });
    },

    async classes(access, schoolId) {
      allow(access, "admin");
      const { Kelas } = await store.read("Kelas");
      return Kelas.filter((entry) => entry.schoolId === schoolId).map(({ id, name }) => ({ id, name }));
    },

    saveSchool(access, { name, newClassName = "" }, id) {
      allow(access, "admin");
      return serialize(async () => {
        const className = id ? text(newClassName, 80, false) : "";
        const { Sekolah, Kelas } = await readFresh("Sekolah", ...(className ? ["Kelas"] : []));
        const existing = Sekolah.find((entry) => entry.id === id);
        requireValue(!id || existing, "Sekolah tidak ditemukan.", 404);
        const school = { ...existing, id: id || randomUUID(), name: text(name, 120) };
        const changes = [["Sekolah", school]];
        if (className) changes.push(["Kelas", newClassRecord(Kelas, school.id, className)]);
        await store.write(changes);
      });
    },

    createClass(access, schoolId, { name }) {
      allow(access, "admin");
      return serialize(async () => {
        const { Sekolah, Kelas } = await readFresh("Sekolah", "Kelas");
        requireValue(Sekolah.some((entry) => entry.id === schoolId), "Sekolah tidak ditemukan.", 404);
        await store.write([["Kelas", newClassRecord(Kelas, schoolId, text(name, 80))]]);
      });
    },

    saveAccount(access, input, id) {
      allow(access, "admin");
      return serialize(async () => {
        const { Akun, Sesi, Sekolah } = await readFresh("Akun", "Sesi", "Sekolah");
        const previous = Akun.find((entry) => entry.id === id);
        requireValue(!id || previous, "Akun tidak ditemukan.", 404);
        requireValue(!previous?.registrationRejected || (input.approveRejected === true && input.enabled === true),
          "Pendaftaran sudah ditolak. Buka kembali profil untuk meninjaunya.", 409);
        const registration = previous?.registrationPending || previous?.registrationRejected;
        const role = input.role ?? previous?.role;
        requireValue(ROLES.includes(role), "Peran tidak valid.");
        const email = previous?.email || emailAddress(input.email);
        requireValue(role === "admin" ? validEmail(email) : !email || validEmail(email), "Masukkan alamat email Google yang valid untuk Admin.");
        requireValue(previous || !email || email !== master, "Akun Admin dibuat melalui login Google.", 403);
        requireValue(!email || !Akun.some((entry) => entry.id !== id && entry.email === email), "Profil email sudah ada.", 409);
        const fullName = text(input.fullName ?? previous?.fullName, 120);
        // KEBIJAKAN: pembuatan dan promosi Admin memerlukan izin email yang sudah tercatat.
        requireValue(role !== "admin" || (await store.emails({ fresh: true })).has(email),
          "Tambahkan email ke tab Email sebelum memberikan peran Admin.");
        requireValue(!registration || role === previous.role, "Peran pendaftaran tidak dapat diubah.");
        const schoolId = schoolRole(role) ? input.schoolId ?? previous?.schoolId : null;
        requireValue(schoolId === null || Sekolah.some((entry) => entry.id === schoolId), "Pilih sekolah yang valid.");
        requireValue(!schoolRole(role) || schoolId, "Guru BK dan siswa memerlukan sekolah.");
        const identifiers = {};
        for (const [kind, field] of Object.entries(identifierField)) {
          const raw = role === kind ? text(input[field] ?? previous?.[field] ?? "", 30, false) : "";
          const code = raw ? identifierValue(raw) : "";
          requireValue(!code || !Akun.some((entry) => entry.id !== id && sameIdentifier(entry, kind, code)),
            `${field.toUpperCase()} sudah digunakan.`, 409);
          identifiers[field] = code;
        }
        const enabled = input.enabled ?? previous?.enabled ?? true;
        requireValue(typeof enabled === "boolean", "Status izin login tidak valid.");
        const classId = role === "student" && previous?.schoolId === schoolId ? previous?.classId || null : null;
        const account = { ...previous, id: id || randomUUID(), email: email || undefined, fullName, role, schoolId, classId, ...identifiers, enabled,
          welcome_seen_at: previous?.welcome_seen_at ?? null,
          tutorial_completed_at: previous?.tutorial_completed_at ?? null,
          tutorial_hidden: previous?.tutorial_hidden === true };
        if (previous?.registrationPending && enabled) account.registrationPending = false;
        if (previous?.registrationRejected && enabled) account.registrationRejected = false;
        if (enabled) {
          delete account.claimed;
          delete account.claimedClass;
        }
        const shouldRevoke = Boolean(id && (!enabled || !ROLES.includes(previous.role) || previous.role !== role || previous.schoolId !== schoolId));
        await store.write([["Akun", account], ...(shouldRevoke ? revoke(Sesi, id) : [])]);
      });
    },

    setClass(access, studentId, { classId }) {
      allow(access, "admin");
      return serialize(async () => {
        const { Akun, Kelas } = await store.read("Akun", "Kelas");
        const student = Akun.find((entry) => entry.id === studentId && entry.role === "student");
        requireValue(student, "Siswa tidak ditemukan.", 404);
        requireValue(student.enabled && !student.registrationPending && !student.registrationRejected, "Akun siswa belum aktif.", 409);
        requireValue(classId === null || Kelas.some((entry) => entry.id === classId && entry.schoolId === student.schoolId), "Kelas harus berada di sekolah siswa.");
        await store.write([["Akun", { ...student, classId }]]);
      });
    },

    async learning(access, preview = false) {
      const owner = learningOwner(access, preview);
      const { Kelas = [], Belajar } = await store.read("Belajar", ...(preview ? [] : ["Kelas"]));
      const grade = Kelas.find((entry) => entry.id === access.actor.classId && entry.schoolId === access.actor.schoolId);
      return { kelas: preview ? "Pratinjau Admin" : grade?.name || "Belum Memiliki Kelas",
        data: learningData(Belajar.filter((entry) => entry.owner === owner), now()) };
    },

    async profile(access) {
      const { actor } = access;
      if (!actor.schoolId) {
        return { schoolName: "", kelas: actor.role === "student" ? "Belum memiliki kelas" : "", activeTimer: null };
      }
      const tabs = actor.role === "student" ? ["Sekolah", "Kelas", "Belajar"] : ["Sekolah"];
      const { Sekolah = [], Kelas = [], Belajar = [] } = await store.read(...tabs);
      const school = Sekolah.find((entry) => entry.id === actor.schoolId);
      const grade = actor.role === "student"
        ? Kelas.find((entry) => entry.id === actor.classId && entry.schoolId === actor.schoolId)
        : null;
      const timer = actor.role === "student"
        ? Belajar.find((entry) => entry.owner === actor.id && entry.kind === "focusTimer")
        : null;
      return {
        schoolName: school?.name || "",
        kelas: actor.role === "student" ? (grade?.name || "Belum memiliki kelas") : "",
        activeTimer: timer ? {
          durationMinutes: timer.durationMinutes,
          deadline: timer.deadline,
          remainingMs: timer.remainingMs,
          serverNow: now(),
        } : null,
      };
    },

    updateLearning(access, input, preview = false) {
      const owner = learningOwner(access, preview);
      return serialize(async () => {
        const { Akun, Belajar } = await store.read("Akun", "Belajar");
        requireValue(Akun.some((account) => account.id === access.actor.id), "Akun tidak ditemukan.", 401);
        const own = Belajar.filter((entry) => entry.owner === owner);
        const time = now();
        const timestamp = new Date(time).toISOString();
        const create = (kind, fields) => ({ id: fields.id || randomUUID(), owner, kind, createdAt: timestamp, ...fields });
        const taskFields = ({ title, priority }) => {
          requireValue(PRIORITIES.includes(priority), "Prioritas tidak valid.");
          return { title: text(title, 300), priority };
        };
        let importReport;
        let changes;
        switch (input.action) {
          case "addTask": changes = [create("task", { ...taskFields(input), completed: false })]; break;
          case "importTasks": {
            requireValue(input.preview === undefined || typeof input.preview === "boolean", "Pilihan pratinjau tidak valid.");
            const seen = new Set(own.filter(({ kind }) => kind === "task").flatMap((entry) => [taskKey(entry), entry.importKey]));
            const result = importRows(input.tasks, seen, (entry) => {
              requireValue(typeof entry.completed === "boolean", "Status harus Selesai atau Belum Selesai.");
              const fields = taskFields(entry);
              return create("task", { ...fields, importKey: taskKey(fields), completed: entry.completed,
                completedAt: entry.completed ? timestamp : null, sourceDate: text(entry.sourceDate ?? "", 60, false) });
            }, taskKey);
            changes = input.preview === true ? [] : result.records;
            importReport = result.report;
            break;
          }
          case "toggleTask":
          case "editTask":
          case "deleteTask": {
            const previous = own.find((entry) => entry.kind === "task" && entry.id === input.id);
            requireValue(previous, "Tugas tidak ditemukan.", 404);
            if (input.action === "deleteTask") {
              changes = previous.deleted ? [] : [{ ...previous, deleted: true }];
              break;
            }
            requireValue(!previous.deleted, "Tugas tidak ditemukan.", 404);
            if (input.action === "editTask") changes = [{ ...previous, ...taskFields(input), updatedAt: timestamp }];
            else {
              requireValue(typeof input.completed === "boolean", "Status tugas tidak valid.");
              changes = input.completed === previous.completed ? [] : [{
                ...previous, completed: input.completed, completedAt: input.completed ? timestamp : null, updatedAt: timestamp,
              }];
            }
            break;
          }
          case "startFocus":
          case "pauseFocus":
          case "resumeFocus":
          case "resetFocus":
          case "recordFocus":
            changes = updateTimer(input, own, time, create, owner);
            break;
          case "saveReflection":
            changes = [create("reflection", { learned: text(input.learned, 3000), feeling: text(input.feeling, 3000), improvement: text(input.improvement, 3000) })];
            break;
          case "saveBarriers": {
            requireValue(Array.isArray(input.barrierIds) && input.barrierIds.length <= BARRIERS.length &&
              input.barrierIds.every((id) => BARRIERS.includes(id)), "Pilihan hambatan tidak valid.");
            const selectedBarriers = [...new Set(input.barrierIds)];
            const previous = own.find((entry) => entry.kind === "barriers");
            changes = [previous ? { ...previous, selectedBarriers, updatedAt: timestamp } : create("barriers", { selectedBarriers })];
            break;
          }
          default: throw new AppError(400, "Tindakan belajar tidak valid.");
        }
        await store.write(changes.map((entry) => ["Belajar", entry]));
        const updated = new Map(own.map((entry) => [entry.id, entry]));
        for (const entry of changes) updated.set(entry.id, entry);
        const focusExpired = input.action === "recordFocus" && updated.get(input.id)?.discardedAsLate === true;
        return { ...learningData([...updated.values()], now()), ...(importReport ? { importReport } : {}), ...(focusExpired ? { focusExpired } : {}) };
      });
    },
  };
}
