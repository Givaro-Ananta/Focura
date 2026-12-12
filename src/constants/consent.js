// TODO: Seluruh teks persetujuan pengguna dan ringkasan kebijakan privasi di file ini
// adalah DRAF awal yang wajib ditinjau dan disahkan oleh pihak sekolah serta penasihat
// hukum / pelindungan data (UU No. 27 Tahun 2022) sebelum digunakan di produksi.

export const CONSENT_VERSION = "2.0.0";

const STUDENT_CONSENT_ITEMS = [
  {
    id: "data_processing",
    required: true,
    label: "Pengumpulan dan pemrosesan data belajar",
    description:
      "Saya menyetujui Focura mengumpulkan dan memproses data akun serta aktivitas belajar saya (nama, NIS, kelas, sekolah, daftar tugas dan target, sesi latihan fokus, hasil pemetaan hambatan belajar, serta catatan refleksi) agar fitur aplikasi dapat berjalan.",
  },
  {
    id: "data_visibility",
    required: true,
    label: "Pemahaman akses data oleh sekolah dan privasi catatan",
    description:
      "Saya memahami bahwa Guru BK di sekolah saya dan Admin dapat melihat identitas akun, status login, jumlah tugas selesai, jumlah sesi fokus, ketercapaian aktivitas RPL, dan jumlah refleksi untuk keperluan layanan pendampingan belajar individual. Isi catatan refleksi belajar saya dan rincian teks tugas tetap bersifat pribadi dan tidak ditampilkan di dashboard Guru BK maupun Admin.",
  },
  {
    id: "usage_rules",
    required: true,
    label: "Tata tertib penggunaan Focura",
    description:
      "Saya setuju menggunakan Focura untuk keperluan belajar dan layanan bimbingan sekolah secara wajar, serta menjaga kerahasiaan NIS dan password akun saya.",
  },
  {
    id: "anonymized_evaluation",
    required: false,
    label: "Penggunaan data teranonimkan untuk evaluasi sekolah",
    description:
      "Saya mengizinkan data aktivitas belajar saya yang telah dianonimkan (tanpa nama dan NIS) dimasukkan ke statistik evaluasi gabungan, distribusi hambatan belajar, dan ekspor rekap evaluasi layanan Bimbingan dan Konseling sekolah.",
  },
  {
    id: "parental_notice",
    required: true,
    conditional: "minorOrUnknownBirthDate",
    label: "Pengetahuan orang tua atau wali",
    description:
      "Saya menyatakan bahwa orang tua atau wali saya mengetahui penggunaan aplikasi Focura ini untuk kegiatan belajar dan layanan bimbingan di sekolah.",
  },
];

const BK_CONSENT_ITEMS = [
  {
    id: "data_processing",
    required: true,
    label: "Pemrosesan data akun Guru BK",
    description:
      "Saya menyetujui Focura menyimpan dan memproses data akun saya (nama, NIP, sekolah penugasan, dan status sesi login) untuk penyelenggaraan layanan Bimbingan dan Konseling di sekolah penugasan.",
  },
  {
    id: "data_visibility",
    required: true,
    label: "Batas akses dan kerahasiaan data peserta didik",
    description:
      "Saya memahami bahwa akses Guru BK dibatasi pada peserta didik di sekolah penugasan saya, hanya mencakup ringkasan aktivitas pendampingan tanpa isi refleksi pribadi siswa, dan wajib dijaga kerahasiaannya sesuai kode etik BK serta UU No. 27 Tahun 2022.",
  },
  {
    id: "usage_rules",
    required: true,
    label: "Tata tertib penggunaan akun staf BK",
    description:
      "Saya setuju menggunakan Focura khusus untuk layanan bimbingan belajar sekolah, tidak membagikan kredensial akun saya, serta mengelola persetujuan dan reset password peserta didik secara bertanggung jawab.",
  },
  {
    id: "anonymized_evaluation",
    required: false,
    label: "Penggunaan data layanan teranonimkan untuk evaluasi program",
    description:
      "Saya menyetujui rekap evaluasi program layanan BK yang telah dianonimkan (tanpa identitas pribadi) digunakan untuk peningkatan mutu layanan bimbingan sekolah.",
  },
];

