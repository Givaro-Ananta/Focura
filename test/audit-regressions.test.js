import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { APP_CONFIG } from "../src/constants/config.js";
import { CONSENT_VERSION, hasValidConsent } from "../src/constants/consent.js";
import { getNextOnboardingStep, isTutorialPending, ONBOARDING_ROUTES } from "../src/constants/onboarding.js";
import { createFocura, hashPassword } from "../src/server/focura.js";

const PASSWORD = "Password123!";
const passwordHash = await hashPassword(PASSWORD);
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
  const login = async (entry, password = PASSWORD) => {
    const cur = tables.Akun.find((a) => a.id === entry.id) || entry;
    const sid = cur.role !== "admin"
      ? await service.startPasswordSession(cur.role, cur.nis || cur.nip, password)
      : await service.startSession(googleProfile(cur));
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
