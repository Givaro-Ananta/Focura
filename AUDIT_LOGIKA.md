# Audit Logika Aplikasi — Focura (Ruang Fokus Siswa)

- **Tanggal audit:** 12 Desember 2026
- **Mode:** Laporan saja (tanpa perubahan kode aplikasi, data, atau konfigurasi)
- **Lingkup:** Seluruh lapisan aplikasi di `/mnt/disk_d/job/Focura_Ruang_Fokus` (rute Next.js App Router, REST API, layanan domain, penyimpanan Google Sheets/demo, autentikasi NextAuth, modul UI siswa/Guru BK/Admin, onboarding, dan pengujian)
- **Skrip reproduksi lokal:** `audit/repro-audit.test.js` (`node --test audit/repro-audit.test.js`: 10/10 lulus; `npm test`: 41/41 lulus)

---

## 1. Ringkasan Eksekutif

Focura memiliki fondasi isolasi peran dan kerahasiaan refleksi siswa yang cukup rapi di sisi server: autentikasi memakai session server-side di belakang JWT terenkripsi, hash password memakai `scrypt` + `timingSafeEqual`, isolasi sekolah untuk Guru BK ditegakkan di server, dan isi refleksi pribadi siswa tidak pernah dikembalikan pada endpoint Guru BK maupun Admin. Namun, **aplikasi belum siap untuk produksi skala sekolah/multi-sekolah** karena ditemukan **1 temuan Kritis, 5 temuan Tinggi, 5 temuan Sedang, dan 1 temuan Rendah (klaster)**. Tiga hambatan terbesar sebelum produksi adalah: (1) tautan Konsultasi Guru BK berupa satu Google Form eksternal hardcoded yang dipakai bersama seluruh sekolah tanpa isolasi sekolah, (2) bypass guard persetujuan server-side untuk seluruh endpoint `GET` selama status tutorial masih tertunda, serta ketidakselarasan kepatuhan UU PDP (persetujuan opsional `anonymized_evaluation` diabaikan server dan penghapusan akun meninggalkan refleksi pribadi siswa sebagai data yatim permanen), dan (3) penyimpanan Google Sheets tanpa lock lintas-instance serta tanpa pruning tabel `Sesi`/`Belajar` yang berisiko memicu kondisi balapan, crash akibat satu baris JSON rusak, dan habisnya kuota API.

**Penilaian kesiapan produksi:** **Belum siap produksi** (layak untuk pilot lokal/satu sekolah terkontrol hanya setelah F-01 s.d. F-06 ditangani).

---

## 2. Peta Sistem (Langkah 0)

### 2.1 Stack & Struktur Folder
- **Framework:** Next.js `15.5.27` (App Router), React `19.3.0`, NextAuth `4.24.15`, `google-auth-library` `10.9.1`, SheetJS `0.20.2` (dimuat via CDN `cdn.sheetjs.com` dengan SRI di `src/app/shell.js:45-46`).
- **Struktur utama:**
  - `src/app/`: rute halaman SSR/client (`page.js`, `[workspace]/[[...section]]/page.js`, `masuk-admin/`, `selamat-datang/`, `tutorial/`, `persetujuan/`, `profil/`, `privasi/`) serta API (`api/auth/[...nextauth]/route.js`, `api/[...focura]/route.js`).
  - `src/server/`: logika domain (`focura.js`), autentikasi (`auth.js`), adaptor Google Sheets (`sheets.js`), store memori demo (`demo.js`, `default-schools.js`).
  - `src/constants/`: aturan belajar & URL Drive (`learning-rules.js`), persetujuan (`consent.js`), alur onboarding (`onboarding.js`), navigasi siswa (`student-nav.js`), langkah tur (`tour-steps.js`), daftar workspace (`workspaces.js`), konfigurasi & konten statis RPL (`config.js`).
  - `src/modules/`: pengendali SPA siswa (`app.js`), timer fokus (`student/focus-timer.js`), login/password (`auth/login.js`, `auth/password.js`), dashboard Admin & Guru BK (`staff/monitor.js`, `staff/bk.js`), mesin tur interaktif (`tour/engine.js`).
  - `src/utils/`: ekspor/impor Excel (`excel-sync.js`), dialog & sanitasi HTML (`ui.js`), dropdown (`dropdowns.js`), deteksi offline (`offline.js`).

### 2.2 Penyimpanan Data (Skema, Relasi, Indeks, Constraint)
Focura tidak memakai database relasional/NoSQL. Produksi memakai **dua Google Spreadsheets** (`src/server/sheets.js:4-16`), sedangkan mode demo memakai objek memori (`src/server/demo.js:19-50`):
1. **Spreadsheet Allowlist (`GOOGLE_ALLOWLIST_SPREADSHEET_ID`)**: tab `Email` kolom `A2:A` berisi daftar email Google yang diizinkan untuk login Admin.
2. **Spreadsheet Data (`GOOGLE_DATA_SPREADSHEET_ID`)**: 8 tab, masing-masing berformat 2 kolom (`A = id`, `B = JSON string`):

| Tab / Entitas | Field JSON Utama | Relasi | Indeks & Constraint |
|---|---|---|---|
| `Akun` | `id`, `role` (`admin`/`bk`/`student`), `fullName`, `email`, `schoolId`, `classId`, `nis`, `nip`, `passwordHash`, `enabled`, `registrationPending`, `registrationRejected`, `claimed`, `mustChangePassword`, `failedAttempts`, `lockedUntil`, `lastLoginAt`, `resetRequestedAt`, `googleSub`, `welcome_seen_at`, `tutorial_completed_at`, `tutorial_hidden` | `schoolId -> Sekolah.id`, `classId -> Kelas.id` (opsional, hanya 1 kelas per siswa) | **Tidak ada indeks/constraint DB.** Unik `nis`/`nip`/`email` hanya dicek di memori aplikasi (`focura.js:544, 628, 841, 852`) |
| `Sekolah` | `id`, `name` | 1-ke-banyak ke `Kelas`, `Akun`, `Modul`, `Angket` | Tidak ada cek nama sekolah unik (`focura.js:804-815`) |
| `Kelas` | `id`, `name`, `schoolId` | `schoolId -> Sekolah.id` | Unik `name` case-insensitive per `schoolId` di memori (`focura.js:61-63`), tanpa normalisasi spasi ganda |
| `Sesi` | `id`, `accountId`, `startedAt`, `expiresAt`, `revokedAt`, `welcomeSeenAt` | `accountId -> Akun.id` | Tidak ada TTL/pruning otomatis |
| `Belajar` | `id`, `owner`, `kind` (`task`/`focusTimer`/`focus`/`focusDiscarded`/`reflection`/`barriers`), `createdAt`, `updatedAt`, `completed`, `completedAt`, `deleted`, `durationMinutes`, `deadline`, `remainingMs`, `version`, `selectedBarriers`, dll. | `owner -> Akun.id` (atau `admin-preview:<adminId>`) | Tidak ada indeks per `owner` atau `kind`; setiap baca memuat seluruh baris semua siswa |
| `Modul` | `id`, `moduleId`, `schoolId`, `title`, `category`, `description`, `editUrl`, `deleted` | `schoolId -> Sekolah.id` | Override per `(schoolId, moduleId)` di atas `APP_CONFIG.defaultModules` |
| `Angket` | `id`, `schoolId`, `code`, `answers` (`konsentrasi`, `target`, `strategi`, `evaluasi` 1-5) | `schoolId -> Sekolah.id` (anonim, tanpa `accountId`) | Unik `code` per `schoolId` di memori (`focura.js:460`) |
| `Consents` | `id`, `user_id`, `consent_version`, `accepted_at`, `consent_items` (objek boolean) | `user_id -> Akun.id` | Append-only di memori/Sheets |

