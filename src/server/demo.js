import { DEFAULT_SCHOOLS } from "./default-schools.js";

export const demoEnabled = process.env.NODE_ENV === "development" && process.env.FOCURA_LOCAL_DEMO === "1";

export const demoProfile = {
  sub: "focura-local-demo",
  email: "admin@focura.test",
  email_verified: true,
  name: "Admin Demo",
};

export const demoProfiles = {
  admin: demoProfile,
  bk: { sub: "focura-demo-bk", email: "bk1@focura.test", email_verified: true, name: "Guru BK Demo 1" },
  student: { sub: "focura-demo-siswa", email: "siswa1@focura.test", email_verified: true, name: "Siswa Demo 1" },
  "student-other": { sub: "focura-demo-siswa-lain", email: "siswa2@focura.test", email_verified: true, name: "Siswa Demo 2" },
};

export function createDemoStore() {
  const [firstSchool, secondSchool] = DEFAULT_SCHOOLS;
  const tables = {
    Akun: [
      { id: "bk-1", fullName: "Guru BK Demo 1", email: "bk1@focura.test", role: "bk", schoolId: firstSchool.id, enabled: true, welcome_seen_at: null, tutorial_completed_at: null, tutorial_hidden: false },
      { id: "bk-2", fullName: "Guru BK Demo 2", email: "bk2@focura.test", role: "bk", schoolId: firstSchool.id, enabled: true, welcome_seen_at: null, tutorial_completed_at: null, tutorial_hidden: false },
      { id: "siswa-1", fullName: "Siswa Demo 1", email: "siswa1@focura.test", role: "student", schoolId: firstSchool.id, classId: "bl-1-xi", nis: "001", enabled: true, welcome_seen_at: null, tutorial_completed_at: null, tutorial_hidden: false },
      { id: "siswa-2", fullName: "Siswa Demo 2", email: "siswa2@focura.test", role: "student", schoolId: secondSchool.id, classId: "bl-2-xi", nis: "002", enabled: true, welcome_seen_at: null, tutorial_completed_at: null, tutorial_hidden: false },
    ],
    Sekolah: structuredClone(DEFAULT_SCHOOLS),
    Kelas: [{ id: "bl-1-xi", schoolId: firstSchool.id, name: "XI" }, { id: "bl-2-xi", schoolId: secondSchool.id, name: "XI" }],
    Sesi: [], Belajar: [], Modul: [], Angket: [], Consents: [],
  };
  const allowed = new Set([demoProfile.email, ...tables.Akun.map((account) => account.email)]);
  return {
    async emails() { return new Set(allowed); },
    async addEmail(email) { allowed.add(email); },
    async removeEmail(email) { allowed.delete(email); },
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
}
