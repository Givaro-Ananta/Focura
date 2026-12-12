import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { createDemoStore, demoProfile } from "../src/server/demo.js";
import { createFocura, hashPassword, SESSION_AGE } from "../src/server/focura.js";
import { CONSENT_VERSION, getConsentItemsForUser, hasValidConsent, requiresParentalNotice } from "../src/constants/consent.js";
import { getHomePath, getNextOnboardingStep, ONBOARDING_ROUTES, safeReturnPath } from "../src/constants/onboarding.js";
import { getTourRoleKey, getTourStepsForUser, tourSteps } from "../src/constants/tour-steps.js";
import {
  STUDENT_NAV_ITEMS,
  STUDENT_SECTION_IDS,
  formatStudentClass,
  getMobileBottomNavItems,
  getMobileExtraNavItems,
  getStudentNavItem,
  getUserInitials,
} from "../src/constants/student-nav.js";

const profile = (account) => ({ email: account.email, email_verified: true, sub: "google-" + account.id });
const PASSWORD = "Password123";
const passwordHash = await hashPassword(PASSWORD);

function fixture({ demo = false } = {}) {
  const account = (id, role, schoolId, classId) => ({
    id, role, schoolId, classId, fullName: id, email: id + "@example.test", enabled: true,
    ...(role === "student" ? { nis: "nis-" + id, passwordHash } : {}), ...(role === "bk" ? { nip: "nip-" + id, passwordHash } : {}),
  });
  const admin = account("admin", "admin");
  const teacher = account("bk-a", "bk", "a");
  const secondTeacher = account("bk-b", "bk", "a");
  const student = account("siswa-a", "student", "a", "x");
  const stranger = account("siswa-b", "student", "b", "y");
  const tables = {
    Akun: [admin, teacher, secondTeacher, student, stranger],
    Sekolah: [{ id: "a", name: "SMA Negeri 1 Bandar Lampung" }, { id: "b", name: "SMA Negeri 2 Bandar Lampung" }],
    Kelas: [{ id: "x", schoolId: "a", name: "X" }, { id: "y", schoolId: "b", name: "X" }],
    Sesi: [], Belajar: [], Modul: [], Angket: [], Consents: [],
  };
  const emails = new Set(tables.Akun.map((entry) => entry.email));
  let now = 1_790_000_000_000;
  const store = {
    async emails() { return new Set(emails); },
    async addEmail(email) {
      assert(!emails.has(email), "Email tidak boleh ditambahkan dua kali");
      emails.add(email);
    },
    async removeEmail(email) { emails.delete(email); },
    async read(...names) {
      return Object.fromEntries(names.map((name) => [name, structuredClone(tables[name])]));
    },
    async write(changes) {
      for (const [name, record, operation] of changes) {
        const index = tables[name].findIndex((entry) => entry.id === record.id);
        if (operation === "delete") {
          if (index >= 0) tables[name].splice(index, 1);
        } else if (index < 0) tables[name].push(structuredClone(record));
        else tables[name][index] = structuredClone(record);
      }
    },
  };
  const service = createFocura(store, { now: () => now, masterEmail: "master@example.test", demo });
  const login = (entry) => {
    const current = tables.Akun.find((account) => account.id === entry.id) || entry;
    return current.role && current.role !== "admin"
      ? service.startPasswordSession(current.role, current.nis || current.nip, PASSWORD) : service.startSession(profile(current));
  };
  const actor = async (entry) => service.context(await login(entry));
  return { admin, teacher, secondTeacher, student, stranger, service, store, tables, emails, actor, login,
    advance(seconds) { now += seconds * 1000; } };
}

test("Google login is for Admin only and requires a verified, allowlisted email", async () => {
  const { service, emails, admin, actor, tables, student } = fixture();
  const newAdmin = { email: " ADMIN2@example.test ", email_verified: true, sub: "google-admin2" };
  await assert.rejects(service.startSession(newAdmin), { status: 403 });
  emails.add("admin2@example.test");
  await assert.rejects(service.startSession(newAdmin), /belum lengkap/);
  const access = await actor(admin);
  await service.saveAccount(access, { email: newAdmin.email, fullName: "Admin Dua", role: "admin" });
  await assert.rejects(service.startSession({ ...newAdmin, email_verified: false }), { status: 403 });
  const attempts = await Promise.allSettled(Array.from({ length: 2 }, () =>
    service.startSession(newAdmin, { deviceHash: randomBytes(32).toString("hex") })));
  assert.equal(attempts.filter(({ status }) => status === "fulfilled").length, 1);
  assert.equal(attempts.find(({ status }) => status === "rejected").reason.code, "SessionActive");
  assert.equal(tables.Akun.filter((account) => account.email === "admin2@example.test").length, 1);
  await assert.rejects(service.startSession({ ...newAdmin, sub: "another-google" }), { status: 403 });
  await assert.rejects(service.startSession(profile(student)), { code: "PasswordLoginOnly" });
  emails.add("master@example.test");
  const master = await actor({ id: "master", email: "master@example.test" });
  assert.equal(master.actor.role, "admin");
});

test("Students register with NIS and password, then wait for Guru BK approval", async () => {
  const { service, teacher, student, tables, actor } = fixture();
  const input = { role: "student", identifier: "20240001", fullName: "Siswa Baru", schoolId: "a", classId: "x", password: "rahasia-123" };
  await assert.rejects(service.register({ ...input, password: "pendek" }), { status: 400 });
  await assert.rejects(service.register({ ...input, identifier: "a b" }), { status: 400 });
  await assert.rejects(service.register({ ...input, schoolId: "zzz" }), { status: 400 });
  await assert.rejects(service.register({ ...input, classId: "y" }), { status: 400 });
  await assert.rejects(service.register({ ...input, role: "admin" }), { status: 400 });
  await service.register(input);
  await assert.rejects(service.register(input), { status: 409 });
  await assert.rejects(service.register({ ...input, fullName: "Lain", identifier: student.nis }), { status: 409 });
  const record = tables.Akun.find(({ nis }) => nis === "20240001");
  assert.equal(record.registrationPending, true);
  assert.equal(record.enabled, false);
  assert.notEqual(record.passwordHash, input.password);
  assert.match(record.passwordHash, /^s1\$/);
  await assert.rejects(service.startPasswordSession("student", "20240001", input.password), { code: "RegistrationPending" });

  const teacherAccess = await actor(teacher);
  const view = await service.dashboard(teacherAccess, undefined, "siswa");
  assert.deepEqual(view.registrations.map(({ id }) => id), [record.id]);
  assert(!JSON.stringify(view).includes(record.passwordHash));
  await service.register({ ...input, identifier: "20240002", schoolId: "b", classId: "y" });
  const other = tables.Akun.find(({ nis }) => nis === "20240002");
  await assert.rejects(service.reviewRegistration(teacherAccess, other.id, true), { status: 403 });

  await service.reviewRegistration(teacherAccess, record.id, true);
  const { actor: me } = await service.context(await service.startPasswordSession("student", "20240001", input.password));
  assert.deepEqual([me.role, me.schoolId, me.classId, me.registrationPending], ["student", "a", "x", false]);
  await assert.rejects(service.startPasswordSession("student", "20240001", "salah-sekali"), { status: 401 });
  await assert.rejects(service.startPasswordSession("bk", "20240001", input.password), { status: 401 });

  await service.register({ ...input, identifier: "20240003" });
  const rejected = tables.Akun.find(({ nis }) => nis === "20240003");
  await Promise.all([service.reviewRegistration(teacherAccess, rejected.id, false), service.reviewRegistration(teacherAccess, rejected.id, false)]);
  assert(!tables.Akun.some(({ id }) => id === rejected.id));
});