### 2.3 Mekanisme Autentikasi, Sesi, dan Daftar Peran
- **Daftar peran di kode (`src/server/focura.js:8`):** tepat **3 peran**, yaitu `student` (Siswa), `bk` (Guru BK), dan `admin` (Admin). **Tidak ada** peran "guru mata pelajaran" atau "wali kelas" terpisah (`test/focura.test.js` juga memverifikasi peran wali/guardian telah dihapus).
- **Mekanisme login (`src/server/auth.js:20-95`):**
  - `student` & `bk`: Credentials provider (`NIS`/`NIP` + password, diverifikasi via `scrypt` di `focura.js:21-33, 730-760`). Login Google ditolak untuk `student`/`bk` (`PasswordLoginOnly`, `focura.js:299`) kecuali mode demo.
  - `admin`: Google OAuth (`email_verified === true`, harus ada di allowlist `Email` dan cocok `googleSub`, `focura.js:292-310`).
  - Mode demo (`demoEnabled`): aktif hanya jika `NODE_ENV === "development" && FOCURA_LOCAL_DEMO === "1"` (`src/server/demo.js:3`).
- **Sesi (`src/server/auth.js:50-65`, `focura.js:7, 312-327`):** NextAuth memakai strategi `jwt` (`maxAge: 28800` detik / 8 jam) yang hanya menyimpan `focuraSessionId`. Setiap panggilan `getServerSession` atau API memanggil `focura.context(focuraSessionId)` yang memverifikasi ulang `Sesi` (belum expired, belum revoked) dan `Akun` (masih `enabled`, tidak pending/rejected, peran valid, dan untuk admin masih ada di allowlist).

### 2.4 Daftar Rute Halaman & Endpoint API

#### Rute Halaman
| Rute | Guard Server | Guard Klien |
|---|---|---|
| `/` | `FocuraShell`: redirect ke `/selamat-datang` atau `/persetujuan` bila `nextStep` cocok (`shell.js:14-18`) | Cek sesi, `mustChangePassword`, onboarding, workspace (`app.js:36-68`) |
| `/admin`, `/admin/[section]` | `getPage` cek slug valid; `FocuraShell` hanya cek onboarding (TIDAK cek role di server) | Redirect ke workspace sesuai `user.role` (`app.js:65-67`) |
| `/bk`, `/bk/[section]` | Sama seperti `/admin` (tidak cek role di server) | Redirect ke workspace sesuai `user.role`; admin diizinkan membuka `/bk` |
| `/masuk-admin` | `FocuraShell(adminLogin=true)` | Form login Google Admin |
| `/selamat-datang` | Login wajib, bukan `mustChangePassword`, redirect bila `welcome_seen_at` sudah terisi | `WelcomeCard` |
| `/tutorial` | Login wajib, `welcome_seen_at` wajib, redirect ke `/persetujuan` bila `!isTutorialPending && !hasValidConsent` | `LaunchTour` (seed `sessionStorage` lalu redirect ke rute langkah 1) |
| `/persetujuan` | Login wajib, `welcome_seen_at` wajib; `?riwayat=1` hanya bila `hasValidConsent` | `ConsentForm` / `ConsentHistory` |
| `/profil` | Login wajib, bukan `mustChangePassword`, redirect bila `nextStep` = `welcome` atau `consent` | `ProfileView` |
| `/privasi` | Publik (tanpa login) | Statis |

#### Endpoint API (`src/app/api/[...focura]/route.js:9-50`)
- **Publik (3):** `GET /api/public/options`, `POST /api/public/register` (sameOrigin + rate limit IP), `POST /api/public/forgot` (sameOrigin + rate limit IP).
- **Onboarding & Akun Pribadi (5):** `POST /api/me/password` (`student`,`bk`), `POST /api/me/welcome`, `POST /api/me/tutorial`, `GET/POST /api/me/consent` (semua peran; bebas dari guard persetujuan).
- **Siswa (3):** `GET/POST /api/me/learning`, `GET /api/me/modules` (`student`).
- **Guru BK & Admin (11):** `POST /api/staff/registrations/:id/(approve|reject)`, `POST /api/staff/accounts/:id/reset-password`, `PATCH /api/bk/students/:id`, `GET /api/bk/students`, `GET /api/bk/summary`, `POST /api/bk/survey`, `GET/POST /api/bk/modules`, `PATCH/DELETE /api/bk/modules/:id`.
- **Admin Khusus (15):** `GET /api/central/overview`, `GET /api/central/views/(ringkasan|guru-bk|siswa|sekolah|akun)`, `GET /api/central/schools/:id`, `POST/PATCH /api/central/schools(/:id)`, `GET/POST /api/schools/:id/classes`, `POST/PATCH/DELETE /api/central/accounts(/:id)`, `PATCH /api/central/students/:id/class`, `GET/POST /api/central/student-preview/learning`, `GET /api/central/student-preview/modules`.

### 2.5 Matriks Peran × Aksi (Diverifikasi di Server `focura.js` & `route.js`)

| Entitas / Data | Siswa (`student`) | Guru BK (`bk`) | Admin (`admin`) | Publik (Tanpa Login) |
|---|---|---|---|---|
| Sekolah (`Sekolah`) | Baca nama sekolah sendiri (`/profil`) | Baca nama sekolah penugasan | Baca semua, Tambah, Ubah nama | Baca daftar nama & ID (`public/options`) |
| Kelas (`Kelas`) | Baca nama kelas sendiri; pilih opsional saat daftar | Baca semua kelas sekolah sendiri; tetapkan/keluarkan siswa sekolah sendiri | Baca semua, Tambah kelas baru, tetapkan/keluarkan siswa | Baca daftar nama & ID kelas (`public/options`) |
| Akun (`Akun`) | Baca profil sendiri, ubah password sendiri, daftar baru | Baca daftar siswa sekolah sendiri, setujui/tolak siswa sekolah sendiri, ubah NIS/kelas siswa sekolah sendiri, reset password siswa sekolah sendiri, ubah password sendiri | Baca semua akun, buat/edit/nonaktifkan/hapus akun (kecuali diri sendiri & master), setujui/tolak siswa & BK, reset password siswa & BK | Daftar siswa/BK (pending), kirim lupa password |
| Tugas, Timer, Hambatan (`Belajar`) | CRUD penuh milik sendiri | Hanya baca ringkasan angka agregat & jumlah tugas/fokus per siswa sekolah sendiri (tanpa teks tugas / detail hambatan per individu) | Hanya baca ringkasan angka; punya ruang pratinjau terisolasi (`admin-preview:<id>`) | Tidak ada |
| Refleksi Pribadi (`Belajar:reflection`) | Buat & baca milik sendiri (tidak ada edit/hapus) | Hanya lihat **jumlah** catatan refleksi (tidak pernah lihat isi) | Hanya lihat **jumlah** catatan refleksi (tidak pernah lihat isi) | Tidak ada |
| Modul (`Modul`) | Baca modul sekolah sendiri | Baca, Tambah, Ubah, Hapus (soft-delete) modul sekolah sendiri | Baca, Tambah, Ubah, Hapus modul untuk sekolah terpilih | Tidak ada |
| Angket Awal (`Angket`) | Tidak ada | Baca agregat & impor Excel/CSV untuk sekolah sendiri | Baca agregat & impor untuk sekolah terpilih | Tidak ada |
| Persetujuan (`Consents`) | Baca & simpan milik sendiri | Baca & simpan milik sendiri | Baca & simpan milik sendiri | Tidak ada |
| Konsultasi Guru BK | Tautan eksternal Google Forms tunggal | Tautan eksternal Google Forms tunggal | Tautan eksternal Google Forms tunggal | Tautan publik jika URL diketahui |

