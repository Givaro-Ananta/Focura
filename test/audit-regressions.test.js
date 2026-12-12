import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomBytes, randomUUID } from "node:crypto";
import { APP_CONFIG } from "../src/constants/config.js";
import { CONSENT_VERSION, hasValidConsent } from "../src/constants/consent.js";
import { getNextOnboardingStep, isTutorialPending, ONBOARDING_ROUTES } from "../src/constants/onboarding.js";
import { createFocura, hashPassword } from "../src/server/focura.js";

const PASSWORD = "Password123!";
const passwordHash = await hashPassword(PASSWORD);
const newDevice = () => ({ deviceHash: randomBytes(32).toString("hex") });
const googleProfile = (account) => ({ email: account.email, email_verified: true, sub: "google-" + account.id });

export function createAuditFixture({ ioDelayMs = 0, demo = false, consentVersion = CONSENT_VERSION } = {}) {
  const account = (id, role, schoolId, classId, extra = {}) => ({
    id, role, schoolId, classId, fullName: `Nama ${id}`, email: `${id}@example.test`, enabled: true,
    ...(role === "student" ? { nis: `nis-${id}`, passwordHash } : {}),
    ...(role === "bk" ? { nip: `nip-${id}`, passwordHash } : {}),
    ...extra,
  });
  const admin = account("admin", "admin", null, null);
  const bkA = account("bk-a", "bk", "school-a", null);
  const bkB = account("bk-b", "bk", "school-b", null);
  const studentA = account("siswa-a", "student", "school-a", "class-a1");
  const studentA2 = account("siswa-a2", "student", "school-a", "class-a1");
  const studentB = account("siswa-b", "student", "school-b", "class-b1");

  const tables = {
    Akun: [admin, bkA, bkB, studentA, studentA2, studentB],
    Sekolah: [
      { id: "school-a", name: "SMAN 1 Uji" },
      { id: "school-b", name: "SMAN 2 Uji" },
    ],
    Kelas: [
      { id: "class-a1", schoolId: "school-a", name: "X IPA 1" },
      { id: "class-b1", schoolId: "school-b", name: "X IPA 1" },
    ],
    Sesi: [],
    Belajar: [],
    Modul: [],
    Angket: [],
    Consents: [],
  };
  const emails = new Set(tables.Akun.map((a) => a.email));
  let clock = 1_790_000_000_000;
  const delay = () => (ioDelayMs ? new Promise((r) => setTimeout(r, ioDelayMs)) : Promise.resolve());

  const store = {
    async emails() {
      await delay();
      return new Set(emails);
    },
    async addEmail(email) {
      await delay();
      emails.add(email);
    },
    async removeEmail(email) {
      await delay();
      emails.delete(email);
    },
    async read(...names) {
      await delay();
      return Object.fromEntries(names.map((n) => [n, structuredClone(tables[n] || [])]));
    },
    async write(changes) {
      await delay();
      for (const [name, record, op] of changes) {
        const idx = tables[name].findIndex((e) => e.id === record.id);
        if (op === "delete") {
          if (idx >= 0) tables[name].splice(idx, 1);
        } else if (idx < 0) {
          tables[name].push(structuredClone(record));
        } else {
          tables[name][idx] = structuredClone(record);
        }
      }
    },
  };

  const service = createFocura(store, { now: () => clock, masterEmail: admin.email, demo, consentVersion });
  const login = async (entry, password = PASSWORD, device = newDevice()) => {
    const cur = tables.Akun.find((a) => a.id === entry.id) || entry;
    const sid = cur.role !== "admin"
      ? await service.startPasswordSession(cur.role, cur.nis || cur.nip, password, device)
      : await service.startSession(googleProfile(cur), device);
    return { sid, ctx: await service.context(sid) };
  };

  return {
    store,
    service,
    tables,
    emails,
    admin,
    bkA,
    bkB,
    studentA,
    studentA2,
    studentB,
    login,
    now: () => clock,
    advanceTime: (ms) => { clock += ms; },
  };
}

// ============================================================================
// KELOMPOK A: Privasi dan guard persetujuan (F-01, F-02, F-03)
// ============================================================================

test("[F-01] Tautan konsultasi tetap global (ditunda mode demo) dan ditandai komentar DEMO", () => {
  assert.equal(APP_CONFIG.consultationFormUrl, "https://forms.gle/SNFh7o8WdDHCGU8XA");
  const configSource = readFileSync(new URL("../src/constants/config.js", import.meta.url), "utf8");
  assert.match(configSource, /\/\/ DEMO: satu URL global untuk semua sekolah/);
});