test("Guru BK register with NIP and need Admin approval", async () => {
  const { service, admin, teacher, tables, actor } = fixture();
  const input = { role: "bk", identifier: "198001012005011001", fullName: "Guru Baru", schoolId: "a", password: "rahasia-123" };
  await service.register(input);
  const record = tables.Akun.find(({ nip }) => nip === input.identifier);
  const teacherAccess = await actor(teacher);
  assert.equal((await service.dashboard(teacherAccess, undefined, "siswa")).registrations.length, 0);
  await assert.rejects(service.reviewRegistration(teacherAccess, record.id, true), { status: 403 });
  const adminAccess = await actor(admin);
  const pending = (await service.centralView(adminAccess, "akun")).accounts.find(({ id }) => id === record.id);
  assert.equal(pending.registrationPending, true);
  assert.equal(pending.hasPassword, true);
  assert.equal(pending.passwordHash, undefined);
  await assert.rejects(service.startPasswordSession("bk", input.identifier, input.password), { code: "RegistrationPending" });
  await service.reviewRegistration(adminAccess, record.id, true);
  const bk = (await service.context(await service.startPasswordSession("bk", input.identifier, input.password))).actor;
  assert.deepEqual([bk.role, bk.schoolId], ["bk", "a"]);
  await assert.rejects(service.register({ ...input, fullName: "Lain" }), { status: 409 });
});

test("An existing account without a password is claimed by registration and restored if rejected", async () => {
  const { service, teacher, tables, actor } = fixture();
  tables.Akun.push({ id: "lama", role: "student", fullName: "Lama", email: "lama@example.test", schoolId: "a", classId: "x", nis: "OLD-1", enabled: true });
  const input = { role: "student", identifier: "old-1", fullName: "Lama", schoolId: "a", password: "rahasia-123" };
  await assert.rejects(service.register({ ...input, schoolId: "b" }), { status: 409 });
  await service.register(input);
  const claimed = tables.Akun.find(({ id }) => id === "lama");
  assert.deepEqual([claimed.registrationPending, claimed.classId, claimed.enabled], [true, "x", true]);
  const teacherAccess = await actor(teacher);
  await service.reviewRegistration(teacherAccess, "lama", false);
  const restored = tables.Akun.find(({ id }) => id === "lama");
  assert.equal(restored.passwordHash, undefined);
  assert.equal(restored.registrationPending, false);
  await service.register(input);
  await service.reviewRegistration(teacherAccess, "lama", true);
  assert.equal((await service.context(await service.startPasswordSession("student", "OLD-1", input.password))).actor.id, "lama");
});

test("Repeated wrong passwords lock the account temporarily", async () => {
  const { service, student, advance } = fixture();
  for (let attempt = 0; attempt < 5; attempt++) {
    await assert.rejects(service.startPasswordSession("student", student.nis, "salah-salah"), { status: 401 });
  }
  await assert.rejects(service.startPasswordSession("student", student.nis, PASSWORD), { status: 429 });
  advance(16 * 60);
  const session = await service.startPasswordSession("student", student.nis, PASSWORD);
  assert.equal((await service.context(session)).actor.id, student.id);
});

test("Guru BK reset student passwords and Admin resets Guru BK passwords", async () => {
  const { service, admin, teacher, student, stranger, tables, actor } = fixture();
  await service.requestPasswordReset({ role: "student", identifier: student.nis });
  await service.requestPasswordReset({ role: "student", identifier: "tidak-ada" });
  const record = () => tables.Akun.find(({ id }) => id === student.id);
  assert(record().resetRequestedAt);
  const teacherAccess = await actor(teacher);
  const oldSession = await service.startPasswordSession("student", student.nis, PASSWORD);
  const listed = (await service.dashboard(teacherAccess, undefined, "siswa")).students.find(({ id }) => id === student.id);
  assert(listed.resetRequestedAt);
  await assert.rejects(service.resetPassword(teacherAccess, stranger.id), { status: 403 });
  await assert.rejects(service.resetPassword(teacherAccess, teacher.id), { status: 403 });

  const { temporaryPassword } = await service.resetPassword(teacherAccess, student.id);
  assert.match(temporaryPassword, /^[A-Za-z0-9]{10}$/);
  assert.equal(record().resetRequestedAt, undefined);
  await assert.rejects(service.context(oldSession), { status: 401 });
  await assert.rejects(service.startPasswordSession("student", student.nis, PASSWORD), { status: 401 });
  const session = await service.startPasswordSession("student", student.nis, temporaryPassword);
  const access = await service.context(session);
  assert.equal(access.actor.mustChangePassword, true);
  await assert.rejects(service.changePassword(access, { currentPassword: "salah-banget", newPassword: "baru-12345" }), { status: 403 });
  await assert.rejects(service.changePassword(access, { currentPassword: temporaryPassword, newPassword: "pendek" }), { status: 400 });
  await service.changePassword(access, { currentPassword: temporaryPassword, newPassword: "baru-12345" });
  assert.equal((await service.context(session)).actor.mustChangePassword, false);
  await service.endSession(session);
  await service.startPasswordSession("student", student.nis, "baru-12345");
  assert.throws(() => service.resetPassword(access, teacher.id), { status: 403 });

  const adminAccess = await actor(admin);
  const reset = await service.resetPassword(adminAccess, teacher.id);
  await assert.rejects(service.startPasswordSession("bk", teacher.nip, PASSWORD), { status: 401 });
  const teacherSession = await service.startPasswordSession("bk", teacher.nip, reset.temporaryPassword);
  assert.equal((await service.context(teacherSession)).actor.mustChangePassword, true);
});

test("Guru BK can assign NIS and class within their own school", async () => {
  const { service, teacher, student, stranger, actor } = fixture();
  const access = await actor(teacher);
  await service.updateStudent(access, student.id, { nis: "999111", classId: "x" });
  assert.equal((await service.dashboard(await service.context(access.session.id))).students[0].nis, "999111");
  await assert.rejects(service.updateStudent(access, stranger.id, { nis: "777777" }), { status: 404 });
  await assert.rejects(service.updateStudent(access, student.id, { nis: stranger.nis }), { status: 409 });
  await assert.rejects(service.updateStudent(access, student.id, { classId: "y" }), { status: 400 });
});