---

## 3. Alur Manajemen Kelas & Dampak pada Data Terkait

```mermaid
flowchart LR
  A["Admin: Buat Kelas\nPOST /api/schools/:id/classes"] --> K["Kelas (id, name, schoolId)"]
  B["Siswa: Daftar Akun\nPOST /api/public/register"] -->|"pilih classId opsional"| P["Akun (pending=true)"]
  P -->|"Guru BK / Admin Setujui"| S["Akun Aktif (classId terisi / null)"]
  S -->|"Guru BK: PATCH /api/bk/students/:id\nAdmin: PATCH /api/central/students/:id/class"| M["Ubah / Pindah / Keluarkan (classId=null)"]
  S --> D["Belajar (owner=Akun.id)\nTIDAK terikat classId"]
```

| Operasi Kelas | Siapa Boleh | Mekanisme di Kode | Efek pada `Akun` | Efek pada `Belajar` (Tugas, Fokus, Refleksi, Hambatan) | Efek pada `Sesi` & UI Siswa | Efek pada `Modul` & `Angket` |
|---|---|---|---|---|---|---|
| **Buat kelas** | Hanya `admin` (`focura.js:804-825`) | Cek nama unik case-insensitive per `schoolId`, simpan `{id, name, schoolId}` di `Kelas` | Tidak berubah | Tidak berubah | Muncul di opsi pendaftaran & filter | Tidak berubah (modul & angket terikat `schoolId`, bukan `classId`) |
| **Gabung kelas (saat daftar)** | Calon `student` (`focura.js:540-543`) | Pilih `classId` milik `schoolId` dari `public/options`; wajib disetujui BK/Admin | `classId` disimpan di `Akun` baru (**dibuang diam-diam** jika klaim akun pra-buat, `focura.js:552`) | Belum ada | Siswa belum bisa login sampai disetujui | Tidak berubah |
| **Tetapkan / pindah kelas** | `bk` (sekolah sendiri) & `admin` (`focura.js:618-637, 872-881`) | Validasi `classId` milik `schoolId` siswa, timpa `Akun.classId` | `Akun.classId` diperbarui | Tetap utuh (kunci `owner=Akun.id`, tidak terikat kelas) | Sesi tetap aktif; UI `/` siswa tetap menampilkan kelas lama sampai reload; `/profil` langsung menampilkan kelas baru | Tidak berubah |
| **Keluarkan siswa dari kelas** | `bk` (sekolah sendiri) & `admin` (tanpa dialog konfirmasi, `monitor.js:663, 673`) | Set `Akun.classId = null` | Kembali ke `"Belum Memiliki Kelas"` / `"Belum memiliki kelas"` | Tetap utuh (tidak terhapus & tidak yatim) | Sesi tetap aktif; tidak ada notifikasi & jejak audit; UI `/` stale sampai reload | Tidak berubah |
| **Ubah nama / arsip / hapus kelas** | **Tidak ada di aplikasi** | Tidak ada endpoint `PATCH/DELETE` untuk `Kelas` | Bila dihapus manual di Google Sheets: `Akun.classId` menjadi **dangling FK**; tabel menampilkan `"Belum Memiliki Kelas"` tetapi **hilang dari filter `"Belum Memiliki Kelas"`** (`monitor.js:411`) | Tetap utuh | Tidak error saat login/belajar; nama tampil `"Belum Memiliki Kelas"` | Tidak berubah |

---

## 4. Daftar Temuan Audit

### F-01 — Tautan Konsultasi Guru BK Tunggal & Hardcoded Lintas Semua Sekolah
- **Tingkat:** Kritis | **Kategori:** Privasi & Otorisasi
- **Status Keyakinan:** Terverifikasi (`audit/repro-audit.test.js` `[F-01]`)
- **Bukti (Fakta):**
  - `src/constants/config.js:10`: `consultationFormUrl: "https://forms.gle/SNFh7o8WdDHCGU8XA"` didefinisikan statis secara global.
  - `src/modules/app.js:272`, `src/templates/index.html:555`, `src/modules/staff/bk.js:188`, `src/modules/staff/monitor.js:388` mengarahkan seluruh siswa dan Guru BK dari semua sekolah ke URL tunggal yang sama.
  - Entitas `Sekolah` (`src/server/focura.js:804-815`) tidak memiliki kolom tautan konsultasi per sekolah.
- **Inferensi & Penilaian:** Arsitektur Focura memisahkan isolasi data antar-sekolah (`schoolId`), tetapi fitur paling sensitif (pengajuan konseling siswa, yang berpotensi memuat isu kesehatan mental/perundungan anak di bawah 18 tahun) justru dilempar ke satu formulir eksternal tunggal di luar kendali otorisasi aplikasi.
- **Dampak Nyata & Skenario Pemicu:**
  1. Siswa dari SMAN 1 dan siswa dari SMAN 2 sama-sama membuka menu **Konsultasi Guru BK**.
  2. Keduanya mengisi keluhan pribadi di formulir Google Forms yang sama.
  3. Seluruh pengajuan lintas sekolah bercampur pada satu pemilik Google Form, tidak terikat isolasi Guru BK sekolah masing-masing, tanpa log akses, tanpa eskalasi kasus darurat, dan tanpa kebijakan retensi terkelola.
- **Rekomendasi Perbaikan:** Minimal tambahkan konfigurasi `consultationFormUrl` tervalidasi per sekolah di tabel `Sekolah` (dikelola Admin/BK sekolah terkait) dan tampilkan peringatan bila sekolah belum mengatur formulir. Untuk jangka menengah, pertimbangkan kanal pengajuan jadwal internal terenkripsi dengan isolasi `schoolId` dan jejak audit.
- **Perkiraan Upaya:** Kecil (per-sekolah URL) / Besar (modul konsultasi internal).

---

