import test from "node:test";
import assert from "node:assert/strict";
import { createSheetsStore } from "../src/server/sheets.js";

test("[F-05] Sheets melewati JSON rusak, menghormati TTL, dan membatalkan cache sesudah batch", async (t) => {
  let time = 0;
  let reads = 0;
  let batches = 0;
  const rows = [["satu", '{"name":"Awal"}'], ["rusak", "{bukan JSON"], [], ["dua", "{}"]];
  const warn = t.mock.method(console, "warn", () => {});
  const store = createSheetsStore({
    connect: () => ({ data: "uji" }),
    now: () => time,
    send: async (_, path, payload) => {
      if (path.startsWith("/values:batchGet")) {
        reads++;
        return { valueRanges: [{ values: structuredClone(rows) }] };
      }
      if (path.startsWith("?fields=")) {
        return { sheets: [{ properties: { title: "Akun", sheetId: 0, gridProperties: { rowCount: 1000 } } }] };
      }
      batches++;
      assert.equal(path, ":batchUpdate");
      assert.equal(payload.requests.length, 2);
      const [update, insert] = payload.requests.map(({ updateCells }) => updateCells);
      assert.equal(update.start.rowIndex, 1);
      assert.equal(insert.start.rowIndex, 3);
      rows[0] = ["satu", update.rows[0].values[1].userEnteredValue.stringValue];
      rows[2] = ["tiga", insert.rows[0].values[1].userEnteredValue.stringValue];
      return {};
    },
  });
  const [{ Akun }] = await Promise.all([store.read("Akun"), store.read("Akun")]);
  assert.deepEqual(Akun.map(({ id, row }) => [id, row]), [["satu", 1], ["dua", 4]]);
  assert.equal(reads, 1);
  assert.deepEqual(warn.mock.calls[0].arguments, ["Baris Google Sheets dilewati.", { tab: "Akun", row: 3 }]);
  Akun[0].name = "Mutasi lokal";
  assert.equal((await store.read("Akun")).Akun[0].name, "Awal");
  time += 5000;
  assert.equal((await store.read("Akun")).Akun[0].name, "Awal");
  assert.equal(reads, 2);
  await store.write([["Akun", { id: "satu", row: 1, name: "Baru" }], ["Akun", { id: "tiga" }]]);
  assert.equal(batches, 1);
  assert.deepEqual((await store.read("Akun")).Akun.map(({ id }) => id), ["satu", "tiga", "dua"]);
  assert.equal(reads, 3);
});

test("[F-05] Backoff mengulang 429/5xx dan menyampaikan galat kuota", async () => {
  const sleeps = [];
  let tries = 0;
  const store = createSheetsStore({
    connect: () => ({ data: "uji" }),
    delay: async (ms) => { sleeps.push(ms); },
    send: async () => {
      tries++;
      throw Object.assign(new Error("uji"), { response: { status: tries === 1 ? 503 : 429 } });
    },
  });
  await assert.rejects(store.read("Akun"), { status: 503, code: "SheetsQuotaExceeded" });
  assert.equal(tries, 3);
  assert.equal(sleeps.length, 2);
  assert.ok(sleeps[1] > sleeps[0]);
});