test("Admin creates Guru BK and student profiles without email and keeps identifiers unique", async () => {
  const { service, admin, student, tables, actor } = fixture();
  const access = await actor(admin);
  await service.saveAccount(access, { fullName: "Guru Lama", role: "bk", schoolId: "a", nip: "19700101" });
  await assert.rejects(service.saveAccount(access, { fullName: "Dobel", role: "bk", schoolId: "a", nip: "19700101" }), { status: 409 });
  await assert.rejects(service.saveAccount(access, { fullName: "Dobel", role: "student", schoolId: "b", nis: student.nis }), { status: 409 });
  await assert.rejects(service.saveAccount(access, { email: "salah", role: "admin", fullName: "Admin" }), { status: 400 });
  await assert.rejects(service.saveAccount(access, { email: "baru@example.test", role: "admin", fullName: "Admin Baru" }), { status: 400 });
  await assert.rejects(service.saveAccount(access, { email: "master@example.test", role: "bk", schoolId: "a", fullName: "Master" }), { status: 403 });
  const profile = tables.Akun.find(({ nip }) => nip === "19700101");
  assert.equal(profile.email, undefined);
  await service.register({ role: "bk", identifier: "19700101", fullName: "Guru Lama", schoolId: "a", password: "rahasia-123" });
  await service.reviewRegistration(access, profile.id, true);
  assert.equal((await service.context(await service.startPasswordSession("bk", "19700101", "rahasia-123"))).actor.id, profile.id);
});

test("Admin can delete profiles while protecting administrator access", async () => {
  const { service, admin, student, emails, tables, actor } = fixture();
  const access = await actor(admin);
  const studentAccess = await actor(student);
  assert.throws(() => service.deleteAccount(studentAccess, student.id), { status: 403 });
  await assert.rejects(service.deleteAccount(access, admin.id), { status: 403 });
  emails.add("master@example.test");
  const masterProfile = { email: "master@example.test", email_verified: true, sub: "google-master" };
  const master = await service.context(await service.startSession(masterProfile));
  await assert.rejects(service.deleteAccount(access, master.actor.id), { status: 403 });
  await assert.rejects(service.deleteAccount(access, undefined, student.email), { status: 409 });

  const unprofiled = "belum-ada@example.test";
  emails.add(unprofiled);
  await service.deleteAccount(access, undefined, unprofiled);
  assert(!emails.has(unprofiled));
  const session = studentAccess.session.id;
  tables.Belajar.push({ id: "riwayat", owner: student.id });
  await service.deleteAccount(access, student.id);
  await service.deleteAccount(access, student.id);
  assert(!emails.has(student.email));
  assert(!tables.Akun.some((account) => account.id === student.id));
  assert(tables.Sesi.find(({ id }) => id === session).revokedAt);
  assert(tables.Belajar.some(({ owner }) => owner === student.id));
  await assert.rejects(service.context(session), { status: 401 });
  await assert.rejects(service.startPasswordSession("student", student.nis, PASSWORD), { status: 401 });
  assert.deepEqual((await service.centralView(await service.context(access.session.id), "akun")).protectedEmails,
    [masterProfile.email, admin.email]);
});

test("Admin sees both schools and counts users once across sessions", async () => {
  const { service, admin, teacher, secondTeacher, student, stranger, actor, login, advance } = fixture({ demo: true });
  const sessions = await Promise.all([student, student, teacher, secondTeacher, stranger].map((entry) => login(entry)));
  const adminSession = await login(admin);
  let data = await service.dashboard(await service.context(adminSession));
  assert.deepEqual(data.stats.map((school) => [school.activeStudents, school.activeTeachers]), [[1, 2], [1, 0]]);
  await service.endSession(sessions[0]);
  data = await service.dashboard(await service.context(adminSession), "a");
  assert.equal(data.stats[0].activeStudents, 1);
  await service.endSession(sessions[1]);
  assert.equal((await service.dashboard(await service.context(adminSession), "a")).stats[0].activeStudents, 0);
  advance(SESSION_AGE);
  await assert.rejects(service.context(sessions[2]), { status: 401 });
  assert.equal((await service.dashboard(await actor(admin))).stats[1].activeStudents, 0);
});

test("BK receives school-scoped data with no private reflections", async () => {
  const { service, admin, teacher, student, stranger, actor } = fixture();
  const studentAccess = await actor(student);
  const teacherAccess = await actor(teacher);
  const adminAccess = await actor(admin);
  await service.updateLearning(studentAccess, { action: "saveReflection", learned: "Private note", feeling: "Baik", improvement: "Latihan" });
  const dashboard = await service.dashboard(teacherAccess);
  assert.deepEqual(dashboard.students.map((entry) => entry.id), [student.id]);
  assert.equal(dashboard.teachers, undefined);
  assert.equal(dashboard.students[0].reflectionCount, 1);
  assert.doesNotMatch(JSON.stringify(dashboard), /Private note/);
  await assert.rejects(service.dashboard(teacherAccess, stranger.schoolId), { status: 403 });
  assert.throws(() => service.saveAccount(teacherAccess, {}), { status: 403 });
  await assert.rejects(service.learning(teacherAccess), { status: 403 });
  await assert.rejects(service.learning(adminAccess), { status: 403 });
  assert.doesNotMatch(JSON.stringify(await service.dashboard(adminAccess)), /Private note/);
  assert.deepEqual((await service.learning(await actor(stranger))).data.reflections, []);
  assert.equal((await service.learning(studentAccess)).data.reflections[0].learned, "Private note");
});

test("Removed guardian roles cannot be created, sign in, or reuse existing sessions", async () => {
  const { service, admin, actor, tables, emails } = fixture();
  const access = await actor(admin);
  const oldGuardian = { id: "wali", role: "guardian", fullName: "Wali", email: "wali@example.test", enabled: true,
    nis: "wali-1", passwordHash };
  tables.Akun.push(oldGuardian);
  emails.add(oldGuardian.email);
  tables.Sesi.push({ id: "legacy-wali", accountId: oldGuardian.id, expiresAt: Number.MAX_SAFE_INTEGER });
  await assert.rejects(service.saveAccount(access, { ...oldGuardian, email: "wali-baru@example.test" }), { status: 400 });
  await assert.rejects(service.startSession(profile(oldGuardian)), { status: 403 });
  await assert.rejects(service.context("legacy-wali"), { status: 401 });
  const directory = await service.centralView(await service.context(access.session.id), "akun");
  assert(!directory.accounts.some(({ role }) => role === "guardian"));
  assert(!directory.pendingEmails.includes(oldGuardian.email));
  assert(!(await service.dashboard(await service.context(access.session.id))).accounts.some(({ role }) => role === "guardian"));
  await service.saveAccount(access, { role: "student", schoolId: "a" }, oldGuardian.id);
  await assert.rejects(service.context("legacy-wali"), { status: 401 });
  assert.equal(tables.Akun.find(({ id }) => id === oldGuardian.id).role, "student");
});

