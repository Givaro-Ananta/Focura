export const SESSION_TOUCH_MS = 2 * 60_000;

export function sessionActiveMessage(minutes) {
  const wait = Number(minutes);
  const expiry = Number.isSafeInteger(wait) && wait > 0 ? ` dalam sekitar ${wait} menit` : "";
  return `Akun ini sedang aktif di perangkat lain. Sesi akan berakhir otomatis${expiry} bila tidak digunakan, atau minta Guru BK/admin untuk mengakhiri sesi.`;
}