test("[F-02] Urutan onboarding adalah selamat datang -> persetujuan -> tutorial -> beranda", async () => {
  const { service, login, studentA, bkA } = createAuditFixture();
  const stu = await login(studentA);

  assert.equal(getNextOnboardingStep(stu.ctx.actor), ONBOARDING_ROUTES.welcome);
  const welcomed = await service.markWelcomeSeen(stu.ctx);
  assert.equal(isTutorialPending(welcomed), true);
  assert.equal(getNextOnboardingStep(welcomed), ONBOARDING_ROUTES.consent);

  const consented = await service.saveConsent(await service.context(stu.sid), {
    version: CONSENT_VERSION,
    items: {
      data_processing: true,
      data_visibility: true,
      usage_rules: true,
      anonymized_evaluation: true,
      parental_notice: true,
    },
  });
  assert.equal(hasValidConsent(consented), true);
  assert.equal(getNextOnboardingStep(consented), ONBOARDING_ROUTES.tutorial);

  const done = await service.updateTutorial(await service.context(stu.sid), { hidden: false });
  assert.equal(getNextOnboardingStep(done), "/");

  // Guru BK mengikuti urutan yang sama: welcome -> consent -> tutorial -> /bk
  const bk = await login(bkA);
  const bkWelcomed = await service.markWelcomeSeen(bk.ctx);
  assert.equal(getNextOnboardingStep(bkWelcomed), ONBOARDING_ROUTES.consent);
  const bkConsented = await service.saveConsent(await service.context(bk.sid), {
    version: CONSENT_VERSION,
    items: {
      data_processing: true,
      data_visibility: true,
      usage_rules: true,
      anonymized_evaluation: true,
    },
  });
  assert.equal(getNextOnboardingStep(bkConsented), ONBOARDING_ROUTES.tutorial);
  const bkDone = await service.updateTutorial(await service.context(bk.sid), { hidden: false });
  assert.equal(getNextOnboardingStep(bkDone), "/bk");
});