test("Demo displays five Bandar Lampung schools", async () => {
  const service = createFocura(createDemoStore(), { masterEmail: demoProfile.email });
  const access = await service.context(await service.startSession(demoProfile));
  const { schools } = await service.centralView(access, "sekolah");
  assert.deepEqual(schools.map(({ name }) => name),
    [1, 2, 3, 4, 5].map((number) => `SMA Negeri ${number} Bandar Lampung`));
});

test("Admin pages return only the data needed by each section", async () => {
  const { service, admin, teacher, student, actor } = fixture();
  await actor(student);
  const adminAccess = await actor(admin);
  const teacherAccess = await actor(teacher);
  const overview = await service.centralView(adminAccess, "ringkasan");
  assert.deepEqual(Object.keys(overview), ["stats"]);
  assert.equal(overview.stats[0].activeStudents, 1);
  const teachers = await service.centralView(adminAccess, "guru-bk");
  assert.deepEqual(Object.keys(teachers).sort(), ["registrations", "schools", "teachers"]);
  const students = await service.centralView(adminAccess, "siswa", "a");
  assert.deepEqual(students.students.map(({ id }) => id), [student.id]);
  assert.equal(students.teachers, undefined);
  assert.deepEqual(Object.keys(await service.centralView(adminAccess, "sekolah")).sort(), ["classes", "schools"]);
  await assert.rejects(service.centralView(teacherAccess, "akun"), { status: 403 });
});

test("Editing a school validates the new class before saving either change", async () => {
  const { service, admin, actor } = fixture();
  const access = await actor(admin);
  const before = await service.centralView(access, "sekolah");

  await assert.rejects(service.saveSchool(access, { name: "Nama baru", newClassName: " x " }, "a"), { status: 409 });
  assert.deepEqual(await service.centralView(access, "sekolah"), before);

  await service.saveSchool(access, { name: "Nama baru", newClassName: " XI " }, "a");
  const updated = await service.centralView(access, "sekolah");
  assert.equal(updated.schools.find(({ id }) => id === "a").name, "Nama baru");
  assert.deepEqual(updated.classes.filter(({ schoolId }) => schoolId === "a").map(({ name }) => name), ["X", "XI"]);

  await service.saveSchool(access, { name: "Nama akhir" }, "a");
  const renamed = await service.centralView(access, "sekolah");
  assert.equal(renamed.schools.find(({ id }) => id === "a").name, "Nama akhir");
  assert.deepEqual(renamed.classes, updated.classes);
});

test("Class removal preserves learning and login, while access deactivation revokes all sessions", async () => {
  const { service, admin, student, stranger, actor, login } = fixture({ demo: true });
  const adminAccess = await actor(admin);
  const sessionA = await login(student);
  const sessionB = await login(student);
  const access = await service.context(sessionA);
  const { tasks } = await service.updateLearning(access, { action: "importTasks", tasks: [{ title: "Belajar", priority: "Tinggi", completed: false }] });
  await assert.rejects(service.updateLearning(await actor(stranger), { action: "toggleTask", id: tasks[0].id }), { status: 404 });
  await assert.rejects(service.setClass(adminAccess, student.id, { classId: "y" }), { status: 400 });
  await service.setClass(adminAccess, student.id, { classId: null });
  const current = await service.learning(await service.context(sessionB));
  assert.equal(current.kelas, "Belum Memiliki Kelas");
  assert.equal(current.data.tasks[0].title, "Belajar");
  await service.setClass(adminAccess, student.id, { classId: "x" });
  await service.saveAccount(adminAccess, { enabled: false }, student.id);
  for (const session of [sessionA, sessionB]) await assert.rejects(service.context(session), { status: 401 });
  await assert.rejects(login(student), { status: 403 });
  await service.saveAccount(adminAccess, { enabled: true }, student.id);
  await assert.rejects(service.context(sessionA), { status: 401 });
  assert.equal((await service.learning(await actor(student))).kelas, "X");
});

test("School modules preserve defaults and constrain create, edit and removal to the assigned school", async () => {
  const { service, actor, teacher, student, stranger, tables, emails } = fixture();
  const otherTeacher = { id: "bk-other", email: "other@example.test", role: "bk", schoolId: "b", enabled: true,
    nip: "nip-bk-other", passwordHash };
  tables.Akun.push(otherTeacher);
  emails.add(otherTeacher.email);
  const [bk, otherBk, ownStudent, otherStudent] = await Promise.all(
    [teacher, otherTeacher, student, stranger].map(actor));
  const defaults = await service.modules(ownStudent);
  assert.deepEqual(defaults.map(({ previewUrl }) => previewUrl), ["/MODUL%201.pdf", "/MODUL%202.pdf", "/MODUL%203.pdf"]);
  const input = { title: "<Panduan>", description: "Regulasi diri", schoolId: "b",
    editUrl: "https://drive.google.com/file/d/FOCUS/view?resourcekey=required&unneeded=ignored" };
  await service.saveModule(bk, input);
  const added = (await service.modules(ownStudent)).find(({ title }) => title === input.title);
  assert.equal(added.previewUrl, "https://drive.google.com/file/d/FOCUS/preview?resourcekey=required");
  assert.equal((await service.modules(otherStudent)).length, 3);
  assert.equal(tables.Modul[0].schoolId, "a");
  await assert.rejects(service.saveModule(otherBk, input, added.id), { status: 404 });
  await assert.rejects(service.saveModule(otherBk, null, added.id, true), { status: 404 });
  await assert.rejects(service.saveModule(bk, { ...input, editUrl: "https://drive.google.com.example.test/file/d/FOCUS/view" }), { status: 400 });
  await assert.rejects(service.saveModule(bk, { ...input, editUrl: "https://drive.google.com/redirect" }), { status: 400 });
  assert.throws(() => service.saveModule(ownStudent, input), { status: 403 });
  await service.saveModule(bk, { ...input, title: "Ubah lokal" }, defaults[0].id);
  await service.saveModule(otherBk, { ...input, title: "Ubah sekolah kedua", editUrl: defaults[0].editUrl }, defaults[0].id);
  const [localOverride] = await service.modules(ownStudent);
  const [metadataOverride] = await service.modules(otherStudent);
  assert.equal(localOverride.title, "Ubah lokal");
  assert.equal(localOverride.previewUrl, added.previewUrl);
  assert.equal(metadataOverride.title, "Ubah sekolah kedua");
  assert.equal(metadataOverride.previewUrl, defaults[0].previewUrl);
  await service.saveModule(bk, null, added.id, true);
  await service.saveModule(bk, null, defaults[0].id, true);
  assert.equal((await service.modules(ownStudent)).length, 2);
  assert.equal((await service.modules(otherStudent)).length, 3);
});

