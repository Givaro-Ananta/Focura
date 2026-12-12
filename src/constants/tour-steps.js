/**
 * Konfigurasi tur interaktif berbasis rute nyata per peran Focura.
 * Peran ditentukan dari user.role ("student" -> siswa, "bk" -> guru).
 * Peran lain (mis. "admin") tidak memiliki langkah tur dan dilewati dengan aman.
 */

export const tourSteps = {
  siswa: [
    {
      id: "student-beranda",
      route: "/#beranda",
      target: '[data-tour="student-beranda-journey"]',
      title: "Beranda & Alur Belajar",
      description:
        "Di Beranda kamu melihat urutan kegiatan belajar dan status progres setiap fitur. Pilih langkah mana saja untuk langsung membukanya.",
      placement: "auto",
    },
    {
      id: "student-materi",
      route: "/#materi",
      target: '[data-tour="student-materi-shelf"]',
      title: "Materi & Modul",
      description:
        "Semua modul konsentrasi, regulasi diri, dan manajemen waktu dari sekolahmu tersusun di rak ini. Klik salah satu buku untuk membacanya langsung di Focura.",
      placement: "bottom",
    },
    {
      id: "student-hambatan",
      route: "/#hambatan",
      target: '[data-tour="student-hambatan-checklist"]',
      title: "Kenali Hambatan",
      description:
        "Pilih situasi yang paling sering memecah fokusmu, lalu tampilkan pemetaan strategi belajarnya. Hasilnya bersifat non-diagnostik dan membantu menentukan langkah awal.",
      placement: "bottom",
    },
    {
      id: "student-tugas",
      route: "/#tugas",
      target: '[data-tour="student-tugas-form"]',
      title: "Atur Tugas & Target",
      description:
        "Catat target belajarmu beserta tingkat prioritas agar kamu tahu bagian mana yang dikerjakan lebih dulu. Daftar tugas ini juga terhubung ke timer fokus.",
      placement: "bottom",
    },
    {
      id: "student-fokus",
      route: "/#fokus",
      target: '[data-tour="student-fokus-timer"]',
      title: "Mulai Fokus",
      description:
        "Pilih durasi 10, 25, 50 menit, atau waktu kustom lalu mulai latihan fokus pada satu target belajar. Timer tetap berjalan aman walau halaman dimuat ulang.",
      placement: "bottom",
    },
    {
      id: "student-refleksi",
      route: "/#refleksi",
      target: '[data-tour="student-refleksi-form"]',
      title: "Refleksi Belajar",
      description:
        "Tulis apa yang dipelajari, perasaanmu saat belajar, dan rencana perbaikan untuk sesi berikutnya. Isi refleksi bersifat pribadi dan hanya bisa kamu buka sendiri.",
      placement: "bottom",
    },
    {
      id: "student-progres",
      route: "/#progres",
      target: '[data-tour="student-progres-stats"]',
      title: "Jejak Progres",
      description:
        "Pantau ringkasan tugas selesai, sesi fokus tujuh hari terakhir, dan catatan refleksimu di sini. Kamu juga dapat mengekspor atau mengimpor daftar tugas lewat Excel.",
      placement: "bottom",
    },
    {
      id: "student-konsultasi",
      route: "/#konsultasi",
      target: '[data-tour="student-konsultasi-cta"]',
      title: "Konsultasi Guru BK",
      description:
        "Membutuhkan pendampingan lebih lanjut terkait kesulitan konsentrasi? Gunakan tombol ini untuk menjadwalkan konsultasi sukarela dengan Guru BK secara rahasia.",
      placement: "bottom",
    },
    {
      id: "student-profil",
      route: "/#beranda",
      target: '[data-tour="student-account-actions"], [data-tour="mobile-nav-profil"]',
      title: "Profil & Ulangi Tutorial",
      description:
        "Di area profil dan akun ini kamu bisa melihat identitas, mengubah password, membuka ulang panduan lewat Lihat Tutorial, atau keluar dari akun.",
      placement: "right",
      onEnter() {
        const toggle = document.getElementById("student-menu-toggle");
        if (toggle && toggle.offsetWidth > 0) {
          toggle.setAttribute("aria-expanded", "true");
          return () => toggle.setAttribute("aria-expanded", "false");
        }
        return null;
      },
    },
  ],

  guru: [
    {
      id: "bk-beranda",
      route: "/bk",
      target: '[data-tour="bk-beranda-summary"]',
      title: "Beranda Konselor",
      description:
        "Ringkasan jumlah peserta didik, siswa dengan aktivitas RPL, dan ketercapaian minimal 3 dari 4 aktivitas inti di sekolah penugasan tampil di bagian ini.",
      placement: "bottom",
    },
    {
      id: "bk-siswa",
      route: "/bk/siswa",
      target: '[data-tour="bk-siswa-table"]',
      title: "Data Peserta Didik",
      description:
        "Pantau status sesi, aktivitas RPL, dan jumlah sesi fokus siswa tanpa membuka isi refleksi pribadi. Anda juga dapat mengatur NIS/kelas serta mereset password siswa.",
      placement: "top",
    },
    {
      id: "bk-pemantauan",
      route: "/bk/pemantauan",
      target: '[data-tour="bk-pemantauan-charts"]',
      title: "Pemantauan & Angket",
      description:
        "Tinjau distribusi hasil angket kebutuhan awal dan pemetaan hambatan konsentrasi siswa secara agregat untuk menyusun layanan bimbingan.",
      placement: "top",
    },
    {
      id: "bk-materi",
      route: "/bk/materi",
      target: '[data-tour="bk-materi-add"]',
      title: "Kelola Materi",
      description:
        "Tambahkan tautan modul Google Drive baru atau ubah materi yang sudah tersedia agar langsung muncul di ruang belajar siswa sekolah Anda.",
      placement: "bottom",
    },
    {
      id: "bk-rpl",
      route: "/bk/rpl",
      target: '[data-tour="bk-rpl-document"]',
      title: "RPL & Evaluasi",
      description:
        "Buka dokumen Rencana Pelaksanaan Layanan (RPL) bimbingan klasikal lengkap dengan langkah pelaksanaan, evaluasi, dan tombol cetak PDF.",
      placement: "top",
    },
    {
      id: "bk-database",
      route: "/bk/database",
      target: '[data-tour="bk-database-survey"]',
      title: "Database Excel & Form",
      description:
        "Unduh template dan impor hasil angket kebutuhan awal dari Excel/CSV, ekspor rekap kegiatan siswa, serta akses formulir konsultasi Google Forms.",
      placement: "top",
    },
  ],
};

export function getTourRoleKey(user) {
  if (user?.role === "student") return "siswa";
  if (user?.role === "bk") return "guru";
  return null;
}

export function getTourStepsForUser(user) {
  const key = getTourRoleKey(user);
  return key ? tourSteps[key] : [];
}
