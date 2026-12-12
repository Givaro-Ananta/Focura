/**
 * Sumber konfigurasi navigasi bersama untuk ruang siswa Focura (desktop & mobile).
 * Menjaga daftar menu sidebar desktop, bottom navigation mobile, header mobile,
 * dan halaman Profil tetap sinkron dari satu definisi.
 */

export const STUDENT_NAV_ITEMS = [
  {
    id: "beranda",
    label: "Beranda",
    shortLabel: "Beranda",
    context: "RUANG FOKUS",
    href: "/#beranda",
    icon: "home",
    bottomSlot: 1,
  },
  {
    id: "materi",
    label: "Materi & Modul",
    shortLabel: "Materi",
    href: "/#materi",
    icon: "book-open",
  },
  {
    id: "hambatan",
    label: "Kenali Hambatan",
    shortLabel: "Hambatan",
    href: "/#hambatan",
    icon: "search-alert",
  },
  {
    id: "tugas",
    label: "Atur Tugas & Target",
    shortLabel: "Tugas",
    href: "/#tugas",
    icon: "list-todo",
    bottomSlot: 2,
  },
  {
    id: "fokus",
    label: "Mulai Fokus",
    shortLabel: "Fokus",
    href: "/#fokus",
    icon: "timer",
    bottomSlot: 3,
    isPrimaryAction: true,
  },
  {
    id: "refleksi",
    label: "Refleksi Belajar",
    shortLabel: "Refleksi",
    href: "/#refleksi",
    icon: "notebook-pen",
  },
  {
    id: "progres",
    label: "Jejak Progres",
    shortLabel: "Progres",
    context: "RINGKASAN BELAJAR",
    href: "/#progres",
    icon: "chart-progress",
    bottomSlot: 4,
  },
  {
    id: "konsultasi",
    label: "Konsultasi Guru BK",
    shortLabel: "Konsultasi",
    href: "/#konsultasi",
    icon: "chat-consult",
  },
  {
    id: "rpl",
    label: "Dokumen RPL Klasikal",
    shortLabel: "Dokumen RPL",
    context: "LAYANAN KLASIKAL",
    href: "/#rpl",
    icon: "book-guide",
    mobileExtra: true,
    description: "Baca rencana pelaksanaan layanan bimbingan klasikal.",
  },
  {
    id: "profil",
    label: "Profil",
    shortLabel: "Profil",
    context: "AKUN SISWA",
    href: "/profil",
    icon: "user",
    isRoute: true,
    bottomSlot: 5,
  },
];

export const STUDENT_SECTION_IDS = new Set(
  STUDENT_NAV_ITEMS.filter((item) => !item.isRoute).map((item) => item.id),
);

export function getMobileBottomNavItems() {
  return STUDENT_NAV_ITEMS
    .filter((item) => Number.isInteger(item.bottomSlot))
    .sort((a, b) => a.bottomSlot - b.bottomSlot);
}

export function getStudentNavItem(id) {
  return STUDENT_NAV_ITEMS.find((item) => item.id === id) || STUDENT_NAV_ITEMS[0];
}

export function getMobileExtraNavItems() {
  return STUDENT_NAV_ITEMS.filter((item) => item.mobileExtra);
}

export function getUserInitials(fullName) {
  const raw = String(fullName || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!raw.length) return "U";
  const words = raw.filter((token) => /[a-zA-Z]/.test(token));
  const parts = words.length ? words : raw;
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function formatStudentClass(kelas) {
  const value = String(kelas || "").trim();
  if (!value || value.toLowerCase() === "belum memiliki kelas") {
    return "Belum memiliki kelas";
  }
  return value;
}