test("Task import previews validation, preserves account data and reports duplicate and invalid rows", async () => {
  const { service, actor, teacher, student, stranger, tables } = fixture();
  const [own, other, bk] = await Promise.all([student, stranger, teacher].map(actor));
  const tasks = [
    { row: 2, title: "Latihan  Fisika", priority: "Tinggi", completed: true, sourceDate: "2/11/2026", owner: stranger.id, role: "admin" },
    { row: 3, title: " latihan fisika ", priority: "Tinggi", completed: false },
    { row: 9, title: "Rusak", priority: "salah", completed: true },
    { row: 10, title: "Rusak 2", priority: "Sedang", completed: "selesai" },
    null,
  ];
  const { importReport: preview } = await service.updateLearning(own, { action: "importTasks", tasks, preview: true });
  assert.deepEqual([preview.imported, preview.duplicates, preview.failed], [1, 1, 3]);
  assert.deepEqual(preview.errors.map(({ row }) => row), [9, 10, 6]);
  assert.deepEqual(tables.Belajar, []);
  const { tasks: saved, importReport } = await service.updateLearning(own, { action: "importTasks", tasks });
  assert.deepEqual(importReport, preview);
  assert.equal(saved[0].createdAt, "2/11/2026");
  assert.equal(tables.Belajar[0].owner, student.id);
  assert.equal(tables.Akun.find(({ id }) => id === student.id).role, "student");
  assert.equal((await service.learning(other)).data.tasks.length, 0);
  assert.throws(() => service.updateLearning(bk, { action: "importTasks", tasks }), { status: 403 });
  const id = saved[0].id;
  await assert.rejects(service.updateLearning(other, { action: "editTask", id, title: "Asing", priority: "Rendah" }), { status: 404 });
  await service.updateLearning(own, { action: "editTask", id, title: "Latihan Mekanika", priority: "Rendah" });
  const retry = await service.updateLearning(own, { action: "importTasks", tasks: tasks.slice(0, 1) });
  assert.equal(retry.importReport.duplicates, 1);
  assert.equal(retry.tasks[0].title, "Latihan Mekanika");
  await Promise.all([1, 2].map(() => service.updateLearning(own, { action: "toggleTask", id, completed: false })));
  assert.equal((await service.learning(own)).data.tasks[0].completed, false);
  const deleted = await service.updateLearning(own, { action: "deleteTask", id });
  assert.deepEqual(deleted.tasks, []);
  assert.equal(tables.Belajar[0].deleted, true);
});

test("BK summary uses separate survey and barrier sources and includes no individual response or reflection content", async () => {
  const { service, actor, student, teacher, stranger, tables, admin } = fixture();
  const [own, bk, other, central] = await Promise.all([student, teacher, stranger, admin].map(actor));
  const rows = [
    { code: "A-1", konsentrasi: "2", target: 4, strategi: 3, evaluasi: 5, schoolId: "b", email: stranger.email },
    { code: "a-1", konsentrasi: "1", target: 1, strategi: 1, evaluasi: 1 },
    { code: "a-2", konsentrasi: "9", target: 1, strategi: 1, evaluasi: 1 },
  ];
  await assert.rejects(service.bkSummary(central), { status: 403 });
  assert.throws(() => service.importSurvey(own, { rows }), { status: 403 });
  assert.deepEqual((await service.dashboard(bk, null, "siswa")).classes.map(({ id }) => id), ["x"]);
  await service.saveConsent(own, {
    version: CONSENT_VERSION,
    items: { data_processing: true, data_visibility: true, usage_rules: true, anonymized_evaluation: true, parental_notice: true },
  });
  await service.updateLearning(own, { action: "saveBarriers", barrierIds: ["hp", "lingkungan", "lingkungan", "materi"] });
  await service.updateLearning(other, { action: "saveBarriers", barrierIds: ["waktu"] });
  await assert.rejects(service.updateLearning(own, { action: "saveBarriers", barrierIds: ["private"] }), { status: 400 });
  await service.updateLearning(own, { action: "saveReflection", learned: "Isi pribadi", feeling: "Tenang", improvement: "Jeda" });
  const taskData = await service.updateLearning(own, { action: "addTask", title: "Tugas", priority: "Sedang" });
  await service.updateLearning(own, { action: "toggleTask", id: taskData.tasks[0].id, completed: true });
  const emptySurvey = await service.bkSummary(bk);
  assert.equal(emptySurvey.surveyRespondents, 0);
  assert.equal(emptySurvey.barrierRespondents, 1);
  assert.equal(emptySurvey.barriers.waktu, 0);
  assert.equal(emptySurvey.barriers.lingkungan, 1);
  assert.equal(emptySurvey.barriers.materi, 1);
  assert.equal(emptySurvey.totals.rplAchieved, 1);
  assert.equal(emptySurvey.totals.doneTasks, 1);
  const preview = await service.importSurvey(bk, { rows, preview: true });
  assert.deepEqual([preview.imported, preview.duplicates, preview.failed], [1, 1, 1]);
  assert.deepEqual(tables.Angket, []);
  const imports = await Promise.all([service.importSurvey(bk, { rows }), service.importSurvey(bk, { rows })]);
  assert.deepEqual(imports.map(({ imported }) => imported), [1, 0]);
  assert.equal(tables.Angket[0].schoolId, "a");
  assert.equal(tables.Angket[0].email, undefined);
  tables.Angket.push({ ...tables.Angket[0], id: "other-survey", schoolId: "b" });
  const summary = await service.bkSummary(bk);
  assert.equal(summary.surveyRespondents, 1);
  assert.deepEqual(summary.survey.konsentrasi, [0, 1, 0, 0, 0]);
  assert.equal(summary.totals.students, 1);
  assert.doesNotMatch(JSON.stringify(summary), /Isi pribadi|a-1|siswa-a/i);
});

test("Admin can use Guru BK features within the selected school", async () => {
  const { admin, teacher, student, service, actor } = fixture();
  const [central, bk, pupil] = await Promise.all([actor(admin), actor(teacher), actor(student)]);
  await assert.rejects(service.bkStudents(central), { status: 403 });
  await assert.rejects(service.bkSummary(central, "unknown"), { status: 404 });
  await assert.rejects(service.bkStudents(bk, "b"), { status: 403 });
  await assert.rejects(service.modules(bk, "b"), { status: 403 });
  await assert.rejects(service.bkSummary(pupil, "a"), { status: 403 });
  assert.deepEqual((await service.bkStudents(central, "b")).students.map(({ id }) => id), ["siswa-b"]);

  await service.saveModule(central, {
    title: "Materi pilihan sekolah B", description: "Materi konsentrasi belajar.",
    editUrl: "https://drive.google.com/file/d/module_B123456789/view",
  }, undefined, false, "b");
  assert((await service.modules(central, "b")).some(({ title }) => title === "Materi pilihan sekolah B"));
  assert(!(await service.modules(bk)).some(({ title }) => title === "Materi pilihan sekolah B"));
});

