import { JWT } from "google-auth-library";
import { setTimeout } from "node:timers/promises";
import { AppError, emailAddress } from "./focura.js";

export const TABLES = ["Akun", "Sekolah", "Kelas", "Sesi", "Belajar", "Modul", "Angket", "Consents"];
let client;
const READ_TTL_MS = 3000;

function connection() {
  const { GOOGLE_SERVICE_ACCOUNT_EMAIL: email, GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY: key,
    GOOGLE_ALLOWLIST_SPREADSHEET_ID: allowlist, GOOGLE_DATA_SPREADSHEET_ID: data } = process.env;
  if (!email || !key || !allowlist || !data || allowlist === data) {
    throw new Error("Konfigurasi dua spreadsheet privat dan service account belum lengkap.");
  }
  client ??= new JWT({ email, key: key.replace(/\\n/g, "\n"), scopes: ["https://www.googleapis.com/auth/spreadsheets"] });
  return { allowlist, data };
}

async function request(id, path, payload) {
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(id)}${path}`;
  const { data } = await client.request({ url, method: payload ? "POST" : "GET", data: payload, retry: false });
  return data;
}

async function tabs(id) {
  const result = await request(id, "?fields=sheets.properties(sheetId,title)");
  return Object.fromEntries(result.sheets.map(({ properties }) => [properties.title, properties.sheetId]));
}

function parseTable(tab, values) {
  const occupied = new Set();
  const records = [];
  for (const [index, [id, json]] of values.entries()) {
    if (!id && !json) continue;
    const row = index + 1;
    occupied.add(row);
    try {
      const fields = JSON.parse(json);
      if (!id || !fields || typeof fields !== "object" || Array.isArray(fields)) throw new TypeError();
      records.push({ ...fields, id, row });
    } catch {
      console.warn("Baris Google Sheets dilewati.", { tab, row: row + 1 });
    }
  }
  return { records, occupied };
}

export function createSheetsStore({ connect = connection, send = request, now = Date.now, delay = setTimeout } = {}) {
  const cache = new Map();
  let sheetProperties;

  async function retry(id, path, payload) {
    for (let attempt = 0; ; attempt++) {
      try {
        return await send(id, path, payload);
      } catch (error) {
        const status = Number(error.response?.status ?? error.code);
        if (attempt < 2 && (status === 429 || (status >= 500 && status < 600))) {
          await delay(1000 * 2 ** attempt + Math.floor(Math.random() * 250));
          continue;
        }
        if (status === 429) throw new AppError(503, "Kuota Google Sheets sedang habis. Coba lagi dalam beberapa saat.", "SheetsQuotaExceeded");
        throw error;
      }
    }
  }

  function remember(key, promise) {
    const entry = { promise, expiresAt: now() + READ_TTL_MS };
    cache.set(key, entry);
    promise.catch(() => {
      if (cache.get(key) === entry) cache.delete(key);
    });
    return promise;
  }

  function cached(key) {
    const entry = cache.get(key);
    return entry?.expiresAt > now() ? entry.promise : null;
  }

  async function loadSheetProperties(data) {
    const result = await retry(data, "?fields=sheets.properties(sheetId,title,gridProperties(rowCount))");
    return Object.fromEntries((result.sheets || []).map(({ properties }) => [properties.title, properties]));
  }

  async function ensureTables(data, requestedTables) {
    const known = requestedTables.filter((table) => TABLES.includes(table));
    if (!known.length) return false;
    const existing = await loadSheetProperties(data);
    const missing = known.filter((table) => !Object.hasOwn(existing, table));
    if (!missing.length) return false;
    await retry(data, ":batchUpdate", {
      requests: missing.map((title) => ({ addSheet: { properties: { title } } })),
    });
    await retry(data, "/values:batchUpdate", {
      valueInputOption: "RAW",
      data: missing.map((table) => ({ range: `${table}!A1:B1`, values: [["id", "data"]] })),
    });
    sheetProperties = undefined;
    return true;
  }

  async function snapshots(tables) {
    const { data } = connect();
    const missing = tables.filter((table) => !cached(table));
    if (missing.length) {
      const query = new URLSearchParams({ valueRenderOption: "UNFORMATTED_VALUE" });
      for (const table of missing) query.append("ranges", `${table}!A2:B`);
      const batch = retry(data, `/values:batchGet?${query}`).catch(async (error) => {
        const status = Number(error?.response?.status ?? error?.code);
        if (status === 400 && await ensureTables(data, missing)) {
          return retry(data, `/values:batchGet?${query}`);
        }
        throw error;
      });
      missing.forEach((table, index) => {
        remember(table, batch.then(({ valueRanges }) => parseTable(table, valueRanges[index].values || [])));
      });
    }
    const entries = tables.map((table) => [table, cache.get(table).promise]);
    return Object.fromEntries(await Promise.all(entries.map(async ([table, promise]) => [table, await promise])));
  }

  async function read(...tables) {
    const byTable = await snapshots(tables);
    return Object.fromEntries(tables.map((table) => [table, structuredClone(byTable[table].records)]));
  }

  async function writeRequest(id, path, payload) {
    cache.clear();
    try {
      return await retry(id, path, payload);
    } finally {
      cache.clear();
    }
  }

  async function allowlistValues() {
    const { allowlist } = connect();
    return cached("Email") ?? remember("Email", retry(allowlist, "/values/Email%21A2%3AA").then(({ values = [] }) => values));
  }

  return {
    async emails({ fresh = false } = {}) {
      if (fresh) cache.delete("Email");
      const values = await allowlistValues();
      return new Set(values.map(([value]) => emailAddress(value)).filter((email) => /^[^\s@]+@[^\s@]+$/.test(email)));
    },

    async removeEmail(email) {
      const { allowlist } = connect();
      cache.delete("Email");
      const values = await allowlistValues();
      const ranges = values.flatMap(([value], i) => emailAddress(value) === email ? [`Email!A${i + 2}`] : []);
      if (ranges.length) await writeRequest(allowlist, "/values:batchClear", { ranges });
    },

    read,

    readFresh(...tables) {
      for (const table of tables) cache.delete(table);
      return read(...tables);
    },

    async write(changes) {
      if (!changes.length) return;
      const { data } = connect();
      const tablesInBatch = [...new Set(changes.map(([table]) => table))];
      sheetProperties ??= loadSheetProperties(data).catch((error) => { sheetProperties = undefined; throw error; });
      const inserts = [...new Set(changes.filter(([, record, op]) => record.row === undefined && op !== "delete").map(([table]) => table))];
      let [properties, byTable] = await Promise.all([sheetProperties, inserts.length ? snapshots(inserts) : {}]);
      if (tablesInBatch.some((table) => !Object.hasOwn(properties, table))) {
        if (await ensureTables(data, tablesInBatch)) {
          sheetProperties = loadSheetProperties(data).catch((error) => { sheetProperties = undefined; throw error; });
          properties = await sheetProperties;
        }
      }
      const nextRows = Object.fromEntries(inserts.map((table) => [table, 1]));
      const expanded = new Map();

      // Menulis ke baris tetap membuat pengulangan batch aman dan menggunakan kembali baris yang sudah dikosongkan.
      const requests = changes.map(([table, { id, row, ...fields }, operation]) => {
        const { sheetId, gridProperties } = properties[table];
        if (operation === "delete") {
          if (!Number.isInteger(row) || row < 1) throw new Error("Baris data tidak valid.");
          return { updateCells: {
            range: { sheetId, startRowIndex: row, endRowIndex: row + 1, startColumnIndex: 0, endColumnIndex: 2 },
            rows: [], fields: "userEnteredValue",
          } };
        }
        if (row === undefined) {
          row = nextRows[table];
          while (byTable[table].occupied.has(row)) row++;
          nextRows[table] = row + 1;
        }
        if (row >= gridProperties.rowCount) expanded.set(table, row + 1);
        const values = [id, JSON.stringify(fields)].map((stringValue) => ({ userEnteredValue: { stringValue } }));
        return { updateCells: { start: { sheetId, rowIndex: row, columnIndex: 0 }, rows: [{ values }], fields: "userEnteredValue" } };
      });
      const resize = [...expanded].map(([table, rowCount]) => ({ updateSheetProperties: {
        properties: { sheetId: properties[table].sheetId, gridProperties: { rowCount } }, fields: "gridProperties.rowCount",
      } }));
      try {
        await writeRequest(data, ":batchUpdate", { requests: [...resize, ...requests] });
        for (const [table, rowCount] of expanded) properties[table].gridProperties.rowCount = rowCount;
      } catch (error) {
        if (expanded.size) sheetProperties = undefined;
        throw error;
      }
    },
  };
}

export const sheets = createSheetsStore();

export async function setupSheets() {
  const { data } = connection();
  await sheets.emails();
  const existing = await tabs(data);
  const missing = TABLES.filter((table) => !Object.hasOwn(existing, table));
  if (missing.length) {
    await request(data, ":batchUpdate", { requests: missing.map((title) => ({ addSheet: { properties: { title } } })) });
  }
  await request(data, "/values:batchUpdate", {
    valueInputOption: "RAW",
    data: TABLES.map((table) => ({ range: `${table}!A1:B1`, values: [["id", "data"]] })),
  });
}