const ADMIN_CONSENT_ITEMS = [
  {
    id: "data_processing",
    required: true,
    label: "Pemrosesan data akun Admin",
    description:
      "Saya menyetujui Focura menyimpan dan memproses identitas akun Google terdaftar saya (nama, email, dan status sesi login) untuk pengelolaan sistem, sekolah, kelas, dan akun Focura.",
  },
  {
    id: "data_visibility",
    required: true,
    label: "Kewenangan pengelolaan dan kerahasiaan data",
    description:
      "Saya memahami kewenangan Admin mencakup pengelolaan sekolah, kelas, akun, dan pemantauan ringkasan layanan lintas sekolah tanpa membuka isi refleksi pribadi siswa, serta wajib melindungi seluruh data pribadi sesuai UU No. 27 Tahun 2022.",
  },
  {
    id: "usage_rules",
    required: true,
    label: "Tata tertib pengelolaan sistem",
    description:
      "Saya setuju menggunakan akses Admin secara bertanggung jawab, menjaga keamanan akun Google Admin, dan hanya mengubah atau menghapus data akun sesuai prosedur resmi sekolah.",
  },
  {
    id: "anonymized_evaluation",
    required: false,
    label: "Penggunaan ringkasan sistem teranonimkan untuk evaluasi",
    description:
      "Saya menyetujui data ringkasan penggunaan sistem yang telah dianonimkan digunakan untuk evaluasi keandalan dan pengembangan layanan Focura.",
  },
];

export const CONSENT_ITEMS = STUDENT_CONSENT_ITEMS;

// TODO: Ganti placeholder kebijakan privasi ini dengan dokumen final yang disahkan sekolah sebelum produksi.
export const PRIVACY_POLICY_PLACEHOLDER = {
  title: "Ringkasan Kebijakan Privasi Focura (Draf)",
  draftNotice:
    "Catatan draf: Dokumen ini adalah ringkasan sementara yang perlu ditinjau pihak sekolah dan hukum sebelum produksi.",
  sections: [
    {
      heading: "1. Data yang dikumpulkan",
      body: "Focura menyimpan identitas akun (nama, NIS/NIP, kelas, sekolah, email bila ada) dan catatan aktivitas belajar siswa (daftar tugas, sesi fokus, pemetaan hambatan, serta catatan refleksi belajar).",
    },
    {
      heading: "2. Batas akses dan kerahasiaan",
      body: "Isi catatan refleksi belajar bersifat pribadi bagi pemilik akun. Guru BK di sekolah penugasan dan Admin hanya melihat status login, jumlah tugas selesai, jumlah sesi fokus, indikator aktivitas RPL, dan jumlah refleksi untuk layanan pendampingan individual. Statistik evaluasi gabungan serta distribusi hambatan sekolah hanya menyertakan siswa yang memberi izin evaluasi teranonimkan.",
    },
    {
      heading: "3. Konsultasi Guru BK",
      body: "Pengajuan konsultasi dibuka melalui Google Forms resmi Guru BK secara sukarela dan mengikuti kode etik kerahasiaan layanan Bimbingan dan Konseling.",
    },
    {
      heading: "4. Hak pengguna atas data",
      body: "Pengguna dapat meninjau riwayat persetujuan atau menghubungi Guru BK maupun Admin sekolah untuk meminta pembaruan akun, penonaktifan akses, atau penghapusan akun dan catatan belajar. Jika catatan belajar dihapus, bukti persetujuan disimpan dengan pengenal pengganti.",
    },
  ],
};

export function calculateAgeYears(birthDate, referenceMs = Date.now()) {
  if (!birthDate) return null;
  const parsed = new Date(birthDate);
  if (Number.isNaN(parsed.getTime())) return null;
  const ref = new Date(referenceMs);
  let age = ref.getUTCFullYear() - parsed.getUTCFullYear();
  const monthDiff = ref.getUTCMonth() - parsed.getUTCMonth();
  if (monthDiff < 0 || (monthDiff === 0 && ref.getUTCDate() < parsed.getUTCDate())) {
    age -= 1;
  }
  return age;
}

export function requiresParentalNotice(user, referenceMs = Date.now()) {
  if (!user || user.role !== "student") return false;
  const rawBirth = user.birthDate ?? user.birth_date ?? null;
  const age = calculateAgeYears(rawBirth, referenceMs);
  return age === null || age < 18;
}

export function getConsentItemsForUser(user, referenceMs = Date.now()) {
  if (user?.role === "bk") return BK_CONSENT_ITEMS;
  if (user?.role === "admin") return ADMIN_CONSENT_ITEMS;
  const needsParent = requiresParentalNotice(user, referenceMs);
  return STUDENT_CONSENT_ITEMS.filter((item) => {
    if (item.conditional === "minorOrUnknownBirthDate") return needsParent;
    return true;
  });
}

export function hasValidConsent(user, requiredVersion = CONSENT_VERSION) {
  if (!user) return false;
  if (!user.consent_accepted_at) return false;
  if (user.consent_version) return user.consent_version === requiredVersion;
  return true;
}
