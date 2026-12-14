/**
 * Modul Konfigurasi & Data Statis Focura (Ruang Fokus)
 * Berisi tautan Google Form Konsultasi, modul belajar,
 * dan Dokumen Rencana Pelaksanaan Layanan (RPL) Bimbingan Klasikal.
 */

export const APP_CONFIG = {
  appName: "Focura — Ruang Fokus",
  subtitle: "Media Bimbingan & Konseling Konsentrasi Belajar Siswa SMA",
  // DEMO: satu URL global untuk semua sekolah. Sebelum produksi multi-sekolah, pindahkan ke konfigurasi per sekolah (lihat F-01 di AUDIT_LOGIKA.md). Formulir ini dapat menampung keluhan sensitif siswa; jangan dipakai untuk data siswa nyata.
  consultationFormUrl: "https://forms.gle/SNFh7o8WdDHCGU8XA",
  defaultModules: [
    {
      id: "modul-1",
      title: "Modul 1: Mengenal Konsentrasi Belajar",
      category: "Tips Konsentrasi",
      description: "Kenali cara kerja konsentrasi, faktor yang memengaruhi fokus, dan cara mengatasi gangguan saat belajar.",
      editUrl: "https://docs.google.com/document/d/1-X4NfZKUDpVSCfd5QjZTYBCM1rXAtEgU/edit?usp=drive_link&ouid=117363627042746594064&rtpof=true&sd=true",
      previewUrl: "/MODUL%201.pdf"
    },
    {
      id: "modul-2",
      title: "Modul 2: Regulasi Diri dan Strategi Meningkatkan Fokus Belajar",
      category: "Regulasi Diri",
      description: "Latih fokus dengan menetapkan target, memantau proses belajar, dan mengevaluasi hasilnya.",
      editUrl: "https://docs.google.com/document/d/167git0j5Vu-1Mdwa4x6vhqhCXHJWLO1y/edit?usp=drive_link&ouid=117363627042746594064&rtpof=true&sd=true",
      previewUrl: "/MODUL%202.pdf"
    },
    {
      id: "modul-3",
      title: "Modul 3: Manajemen Waktu dan Kebiasaan Belajar Efektif",
      category: "Manajemen Waktu",
      description: "Susun prioritas tugas dan jadwal belajar sederhana untuk membangun kebiasaan belajar yang teratur.",
      editUrl: "https://docs.google.com/document/d/1mz9y2fov2HN7F5tb_FxQ-YNVo3wQ2GU1/edit?usp=drive_link&ouid=117363627042746594064&rtpof=true&sd=true",
      previewUrl: "/MODUL%203.pdf"
    }
  ],
  barriersList: [
    { id: "hp", label: "Distraksi HP dan media sosial", explanation: "Notifikasi dapat memecah perhatian dan menyulitkanmu kembali ke tugas.", tip: "Aktifkan mode Jangan Ganggu atau simpan HP di luar jangkauan untuk satu sesi fokus." },
    { id: "waktu", label: "Kesulitan mengatur waktu", explanation: "Target yang terlalu luas bisa membuat sulit menentukan langkah awal.", tip: "Gunakan Atur Tugas untuk membagi materi menjadi target 15–25 menit." },
    { id: "bosan", label: "Mudah bosan atau lelah", explanation: "Perhatian dapat menurun ketika belajar terlalu lama tanpa jeda.", tip: "Coba satu sesi fokus 10–25 menit lalu ambil jeda peregangan 3–5 menit." },
    { id: "lingkungan", label: "Lingkungan belajar tidak kondusif", explanation: "Suara, lalu lintas orang, atau meja yang penuh bisa mengalihkan perhatian.", tip: "Siapkan tempat yang lebih tenang dan sisakan hanya perlengkapan untuk satu tugas." },
    { id: "melayang", label: "Pikiran mudah melayang atau kehilangan fokus", explanation: "Pikiran lain terkadang muncul saat mengerjakan tugas.", tip: "Catat pikiran itu singkat, lalu kembali ke satu langkah yang bisa kamu selesaikan sekarang." },
    { id: "materi", label: "Kesulitan memahami materi pelajaran yang kompleks", explanation: "Bagian yang belum dipahami bisa menghentikan alur belajar.", tip: "Baca ringkasan modul di menu Materi lalu catat poin pertanyaan untuk didiskusikan." },
    { id: "tunda", label: "Sering menunda-nunda tugas sekolah (prokrastinasi)", explanation: "Memulai tugas bisa terasa berat saat langkah pertamanya belum jelas.", tip: "Mulai dari tugas berdurasi 10 menit menggunakan timer Mulai Fokus agar hambatan awal berkurang." }
  ],
  rplDocument: {
    judul: "Rencana Pelaksanaan Layanan (RPL)",
    subjudul: "Bimbingan Klasikal Bidang Belajar/Akademik",
    topik: "Mengembangkan konsentrasi belajar melalui media website interaktif FOCURA (Ruang Fokus)",
    identitas: [
      ["Satuan pendidikan", "SMA"],
      ["Tahun pelajaran / semester", "2026/2027 / Ganjil"],
      ["Komponen layanan", "Layanan dasar"],
      ["Bidang layanan", "Belajar (akademik)"],
      ["Jenis layanan", "Bimbingan klasikal berbantuan media website interaktif"],
      ["Sasaran", "Peserta didik SMA kelas X, XI, XII"],
      ["Topik", "Mengembangkan konsentrasi belajar dan regulasi perhatian menggunakan website interaktif FOCURA (Ruang Fokus)"],
      ["Alokasi waktu", "2 × 45 menit (1 pertemuan)"],
      ["Pelaksana", "Guru Bimbingan dan Konseling"],
      ["Tempat / tanggal", "Ruang kelas"]
    ],
    rasional: "Peserta didik jenjang SMA menghadapi tuntutan akademik yang beragam dan memerlukan kemampuan memusatkan serta mempertahankan perhatian (sustained attention) saat mengikuti pembelajaran di kelas maupun belajar mandiri di rumah. Gangguan konsentrasi sering muncul akibat faktor internal (rasa bosan, lelah, pikiran yang beralih ke hal lain) maupun faktor eksternal (suasana ramai, notifikasi ponsel, dan media sosial). Layanan ini memanfaatkan website interaktif FOCURA (Ruang Fokus) sebagai media pendukung BK untuk membantu peserta didik mengenali pemicu gangguan, melatih pemusatan perhatian, menetapkan target belajar, dan melakukan refleksi diri. Kegiatan bersifat edukatif, pengembangan, dan pencegahan, bukan diagnosis psikologis maupun pengganti layanan profesional guru BK.",
    tujuanUmum: "Peserta didik mampu menerapkan strategi pengelolaan perhatian dan regulasi diri secara bertanggung jawab untuk mengembangkan konsentrasi belajar melalui pemanfaatan media website interaktif FOCURA (Ruang Fokus).",
    tujuanKhusus: [
      "Menjelaskan konsep konsentrasi belajar serta faktor internal dan eksternal yang memengaruhinya.",
      "Mengidentifikasi pemicu gangguan konsentrasi melalui fitur Kenali Hambatan / Cek Kebiasaan Belajar pada FOCURA.",
      "Menyusun daftar prioritas dan target belajar sederhana melalui fitur Atur Tugas / Target Belajar.",
      "Mempraktikkan latihan fokus berdurasi singkat menggunakan timer pada fitur Mulai Fokus.",
      "Mengevaluasi pengalaman belajar melalui fitur Refleksi Belajar dan mengetahui jalur Konsultasi Guru BK secara sukarela."
    ],
    materiMetodeMedia: [
      ["Materi inti", "Konsep konsentrasi belajar dan perhatian berkelanjutan (sustained attention), identifikasi faktor internal dan eksternal pengganggu fokus, siklus regulasi diri dalam belajar (perencanaan target, pemantauan fokus, dan refleksi), serta tips praktis mengelola distraksi belajar."],
      ["Metode", "Diskusi terbimbing, eksplorasi media digital mandiri, latihan praktik fokus berbatas waktu, studi kasus kelompok, refleksi individu, dan komitmen tindakan."],
      ["Media dan alat", "Website interaktif FOCURA (Ruang Fokus) dengan fitur utama (Beranda, Atur Tugas, Mulai Fokus, Materi/Tips Fokus, Kenali Hambatan, Jejak Progres, Refleksi Belajar, dan Konsultasi Guru BK), peramban ponsel pintar atau komputer/laptop, proyektor/LCD, dan koneksi internet."],
      ["Asas layanan", "Kesukarelaan, keterbukaan, kerahasiaan dan pelindungan data pribadi pengguna, penghargaan terhadap perbedaan individu, serta kemandirian peserta didik."]
    ],
    langkahPelaksanaan: [
      ["Pendahuluan (10 menit)", "Guru BK membuka layanan dengan salam, membangun kesepakatan kelas, menjelaskan tujuan serta batas penggunaan media digital (bersifat edukatif-reflektif, menjaga privasi data, dan sukarela). Peserta didik menjawab pertanyaan pemantik: “Apa yang paling sering membuat perhatianmu teralihkan saat sedang belajar atau mengerjakan tugas?”"],
      ["Eksplorasi (15 menit)", "Guru BK memandu peserta didik mengakses website FOCURA (Ruang Fokus) melalui peramban ponsel atau komputer. Peserta didik membuka menu Materi / Tips Fokus untuk memahami konsep konsentrasi belajar, lalu mengisi menu Kenali Hambatan guna memetakan pemicu gangguan internal maupun eksternal yang sering dialami."],
      ["Latihan inti (25 menit)", "Peserta didik mempraktikkan siklus regulasi diri melalui fitur FOCURA. Mereka menyusun satu target atau daftar prioritas belajar pada menu Atur Tugas, memilih durasi belajar singkat (misalnya 10 menit) dan menjalankan timer pada menu Mulai Fokus sambil menerapkan tips mengurangi distraksi pada satu tugas, lalu meninjau ringkasan aktivitas pada menu Jejak Progres."],
      ["Studi kasus dan diskusi (20 menit)", "Dalam kelompok kecil, peserta didik membahas studi kasus siswa SMA yang sering kehilangan fokus akibat notifikasi gawai dan rasa bosan saat mempelajari materi padat. Kelompok merumuskan strategi pengendalian lingkungan belajar, pengaturan jeda, dan pemanfaatan fitur FOCURA untuk menjaga keberlanjutan perhatian."],
      ["Refleksi dan penutup (20 menit)", "Peserta didik menuliskan pengalaman, perasaan saat berlatih fokus, dan rencana perbaikan pada fitur Refleksi Belajar di FOCURA. Guru BK menginformasikan fitur Konsultasi Guru BK bagi peserta didik yang membutuhkan pendampingan lanjutan secara sukarela, menyimpulkan materi, dan menutup kegiatan."]
    ],
    evaluasiProses: "Guru BK mengamati dan mencatat antusiasme, keterlibatan aktif peserta didik saat mengeksplorasi fitur website FOCURA, kerja sama dalam diskusi studi kasus, serta kesesuaian waktu pelaksanaan. Instrumen: lembar observasi aktivitas layanan (skala 1–4) dan catatan checklist fungsi media selama penggunaan di kelas.",
    evaluasiHasil: "Guru BK meninjau pemahaman konsep konsentrasi belajar, ketepatan peserta didik dalam mengenali hambatan fokus, kelayakan target belajar pada fitur Atur Tugas, serta kedalaman isian pada fitur Refleksi Belajar (sesuai izin akses dan tata kelola data). Instrumen: rubrik penilaian hasil refleksi dan angket respons kepraktisan media FOCURA. Hasil evaluasi digunakan untuk umpan balik pengembangan layanan, bukan sebagai diagnosis atau pelabelan peserta didik.",
    tindakLanjut: "Peserta didik didorong mempraktikkan latihan sesi fokus dan pencatatan target belajar secara mandiri melalui website FOCURA selama satu minggu dan memantau perkembangannya pada menu Jejak Progres. Guru BK memberikan umpan balik pada pertemuan berikutnya serta menyediakan layanan konseling individual bagi peserta didik yang mengajukan permintaan melalui fitur Konsultasi Guru BK sesuai prosedur sekolah.",
    pengesahan: {
      tahun: 2026,
      penandaTangan: ["Mengetahui, Kepala Sekolah", "Koordinator BK", "Guru BK/Pelaksana"]
    }
  }
};