### F-02 — Bypass Guard Persetujuan Server-Side untuk Seluruh Endpoint `GET` Selama Tutorial Pending
- **Tingkat:** Tinggi | **Kategori:** Otorisasi & Privasi
- **Status Keyakinan:** Terverifikasi (`audit/repro-audit.test.js` `[F-02]`)
- **Bukti (Fakta):**
  - `src/app/api/[...focura]/route.js:109-114`:
    ```js
    if (!hasValidConsent(access.actor) && !ONBOARDING_API.test(joinedPath)) {
      const allowTutorialRead = method === "GET" && isTutorialPending(access.actor);
      if (!allowTutorialRead) {
        return json({ error: "Persetujuan pengguna wajib diselesaikan terlebih dahulu.", code: "ConsentRequired" }, 403);
      }
    }
    ```
  - `src/app/shell.js:14-18` dan `src/app/profil/page.js:20-23` hanya me-redirect jika `nextStep === "/selamat-datang" || nextStep === "/persetujuan"`, tidak saat `nextStep === "/tutorial"`.
  - `src/app/api/[...focura]/route.js` juga tidak memeriksa `!access.actor.welcome_seen_at` sama sekali.
- **Inferensi & Penilaian:** Pengecualian `allowTutorialRead` dibuat agar tur interaktif bisa memuat halaman fitur sebelum `/persetujuan`, tetapi sifatnya terlalu luas: selama pengguna tidak pernah menyelesaikan/melewati tutorial, `isTutorialPending(user)` tetap `true` selamanya.
- **Dampak Nyata & Skenario Pemicu:**
  1. Login sebagai Guru BK baru (belum pernah menyetujui `/persetujuan`, `tutorial_completed_at: null`, `tutorial_hidden: false`).
  2. Panggil langsung `GET /api/bk/students` dan `GET /api/bk/summary` (atau lewati `/selamat-datang` lalu buka `/bk/siswa` dan hapus elemen `.tour-layer` di DevTools).
  3. Server mengembalikan `200 OK` berisi daftar nama, NIS, email, status login, dan progres seluruh siswa sekolah meskipun Guru BK tersebut belum menyetujui ketentuan privasi.
  4. Hal yang sama terjadi pada siswa yang mengakses `GET /api/me/learning`, `GET /api/me/modules`, dan halaman `/profil` sebelum persetujuan.
- **Rekomendasi Perbaikan:** Pindahkan urutan wajib `/persetujuan` **sebelum** `/tutorial` (selamat datang → persetujuan wajib → tutorial opsional → Beranda), lalu hapus pengecualian `allowTutorialRead` di `route.js:110` sehingga **seluruh** endpoint non-onboarding (termasuk `GET`) memblokir `403 ConsentRequired` tanpa pengecualian selama `!hasValidConsent(actor)`. Tambahkan pula guard `welcome_seen_at` di API bila kebijakan mewajibkan welcome sebelum akses API.
- **Perkiraan Upaya:** Kecil.

---

### F-03 — Persetujuan Opsional `anonymized_evaluation` Diabaikan oleh Logika Agregasi Server
- **Tingkat:** Tinggi | **Kategori:** Privasi & Kepatuhan UU PDP
- **Status Keyakinan:** Terverifikasi (`audit/repro-audit.test.js` `[F-03]`)
- **Bukti (Fakta):**
  - `src/constants/consent.js:29-35` menyediakan checkbox opsional `anonymized_evaluation` (*"Saya mengizinkan data aktivitas belajar yang telah dianonimkan digunakan untuk evaluasi dan peningkatan layanan BK"*).
  - `src/server/focura.js:427-452` (`bkSummary`) hanya membaca `Sekolah`, `Belajar`, dan `Angket` — **tidak pernah membaca tabel `Consents`** dan memasukkan seluruh siswa sekolah ke perhitungan `totals`, `barriers`, dan `barrierRespondents`.
  - `src/modules/staff/bk.js:167-168` mengekspor hasil `bkSummary` langsung ke file Excel `Focura_Rekap_Admin_BK_*.xlsx`.
- **Inferensi & Penilaian:** Pilihan opt-in/opt-out di UI menjadi "persetujuan semu" (*illusory consent*) karena pilihan `false` tidak berpengaruh pada pemrosesan data di backend.
- **Dampak Nyata & Skenario Pemicu:**
  1. Siswa menyetujui 4 butir wajib dan membiarkan `anonymized_evaluation` **tidak dicentang**.
  2. Siswa mengisi Kenali Hambatan (`["hp", "tunda"]`) dan Refleksi.
  3. Guru BK membuka halaman Pemantauan atau mengunduh rekap Excel -> data siswa tersebut tetap masuk ke statistik evaluasi sekolah (`barrierRespondents: 1`, `barriers.hp: 1`).
- **Rekomendasi Perbaikan:** Baca `Consents` pada `bkSummary()` dan kecualikan data siswa yang `latest_consent?.consent_items?.anonymized_evaluation !== true` dari metrik evaluasi teranonimkan (atau jelaskan secara jujur bersama penasihat hukum bagian mana yang wajib untuk layanan BK individual vs evaluasi sekolah).
- **Perkiraan Upaya:** Kecil.

---

### F-04 — Penghapusan Akun Meninggalkan Data Pribadi Sensitif (`Belajar` & `Consents`) Sebagai Data Yatim Permanen
- **Tingkat:** Tinggi | **Kategori:** Privasi & Integritas Data (UU PDP)
- **Status Keyakinan:** Terverifikasi (`audit/repro-audit.test.js` `[F-04]`)
- **Bukti (Fakta):**
  - `src/server/focura.js:762-777` (`deleteAccount`) hanya menulis `[["Akun", account, "delete"], ...revoke(Sesi, id)]`. Tabel `Belajar` (berisi teks bebas refleksi pribadi siswa) dan `Consents` tidak pernah dihapus atau dianonimkan.
  - `src/modules/staff/monitor.js:648` mengonfirmasi hal ini: `"Riwayat belajar tetap tersimpan."`
  - Sebaliknya, `src/app/privasi/page.js:63-64` menyatakan pengguna dapat meminta `"penghapusan catatan belajar"`.
- **Inferensi & Penilaian:** Tidak ada mekanisme hak penghapusan data (*right to erasure*, UU No. 27 Tahun 2022 Pasal 8) bagi siswa/wali, dan data sensitif anak tersimpan tanpa batas waktu meski akun sudah dihapus.
- **Dampak Nyata & Skenario Pemicu:**
  1. Siswa menulis catatan refleksi pribadi sensitif dan menyetujui persetujuan.
  2. Admin menghapus akun siswa melalui menu Akun.
  3. Baris `Akun` hilang, tetapi seluruh baris `Belajar` (isi teks refleksi) dan `Consents` tetap berada di Google Sheets secara permanen dengan `owner`/`user_id` yang yatim.
- **Rekomendasi Perbaikan:** Tambahkan opsi eksplisit pada Admin (`hapus akun + hapus catatan belajar`) yang menghapus baris `Belajar` milik `owner === id` (dan tentukan retensi hukum untuk `Consents` teranonimkan), serta sediakan prosedur terjadwal pembersihan data kedaluwarsa.
- **Perkiraan Upaya:** Sedang.

---