test("Admin student preview keeps test activity separate from private student data", async () => {
  const { admin, student, service, actor } = fixture();
  const [central, pupil] = await Promise.all([actor(admin), actor(student)]);
  await service.updateLearning(pupil, { action: "saveReflection", learned: "Catatan asli", feeling: "Baik", improvement: "Latihan" });
  await assert.rejects(service.learning(central), { status: 403 });
  await assert.rejects(service.learning(pupil, true), { status: 403 });
  assert.throws(() => service.updateLearning(pupil, { action: "startFocus" }, true), { status: 403 });
  assert.equal((await service.learning(central, true)).data.reflections.length, 0);
  await service.updateLearning(central, {
    action: "saveReflection", learned: "Catatan uji", feeling: "Baik", improvement: "Latihan",
  }, true);
  await service.updateLearning(central, { action: "startFocus", requestId: randomUUID(), durationMinutes: 10 }, true);
  const { data } = await service.learning(central, true);
  assert.equal(data.reflections[0].learned, "Catatan uji");
  assert.equal(data.timer.durationMinutes, 10);
  const { data: privateData } = await service.learning(pupil);
  assert.equal(privateData.reflections[0].learned, "Catatan asli");
  assert.equal(privateData.timer, null);
});

test("Focus timer survives reads and retries, validates elapsed time and groups real completions in Jakarta", async () => {
  const { service, actor, student, stranger, teacher, advance, tables } = fixture();
  const [own, other, bk] = await Promise.all([student, stranger, teacher].map(actor));
  await service.saveConsent(own, {
    version: CONSENT_VERSION,
    items: { data_processing: true, data_visibility: true, usage_rules: true, anonymized_evaluation: true, parental_notice: true },
  });
  const initial = (await service.learning(own)).data;
  assert.equal(initial.activity.length, 7);
  assert(initial.activity.every(({ active }) => !active));
  const { tasks: [task] } = await service.updateLearning(own, { action: "addTask", title: "Matematika", priority: "Tinggi" });
  const start = { action: "startFocus", requestId: randomUUID(), durationMinutes: 1, taskId: task.id };
  await assert.rejects(service.updateLearning(other, start), { status: 400 });
  await assert.rejects(service.updateLearning(own, { ...start, durationMinutes: 0 }), { status: 400 });
  const [opened, retried] = await Promise.all([service.updateLearning(own, start), service.updateLearning(own, start)]);
  const { id } = opened.timer;
  assert.equal(retried.timer.id, id);
  assert.equal((await service.learning(own)).data.timer.topic, "Matematika");
  await assert.rejects(service.updateLearning(own, { ...start, requestId: randomUUID() }), { status: 409 });
  await assert.rejects(service.updateLearning(own, { action: "recordFocus", id, version: 0 }), { status: 409 });
  await assert.rejects(service.updateLearning(other, { action: "resetFocus", id, version: 0 }), { status: 404 });
  advance(10);
  const paused = await service.updateLearning(own, { action: "pauseFocus", id, version: 0 });
  assert.equal(paused.timer.remainingMs, 50_000);
  advance(90);
  await assert.rejects(service.updateLearning(own, { action: "recordFocus", id, version: 1 }), { status: 409 });
  const resumed = await service.updateLearning(own, { action: "resumeFocus", id, version: 1 });
  assert.equal(resumed.timer.deadline - resumed.timer.serverNow, 50_000);
  advance(50);
  const focus = { action: "recordFocus", id, version: 2 };
  const completions = await Promise.all([service.updateLearning(own, focus), service.updateLearning(own, focus)]);
  assert.deepEqual(completions.map(({ focusSessions }) => focusSessions.length), [1, 1]);
  assert.equal(completions[0].activity.at(-1).minutes, 1);
  await service.updateLearning(own, { action: "toggleTask", id: task.id, completed: true });
  assert.equal((await service.learning(own)).data.activity.at(-1).doneTasks, 1);
  assert.equal((await service.bkSummary(bk)).totals.focusCount, 1);
  const reset = (await service.updateLearning(own, { ...start, requestId: randomUUID(), taskId: null })).timer;
  await service.updateLearning(own, { action: "resetFocus", id: reset.id, version: 0 });
  advance(90);
  await assert.rejects(service.updateLearning(own, { action: "recordFocus", id: reset.id, version: 0 }), { status: 404 });
  assert.equal((await service.learning(own)).data.focusSessions.length, 1);

  tables.Belajar.push({ id: "legacy", kind: "focus", owner: student.id, durationMinutes: 25, topic: "Lama",
    createdAt: "2026-09-19T17:02:00.000Z" });
  const data = (await service.learning(own)).data;
  const nextDayJakarta = data.activity.find(({ date }) => date === "2026-09-20");
  assert.equal(nextDayJakarta.minutes, 25);
  assert.equal(data.activity.find(({ date }) => date === "2026-09-19").minutes, 0);
});

