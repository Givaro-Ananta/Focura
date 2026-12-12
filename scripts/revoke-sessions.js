import { parseArgs } from "node:util";
import { activeSessionUntil, isSessionConfirmed } from "../src/server/session-policy.js";
import { sheets } from "../src/server/sheets.js";

export async function revokeSessions(store, { account, allStale, includeActive, now = Date.now } = {}) {
  if (Boolean(account) === Boolean(allStale) || (includeActive && !account)) {
    throw new Error("Gunakan --all-stale atau --account <NIS/NIP>. --include-active hanya berlaku dengan --account.");
  }
  const { Akun = [], Sesi } = await store.read(...(account ? ["Akun", "Sesi"] : ["Sesi"]));
  let accountId;
  if (account) {
    const identifier = account.trim().toLowerCase();
    if (!identifier) throw new Error("NIS/NIP wajib diisi.");
    const matches = Akun.filter((entry) =>
      (entry.role === "student" && String(entry.nis ?? "").trim().toLowerCase() === identifier) ||
      (entry.role === "bk" && String(entry.nip ?? "").trim().toLowerCase() === identifier));
    if (matches.length !== 1) throw new Error("NIS/NIP tidak ditemukan atau cocok dengan lebih dari satu akun.");
    accountId = matches[0].id;
  }
  const time = now();
  const changes = Sesi
    .filter((session) => !session.revokedAt && (!accountId || session.accountId === accountId) &&
      (includeActive || !isSessionConfirmed(session) || !activeSessionUntil(session, time)))
    .map((session) => ["Sesi", { ...session, revokedAt: time }]);
  if (changes.length) await store.write(changes);
  return changes.length;
}

if (import.meta.main) {
  try {
    const { values } = parseArgs({ options: {
      account: { type: "string" }, "all-stale": { type: "boolean" }, "include-active": { type: "boolean" },
    } });
    const count = await revokeSessions(sheets, {
      account: values.account, allStale: values["all-stale"], includeActive: values["include-active"],
    });
    console.log(`${count} sesi dicabut.`);
  } catch (error) {
    console.error("Pencabutan sesi gagal.", error.message);
    process.exitCode = 1;
  }
}