### F-05 — Kondisi Balapan Lintas-Instance, Kerentanan Crash Satu Baris JSON di Sheets, dan Pertumbuhan Tabel Tanpa Batas
- **Tingkat:** Tinggi | **Kategori:** Integritas Data & Kinerja
- **Status Keyakinan:** Terverifikasi (`audit/repro-audit.test.js` `[F-05]` untuk race condition; inspeksi kode `sheets.js:59` untuk `JSON.parse`)
- **Bukti (Fakta):**
  - `src/server/focura.js:263, 286-290`: `serialize()` hanya mengantrekan Promise di memori satu proses Node (`let pendingWrite = Promise.resolve()`).
  - `src/server/sheets.js:58-59`: `values:batchGet` membaca seluruh tab `A2:B` dan memanggil `JSON.parse(json)` tanpa `try/catch`.
  - `src/server/focura.js:314`: `context()` membaca penuh 3 tab (`Akun`, `Sesi`, `Consents`) di **setiap request API & SSR**.
  - `src/server/focura.js:755, 783`: setiap login menambah baris baru ke `Sesi` tanpa mekanisme pembersihan sesi kedaluwarsa/revoked.
- **Inferensi & Penilaian:** Desain single-instance Google Sheets masih memadai untuk pilot < 30 siswa pada satu server, tetapi berisiko tinggi pada produksi multi-sekolah atau hosting serverless (Vercel/Cloud Run).
- **Dampak Nyata & Skenario Pemicu:**
  1. **Race condition:** dua request paralel pada 2 instance mengirim `POST /api/public/register` dengan NIS sama (terbukti di `audit/repro-audit.test.js` menghasilkan 2 baris `Akun` dengan NIS identik) atau dua Guru BK mengedit siswa bersamaan (penimpaan *last-write-wins*).
  2. **Single-row DoS:** satu sel rusak di kolom B Google Sheets membuat `JSON.parse` melempar `SyntaxError` sehingga seluruh pengguna mendapat `503`.
  3. **Skalabilitas:** setelah ribuan sesi login/tugas, setiap request membaca seluruh spreadsheet, memperlambat respons dan menabrak batas kuota Google Sheets API (60 read/menit).
- **Rekomendasi Perbaikan:** (a) Jangka pendek: bungkus `JSON.parse` per baris dengan penanganan error + logging, bersihkan baris `Sesi` yang sudah kedaluwarsa/revoked secara berkala, dan jalankan hanya 1 instance jika masih memakai Sheets. (b) Jangka menengah (untuk produksi nyata): migrasi penyimpanan ke database transaksional (mis. PostgreSQL/SQLite WAL) dengan unique constraint (`nis`, `nip`, `email`, `(schoolId, lower(className))`), foreign key, dan indeks pada `owner`, `schoolId`, `sessionId`.
- **Perkiraan Upaya:** Kecil (hardening `sheets.js`) / Besar (migrasi DB).

---

### F-06 — `changePassword` Tidak Mencabut Sesi Lain, Rate Limit Publik Dapat Dipalsukan via `X-Forwarded-For`, dan Login Tanpa Rate Limit IP
- **Tingkat:** Tinggi | **Kategori:** Autentikasi & Keamanan Sesi
- **Status Keyakinan:** Terverifikasi (`audit/repro-audit.test.js` `[F-06]` untuk sesi tidak dicabut; inspeksi kode `route.js:53-61` & `focura.js:730-760`)
- **Bukti (Fakta):**
  - `src/server/focura.js:639-651`: `changePassword` memperbarui `passwordHash` tanpa memanggil `revoke(Sesi, account.id)` bagi sesi lain (berbeda dari `resetPassword` di baris 613).
  - `src/app/api/[...focura]/route.js:53-61`: `limited()` mengambil IP dari `request.headers.get("x-forwarded-for")?.split(",")[0]` (paling kiri — dapat dipalsukan klien) dan tidak membatasi endpoint login NextAuth (`/api/auth/callback/password`).
  - `src/server/focura.js:741-754`: respons error membedakan `AccountLocked` (429), `RegistrationPending` (409), `AccessDisabled` (403) vs `InvalidCredentials` (401), memungkinkan enumerasi NIS/NIP aktif serta penguncian akun 15 menit (DoS) terhadap NIS/NIP yang diketahui.
- **Dampak Nyata & Skenario Pemicu:**
  1. Siswa lupa logout di komputer lab sekolah lalu mengganti password dari HP -> sesi di komputer lab tetap aktif dan dapat membaca refleksi pribadi hingga 8 jam ke depan.
  2. Penyerang mengirim header `X-Forwarded-For` acak pada tiap request `POST /api/public/register` atau `POST /api/public/forgot` untuk melewati batas 60 req/10 menit.
  3. Penyerang mencoba 5 password salah ke NIS siswa/NIP Guru BK setiap 15 menit untuk mengunci akun target terus-menerus.
- **Rekomendasi Perbaikan:** Cabut semua sesi lain milik `account.id` (kecuali `access.session.id` saat ini) di dalam `changePassword`; gunakan IP tepercaya dari reverse proxy / `request.ip` atau simpan rate limiter di store terpusat; terapkan rate limit per-IP pada endpoint login NextAuth; samakan pesan error login bila tidak ingin mengekspos status akun.
- **Perkiraan Upaya:** Kecil–Sedang.

---

### F-07 — Ketiadaan HTTP Security Headers & Atribut `sandbox` pada Iframe Modul
- **Tingkat:** Sedang | **Kategori:** Keamanan Web / Konfigurasi
- **Status Keyakinan:** Terverifikasi (inspeksi kode)
- **Bukti (Fakta):**
  - `next.config.js:1-4` tidak mendefinisikan `headers()` (`Content-Security-Policy`, `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Strict-Transport-Security`).
  - `src/templates/index.html:644-645`: `<iframe id="module-preview-frame" class="modal-preview" title="Pratinjau dokumen modul" referrerpolicy="no-referrer">` tidak memakai atribut `sandbox`.
  - `src/app/shell.js:45-46`: SheetJS dimuat dari CDN eksternal (`cdn.sheetjs.com`, meski sudah memakai SRI) sehingga ekspor/impor Excel gagal saat jaringan sekolah offline/terbatas.