test("welcome_seen_at resets on every new login while tutorial fields persist per account", async () => {
  const { service, login, student, teacher, admin, advance, tables } = fixture();
  const firstSession = await login(student);
  const studentAccess = await service.context(firstSession);
  assert.equal(studentAccess.actor.welcome_seen_at, null);
  assert.equal(studentAccess.actor.tutorial_completed_at, null);
  assert.equal(studentAccess.actor.tutorial_hidden, false);
  assert.equal(getNextOnboardingStep(studentAccess.actor), "/selamat-datang");

  const welcomed = await service.markWelcomeSeen(studentAccess);
  assert.match(welcomed.welcome_seen_at, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  assert.equal(tables.Akun.find(({ id }) => id === student.id).welcome_seen_at, welcomed.welcome_seen_at);
  assert.equal(getNextOnboardingStep(welcomed), "/persetujuan");

  // Di dalam sesi yang sama, markWelcomeSeen bersifat idempoten
  advance(120);
  const sameSessionAccess = await service.context(firstSession);
  assert.equal(sameSessionAccess.actor.welcome_seen_at, welcomed.welcome_seen_at);
  const repeatedWelcome = await service.markWelcomeSeen(sameSessionAccess);
  assert.equal(repeatedWelcome.welcome_seen_at, welcomed.welcome_seen_at);

  // Selesaikan persetujuan terlebih dahulu -> lanjut ke /tutorial
  const consented = await service.saveConsent(await service.context(firstSession), {
    version: CONSENT_VERSION,
    items: {
      data_processing: true,
      data_visibility: true,
      usage_rules: true,
      anonymized_evaluation: false,
      parental_notice: true,
    },
  });
  assert.equal(getNextOnboardingStep(consented), "/tutorial");

  const afterConsentAccess = await service.context(firstSession);
  await assert.rejects(service.updateTutorial(afterConsentAccess, { hidden: "yes" }), { status: 400 });

  // Lewati / selesai tanpa menyembunyikan permanen -> lanjut ke Beranda
  const skipped = await service.updateTutorial(afterConsentAccess, { hidden: false });
  assert.match(skipped.tutorial_completed_at, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  assert.equal(skipped.tutorial_hidden, false);
  assert.equal(getNextOnboardingStep(skipped), "/");

  // Login baru selalu menampilkan /selamat-datang lagi, lalu langsung ke Beranda karena tutorial & persetujuan sudah selesai
  advance(60);
  await service.endSession(firstSession);
  const secondSession = await login(student);
  const reloggedAccess = await service.context(secondSession);
  assert.equal(reloggedAccess.actor.welcome_seen_at, null);
  assert.equal(reloggedAccess.actor.tutorial_completed_at, skipped.tutorial_completed_at);
  assert.equal(reloggedAccess.actor.consent_version, CONSENT_VERSION);
  assert.equal(getNextOnboardingStep(reloggedAccess.actor), "/selamat-datang");
  const reloggedWelcomed = await service.markWelcomeSeen(reloggedAccess);
  assert.equal(getNextOnboardingStep(reloggedWelcomed), "/");

  // Sembunyikan permanen lalu aktifkan kembali lewat sidebar
  const reloggedAfterWelcome = await service.context(secondSession);
  const hidden = await service.updateTutorial(reloggedAfterWelcome, { hidden: true });
  assert.equal(hidden.tutorial_completed_at, skipped.tutorial_completed_at);
  assert.equal(hidden.tutorial_hidden, true);
  assert.equal(getNextOnboardingStep(hidden), "/");

  const reenabled = await service.updateTutorial(reloggedAfterWelcome, { hidden: false });
  assert.equal(reenabled.tutorial_completed_at, skipped.tutorial_completed_at);
  assert.equal(reenabled.tutorial_hidden, false);

  const bkSession = await login(teacher);
  const bkWelcomed = await service.markWelcomeSeen(await service.context(bkSession));
  assert.equal(getNextOnboardingStep(bkWelcomed), "/persetujuan");
  const bkConsented = await service.saveConsent(await service.context(bkSession), {
    version: CONSENT_VERSION,
    items: { data_processing: true, data_visibility: true, usage_rules: true, anonymized_evaluation: true },
  });
  assert.equal(getNextOnboardingStep(bkConsented), "/tutorial");
  const bkDone = await service.updateTutorial(await service.context(bkSession), { hidden: false });
  assert.equal(getNextOnboardingStep(bkDone), "/bk");

  const adminSession = await login(admin);
  const adminWelcomed = await service.markWelcomeSeen(await service.context(adminSession));
  assert.equal(getNextOnboardingStep(adminWelcomed), "/persetujuan");
  const adminConsented = await service.saveConsent(await service.context(adminSession), {
    version: CONSENT_VERSION,
    items: { data_processing: true, data_visibility: true, usage_rules: true, anonymized_evaluation: false },
  });
  assert.equal(getNextOnboardingStep(adminConsented), "/admin");
});

test("consents enforce required items, conditional parental notice, and re-consent on version change", async () => {
  const { service, store, login, student, teacher, advance, tables } = fixture();
  const refTime = Date.parse("2026-12-12T00:00:00Z");

  assert.equal(requiresParentalNotice({ role: "student" }, refTime), true);
  assert.equal(requiresParentalNotice({ role: "student", birthDate: "2010-05-01" }, refTime), true);
  assert.equal(requiresParentalNotice({ role: "student", birthDate: "2007-05-01" }, refTime), false);
  assert.equal(requiresParentalNotice({ role: "bk" }, refTime), false);
  assert.equal(getConsentItemsForUser({ role: "student" }, refTime).length, 5);
  assert.equal(getConsentItemsForUser({ role: "bk" }, refTime).length, 4);

  const sessionId = await login(student);
  const access = await service.context(sessionId);
  assert.equal(hasValidConsent(access.actor), false);

  // Gagal bila butir wajib belum dicentang atau versi tidak cocok
  await assert.rejects(
    service.saveConsent(access, {
      version: CONSENT_VERSION,
      items: { data_processing: true, data_visibility: true, usage_rules: false, parental_notice: true },
    }),
    { status: 400 },
  );
  await assert.rejects(
    service.saveConsent(access, {
      version: "0.9.0",
      items: { data_processing: true, data_visibility: true, usage_rules: true, parental_notice: true },
    }),
    { status: 409 },
  );

  // Simpan persetujuan versi saat ini
  const saved = await service.saveConsent(access, {
    version: CONSENT_VERSION,
    items: { data_processing: true, data_visibility: true, usage_rules: true, anonymized_evaluation: false, parental_notice: true },
  });
  assert.equal(hasValidConsent(saved), true);
  assert.equal(tables.Consents.length, 1);
  assert.equal(tables.Consents[0].user_id, student.id);
  assert.equal(tables.Consents[0].consent_version, CONSENT_VERSION);
  assert.equal(tables.Consents[0].consent_items.anonymized_evaluation, false);

  await service.markWelcomeSeen(await service.context(sessionId));
  await service.updateTutorial(await service.context(sessionId), { hidden: false });
  assert.equal(getNextOnboardingStep((await service.context(sessionId)).actor), "/");

  // Perubahan consent_version memicu persetujuan ulang
  const bumpedVersion = "999.0.0";
  const bumpedService = createFocura(store, {
    now: () => 1_790_000_060_000,
    masterEmail: "master@example.test",
    consentVersion: bumpedVersion,
  });
  const bumpedAccess = await bumpedService.context(sessionId);
  assert.equal(bumpedAccess.actor.consent_version, CONSENT_VERSION);
  assert.equal(bumpedAccess.actor.consent_accepted_at, null);
  assert.equal(hasValidConsent(bumpedAccess.actor, bumpedVersion), false);
  assert.equal(getNextOnboardingStep(bumpedAccess.actor, ONBOARDING_ROUTES, bumpedVersion), "/persetujuan");

  advance(60);
  const reconsented = await bumpedService.saveConsent(bumpedAccess, {
    version: bumpedVersion,
    items: { data_processing: true, data_visibility: true, usage_rules: true, anonymized_evaluation: true, parental_notice: true },
  });
  assert.equal(hasValidConsent(reconsented, bumpedVersion), true);
  assert.equal(getNextOnboardingStep(reconsented, ONBOARDING_ROUTES, bumpedVersion), "/");
  const history = await bumpedService.listConsents(await bumpedService.context(sessionId));
  assert.deepEqual(history.consents.map((c) => c.consent_version), [bumpedVersion, CONSENT_VERSION]);

  // Guru BK tidak wajib mengisi parental_notice
  const bkAccess = await service.context(await login(teacher));
  const bkConsent = await service.saveConsent(bkAccess, {
    version: CONSENT_VERSION,
    items: { data_processing: true, data_visibility: true, usage_rules: true, anonymized_evaluation: false },
  });
  assert.equal(hasValidConsent(bkConsent), true);
  assert.equal("parental_notice" in bkConsent.latest_consent.consent_items, false);
});

test("tourSteps defines stable data-tour steps per role and skips tour for admin", () => {
  assert.equal(getTourRoleKey({ role: "student" }), "siswa");
  assert.equal(getTourRoleKey({ role: "bk" }), "guru");
  assert.equal(getTourRoleKey({ role: "admin" }), null);
  assert.equal(getTourStepsForUser({ role: "student" }).length, 9);
  assert.equal(getTourStepsForUser({ role: "bk" }).length, 6);
  assert.deepEqual(getTourStepsForUser({ role: "admin" }), []);

  for (const list of [tourSteps.siswa, tourSteps.guru]) {
    for (const step of list) {
      assert(step.id && step.route && step.title && step.description);
      for (const selector of step.target.split(",").map((part) => part.trim())) {
        assert.match(selector, /^\[data-tour="[^"]+"\]$/);
      }
      assert.doesNotMatch(step.title + step.description, /—/);
    }
  }
});

test("getNextOnboardingStep and safeReturnPath enforce onboarding sequence and safe redirects", () => {
  const fullRoutes = { welcome: "/selamat-datang", tutorial: "/tutorial", consent: "/persetujuan" };
  assert.equal(getHomePath({ role: "student" }), "/");
  assert.equal(getHomePath({ role: "bk" }), "/bk");
  assert.equal(getHomePath({ role: "admin" }), "/admin");

  assert.equal(getNextOnboardingStep({ role: "student", welcome_seen_at: null }, fullRoutes), "/selamat-datang");
  assert.equal(
    getNextOnboardingStep({ role: "student", welcome_seen_at: "2026-12-12T08:00:00.000Z", tutorial_completed_at: null, tutorial_hidden: false, consent_accepted_at: null }, fullRoutes),
    "/persetujuan",
  );
  assert.equal(
    getNextOnboardingStep({ role: "student", welcome_seen_at: "2026-12-12T08:00:00.000Z", tutorial_completed_at: null, tutorial_hidden: false, consent_version: CONSENT_VERSION, consent_accepted_at: "2026-12-12T08:01:00.000Z" }, fullRoutes),
    "/tutorial",
  );
  assert.equal(
    getNextOnboardingStep({ role: "student", welcome_seen_at: "2026-12-12T08:00:00.000Z", tutorial_completed_at: "2026-12-12T08:01:00.000Z", tutorial_hidden: false, consent_accepted_at: null }, fullRoutes),
    "/persetujuan",
  );
  assert.equal(
    getNextOnboardingStep({ role: "student", welcome_seen_at: "2026-12-12T08:00:00.000Z", tutorial_completed_at: null, tutorial_hidden: true, consent_accepted_at: null }, fullRoutes),
    "/persetujuan",
  );
  assert.equal(
    getNextOnboardingStep({ role: "student", welcome_seen_at: "2026-12-12T08:00:00.000Z", tutorial_completed_at: "2026-12-12T08:01:00.000Z", tutorial_hidden: true, consent_version: CONSENT_VERSION, consent_accepted_at: "2026-12-12T08:05:00.000Z" }, fullRoutes),
    "/",
  );
  assert.equal(
    getNextOnboardingStep({ role: "student", welcome_seen_at: "2026-12-12T08:00:00.000Z", tutorial_completed_at: null, tutorial_hidden: false }),
    "/persetujuan",
  );
  assert.equal(
    getNextOnboardingStep({ role: "student", welcome_seen_at: "2026-12-12T08:00:00.000Z", tutorial_completed_at: null, tutorial_hidden: false, consent_version: CONSENT_VERSION, consent_accepted_at: "2026-12-12T08:01:00.000Z" }),
    "/tutorial",
  );
  assert.equal(
    getNextOnboardingStep({ role: "student", welcome_seen_at: "2026-12-12T08:00:00.000Z", tutorial_completed_at: "2026-12-12T08:01:00.000Z", tutorial_hidden: false, consent_version: CONSENT_VERSION, consent_accepted_at: "2026-12-12T08:02:00.000Z" }),
    "/",
  );

  assert.equal(safeReturnPath("/#tugas"), "/#tugas");
  assert.equal(safeReturnPath("//evil.test", "/"), "/");
  assert.equal(safeReturnPath("https://evil.test", "/"), "/");
  assert.equal(safeReturnPath("/\\evil", "/"), "/");
});

test("shared student navigation config defines 5 mobile bottom slots and keeps all features reachable", () => {
  const bottom = getMobileBottomNavItems();
  assert.deepEqual(
    bottom.map((item) => item.id),
    ["beranda", "tugas", "fokus", "progres", "profil"],
  );
  assert.equal(bottom[2].isPrimaryAction, true);
  assert.equal(bottom[4].href, "/profil");
  assert.equal(bottom[4].isRoute, true);

  assert.equal(STUDENT_SECTION_IDS.size, 9);
  assert.equal(STUDENT_NAV_ITEMS.length, 10);
  assert.deepEqual(getMobileExtraNavItems().map((item) => item.id), ["rpl"]);
  assert.equal(getStudentNavItem("tidak-ada").id, "beranda");
  for (const item of STUDENT_NAV_ITEMS) {
    assert.doesNotMatch(String(item.context || ""), /langkah/i);
  }
  for (const id of ["materi", "hambatan", "tugas", "fokus", "refleksi", "konsultasi"]) {
    assert.equal(getStudentNavItem(id).context, undefined);
  }
  assert.equal(getStudentNavItem("beranda").context, "RUANG FOKUS");

  assert.equal(getUserInitials("Siti Rahma Putri"), "SP");
  assert.equal(getUserInitials("Siswa Demo 1"), "SD");
  assert.equal(getUserInitials("Budi"), "BU");
  assert.equal(getUserInitials(""), "U");

  assert.equal(formatStudentClass(""), "Belum memiliki kelas");
  assert.equal(formatStudentClass("Belum Memiliki Kelas"), "Belum memiliki kelas");
  assert.equal(formatStudentClass("X IPA 1"), "X IPA 1");
});

test("focura.profile resolves class and school for student, fallback for unassigned class, and non-student roles", async () => {
  const { service, login, student, teacher, admin, tables } = fixture();
  const studentSession = await login(student);
  const teacherSession = await login(teacher);
  const adminSession = await login(admin);

  const studentCtx = await service.context(studentSession);
  const teacherCtx = await service.context(teacherSession);
  const adminCtx = await service.context(adminSession);

  const studentProfile = await service.profile(studentCtx);
  assert.equal(studentProfile.kelas, "X");
  assert.equal(studentProfile.schoolName, "SMA Negeri 1 Bandar Lampung");
  assert.equal(studentProfile.activeTimer, null);

  await service.updateLearning(studentCtx, {
    action: "startFocus",
    requestId: randomUUID(),
    durationMinutes: 10,
    topic: "Latihan Fokus",
  });
  const withTimerProfile = await service.profile(studentCtx);
  assert.equal(withTimerProfile.activeTimer?.durationMinutes, 10);
  assert(withTimerProfile.activeTimer?.deadline > withTimerProfile.activeTimer?.serverNow);

  tables.Akun.find((entry) => entry.id === student.id).classId = null;
  const refreshedStudentCtx = await service.context(studentSession);
  const noClassProfile = await service.profile(refreshedStudentCtx);
  assert.equal(noClassProfile.kelas, "Belum memiliki kelas");

  const teacherProfile = await service.profile(teacherCtx);
  assert.equal(teacherProfile.schoolName, "SMA Negeri 1 Bandar Lampung");
  assert.equal(teacherProfile.kelas, "");

  const adminProfile = await service.profile(adminCtx);
  assert.equal(adminProfile.schoolName, "");
  assert.equal(adminProfile.kelas, "");
});