test("[F-02] Guard API menolak GET/POST non-onboarding sebelum welcome dan sebelum persetujuan walau tutorial pending", async () => {
  const { createApiHandler } = await import("../src/server/api-handler.js");
  const { service, login, bkA, studentA } = createAuditFixture();
  const bk = await login(bkA);
  const stu = await login(studentA);

  const callApi = async (sid, method, path, body) => {
    const handler = createApiHandler({
      focura: service,
      getToken: async () => (sid ? { focuraSessionId: sid } : null),
      nextAuthSecret: "test-secret",
    });
    const req = new Request(`https://focura.test/api/${path}`, {
      method,
      headers: {
        origin: "https://focura.test",
        ...(body !== undefined ? { "content-type": "application/json" } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const res = await handler(req, { params: Promise.resolve({ focura: path.split("/") }) });
    return { status: res.status, body: await res.json() };
  };

  // Sebelum welcome_seen_at -> 403 WelcomeRequired pada non-onboarding
  const bkBeforeWelcome = await callApi(bk.sid, "GET", "bk/students");
  assert.equal(bkBeforeWelcome.status, 403);
  assert.equal(bkBeforeWelcome.body.code, "WelcomeRequired");

  // Endpoint welcome tetap diizinkan
  const bkWelcome = await callApi(bk.sid, "POST", "me/welcome", {});
  assert.equal(bkWelcome.status, 200);
  const stuWelcome = await callApi(stu.sid, "POST", "me/welcome", {});
  assert.equal(stuWelcome.status, 200);

  // Setelah welcome tetapi sebelum persetujuan (isTutorialPending === true):
  // seluruh GET/POST non-onboarding dan me/tutorial wajib ditolak 403 ConsentRequired
  for (const [sid, path] of [
    [bk.sid, "bk/students"],
    [bk.sid, "bk/summary"],
    [stu.sid, "me/learning"],
    [stu.sid, "me/modules"],
  ]) {
    const res = await callApi(sid, "GET", path);
    assert.equal(res.status, 403, `GET /api/${path} wajib ditolak sebelum persetujuan`);
    assert.equal(res.body.code, "ConsentRequired");
  }
  const tutorialBeforeConsent = await callApi(stu.sid, "POST", "me/tutorial", { hidden: false });
  assert.equal(tutorialBeforeConsent.status, 403);
  assert.equal(tutorialBeforeConsent.body.code, "ConsentRequired");

  // Setelah persetujuan disimpan, endpoint GET diizinkan walau tutorial masih pending
  const consentRes = await callApi(bk.sid, "POST", "me/consent", {
    version: CONSENT_VERSION,
    items: { data_processing: true, data_visibility: true, usage_rules: true, anonymized_evaluation: true },
  });
  assert.equal(consentRes.status, 200);
  const bkStudentsOk = await callApi(bk.sid, "GET", "bk/students");
  assert.equal(bkStudentsOk.status, 200);
});

test("[F-02] Guard halaman server me-redirect /profil, /bk/siswa, /tutorial, dan / ke /persetujuan sebelum persetujuan", async () => {
  const { getPageGuardRedirect } = await import("../src/server/guards.js");
  const bkBeforeConsent = {
    role: "bk",
    welcome_seen_at: "2026-12-12T08:00:00.000Z",
    tutorial_completed_at: null,
    tutorial_hidden: false,
    consent_accepted_at: null,
    consent_version: null,
  };
  assert.equal(isTutorialPending(bkBeforeConsent), true);
  assert.equal(getPageGuardRedirect(bkBeforeConsent, { workspace: "bk", section: "siswa" }), "/persetujuan");
  assert.equal(getPageGuardRedirect(bkBeforeConsent, { page: "profil" }), "/persetujuan");
  assert.equal(getPageGuardRedirect(bkBeforeConsent, { page: "tutorial" }), "/persetujuan");

  const stuBeforeConsent = { ...bkBeforeConsent, role: "student" };
  assert.equal(getPageGuardRedirect(stuBeforeConsent, {}), "/persetujuan");
  assert.equal(getPageGuardRedirect(stuBeforeConsent, { page: "profil" }), "/persetujuan");
  assert.equal(getPageGuardRedirect(stuBeforeConsent, { page: "tutorial" }), "/persetujuan");
});

test("[F-03] bkSummary mengecualikan siswa tanpa izin anonymized_evaluation dari statistik agregat namun mempertahankan daftar siswa BK", async () => {
  const { service, login, studentA, studentA2, bkA, admin } = createAuditFixture();
  const stu1 = await login(studentA);
  const stu2 = await login(studentA2);
  const bk = await login(bkA);
  const adm = await login(admin);

  // studentA MENOLAK anonymized_evaluation; studentA2 MENYETUJUI
  await service.saveConsent(stu1.ctx, {
    version: CONSENT_VERSION,
    items: {
      data_processing: true,
      data_visibility: true,
      usage_rules: true,
      anonymized_evaluation: false,
      parental_notice: true,
    },
  });
  await service.saveConsent(stu2.ctx, {
    version: CONSENT_VERSION,
    items: {
      data_processing: true,
      data_visibility: true,
      usage_rules: true,
      anonymized_evaluation: true,
      parental_notice: true,
    },
  });

  await service.updateLearning(stu1.ctx, { action: "saveBarriers", barrierIds: ["hp", "tunda"] });
  await service.updateLearning(stu1.ctx, { action: "saveReflection", learned: "A", feeling: "B", improvement: "C" });
  const t1 = await service.updateLearning(stu1.ctx, { action: "addTask", title: "T1", priority: "Tinggi" });
  await service.updateLearning(stu1.ctx, { action: "toggleTask", id: t1.tasks[0].id, completed: true });

  await service.updateLearning(stu2.ctx, { action: "saveBarriers", barrierIds: ["waktu"] });
  await service.updateLearning(stu2.ctx, { action: "saveReflection", learned: "D", feeling: "E", improvement: "F" });

  for (const summary of [await service.bkSummary(bk.ctx), await service.bkSummary(adm.ctx, "school-a")]) {
    assert.equal(summary.totals.students, 2);
    assert.deepEqual(summary.evaluationConsent, { consented: 1, total: 2 });
    assert.equal(summary.barrierRespondents, 1);
    assert.equal(summary.barriers.hp, 0, "Hambatan siswa yang menolak anonymized_evaluation tidak boleh masuk agregat");
    assert.equal(summary.barriers.tunda, 0);
    assert.equal(summary.barriers.waktu, 1);
    assert.equal(summary.totals.doneTasks, 0);
    assert.equal(summary.totals.reflectionCount, 1);
    assert.equal(summary.totals.activeLearners, 1);
  }

  // Daftar siswa individual untuk layanan BK tetap mencakup keduanya
  const directory = await service.bkStudents(bk.ctx);
  assert.equal(directory.students.length, 2);
  const row1 = directory.students.find((s) => s.id === studentA.id);
  assert.equal(row1.doneTasks, 1);
  assert.equal(row1.reflectionCount, 1);
});

// ============================================================================
// KELOMPOK B: Sesi, password, hak hapus data (F-04, F-06, F-07, F-08, F-11, B7)
// ============================================================================

test("[F-04] deleteAccount mendukung hapus data belajar permanen dan pseudonimisasi Consents", async () => {
  const { service, login, admin, studentA, studentA2, tables } = createAuditFixture();
  const stu1 = await login(studentA);
  const stu2 = await login(studentA2);
  const adm = await login(admin);

  const consentPayload = {
    version: CONSENT_VERSION,
    items: {
      data_processing: true,
      data_visibility: true,
      usage_rules: true,
      anonymized_evaluation: false,
      parental_notice: true,
    },
  };
  await service.saveConsent(stu1.ctx, consentPayload);
  await service.saveConsent(stu2.ctx, consentPayload);
  await service.updateLearning(stu1.ctx, { action: "saveReflection", learned: "Privat 1", feeling: "Tenang", improvement: "Fokus" });
  await service.updateLearning(stu2.ctx, { action: "saveReflection", learned: "Privat 2", feeling: "Tenang", improvement: "Fokus" });

  // Opsi 1: hapus akun saja -> Belajar tetap tersimpan
  await service.deleteAccount(adm.ctx, studentA2.id, undefined, { deleteLearningData: false });
  assert.equal(tables.Akun.some((a) => a.id === studentA2.id), false);
  assert.equal(tables.Belajar.filter((r) => r.owner === studentA2.id).length, 1);

  // Opsi 2: hapus akun beserta seluruh catatan belajar -> Belajar terhapus & Consents dipseudonimkan
  await service.deleteAccount(adm.ctx, studentA.id, undefined, { deleteLearningData: true });
  assert.equal(tables.Akun.some((a) => a.id === studentA.id), false);
  assert.equal(tables.Belajar.filter((r) => r.owner === studentA.id).length, 0);
  assert.equal(tables.Consents.filter((c) => c.user_id === studentA.id).length, 0);
  const pseudoConsent = tables.Consents.find((c) => String(c.user_id).startsWith("anon-"));
  assert.ok(pseudoConsent, "Bukti persetujuan harus dipertahankan dengan user_id terpseudonim");
  assert.equal(pseudoConsent.consent_version, CONSENT_VERSION);
});

test("[F-06] changePassword mencabut sesi perangkat lain tetapi mempertahankan sesi aktif yang mengganti password", async () => {
  const { service, login, studentA, tables, now } = createAuditFixture();
  const current = await login(studentA);
  // Simulasikan sesi perangkat kedua yang sudah ada sebelumnya di tabel Sesi
  const otherSid = "legacy-other-session";
  tables.Sesi.push({
    id: otherSid,
    accountId: studentA.id,
    startedAt: now() - 60_000,
    lastSeenAt: now() - 60_000,
    expiresAt: now() + 3_600_000,
    welcomeSeenAt: null,
  });

  await service.changePassword(current.ctx, {
    currentPassword: PASSWORD,
    newPassword: "PasswordBaru987!",
  });

  // Sesi saat ini tetap hidup, sesi lain dicabut
  assert.equal((await service.context(current.sid)).actor.id, studentA.id);
  await assert.rejects(service.context(otherSid), { status: 401 });
});

test("[F-06] Rate limit tidak tertipu X-Forwarded-For palsu dan mengunci per kombinasi akun+IP tanpa enumerasi", async () => {
  const { clientConnection, resolveClientIp, createRateLimiter } = await import("../src/server/rate-limit.js");

  // Default TRUSTED_PROXY_COUNT=0 mengabaikan X-Forwarded-For dari klien
  const reqSpoof1 = new Request("https://focura.test/api/public/forgot", {
    method: "POST",
    headers: { "x-forwarded-for": "1.1.1.1" },
  });
  const reqSpoof2 = new Request("https://focura.test/api/public/forgot", {
    method: "POST",
    headers: { "x-forwarded-for": "2.2.2.2" },
  });
  assert.equal(resolveClientIp(reqSpoof1, { trustedProxyCount: 0 }), "direct");
  assert.equal(resolveClientIp(reqSpoof2, { trustedProxyCount: 0 }), "direct");
  assert.equal(clientConnection.run("192.0.2.15", () => resolveClientIp(reqSpoof1, { trustedProxyCount: 0 })), "192.0.2.15");
  assert.equal(clientConnection.run("192.0.2.15", () => resolveClientIp(reqSpoof1, { trustedProxyCount: 2 })), "192.0.2.15");

  // Dengan TRUSTED_PROXY_COUNT=1, ambil entri paling kanan yang ditambahkan proxy (bukan paling kiri dari klien)
  const reqBehindProxy = new Request("https://focura.test/api/public/forgot", {
    method: "POST",
    headers: { "x-forwarded-for": "9.9.9.9, 203.0.113.42" },
  });
  assert.equal(resolveClientIp(reqBehindProxy, { trustedProxyCount: 1 }), "203.0.113.42");

  // Rate limiter per-IP berfungsi
  const limiter = createRateLimiter({ max: 2, windowMs: 60_000, trustedProxyCount: 1 });
  assert.equal(limiter.isLimited(reqBehindProxy), false);
  assert.equal(limiter.isLimited(reqBehindProxy), false);
  assert.equal(limiter.isLimited(reqBehindProxy), true);

  // Kunci per (akun + IP) tidak memblokir login dari IP sah lain, dan password salah tidak membocorkan status kunci/pending/disabled
  const { service, studentA, tables } = createAuditFixture();
  for (let i = 0; i < 5; i++) {
    await assert.rejects(
      service.startPasswordSession("student", studentA.nis, "SalahTerus99", { clientIp: "198.51.100.10" }),
      (err) => err.status === 401 && err.code === "InvalidCredentials",
    );
  }
  // Percobaan salah ke-6 dari IP penyerang tetap 401 generik (tidak membocorkan status kunci)
  await assert.rejects(
    service.startPasswordSession("student", studentA.nis, "SalahTerus99", { clientIp: "198.51.100.10" }),
    (err) => err.status === 401 && err.code === "InvalidCredentials",
  );
  // Password benar dari IP penyerang yang terkunci ditolak 429 AccountLocked
  await assert.rejects(
    service.startPasswordSession("student", studentA.nis, PASSWORD, { clientIp: "198.51.100.10" }),
    (err) => err.status === 429 && err.code === "AccountLocked",
  );
  // Siswa sah dari IP berbeda tetap bisa masuk tanpa terkena DoS
  const legitSid = await service.startPasswordSession("student", studentA.nis, PASSWORD, { clientIp: "203.0.113.77" });
  assert.equal((await service.context(legitSid)).actor.id, studentA.id);

  // Akun pending dengan password SALAH harus tetap 401 generik (bukan 409 RegistrationPending)
  tables.Akun.push({
    id: "pending-enum",
    role: "student",
    schoolId: "school-a",
    classId: null,
    fullName: "Calon Siswa",
    nis: "nis-pending-1",
    passwordHash,
    enabled: false,
    registrationPending: true,
  });
  await assert.rejects(
    service.startPasswordSession("student", "nis-pending-1", "SalahJuga99"),
    (err) => err.status === 401 && err.code === "InvalidCredentials",
  );
  // Baru setelah password BENAR, status RegistrationPending ditampilkan
  await assert.rejects(
    service.startPasswordSession("student", "nis-pending-1", PASSWORD),
    (err) => err.status === 409 && err.code === "RegistrationPending",
  );
});

test("[B7] Touch lastSeenAt yang bersamaan hemat penulisan dan tidak menghidupkan sesi yang dicabut", async () => {
  const { service, login, studentA, tables, advanceTime, store } = createAuditFixture();
  const { sid } = await login(studentA);
  delete tables.Sesi[0].lastSeenAt;
  tables.Sesi[0].startedAt = String(tables.Sesi[0].startedAt);
  tables.Sesi[0].expiresAt = String(tables.Sesi[0].expiresAt);
  const write = store.write;
  let writes = 0;
  store.write = async (changes) => {
    writes++;
    await write(changes);
  };
  advanceTime(119_999);
  await service.context(sid);
  assert.equal(writes, 0);
  advanceTime(1);
  await Promise.all([service.context(sid), service.context(sid), service.context(sid)]);
  assert.equal(writes, 1);
  advanceTime(2 * 60_000);
  const revoke = service.endSession(sid);
  await assert.rejects(service.context(sid), { status: 401 });
  await revoke;
  assert.equal(writes, 2);
  assert.ok(tables.Sesi[0].revokedAt);
});

test("[F-07] next.config.js menetapkan HTTP security headers dan iframe modul memakai atribut sandbox", async () => {
  const { default: nextConfig } = await import("../next.config.js");
  assert.equal(typeof nextConfig.headers, "function");
  const headerRules = await nextConfig.headers();
  const globalHeaders = Object.fromEntries(headerRules[0].headers.map((h) => [h.key, h.value]));
  assert.equal(globalHeaders["X-Frame-Options"], "DENY");
  assert.equal(globalHeaders["X-Content-Type-Options"], "nosniff");
  assert.equal(globalHeaders["Referrer-Policy"], "strict-origin-when-cross-origin");
  assert.match(globalHeaders["Permissions-Policy"], /camera=\(\)/);
  assert.match(globalHeaders["Content-Security-Policy"] || globalHeaders["Content-Security-Policy-Report-Only"], /drive\.google\.com/);

  const templateHtml = readFileSync(new URL("../src/templates/index.html", import.meta.url), "utf8");
  assert.match(templateHtml, /id="module-preview-frame"[^>]*sandbox="allow-scripts allow-same-origin allow-popups"/);
});

test("[F-08] Guard halaman server memblokir lintas peran dan saveAccount mencabut sesi saat peran/sekolah berubah", async () => {
  const { getPageGuardRedirect } = await import("../src/server/guards.js");
  const consentedStudent = {
    role: "student",
    welcome_seen_at: "2026-12-12T08:00:00.000Z",
    consent_version: CONSENT_VERSION,
    consent_accepted_at: "2026-12-12T08:01:00.000Z",
  };
  const consentedBk = { ...consentedStudent, role: "bk" };
  const consentedAdmin = { ...consentedStudent, role: "admin" };

  assert.equal(getPageGuardRedirect(consentedStudent, { workspace: "admin" }), "/");
  assert.equal(getPageGuardRedirect(consentedStudent, { workspace: "bk", section: "siswa" }), "/");
  assert.equal(getPageGuardRedirect(consentedBk, { workspace: "admin" }), "/bk");
  assert.equal(getPageGuardRedirect(consentedBk, { workspace: "bk", section: "siswa" }), null);
  assert.equal(getPageGuardRedirect(consentedAdmin, { workspace: "bk", section: "siswa" }), null);
  assert.equal(getPageGuardRedirect(consentedAdmin, { workspace: "admin" }), null);

  const { service, login, admin, bkA } = createAuditFixture();
  const bk = await login(bkA);
  const adm = await login(admin);

  // Ubah sekolah penugasan Guru BK -> sesi lama dicabut
  await service.saveAccount(adm.ctx, { schoolId: "school-b" }, bkA.id);
  await assert.rejects(service.context(bk.sid), { status: 401 });

  // Login baru lalu turunkan peran ke student -> sesi baru juga dicabut
  const bk2 = await login(bkA);
  await service.saveAccount(adm.ctx, { role: "student", schoolId: "school-b", nis: "nis-ex-bk" }, bkA.id);
  await assert.rejects(service.context(bk2.sid), { status: 401 });
});

test("[F-11] Kebijakan password menolak spasi, password umum, serta NIS/NIP/email dan teks persetujuan sesuai peran", async () => {
  const { getConsentItemsForUser } = await import("../src/constants/consent.js");
  const { service, login, studentA } = createAuditFixture();
  const stu = await login(studentA);

  for (const weak of ["        ", "   abc  ", "12345678", "password", "qwerty123", studentA.nis, studentA.email]) {
    await assert.rejects(
      service.changePassword(stu.ctx, { currentPassword: PASSWORD, newPassword: weak }),
      { status: 400 },
      `Password lemah "${weak}" seharusnya ditolak`,
    );
  }

  const studentItems = getConsentItemsForUser({ role: "student" });
  const bkItems = getConsentItemsForUser({ role: "bk" });
  const adminItems = getConsentItemsForUser({ role: "admin" });
  assert.equal(studentItems.some((i) => i.id === "parental_notice"), true);
  assert.equal(bkItems.some((i) => i.id === "parental_notice"), false);
  assert.equal(adminItems.some((i) => i.id === "parental_notice"), false);
  assert.doesNotMatch(bkItems.map((i) => i.description).join(" "), /Guru BK di sekolah saya dapat melihat/);
  assert.doesNotMatch(adminItems.map((i) => i.description).join(" "), /Guru BK di sekolah saya dapat melihat/);
});

test("[B7] Satu sesi aktif per akun: tolak perangkat kedua, aman terhadap kredensial salah, logout, idle, balapan, BK/Admin, dan demo", async () => {
  const { SESSION_IDLE_MS } = await import("../src/server/focura.js");
  const { service, login, studentA, studentB, bkA, admin, tables, advanceTime } = createAuditFixture();

  // 1. Login pertama berhasil; login kedua dari perangkat berbeda ditolak 409 SessionActive & sesi pertama tetap valid
  const first = await login(studentA);
  const rowCount = tables.Sesi.length;
  await assert.rejects(
    service.startPasswordSession("student", studentA.nis, PASSWORD, newDevice()),
    (err) => err.status === 409 && err.code === "SessionActive" && err.retryAfterMinutes === 10,
  );
  assert.equal(tables.Sesi.length, rowCount);
  assert.equal((await service.context(first.sid)).actor.id, studentA.id);
  // failedAttempts tidak bertambah akibat SessionActive
  assert.equal(tables.Akun.find((a) => a.id === studentA.id).failedAttempts || 0, 0);

  // 2. Tab kedua dengan JWT/sessionId yang sama tetap valid
  const sameTab2 = await service.context(first.sid);
  assert.equal(sameTab2.actor.id, studentA.id);

  // 3. Kredensial salah saat ada sesi aktif tetap 401 generik (tidak bocorkan SessionActive)
  await assert.rejects(
    service.startPasswordSession("student", studentA.nis, "PasswordSalah99"),
    (err) => err.status === 401 && err.code === "InvalidCredentials",
  );
  assert.equal(tables.Sesi.length, rowCount);

  // 4. Setelah logout, login baru diterima
  await service.endSession(first.sid);
  await assert.rejects(service.context(first.sid), { status: 401 });
  const second = await login(studentA);
  assert.equal((await service.context(second.sid)).actor.id, studentA.id);

  // 5. Setelah melewati batas idle, login baru diterima & sesi lama dicabut
  advanceTime(SESSION_IDLE_MS + 60_000);
  await assert.rejects(service.context(second.sid), { status: 401 });
  const third = await login(studentA);
  assert.equal((await service.context(third.sid)).actor.id, studentA.id);
  assert.ok(tables.Sesi.find((s) => s.id === second.sid).revokedAt, "Sesi idle harus dicabut saat login baru diterima");

  // 6. "Akhiri sesi aktif" oleh BK hanya untuk siswa sekolahnya (403 lintas sekolah)
  const bk = await login(bkA);
  const stuB = await login(studentB);
  await assert.rejects(service.revokeAccountSessions(bk.ctx, studentB.id), { status: 403 });
  await service.revokeAccountSessions(bk.ctx, studentA.id);
  await assert.rejects(service.context(third.sid), { status: 401 });
  // Siswa A kini bisa login kembali
  const fourth = await login(studentA);
  assert.equal((await service.context(fourth.sid)).actor.id, studentA.id);
  await service.endSession(fourth.sid);
  await service.endSession(stuB.sid);

  // 7. Dua login bersamaan menghasilkan tepat satu sesi
  const [r1, r2] = await Promise.allSettled([
    service.startPasswordSession("student", studentA.nis, PASSWORD, newDevice()),
    service.startPasswordSession("student", studentA.nis, PASSWORD, newDevice()),
  ]);
  const fulfilled = [r1, r2].filter((r) => r.status === "fulfilled");
  const rejected = [r1, r2].filter((r) => r.status === "rejected");
  assert.equal(fulfilled.length, 1);
  assert.equal(rejected.length, 1);
  assert.equal(rejected[0].reason.status, 409);
  assert.equal(rejected[0].reason.code, "SessionActive");

  // 8. Admin mengikuti aturan yang sama (Google OAuth) saat perangkat berbeda
  const adm1 = await login(admin);
  await assert.rejects(
    service.startSession(googleProfile(admin), newDevice()),
    (err) => err.status === 409 && err.code === "SessionActive",
  );
  assert.equal((await service.context(adm1.sid)).actor.id, admin.id);

  // 9. Mode demo tidak dibatasi satu sesi
  const demoFx = createAuditFixture({ demo: true });
  const d1 = await demoFx.login(demoFx.studentA);
  const d2 = await demoFx.login(demoFx.studentA);
  assert.notEqual(d1.sid, d2.sid);
  assert.equal((await demoFx.service.context(d1.sid)).actor.id, demoFx.studentA.id);
  assert.equal((await demoFx.service.context(d2.sid)).actor.id, demoFx.studentA.id);
});

test("[B7] Login ulang dari perangkat yang sama mengganti sesi dan baris lama tanpa hash tidak mengunci", async () => {
  const { service, login, studentA, tables, now } = createAuditFixture();
  const device = newDevice();
  const legacy = {
    id: "ghost-unbound", accountId: studentA.id, startedAt: now(), expiresAt: now() + 60_000,
  };
  tables.Sesi.push(legacy);
  const first = await login(studentA, PASSWORD, device);
  assert.equal(tables.Sesi.find(({ id }) => id === legacy.id).revokedAt, now());
  const replacement = await login(studentA, PASSWORD, device);
  await assert.rejects(service.context(first.sid), { status: 401 });
  assert.equal((await service.context(replacement.sid)).actor.id, studentA.id);
  assert.equal(tables.Sesi.find(({ id }) => id === replacement.sid).deviceHash, device.deviceHash);
});

test("[B7] Kegagalan setelah pembuatan sesi mencabut baris sesi sehingga tidak meninggalkan sesi yatim", async () => {
  const { service, studentA, tables } = createAuditFixture();
  await assert.rejects(
    service.createPasswordSession("student", studentA.nis, PASSWORD, {
      deviceId: "device-gagal-tengah-jalan",
      afterWrite() {
        throw new Error("Simulasi kegagalan pasca-tulis");
      },
    }),
    /Simulasi kegagalan/,
  );
  assert.equal(tables.Sesi.length, 1);
  assert.ok(tables.Sesi[0].revokedAt, "Sesi yang gagal setelah ditulis wajib langsung dicabut");
  await assert.rejects(service.context(tables.Sesi[0].id), { status: 401 });
  // Login berikutnya dari perangkat lain tidak terblokir
  const nextSid = await service.startPasswordSession("student", studentA.nis, PASSWORD, { deviceId: "device-lain" });
  assert.equal((await service.context(nextSid)).actor.id, studentA.id);
});

test("[B7] Sesi dari lingkungan lain tidak mengunci login di spreadsheet yang sama", async () => {
  const { store, studentA, now } = createAuditFixture();
  const local = createFocura(store, { now, sessionScope: "http://127.0.0.1:3000" });
  const deployed = createFocura(store, { now, sessionScope: "https://contoh.test" });
  const localId = await local.startPasswordSession("student", studentA.nis, PASSWORD, newDevice());
  const deployedId = await deployed.startPasswordSession("student", studentA.nis, PASSWORD, newDevice());
  assert.equal((await local.context(localId)).actor.id, studentA.id);
  assert.equal((await deployed.context(deployedId)).actor.id, studentA.id);
  await assert.rejects(deployed.context(localId), { status: 401 });
});

test("[F-05] Pruning sesi menghormati masa retensi dan dilakukan maksimal sekali per jam", async () => {
  const { service, login, admin, studentA, tables, advanceTime, now } = createAuditFixture();
  const day = 86_400_000;
  tables.Sesi.push(
    { id: "expired-old", expiresAt: now() - 8 * day },
    { id: "revoked-old", revokedAt: now() - 8 * day, expiresAt: now() - 3 * day },
    { id: "expired-recent", expiresAt: now() - day },
  );
  const { sid } = await login(admin);
  assert.deepEqual(tables.Sesi.map(({ id }) => id), ["expired-recent", sid]);
  tables.Sesi.push({ id: "added-later", expiresAt: now() - 8 * day });
  const { sid: studentSid } = await login(studentA);
  assert.ok(tables.Sesi.some(({ id }) => id === "added-later"));
  advanceTime(60 * 60_000);
  await assert.rejects(service.context(studentSid), { status: 401 });
  await login(studentA);
  assert.equal(tables.Sesi.some(({ id }) => id === "added-later"), false);
});

test("[F-05] Registrasi bersamaan dalam satu instance menyimpan tepat satu NIS", async () => {
  const { service, tables, store } = createAuditFixture({ ioDelayMs: 5 });
  let freshReads = 0;
  store.readFresh = (...names) => {
    freshReads++;
    return store.read(...names);
  };
  const input = { role: "student", identifier: "2026999", fullName: "Siswa Uji", schoolId: "school-a", password: PASSWORD };
  const results = await Promise.allSettled([service.register(input), service.register(input)]);
  assert.equal(results.filter(({ status }) => status === "fulfilled").length, 1);
  assert.equal(results.find(({ status }) => status === "rejected").reason.status, 409);
  assert.equal(tables.Akun.filter(({ nis }) => nis === input.identifier).length, 1);
  assert.equal(freshReads, 2);
});

test("[F-09] Kelas yatim, klaim akun, pendaftaran ditolak, dan validasi siswa serta nama kelas", async () => {
  const { service, login, bkA, admin, studentA, studentA2, tables } = createAuditFixture();
  tables.Akun.find(({ id }) => id === studentA.id).classId = "orphan";
  tables.Akun.push(
    { id: "rejected", role: "student", schoolId: "school-a", registrationRejected: true },
    { id: "precreated", role: "student", schoolId: "school-a", nis: "pre-001", enabled: true },
  );
  const { ctx: bk } = await login(bkA);
  const { ctx: central } = await login(admin);
  assert.equal((await service.bkSummary(bk)).totals.students, 3);
  const orphan = (await service.bkStudents(bk)).students.find(({ id }) => id === studentA.id);
  assert.equal(orphan.classId, null);
  assert.equal(orphan.kelas, "Belum Memiliki Kelas");
  await service.register({
    role: "student", identifier: "pre-001", fullName: "Siswa Pra-buat",
    schoolId: "school-a", classId: "class-a1", password: PASSWORD,
  });
  assert.equal(tables.Akun.find(({ id }) => id === "precreated").classId, "class-a1");
  for (const id of ["rejected", "precreated", studentA2.id]) {
    if (id === studentA2.id) tables.Akun.find((entry) => entry.id === id).enabled = false;
    await assert.rejects(service.setClass(central, id, { classId: null }), { status: 409 });
    await assert.rejects(service.updateStudent(bk, id, { classId: null }), { status: 409 });
  }
  await assert.rejects(service.createClass(central, "school-a", { name: " X  IPA 1 " }), { status: 409 });
  await service.createClass(central, "school-a", { name: " XI   IPA 1 " });
  assert.ok(tables.Kelas.some(({ name }) => name === "XI IPA 1"));
  await service.updateStudent(bk, studentA.id, { nis: null });
  assert.equal(tables.Akun.find(({ id }) => id === studentA.id).nis, null);
});

test("[F-10] Timer terlambat tidak dihitung, retry idempoten, dan impor Selesai masuk grafik", async () => {
  const { service, login, studentA, tables, advanceTime } = createAuditFixture();
  const { ctx } = await login(studentA);
  const start = { action: "startFocus", requestId: randomUUID(), durationMinutes: 1 };
  const { timer } = await service.updateLearning(ctx, start);
  advanceTime(16 * 60_000 + 1);
  const record = { action: "recordFocus", id: timer.id, version: timer.version };
  for (let i = 0; i < 2; i++) {
    const result = await service.updateLearning(ctx, record);
    assert.equal(result.focusExpired, true);
    assert.equal(result.timer, null);
    assert.equal(result.focusSessions.length, 0);
  }
  assert.equal(tables.Belajar.find(({ id }) => id === timer.id).kind, "focusDiscarded");
  const imported = await service.updateLearning(ctx, {
    action: "importTasks", tasks: [{ title: "Tugas uji", priority: "Tinggi", completed: true }],
  });
  assert.equal(imported.activity.at(-1).doneTasks, 1);
  assert.equal(Object.hasOwn(imported, "weeklyMinutes"), false);
});

test("[Kontrol audit] Guru BK hanya menerima data pendampingan siswa sekolahnya", async () => {
  const { service, login, bkA, studentA, studentB } = createAuditFixture();
  const { ctx: student } = await login(studentA);
  const { ctx: other } = await login(studentB);
  const { ctx: bk } = await login(bkA);
  const { tasks } = await service.updateLearning(other, { action: "addTask", title: "Tugas privat", priority: "Tinggi" });
  await service.updateLearning(student, { action: "saveReflection", learned: "Catatan privat", feeling: "Tenang", improvement: "Fokus" });
  await assert.rejects(service.updateLearning(student, { action: "deleteTask", id: tasks[0].id }), { status: 404 });
  await assert.rejects(service.bkStudents(student), { status: 403 });
  assert.throws(() => service.setClass(student, studentA.id, { classId: "class-a1" }), { status: 403 });
  await assert.rejects(service.bkStudents(bk, "school-b"), { status: 403 });
  await assert.rejects(service.updateStudent(bk, studentB.id, { classId: "class-b1" }), { status: 404 });
  await assert.rejects(service.resetPassword(bk, studentB.id), { status: 403 });
  assert.doesNotMatch(JSON.stringify(await service.bkStudents(bk)), /passwordHash|Catatan privat|Tugas privat/);
});

test("[F-12] Persetujuan tanpa versi atau dengan versi lama tidak berlaku", () => {
  const consent_accepted_at = "2026-12-12T00:00:00.000Z";
  for (const consent_version of [null, undefined, "", "1.1.0"]) {
    assert.equal(hasValidConsent({ consent_accepted_at, consent_version }), false);
  }
  assert.equal(hasValidConsent({ consent_accepted_at, consent_version: CONSENT_VERSION }), true);
});

test("[F-12] Lupa password memakai cooldown per akun, respons seragam, dan reset petugas mencabut sesi", async () => {
  const { createApiHandler } = await import("../src/server/api-handler.js");
  const { service, login, studentA, bkA, tables, advanceTime } = createAuditFixture();
  const api = createApiHandler({ focura: service });
  const origin = process.env.NEXTAUTH_URL ? new URL(process.env.NEXTAUTH_URL).origin : "http://focura.test";
  const send = (identifier) => api(new Request(origin + "/api/public/forgot", {
    method: "POST", headers: { origin }, body: JSON.stringify({ role: "student", identifier }),
  }), { params: Promise.resolve({ focura: ["public", "forgot"] }) });
  const { sid } = await login(studentA);
  const response = await send(studentA.nis);
  assert.equal(response.status, 200);
  const unknown = await send("tidak-ada");
  assert.equal(unknown.status, 200);
  assert.deepEqual(await response.json(), await unknown.json());
  const readResetTime = () => tables.Akun.find(({ id }) => id === studentA.id).resetRequestedAt;
  const firstTime = readResetTime();
  advanceTime(9 * 60_000);
  await send(studentA.nis);
  assert.equal(readResetTime(), firstTime);
  await service.context(sid);
  advanceTime(60_000);
  await send(studentA.nis);
  assert.ok(readResetTime() > firstTime);
  const { ctx } = await login(bkA);
  await service.resetPassword(ctx, studentA.id);
  await assert.rejects(service.context(sid), { status: 401 });
});

test("[F-12] Promosi Admin memerlukan email yang sudah ada di allowlist", async () => {
  const { service, login, admin, studentA, tables, emails } = createAuditFixture();
  const { ctx } = await login(admin);
  const { sid, ctx: student } = await login(studentA);
  await service.saveConsent(student, {
    version: CONSENT_VERSION,
    items: { data_processing: true, data_visibility: true, usage_rules: true, parental_notice: true },
  });
  emails.delete(studentA.email);
  await assert.rejects(service.saveAccount(ctx, { role: "admin" }, studentA.id), /tab Email/);
  assert.equal(emails.has(studentA.email), false);
  assert.equal(tables.Akun.find(({ id }) => id === studentA.id).role, "student");
  emails.add(studentA.email);
  await service.saveAccount(ctx, { role: "admin" }, studentA.id);
  await assert.rejects(service.context(sid), { status: 401 });
  assert.equal(tables.Akun.find(({ id }) => id === studentA.id).role, "admin");
  const { sid: promotedSid, ctx: promoted } = await login(studentA);
  assert.equal(hasValidConsent(promoted.actor), false);
  await service.saveConsent(promoted, {
    version: CONSENT_VERSION,
    items: { data_processing: true, data_visibility: true, usage_rules: true },
  });
  assert.equal(hasValidConsent((await service.context(promotedSid)).actor), true);
});

test("[F-12] Batas halaman 50 baris, filter dan perubahan jumlah baris", async () => {
  const { paginate, paginationControls } = await import("../src/utils/pagination.js");
  const items = Array.from({ length: 101 }, (_, index) => index);
  const first = paginate(items, 1);
  assert.equal(first.rows.length, 50);
  assert.deepEqual(paginate(items, 3).rows, [100]);
  const filtered = paginate(items.filter((n) => n > 99), 3);
  assert.equal(filtered.page, 1);
  assert.deepEqual(filtered.rows, [100]);
  assert.equal(paginationControls(filtered, "uji"), "");
  assert.match(paginationControls(first, "uji"), /data-page="0" disabled/);
});