- **Dampak Nyata & Skenario Pemicu:** Aplikasi dapat di-embed di situs lain (clickjacking) dan tidak memiliki lapisan pertahanan CSP jika suatu saat ada celah injeksi HTML/JS.
- **Rekomendasi Perbaikan:** Tambahkan `headers()` di `next.config.js` (`X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, dan `Content-Security-Policy` yang mengizinkan origin sendiri + `drive.google.com`/`docs.google.com` untuk `frame-src`), tambahkan `sandbox="allow-scripts allow-same-origin allow-popups"` pada `#module-preview-frame`, dan pertimbangkan mem-bundle SheetJS secara lokal.
- **Perkiraan Upaya:** Kecil.

---

### F-08 — Pembatasan Lintas Peran pada Rute `/admin/*` & `/bk/*` Hanya di Klien, dan Perubahan Peran/Sekolah Tidak Mencabut Sesi Aktif
- **Tingkat:** Sedang | **Kategori:** Otorisasi & Manajemen Sesi
- **Status Keyakinan:** Terverifikasi (`audit/repro-audit.test.js` `[F-08]`; inspeksi `shell.js:11-36`)
- **Bukti (Fakta):**
  - `src/app/shell.js:11-36`: saat siswa mengakses `GET /admin` atau `GET /bk`, server tidak menolak/redirect berdasarkan `user.role`, melainkan merender HTML `monitor` penuh lalu mengandalkan redirect JS di `src/modules/app.js:63-68`. (Data tetap aman karena seluruh API mengembalikan `403`, tetapi struktur HTML ruang admin/BK tetap terkirim).
  - `src/server/focura.js:868`: `saveAccount` hanya memanggil `revoke(Sesi, id)` jika `!enabled || !ROLES.includes(previous.role)`, bukan ketika `role` berubah (mis. `admin -> bk` atau `bk -> student`) atau ketika `schoolId` Guru BK dipindah ke sekolah lain.
- **Dampak Nyata & Skenario Pemicu:** Guru BK yang dipindahkan ke sekolah lain atau diturunkan perannya masih memiliki sesi aktif di tab terbuka (halaman klien tetap menampilkan data lama di memori sampai reload, meski API baru menolak/berubah sekolah).
- **Rekomendasi Perbaikan:** Tambahkan pengecekan kesesuaian `user.role` dengan `workspace` langsung di `FocuraShell` (server-side `redirect(getHomePath(user))`), dan panggil `revoke(Sesi, id)` di `saveAccount` kapan pun `previous.role !== role` atau `previous.schoolId !== schoolId`.
- **Perkiraan Upaya:** Kecil.

---

### F-09 — Inkonsistensi Logika Manajemen Kelas & Statistik Siswa
- **Tingkat:** Sedang | **Kategori:** Integritas Data & Logika Kelas
- **Status Keyakinan:** Terverifikasi (`audit/repro-audit.test.js` `[F-09]` + inspeksi `monitor.js:411, 663, 673`)
- **Bukti (Fakta):**
  1. `src/server/focura.js:432` (`bkSummary`): memfilter `!account.registrationPending` tanpa `!account.registrationRejected`, berbeda dari `dashboard` (`focura.js:377`) -> pendaftar yang ditolak tetap dihitung ke `totals.students` di Beranda Konselor, tetapi tidak muncul di tabel Data Peserta Didik.
  2. `src/modules/staff/monitor.js:411`: `matchesClass = (student) => !grade || (student.classId || "unassigned") === grade` -> jika kelas dihapus dari sheet `Kelas`, siswa dengan `classId` mati tetap dilabeli `"Belum Memiliki Kelas"` di tabel, tetapi **tidak muncul** saat filter disetel ke `"Belum Memiliki Kelas"`.
  3. `src/server/focura.js:540-555`: saat siswa mendaftar dan mengklaim akun pra-buat tanpa `passwordHash`, `classId` yang dipilih siswa di form pendaftaran diabaikan diam-diam (`existing.classId` tetap `null`).
  4. `src/server/focura.js:623-635, 875-879`: `updateStudent` dan `setClass` tidak menolak pengubahan pada akun berstatus pending/rejected/disabled; di UI (`monitor.js:663, 673`), mengeluarkan siswa dari kelas dilakukan langsung tanpa dialog konfirmasi, tanpa audit log, dan tanpa notifikasi; UI siswa di `/` baru memperbarui nama kelas setelah reload.
  5. `src/server/focura.js:61-63`: `newClassRecord` tidak menormalisasi spasi ganda (`"X  IPA 1"` vs `"X IPA 1"` dianggap unik).
- **Dampak Nyata & Skenario Pemicu:** Angka jumlah peserta didik di Beranda Konselor tidak cocok dengan daftar siswa; siswa dengan `classId` rusak hilang dari filter; Guru BK/Admin bisa tidak sengaja mengeluarkan siswa dari kelas dalam satu klik tanpa konfirmasi.
- **Rekomendasi Perbaikan:** Samakan filter `!account.registrationRejected` di `bkSummary`; samakan `matchesClass` dengan cek keberadaan `classId` di `data.classes`; simpan `classId` saat klaim akun bila `existing.classId` masih kosong; tambahkan `confirmDialog` saat mengeluarkan siswa dari kelas; normalisasi spasi pada `newClassRecord`.
- **Perkiraan Upaya:** Kecil.

---

### F-10 — Kelemahan Logika Timer Fokus (Sesi Ditinggalkan & Offline Retry) dan Metrik Progres `0/4`
- **Tingkat:** Sedang | **Kategori:** Logika Bisnis
- **Status Keyakinan:** Terverifikasi (`audit/repro-audit.test.js` `[F-10]` + inspeksi `focus-timer.js:167-200`, `focura.js:124-139`, `learning-rules.js:10-12`)
- **Bukti (Fakta):**
  1. `src/server/focura.js:256-258`: `recordFocus` hanya memeriksa `deadline && time >= deadline` tanpa batas maksimum keterlambatan -> siswa dapat memulai sesi 180 menit, langsung menutup tab/perangkat, kembali keesokan harinya, dan `focus-timer.js:167-170` otomatis mencatat 180 menit penuh seolah siswa benar-benar fokus.
  2. `src/modules/student/focus-timer.js:168, 194-200`: jika `recordFocus` otomatis gagal karena perangkat offline saat timer habis, `completionAttempted` tetap `true` dan tidak pernah diulang otomatis saat event `online` kembali.
  3. `src/constants/learning-rules.js:10-12`: indikator `0/4 Aktivitas` (`rplActivityCount`) menganggap aktivitas tugas terpenuhi hanya dari `tasks.length > 0` (belum selesai pun dihitung), sesi fokus 1 menit sudah dihitung setara sesi penuh, dan status `3/4 Tercapai` bersifat kumulatif seumur hidup (tidak pernah direset per semester/periode layanan).
  4. `src/server/focura.js:131-139`: `weeklyMinutes` menjumlahkan seluruh sesi seumur hidup per nama hari (bukan 7 hari terakhir) dan dikirim percuma di payload API meski UI sudah memakai `activity`.
  5. `src/server/focura.js:124-129, 913`: tugas berstatus `Selesai` hasil impor Excel tidak diberi `completedAt`, sehingga menaikkan angka `Tugas selesai` tetapi tidak pernah terhitung pada grafik `Aktivitas tujuh hari terakhir`.
- **Dampak Nyata & Skenario Pemicu:** Metrik ketercapaian RPL (`3/4`) dan jumlah menit fokus mudah terdistorsi oleh sesi yang ditinggalkan atau sesi kustom 1 menit; siswa yang offline tepat saat timer berakhir mengira sesinya sudah tersimpan padahal gagal.
- **Rekomendasi Perbaikan:** Tambahkan jendela toleransi kedaluwarsa untuk `recordFocus` (atau tandai sesi lama agar pengguna mengonfirmasi ulang), reset `completionAttempted` pada event `online`, klarifikasi definisi `0/4` bersama Guru BK (apakah perlu minimal 1 tugas selesai / durasi fokus minimal / filter per semester), dan hapus field mati `weeklyMinutes` dari respons API.
- **Perkiraan Upaya:** Kecil–Sedang.

---

### F-11 — Kebijakan Password Terlalu Lemah (Menerima 8 Spasi) & Teks Onboarding Khusus Siswa Ditampilkan ke Guru BK/Admin
- **Tingkat:** Sedang | **Kategori:** Validasi & UX-Logika
- **Status Keyakinan:** Terverifikasi (`audit/repro-audit.test.js` `[F-06]` + inspeksi `welcome-card.js:71`, `consent-form.js:107`)
- **Bukti (Fakta):**
  - `src/server/focura.js:90-93`: `passwordValue` hanya mengecek `value.length >= 8 && value.length <= 128`, menerima `"        "` (8 spasi) atau `"12345678"`.
  - `src/app/selamat-datang/welcome-card.js:71-78` dan `src/app/persetujuan/consent-form.js:107` / `src/constants/consent.js:20` menampilkan label `"Ruang Fokus Siswa"` dan pernyataan siswa (*"Guru BK di sekolah saya dapat melihat..."*) bahkan ketika Guru BK atau Admin yang masuk.
- **Dampak Nyata & Skenario Pemicu:** Siswa dapat menyetel password sangat lemah/spasi; Guru BK dan Admin melihat teks selamat datang dan persetujuan yang tidak sesuai perannya.
- **Rekomendasi Perbaikan:** Tolak password yang seluruhnya spasi (`value.trim().length >= 8`) serta tambahkan pemeriksaan minimal kombinasi karakter/daftar password umum; sesuaikan teks `/selamat-datang` dan `/persetujuan` berdasarkan `user.role`.
- **Perkiraan Upaya:** Kecil.

---

### F-12 — Klaster Temuan Kualitas Teknis Rendah (Formula Injection, Tanpa Paginasi, `hasValidConsent` Fail-Open, Spam Lupa Password, Promosi Admin, Teks RPL Usang)
- **Tingkat:** Rendah | **Kategori:** Validasi, Kinerja, & Kebersihan Logika
- **Status Keyakinan:** Terverifikasi dari pembacaan kode
- **Bukti (Fakta):**
  1. **Formula Injection (`src/utils/excel-sync.js:30-79, 144-156`):** input bebas pengguna (`fullName`, `task.title`, `reflection`) tidak diberi prefix petik tunggal bila diawali `=`, `+`, `-`, `@` (risiko rendah di `.xlsx` karena SheetJS menulis tipe string `s`, tetapi berisiko jika file diekspor ulang/disalin ke CSV).
  2. **Tanpa paginasi (`src/modules/staff/monitor.js:429-468`, `src/modules/app.js:550-568`):** seluruh daftar siswa, akun, dan tugas dirender penuh ke DOM sekaligus.
  3. **`hasValidConsent` fail-open (`src/constants/consent.js:99-104`):** mengembalikan `true` bila `consent_accepted_at` terisi sementara `consent_version` kosong/null (saat ini tertahan oleh `focura.js:273`, tetapi helper itu sendiri tidak ketat).
  4. **Spam permintaan reset (`src/server/focura.js:562-573`):** `POST /api/public/forgot` tanpa autentikasi menulis `resetRequestedAt` pada akun target (bisa dibanjiri dengan bypass `X-Forwarded-For` dari F-06).
  5. **Promosi akun eksisting ke `admin` (`src/server/focura.js:843, 867`):** `saveAccount` melewati cek allowlist (`previous || ...`) saat mengubah peran akun lama ke `admin` dan tidak menambah email ke tab `Email`, sehingga akun langsung berstatus `unlisted`.
  6. **Teks dokumen RPL usang (`src/constants/config.js:64`):** masih menyebut siswa masuk dengan *"akun Google yang terdaftar di Focura"*, padahal login siswa sudah menggunakan NIS + password.
  7. **UX edit NIS oleh BK (`src/modules/staff/monitor.js:736-738`):** string kosong dihilangkan sebelum dikirim, sehingga Guru BK tidak dapat mengosongkan NIS yang salah isi tanpa menggantinya dengan NIS lain.
- **Rekomendasi Perbaikan:** Sanitasi awalan formula pada `excel-sync.js`; ketatkan `hasValidConsent` menjadi `Boolean(user?.consent_accepted_at && user?.consent_version === requiredVersion)`; tambah paginasi saat daftar > 100 baris; perbaiki jalur promosi `admin` di `saveAccount`; perbarui teks RPL.
- **Perkiraan Upaya:** Kecil (masing-masing item).

---

## 5. Alur yang Tidak Ada (Bukan Bug)

Berdasarkan inspeksi seluruh codebase, fitur/alur berikut **memang tidak ada** di aplikasi saat ini:
1. **Kode/tautan gabung kelas & kapasitas kelas:** Tidak ada kode gabung kelas acak, masa berlaku kode, batas kuota kelas, atau fitur siswa bergabung ke kelas sendiri setelah registrasi.
2. **Kepemilikan kelas oleh guru & peran "guru mata pelajaran":** Hanya ada peran `bk` yang cakupannya tingkat **sekolah** (`schoolId`), bukan per kelas; tidak ada transfer kepemilikan kelas atau guru pendamping.
3. **Pembuatan, pengubahan nama, pengarsipan, dan penghapusan kelas oleh Guru BK maupun Admin:** Admin hanya dapat **membuat** kelas baru; tidak ada fitur rename, arsip, soft-delete, maupun hapus kelas di UI/API.
4. **Halaman/alur pindah kelas massal & undo hapus:** Perpindahan kelas dilakukan per siswa oleh Admin/BK; tidak ada fitur pindah kelas massal (kenaikan kelas) atau undo hapus akun/tugas/modul.
5. **Pengelolaan konsultasi di dalam aplikasi:** Tidak ada inbox pesan, riwayat konsultasi, atau alur eskalasi internal di Focura (seluruhnya dialihkan ke tautan Google Forms eksternal).
6. **Field tanggal lahir siswa (`birthDate`) & verifikasi wali:** `Akun` tidak menyimpan tanggal lahir, sehingga butir `parental_notice` selalu aktif untuk semua siswa sebagai pernyataan mandiri.
7. **Edit/hapus catatan refleksi siswa & hapus data mandiri (UU PDP):** Siswa hanya dapat membuat dan membaca refleksi; tidak ada fitur edit/hapus refleksi atau hapus akun/data mandiri.
8. **Unggah file biner ke server:** Tidak ada penyimpanan file unggahan di server (impor Excel/CSV diparse di browser via SheetJS lalu dikirim sebagai JSON `<= 1 MB` & `<= 500` baris; modul hanya berupa tautan Google Drive yang divalidasi ketat oleh `driveLinks()`).

---

## 6. Hal yang Sudah Benar (Tidak Perlu Diubah)

- **Hashing password & proteksi timing:** `scrypt` dengan salt acak 16 byte + `timingSafeEqual` + `decoyHash` saat akun tidak ditemukan (`src/server/focura.js:21-33, 739-740`).
- **Otorisasi server-side & anti-IDOR lintas sekolah/siswa:** Seluruh peran diverifikasi dari `Sesi` + `Akun` di server (`route.js:102-104`, `focura.js:312-353`); `data-focura-role` di DOM tidak pernah dipakai untuk otorisasi; isolasi `schoolId` untuk Guru BK dan isolasi `owner` untuk siswa terverifikasi memblokir IDOR lintas sekolah dan lintas siswa.
- **Kerahasiaan teks refleksi & tugas siswa:** `studySummary()` dan `bkSummary()` (`focura.js:167-179, 427-452`) tidak pernah mengirimkan isi refleksi, teks tugas, maupun `passwordHash` ke Guru BK maupun Admin.
- **Proteksi CSRF & pembatasan ukuran payload:** Pengecekan `Origin` ketat (`route.js:67-69, 85, 118`), batas body 1 MB (`route.js:73`), dan header `Cache-Control: no-store` (`route.js:64`).
- **Sanitasi output HTML & validasi URL Drive:** Seluruh sink `innerHTML` pada data dinamis konsisten memakai `escapeHtml` (`src/utils/ui.js:17-21`); `driveLinks()` (`learning-rules.js:14-30`) membatasi protokol `https:` dan host `drive.google.com` / `docs.google.com` sehingga menutup risiko XSS via `javascript:` URL di iframe modul.
- **Keamanan mode demo:** `demoEnabled` (`src/server/demo.js:3`) terkunci pada `NODE_ENV === "development" && FOCURA_LOCAL_DEMO === "1"` dan tidak dapat diaktifkan di produksi dari klien.
- **Integritas dasar timer & mode aman tutorial:** Timer divalidasi terhadap waktu server (`deadline`, `version`, idempotensi `requestId` UUID di `focura.js:226-260`); mode aman tur mencegat interaksi di fase capture dan memasang overlay shield (`tour/engine.js:270-278`).

---

## 7. Rencana Perbaikan Berurutan

| Prioritas | Kelompok Perbaikan | Temuan Terkait | Estimasi Risiko Regresi |
|---|---|---|---|
| **P0 (Wajib sebelum produksi)** | **Privasi & Guard Persetujuan:** ubah urutan onboarding ke `welcome -> consent -> tutorial`, hapus `allowTutorialRead`, hormati `anonymized_evaluation` di `bkSummary`, dan pisahkan URL konsultasi per sekolah. | F-01, F-02, F-03 | **Sedang** — perlu penyesuaian urutan di `getNextOnboardingStep`, `shell.js`, `route.js`, `tutorial/page.js`, dan test onboarding yang ada. |
| **P1 (Segera)** | **Keamanan Sesi, Password & Hak Hapus UU PDP:** cabut sesi lain pada `changePassword` dan perubahan peran/sekolah di `saveAccount`, tolak password spasi, tambah opsi hapus `Belajar` pada `deleteAccount`, perbaiki rate limit IP & tambah security headers di `next.config.js` + guard role SSR di `shell.js`. | F-04, F-06, F-07, F-08, F-11 | **Rendah–Sedang** — perlu uji alur login/logout dan CSP agar tidak memblokir font/Google Drive iframe/SheetJS. |
| **P2 (Menengah)** | **Konsistensi Kelas, Timer & Hardening Sheets:** perbaiki filter `registrationRejected` di `bkSummary`, `matchesClass` untuk `classId` yatim, `classId` saat klaim akun, konfirmasi keluar kelas, auto-retry timer saat online kembali + batas kedaluwarsa sesi fokus, penanganan error `JSON.parse` & pruning `Sesi` di `sheets.js`. | F-05 (jangka pendek), F-09, F-10, F-12 | **Rendah** — perubahan lokal per modul. |
| **P3 (Skala multi-sekolah)** | **Migrasi Penyimpanan Transaksional:** pindahkan backend dari Google Sheets ke database relasional (PostgreSQL/SQLite WAL) dengan transaksi atomik, unique index, paginasi server, dan audit log. | F-05 (permanen), F-12 (paginasi) | **Tinggi** — perubahan lapisan store; aman karena abstraksi `store` di `focura.js` sudah terpisah rapi. |

---

## 8. Daftar Test yang Perlu Ditambahkan

1. **Otorisasi & Guard Persetujuan di lapisan HTTP (`route.js`):**
   - Uji `GET /api/bk/students`, `GET /api/bk/summary`, `GET /api/me/learning`, `GET /profil`, `/bk/siswa` sebelum persetujuan (termasuk saat `isTutorialPending === true`) harus ditolak (`403` / redirect ke `/persetujuan`).
   - Uji `GET /admin` dan `GET /bk` sebagai siswa harus diarahkan di sisi server (`307`).
2. **Privasi & UU PDP:**
   - Uji siswa dengan `anonymized_evaluation: false` tidak ikut terhitung di `bkSummary` (atau terfilter sesuai kebijakan final).
   - Uji penghapusan akun dengan penghapusan data belajar memastikan nol baris yatim `Belajar` tersisa.
   - Uji tautan konsultasi terisolasi per `schoolId`.
3. **Autentikasi & Manajemen Sesi:**
   - Uji `changePassword` mencabut sesi perangkat lain tetapi mempertahankan sesi aktif yang mengganti password.
   - Uji perubahan `role` atau `schoolId` oleh Admin mencabut sesi lama.
   - Uji penolakan password hanya spasi & uji rate limiting login per IP (dengan `X-Forwarded-For` palsu).
4. **Manajemen Kelas:**
   - Uji `bkSummary` tidak menghitung akun `registrationRejected`.
   - Uji filter `"Belum Memiliki Kelas"` mencakup siswa dengan `classId` yang kelasnya sudah dihapus.
   - Uji klaim akun pra-buat mempertahankan `classId` yang dipilih siswa bila `existing.classId` kosong.
   - Uji normalisasi spasi ganda pada nama kelas (`"X  IPA 1"` vs `"X IPA 1"`).
5. **Konkurensi & Ketahanan Data:**
   - Uji satu baris JSON rusak di `sheets.read()` tidak mematikan layanan seluruh pengguna.
   - Uji retry otomatis `recordFocus` saat koneksi kembali `online` dan batas maksimum keterlambatan sesi fokus.
   - Uji sanitasi Formula Injection pada `exportAdminRecapWorkbook` dan `exportStudentWorkbook`.

---

## 9. Bagian Audit yang Tidak Dapat Diperiksa & Alasannya

1. **Audit CVE dependensi daring (`npm audit`):** Lingkungan eksekusi lokal terisolasi tanpa akses jaringan sehingga `npm audit` terhadap registry npm tidak dapat dijalankan (versi paket dicatat dari `package.json`: `next@15.5.27`, `next-auth@4.24.15`, `react@19.3.0`, `google-auth-library@10.9.1`, CDN `xlsx@0.20.2`).
2. **Konfigurasi Google Sheets & Google OAuth produksi aktual:** Pengujian dilakukan terhadap kode sumber dan store in-memory lokal; izin sharing spreadsheet privat, konfigurasi Google Cloud Console OAuth, variabel lingkungan server produksi, TLS/reverse proxy, dan log server produksi tidak diakses sesuai batasan mode baca-saja lokal.
3. **Uji beban (*load testing*) kuota Google Sheets API:** Degradasi performa dan batas 60 read/menit Google Sheets diidentifikasi secara analitis dari pola `values:batchGet` di `src/server/sheets.js:53-60` dan `focura.js:314`, bukan melalui uji beban langsung ke API Google.
