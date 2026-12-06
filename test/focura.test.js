import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createDemoStore, demoProfile } from "../src/server/demo.js";
import { createFocura, hashPassword, SESSION_AGE } from "../src/server/focura.js";

const profile = (account) => ({ email: account.email, email_verified: true, sub: "google-" + account.id });
const PASSWORD = "Password123";
const passwordHash = await hashPassword(PASSWORD);

function fixture() {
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
    Sesi: [], Belajar: [], Modul: [], Angket: [],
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
  const service = createFocura(store, { now: () => now, masterEmail: "master@example.test" });
  const login = (entry) => {
    const current = tables.Akun.find((account) => account.id === entry.id) || entry;
    return current.role && current.role !== "admin"
      ? service.startPasswordSession(current.role, current.nis || current.nip, PASSWORD) : service.startSession(profile(current));
  };
  const actor = async (entry) => service.context(await login(entry));
  return { admin, teacher, secondTeacher, student, stranger, service, store, tables, emails, actor, login,
    advance(seconds) { now += seconds * 1000; } };
}

test("Google login is for Admin Central only and requires a verified, allowlisted email", async () => {
  const { service, emails, admin, actor, tables, student } = fixture();
  const newAdmin = { email: " ADMIN2@example.test ", email_verified: true, sub: "google-admin2" };
  await assert.rejects(service.startSession(newAdmin), { status: 403 });
  emails.add("admin2@example.test");
  await assert.rejects(service.startSession(newAdmin), /belum lengkap/);
  const access = await actor(admin);
  await service.saveAccount(access, { email: newAdmin.email, fullName: "Admin Dua", role: "admin" });
  await assert.rejects(service.startSession({ ...newAdmin, email_verified: false }), { status: 403 });
  await Promise.all([service.startSession(newAdmin), service.startSession(newAdmin)]);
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

test("Guru BK register with NIP and need Admin Central approval", async () => {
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

test("Guru BK reset student passwords and Admin Central resets Guru BK passwords", async () => {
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
  assert.equal((await service.dashboard(await actor(teacher))).students[0].nis, "999111");
  await assert.rejects(service.updateStudent(access, stranger.id, { nis: "777777" }), { status: 404 });
  await assert.rejects(service.updateStudent(access, student.id, { nis: stranger.nis }), { status: 409 });
  await assert.rejects(service.updateStudent(access, student.id, { classId: "y" }), { status: 400 });
});

test("Admin Central creates Guru BK and student profiles without email and keeps identifiers unique", async () => {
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

test("Admin Central can delete profiles while protecting administrator access", async () => {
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
  const session = await service.startPasswordSession("student", student.nis, PASSWORD);
  tables.Belajar.push({ id: "riwayat", owner: student.id });
  await service.deleteAccount(access, student.id);
  await service.deleteAccount(access, student.id);
  assert(!emails.has(student.email));
  assert(!tables.Akun.some((account) => account.id === student.id));
  assert(tables.Sesi.find(({ id }) => id === session).revokedAt);
  assert(tables.Belajar.some(({ owner }) => owner === student.id));
  await assert.rejects(service.context(session), { status: 401 });
  await assert.rejects(service.startPasswordSession("student", student.nis, PASSWORD), { status: 401 });
  assert.deepEqual((await service.centralView(await actor(admin), "akun")).protectedEmails,
    [masterProfile.email, admin.email]);
});

test("Admin sees both schools and counts users once across sessions", async () => {
  const { service, admin, teacher, secondTeacher, student, stranger, actor, login, advance } = fixture();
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
  const directory = await service.centralView(await actor(admin), "akun");
  assert(!directory.accounts.some(({ role }) => role === "guardian"));
  assert(!directory.pendingEmails.includes(oldGuardian.email));
  assert(!(await service.dashboard(await actor(admin))).accounts.some(({ role }) => role === "guardian"));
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
  const { service, admin, student, stranger, actor, login } = fixture();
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

test("Admin Central can use Guru BK features within the selected school", async () => {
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
