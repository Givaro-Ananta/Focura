import test from "node:test";
import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";
import { setupFocusTimer } from "../src/modules/student/focus-timer.js";
import { loadStudentData } from "../src/services/storage.js";

test("[F-10] Timer mencatat satu kali saat koneksi kembali online", async (t) => {
  const document = new EventTarget();
  const window = new EventTarget();
  const nodes = new Map();
  document.documentElement = { dataset: {} };
  document.querySelectorAll = () => [];
  document.getElementById = (id) => {
    if (!nodes.has(id)) {
      nodes.set(id, {
        isConnected: true, dataset: {}, classList: { toggle() {} }, style: { setProperty() {} },
      });
    }
    return nodes.get(id);
  };
  Object.assign(globalThis, { document, window });
  let online = true;
  let control;
  Object.defineProperty(navigator, "onLine", { configurable: true, get: () => online });
  t.after(() => {
    control?.destroy();
    delete globalThis.document;
    delete globalThis.window;
    delete navigator.onLine;
  });
  const now = Date.now();
  const timer = { id: "focus:student:request", version: 2, durationMinutes: 1, deadline: now - 6000, serverNow: now };
  const requests = [];
  t.mock.method(globalThis, "fetch", async (_, options) => {
    if (options.method === "GET") return Response.json({ data: { timer } });
    requests.push(JSON.parse(options.body));
    return Response.json({ timer: null });
  });

  await loadStudentData();
  online = false;
  control = setupFocusTimer(() => {});
  await setImmediate();
  assert.equal(requests.length, 0);
  assert.match(document.getElementById("focus-status").textContent, /saat koneksi tersedia/);
  online = true;
  window.dispatchEvent(new Event("online"));
  window.dispatchEvent(new Event("online"));
  await setImmediate();
  assert.deepEqual(requests, [{ action: "recordFocus", id: timer.id, version: timer.version }]);
});
