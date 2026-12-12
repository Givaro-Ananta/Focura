import test from "node:test";
import assert from "node:assert/strict";
import { revokeSessions } from "../scripts/revoke-sessions.js";
import { createAuthOptions } from "../src/server/auth.js";
import { createDemoStore } from "../src/server/demo.js";
import { createFocura, hashPassword, UNCONFIRMED_SESSION_TTL_MS } from "../src/server/focura.js";
import { getPageGuardRedirect } from "../src/server/guards.js";
import { finalizeAuthResponse, readDeviceIdFromRequest } from "../src/server/login-response.js";
import {
  activeSessionUntil,
  enforceSingleSession,
  hashDeviceId,
  isSessionConfirmed,
  SESSION_IDLE_MS,
} from "../src/server/session-policy.js";

const PASSWORD = "Password123!";
const passwordHash = await hashPassword(PASSWORD);

function createLoginFixture({ singleSession = true, sessionScope } = {}) {
  let clock = 1_790_000_000_000;
  const tables = {
    Akun: [
      {
        id: "siswa-1",
        fullName: "Siswa Uji",
        role: "student",
        schoolId: "school-1",
        classId: "class-1",
        nis: "001",
        enabled: true,
        passwordHash,
      },
      {
        id: "bk-1",
        fullName: "BK Uji",
        role: "bk",
        schoolId: "school-1",
        nip: "19900101",
        enabled: true,
        passwordHash,
      },
    ],
    Sekolah: [{ id: "school-1", name: "SMAN 1 Uji" }],
    Kelas: [{ id: "class-1", schoolId: "school-1", name: "X IPA 1" }],
    Sesi: [],
    Belajar: [],
    Modul: [],
    Angket: [],
    Consents: [],
  };
  const emails = new Set();
  const store = {
    async emails() { return new Set(emails); },
    async read(...names) {
      return Object.fromEntries(names.map((n) => [n, structuredClone(tables[n] || [])]));
    },
    async readFresh(...names) {
      return this.read(...names);
    },
    async write(changes) {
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
  const service = createFocura(store, {
    now: () => clock,
    singleSession,
    sessionScope,
  });
  return {
    store,
    tables,
    service,
    now: () => clock,
    advanceTime: (ms) => { clock += ms; },
  };
}

test("Pemulihan sesi idempoten, menjangkau sesi tidak terkonfirmasi, dan memerlukan izin eksplisit untuk sesi aktif terkonfirmasi", async () => {
  const store = createDemoStore();
  const now = () => 1_790_000_000_000;
  const expiresAt = now() + 3_600_000;
  await store.write([
    ["Sesi", { id: "aktif", accountId: "siswa-1", startedAt: now(), lastSeenAt: now(), confirmedAt: now(), expiresAt }],
    ["Sesi", { id: "belum-konfirmasi", accountId: "siswa-1", startedAt: now(), lastSeenAt: now(), confirmedAt: null, expiresAt }],
    ["Sesi", { id: "usang", accountId: "siswa-1", startedAt: now() - SESSION_IDLE_MS, lastSeenAt: now() - SESSION_IDLE_MS, confirmedAt: now() - SESSION_IDLE_MS, expiresAt }],
    ["Sesi", { id: "akun-lain", accountId: "siswa-2", startedAt: now(), lastSeenAt: now(), confirmedAt: now(), expiresAt }],
  ]);
  assert.equal(await revokeSessions(store, { allStale: true, now }), 2);
  assert.equal(await revokeSessions(store, { allStale: true, now }), 0);
  assert.equal(await revokeSessions(store, { account: "001", now }), 0);
  await assert.rejects(revokeSessions(store, { allStale: true, includeActive: true, now }), /hanya berlaku/);
  assert.equal(await revokeSessions(store, { account: "001", includeActive: true, now }), 1);
  assert.equal(await revokeSessions(store, { account: "001", includeActive: true, now }), 0);
  const { Sesi } = await store.read("Sesi");
  assert.ok(Sesi.find(({ id }) => id === "belum-konfirmasi").revokedAt);
  assert.equal(Sesi.find(({ id }) => id === "akun-lain").revokedAt, undefined);
});

test("finalizeAuthResponse mencabut sesi jika NextAuth gagal menerbitkan cookie JWT atau mengembalikan error", async () => {
  const revoked = [];
  const endSession = async (id) => { revoked.push(id); };
  for (const response of [
    Response.json({ error: "gagal" }, { status: 401 }),
    new Response(null, { headers: { "Set-Cookie": "next-auth.session-token=; Max-Age=0" } }),
    new Response(null, { status: 500, headers: { "Set-Cookie": "next-auth.session-token=jwt" } }),
    Response.json({ url: "https://focura.test/?error=Callback" }, { status: 200, headers: { "Set-Cookie": "next-auth.session-token=jwt" } }),
  ]) {
    await finalizeAuthResponse(response, { createdSessionId: "sesi-gagal" }, endSession);
  }
  assert.equal(revoked.length, 4);

  const okResponse = Response.json(
    { url: "https://focura.test/" },
    { status: 200, headers: { "Set-Cookie": "__Secure-next-auth.session-token=jwt; Path=/; HttpOnly" } },
  );
  await finalizeAuthResponse(okResponse, { createdSessionId: "sesi-sukses" }, endSession);
  assert.equal(revoked.length, 4);

  const reqWithHeader = new Request("https://focura.test/api/auth/callback/password", {
    headers: { cookie: "other=1; focura_device=0123456789abcdef0123456789abcdef" },
  });
  assert.equal(readDeviceIdFromRequest(reqWithHeader), "0123456789abcdef0123456789abcdef");
});

test("Batas idle menormalkan epoch milidetik, toleran skew kecil, kompatibel mundur untuk confirmedAt, dan menolak waktu masa depan jauh", () => {
  const now = 1_790_000_000_000;
  const expiresAt = String(now + 60 * 60_000);
  // Baris lama tanpa confirmedAt: terkonfirmasi bila lastSeenAt ada
  assert.equal(isSessionConfirmed({ startedAt: now, lastSeenAt: now }), true);
  assert.equal(isSessionConfirmed({ startedAt: now }), false);
  // Baris baru dengan confirmedAt: null -> belum terkonfirmasi walau lastSeenAt ada
  assert.equal(isSessionConfirmed({ startedAt: now, lastSeenAt: now, confirmedAt: null }), false);
  assert.equal(isSessionConfirmed({ startedAt: now, lastSeenAt: now, confirmedAt: now }), true);

  // Skew kecil antar-instance (mis. 500ms) tetap diterima
  assert.ok(activeSessionUntil({ startedAt: now + 500, lastSeenAt: now + 500, confirmedAt: null, expiresAt }, now) > now);
  // Waktu masa depan jauh (> 30 detik) ditolak
  assert.equal(activeSessionUntil({ startedAt: now + 60_000, lastSeenAt: now + 60_000, confirmedAt: now, expiresAt }, now), 0);
  // String epoch dan batas idle 10 menit
  assert.equal(activeSessionUntil({ startedAt: String(now - 100), lastSeenAt: String(now - 100), expiresAt }, now), now - 100 + SESSION_IDLE_MS);
  assert.equal(activeSessionUntil({ startedAt: now - SESSION_IDLE_MS, lastSeenAt: now - SESSION_IDLE_MS, expiresAt }, now), 0);
  assert.equal(activeSessionUntil({ startedAt: now - SESSION_IDLE_MS, lastSeenAt: String(now - 100), expiresAt }, now), now - 100 + SESSION_IDLE_MS);
  // Sesi belum terkonfirmasi habis setelah 2 menit
  assert.equal(activeSessionUntil({ startedAt: now - UNCONFIRMED_SESSION_TTL_MS, lastSeenAt: now - UNCONFIRMED_SESSION_TTL_MS, confirmedAt: null, expiresAt }, now), 0);
  assert.equal(activeSessionUntil({ startedAt: now, expiresAt: "invalid" }, now), 0);
});

test("Enforcement Vercel produksi memerlukan pilihan eksplisit", () => {
  assert.equal(enforceSingleSession({ NODE_ENV: "production" }), true);
  assert.equal(enforceSingleSession({ NODE_ENV: "production", VERCEL: "1" }), false);
  assert.equal(enforceSingleSession({ NODE_ENV: "production", NEXTAUTH_URL: "https://contoh.vercel.app" }), false);
  assert.equal(enforceSingleSession({ NODE_ENV: "production", VERCEL: "1", SINGLE_SESSION_ENFORCEMENT: "on" }), true);
  assert.equal(enforceSingleSession({ SINGLE_SESSION_ENFORCEMENT: "off" }), false);
});

test("Alur NextAuth lengkap: authorize -> jwt tanpa baca ulang -> session pertama terautentikasi & mengisi confirmedAt -> tidak redirect ke login", async () => {
  const { service, store, tables, now } = createLoginFixture();
  const login = { id: "sesi-nextauth-1" };
  const authOptions = createAuthOptions(login, { service, demo: false });
  const passwordProvider = authOptions.providers.find((p) => (p.options?.id ?? p.id) === "password");
  const authorize = passwordProvider.options?.authorize ?? passwordProvider.authorize;
  const deviceId = "a".repeat(32);

  const authorizedUser = await authorize(
    { role: "student", identifier: "001", password: PASSWORD, deviceId },
    { headers: {} },
  );
  assert.equal(authorizedUser.focuraSessionId, login.id);
  assert.equal(authorizedUser.accountId, "siswa-1");
  assert.ok(authorizedUser.expiresAt > now());
  assert.equal(tables.Sesi[0].confirmedAt, null);
  assert.equal(tables.Sesi[0].lastSeenAt, now());
  assert.equal(tables.Sesi[0].deviceHash, hashDeviceId(deviceId));

  let readsDuringSignInAndJwt = 0;
  const originalRead = store.read.bind(store);
  const originalReadFresh = store.readFresh.bind(store);
  store.read = async (...names) => { readsDuringSignInAndJwt++; return originalRead(...names); };
  store.readFresh = async (...names) => { readsDuringSignInAndJwt++; return originalReadFresh(...names); };

  const allowed = await authOptions.callbacks.signIn({
    account: { provider: "password" },
    user: authorizedUser,
  });
  assert.equal(allowed, true);

  const token = await authOptions.callbacks.jwt({
    token: {},
    user: authorizedUser,
    account: { provider: "password" },
  });
  assert.equal(readsDuringSignInAndJwt, 0, "signIn dan jwt tidak boleh membaca ulang tab Sesi");
  assert.equal(token.focuraSessionId, login.id);
  assert.equal(token.accountId, "siswa-1");
  assert.equal(token.expiresAt, authorizedUser.expiresAt);

  store.read = originalRead;
  store.readFresh = originalReadFresh;

  const firstSession = await authOptions.callbacks.session({
    session: { expires: new Date(authorizedUser.expiresAt).toISOString() },
    token,
  });
  assert.equal(firstSession.user.id, "siswa-1");
  assert.equal(getPageGuardRedirect(firstSession.user, {}), "/selamat-datang");
  assert.equal(tables.Sesi[0].confirmedAt, now());
});

test("Aturan deviceId, sesi belum terkonfirmasi > 2 menit, dan tanpa deviceId tidak memblokir", async () => {
  const { service, tables, advanceTime } = createLoginFixture();

  // 1. Login dengan deviceId-1 dan konfirmasi via context
  const sid1 = await service.startPasswordSession("student", "001", PASSWORD, { deviceId: "1".repeat(32) });
  await service.context(sid1);

  // 2. Login kedua dari perangkat berbeda (deviceId-2) saat sesi lama terkonfirmasi & aktif -> 409
  await assert.rejects(
    service.startPasswordSession("student", "001", PASSWORD, { deviceId: "2".repeat(32) }),
    (err) => err.status === 409 && err.code === "SessionActive",
  );

  // 3. Login kedua dari perangkat sama (deviceId-1) -> berhasil, sesi lama dicabut
  const sid2 = await service.startPasswordSession("student", "001", PASSWORD, { deviceId: "1".repeat(32) });
  assert.notEqual(sid2, sid1);
  assert.ok(tables.Sesi.find((s) => s.id === sid1).revokedAt);
  await service.context(sid2);

  // 4. Login tanpa deviceId saat sesi lama punya deviceHash -> tidak memblokir, sesi lama dicabut
  const sidNoDev = await service.startPasswordSession("student", "001", PASSWORD);
  assert.ok(tables.Sesi.find((s) => s.id === sid2).revokedAt);
  assert.equal(tables.Sesi.find((s) => s.id === sidNoDev).deviceHash, undefined);
  await service.context(sidNoDev);

  // 5. Login dengan deviceId saat sesi lama tanpa deviceHash -> tidak memblokir, sesi lama dicabut
  const sidUnconfirmed = await service.startPasswordSession("student", "001", PASSWORD, { deviceId: "3".repeat(32) });
  assert.ok(tables.Sesi.find((s) => s.id === sidNoDev).revokedAt);
  assert.equal(tables.Sesi.find((s) => s.id === sidUnconfirmed).confirmedAt, null);

  // 6. Sesi tidak pernah terkonfirmasi (simulasi login terputus) > 2 menit -> tidak memblokir perangkat berbeda & dicabut
  advanceTime(UNCONFIRMED_SESSION_TTL_MS + 1_000);
  const sidAfterOrphan = await service.startPasswordSession("student", "001", PASSWORD, { deviceId: "4".repeat(32) });
  assert.ok(tables.Sesi.find((s) => s.id === sidUnconfirmed).revokedAt);
  assert.equal((await service.context(sidAfterOrphan)).actor.id, "siswa-1");
});

test("Error Sheets saat pengecekan sesi aktif gagal-terbuka (fail-open) dan tercatat di log", async (t) => {
  const { service, store, tables } = createLoginFixture();
  const logged = [];
  t.mock.method(console, "error", (...args) => { logged.push(args); });

  const sid1 = await service.startPasswordSession("student", "001", PASSWORD, { deviceId: "1".repeat(32) });
  await service.context(sid1);

  const originalReadFresh = store.readFresh.bind(store);
  store.readFresh = async (...names) => {
    if (names.length === 1 && names[0] === "Sesi") {
      throw new Error("Sheets quota exceeded");
    }
    return originalReadFresh(...names);
  };

  const sid2 = await service.startPasswordSession("student", "001", PASSWORD, { deviceId: "2".repeat(32) });
  assert.ok(sid2);
  assert.ok(logged.length >= 1, "Kesalahan pengecekan sesi aktif harus dicatat ke log server");
  assert.equal(tables.Sesi.some((s) => s.id === sid2), true);
  store.readFresh = originalReadFresh;
  assert.equal((await service.context(sid2)).actor.id, "siswa-1");
});

test("context(), jwt, dan session callback tidak pernah menghasilkan 409 walau ada beberapa sesi aktif", async () => {
  const { service, tables, now } = createLoginFixture({ singleSession: false });
  const sid1 = await service.startPasswordSession("student", "001", PASSWORD, { deviceId: "1".repeat(32) });
  const sid2 = await service.startPasswordSession("student", "001", PASSWORD, { deviceId: "2".repeat(32) });
  assert.equal(tables.Sesi.filter((s) => !s.revokedAt).length, 2);

  const ctx1 = await service.context(sid1);
  const ctx2 = await service.context(sid2);
  assert.equal(ctx1.actor.id, "siswa-1");
  assert.equal(ctx2.actor.id, "siswa-1");

  const authOptions = createAuthOptions({}, { service, demo: false });
  const token = await authOptions.callbacks.jwt({ token: { focuraSessionId: sid1 } });
  assert.equal(token.focuraSessionId, sid1);
  const sessionRes = await authOptions.callbacks.session({
    session: { expires: new Date(now() + 3_600_000).toISOString() },
    token,
  });
  assert.equal(sessionRes.user.id, "siswa-1");
});

test("revokeAccountSessions (tombol Akhiri sesi aktif) menjangkau sesi tidak terkonfirmasi", async () => {
  const { service, tables } = createLoginFixture();
  const bkSid = await service.startPasswordSession("bk", "19900101", PASSWORD, { deviceId: "b".repeat(32) });
  const bkAccess = await service.context(bkSid);
  const unconfirmedStudentSid = await service.startPasswordSession("student", "001", PASSWORD, { deviceId: "c".repeat(32) });
  assert.equal(tables.Sesi.find((s) => s.id === unconfirmedStudentSid).confirmedAt, null);

  const result = await service.revokeAccountSessions(bkAccess, "siswa-1");
  assert.equal(result.revoked, 1);
  assert.ok(tables.Sesi.find((s) => s.id === unconfirmedStudentSid).revokedAt);
  await assert.rejects(service.context(unconfirmedStudentSid), { status: 401 });
});

test("sameOrigin API menerima host permintaan yang cocok (mis. 127.0.0.1 atau preview Vercel) dan menolak lintas origin", async () => {
  const { createApiHandler } = await import("../src/server/api-handler.js");
  const { service } = createLoginFixture();
  const sid = await service.startPasswordSession("student", "001", PASSWORD, { deviceId: "d".repeat(32) });
  await service.context(sid);
  const handler = createApiHandler({
    focura: service,
    getToken: async () => ({ focuraSessionId: sid }),
    nextAuthSecret: "test-secret",
  });
  const prevUrl = process.env.NEXTAUTH_URL;
  process.env.NEXTAUTH_URL = "http://localhost:3000";
  try {
    const sameHostReq = new Request("http://127.0.0.1:3000/api/me/welcome", {
      method: "POST",
      headers: { origin: "http://127.0.0.1:3000", "content-type": "application/json" },
      body: JSON.stringify({}),
    });
    const okRes = await handler(sameHostReq, { params: Promise.resolve({ focura: ["me", "welcome"] }) });
    assert.equal(okRes.status, 200);

    const crossOriginReq = new Request("http://127.0.0.1:3000/api/me/welcome", {
      method: "POST",
      headers: { origin: "https://evil.example", "content-type": "application/json" },
      body: JSON.stringify({}),
    });
    const deniedRes = await handler(crossOriginReq, { params: Promise.resolve({ focura: ["me", "welcome"] }) });
    assert.equal(deniedRes.status, 403);
  } finally {
    if (prevUrl === undefined) delete process.env.NEXTAUTH_URL;
    else process.env.NEXTAUTH_URL = prevUrl;
  }
});
