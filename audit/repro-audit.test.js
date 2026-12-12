/**
 * Skrip test reproduksi audit logika Focura (hanya baca / lingkungan lokal).
 * Menjalankan pembuktian terverifikasi untuk temuan Kritis, Tinggi, Sedang,
 * serta verifikasi kontrol otorisasi yang sudah bekerja.
 *
 * Jalankan: node --test audit/repro-audit.test.js
 */

import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { APP_CONFIG } from "../src/constants/config.js";
import { CONSENT_VERSION, hasValidConsent } from "../src/constants/consent.js";
import { getNextOnboardingStep, isTutorialPending, ONBOARDING_ROUTES } from "../src/constants/onboarding.js";
import { createFocura, hashPassword } from "../src/server/focura.js";

const PASSWORD = "Password123";
const passwordHash = await hashPassword(PASSWORD);
const googleProfile = (account) => ({ email: account.email, email_verified: true, sub: "google-" + account.id });

function createFixture({ ioDelayMs = 0 } = {}) {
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
  const studentB = account("siswa-b", "student", "school-b", "class-b1");

  const tables = {
    Akun: [admin, bkA, bkB, studentA, studentB],
    Sekolah: [
      { id: "school-a", name: "SMAN 1 Audit" },
      { id: "school-b", name: "SMAN 2 Audit" },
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

  const service = createFocura(store, { now: () => clock, masterEmail: admin.email });
  const login = async (entry) => {
    const cur = tables.Akun.find((a) => a.id === entry.id) || entry;
    const sid = cur.role !== "admin"
      ? await service.startPasswordSession(cur.role, cur.nis || cur.nip, PASSWORD)
      : await service.startSession(googleProfile(cur));
    return { sid, ctx: await service.context(sid) };
  };

  return {
    store,
    service,
    tables,
    admin,
    bkA,
    bkB,
    studentA,
    studentB,
    login,
    advanceTime: (ms) => { clock += ms; },
  };
}

// F-01, F-02, F-03 sudah dipindahkan ke test/audit-regressions.test.js (Kelompok A).

test("[F-04] Menghapus akun siswa meninggalkan catatan refleksi pribadi dan persetujuan sebagai data yatim permanen", async () => {
  const { service, login, admin, studentA, tables } = createFixture();
  const stu = await login(studentA);
  const adm = await login(admin);

  await service.saveConsent(stu.ctx, {
    version: CONSENT_VERSION,
    items: {
      data_processing: true,
      data_visibility: true,
      usage_rules: true,
      anonymized_evaluation: false,
      parental_notice: true,
    },
  });
  await service.updateLearning(stu.ctx, {
    action: "saveReflection",
    learned: "Saya merasa cemas menjelang ujian",
    feeling: "Sangat tertekan dan sulit tidur",
    improvement: "Ingin bicara dengan Guru BK",
  });

  await service.deleteAccount(adm.ctx, studentA.id);

  assert.equal(tables.Akun.some((a) => a.id === studentA.id), false, "Akun terhapus");
  assert.equal(tables.Belajar.filter((r) => r.owner === studentA.id).length, 1, "Refleksi pribadi tetap yatim di Belajar");
  assert.equal(tables.Consents.filter((c) => c.user_id === studentA.id).length, 1, "Catatan persetujuan tetap yatim di Consents");
});

test("[F-05] Dua instance paralel (serverless/multi-container) memungkinkan pendaftaran NIS duplikat (race condition)", async () => {
  const { store, tables } = createFixture({ ioDelayMs: 25 });
  const instance1 = createFocura(store, { masterEmail: "admin@example.test" });
  const instance2 = createFocura(store, { masterEmail: "admin@example.test" });

  const payload = {
    role: "student",
    identifier: "2026999",
    fullName: "Siswa Balapan",
    schoolId: "school-a",
    classId: "class-a1",
    password: "Password123",
  };
  await Promise.all([instance1.register(payload), instance2.register(payload)]);

  const duplicates = tables.Akun.filter((a) => a.nis === "2026999");
  assert.equal(duplicates.length, 2, "Kedua instance lolos cek unik dan menulis 2 akun dengan NIS sama");
});

test("[F-06] changePassword tidak mencabut sesi aktif perangkat lain, dan password 8 spasi diterima", async () => {
  const { service, login, studentA } = createFixture();
  const device1 = await login(studentA);
  const device2 = await login(studentA);

  // Ganti password di device1 menggunakan 8 karakter spasi (lolos validasi panjang 8..128)
  await service.changePassword(device1.ctx, {
    currentPassword: PASSWORD,
    newPassword: "        ",
  });

  // Sesi device2 MASIH hidup dan dapat membaca data belajar!
  const stillAlive = await service.context(device2.sid);
  assert.equal(stillAlive.actor.id, studentA.id);
  const learning = await service.learning(stillAlive);
  assert.ok(learning.data, "Sesi perangkat lain tidak dicabut setelah ubah password");
});

test("[F-08] Perubahan peran atau sekolah akun oleh Admin tidak mencabut sesi aktif yang sedang berjalan", async () => {
  const { service, login, admin, bkA, tables } = createFixture();
  const bk = await login(bkA);
  const adm = await login(admin);

  // Admin memindahkan Guru BK dari school-a ke school-b
  await service.saveAccount(adm.ctx, { schoolId: "school-b" }, bkA.id);
  const sessionRecord = tables.Sesi.find((s) => s.id === bk.sid);
  assert.equal(sessionRecord.revokedAt, undefined, "Sesi lama tidak dicabut saat sekolah penugasan diubah");

  // Admin menurunkan peran Guru BK menjadi student
  await service.saveAccount(adm.ctx, { role: "student", schoolId: "school-b", nis: "nis-ex-bk" }, bkA.id);
  const sessionAfterDemote = tables.Sesi.find((s) => s.id === bk.sid);
  assert.equal(sessionAfterDemote.revokedAt, undefined, "Sesi lama tidak dicabut saat peran diturunkan");
});

test("[F-09] Inkonsistensi kelas: bkSummary menghitung pendaftar ditolak & klaim akun membuang pilihan kelas", async () => {
  const { service, login, bkA, tables } = createFixture();
  tables.Akun.push({
    id: "rejected-1",
    role: "student",
    schoolId: "school-a",
    classId: null,
    fullName: "Pendaftar Ditolak",
    nis: "nis-rej",
    enabled: false,
    registrationPending: false,
    registrationRejected: true,
  });

  const bk = await login(bkA);
  const directory = await service.bkStudents(bk.ctx);
  const summary = await service.bkSummary(bk.ctx);
  assert.equal(directory.students.length, 1, "bkStudents mengecualikan pendaftar ditolak");
  assert.equal(summary.totals.students, 2, "bkSummary salah menghitung pendaftar ditolak ke total siswa");

  // Klaim akun pra-buat tanpa passwordHash menghilangkan classId yang dipilih siswa
  tables.Akun.push({
    id: "precreated-1",
    role: "student",
    schoolId: "school-a",
    classId: null,
    fullName: "Siswa Prabuat",
    nis: "nis-pre",
    enabled: true,
  });
  await service.register({
    role: "student",
    identifier: "nis-pre",
    fullName: "Siswa Prabuat",
    schoolId: "school-a",
    classId: "class-a1",
    password: "Password123",
  });
  const claimed = tables.Akun.find((a) => a.id === "precreated-1");
  assert.equal(claimed.classId, null, "Pilihan classId dari form pendaftaran diabaikan saat mengklaim akun");
});

test("[F-10] Sesi fokus 180 menit yang ditinggalkan semalaman tetap dicatat penuh oleh recordFocus", async () => {
  const { service, login, studentA, advanceTime } = createFixture();
  const stu = await login(studentA);

  const started = await service.updateLearning(stu.ctx, {
    action: "startFocus",
    requestId: randomUUID(),
    durationMinutes: 180,
    topic: "Ditinggal tidur",
  });
  assert.equal(started.timer.durationMinutes, 180);

  // Lompat 24 jam kemudian
  advanceTime(24 * 60 * 60 * 1000);
  const recorded = await service.updateLearning(stu.ctx, {
    action: "recordFocus",
    id: started.timer.id,
    version: started.timer.version,
  });
  assert.equal(recorded.focusSessions.length, 1);
  assert.equal(recorded.focusSessions[0].durationMinutes, 180);
});

test("[Kontrol Positif] Isolasi lintas sekolah, lintas siswa, dan kerahasiaan refleksi bekerja di server", async () => {
  const { service, login, studentA, studentB, bkA } = createFixture();
  const stuA = await login(studentA);
  const stuB = await login(studentB);
  const bk = await login(bkA);

  const taskB = await service.updateLearning(stuB.ctx, { action: "addTask", title: "Rahasia B", priority: "Tinggi" });
  await service.updateLearning(stuA.ctx, { action: "saveReflection", learned: "Privat A", feeling: "Tenang", improvement: "Fokus" });

  // Siswa A tidak dapat mengubah tugas Siswa B (IDOR ditolak)
  await assert.rejects(
    () => service.updateLearning(stuA.ctx, { action: "deleteTask", id: taskB.tasks[0].id }),
    (err) => err.status === 404,
  );
  // Siswa A tidak dapat memanggil endpoint BK/Admin
  await assert.rejects(async () => service.bkStudents(stuA.ctx), (err) => err.status === 403);
  await assert.rejects(async () => service.setClass(stuA.ctx, studentA.id, { classId: "class-a1" }), (err) => err.status === 403);

  // Guru BK sekolah A tidak dapat mengakses/mengubah siswa atau kelas sekolah B
  await assert.rejects(async () => service.bkStudents(bk.ctx, "school-b"), (err) => err.status === 403);
  await assert.rejects(async () => service.updateStudent(bk.ctx, studentB.id, { classId: "class-b1" }), (err) => err.status === 404);
  await assert.rejects(async () => service.resetPassword(bk.ctx, studentB.id), (err) => err.status === 403);

  // Respons BK tidak pernah membocorkan passwordHash atau isi refleksi siswa
  const bkData = await service.bkStudents(bk.ctx);
  const serialized = JSON.stringify(bkData);
  assert.equal(serialized.includes("passwordHash"), false);
  assert.equal(serialized.includes("Privat A"), false);
});
