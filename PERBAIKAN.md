# Perbaikan audit Focura

## Status temuan

| ID | Status | File yang diubah | Tes | Catatan |
| --- | --- | --- | --- | --- |
| F-01 | Ditunda (disengaja, mode demo) | `src/constants/config.js` | URL global dan komentar demo di `audit-regressions.test.js` | Formulir global hanya untuk data demo. |
| F-02 | Diperbaiki | `src/app/{shell,profil/page,tutorial/page,persetujuan/page}.js`, `src/server/{api-handler,guards}.js`, `src/constants/onboarding.js`, `src/modules/tour/engine.js` | Guard API BK dan siswa, redirect server, urutan onboarding | Selamat datang → persetujuan → tutorial opsional → Beranda. |
| F-03 | Diperbaiki | `src/server/focura.js`, `src/constants/consent.js`, `src/modules/staff/bk.js`, `src/utils/excel-sync.js` | Opt-in dan opt-out pada ringkasan BK dan Admin | Angka evaluasi dan distribusi hambatan hanya memakai opt-in terbaru. Dashboard dan rekap hambatan menyebut jumlah siswa yang memberi izin. Direktori pendampingan dan lembar data individual pada ekspor layanan tetap mengikuti akses wajib Guru BK/Admin. |
| F-04 | Diperbaiki | `src/server/{focura,api-handler,sheets}.js`, `src/modules/staff/monitor.js`, `src/app/privasi/page.js` | Kedua pilihan hapus, pencabutan sesi, pseudonimisasi bukti | Pilihan permanen mengosongkan seluruh baris belajar milik akun dan mengganti pengenal persetujuan. Perubahan tab operasional dikirim dalam satu batch. Tab `Email` ada di spreadsheet terpisah. |
| F-05 | Diperbaiki | `src/server/{sheets,focura}.js`, `README.md` | Cache, TTL, baris rusak, retry 429/5xx, pruning, registrasi paralel | Cache 3 detik per tab dan segera invalid setelah tulis lokal. Baris yang dikosongkan dapat dipakai ulang. Keunikan dan antrean tulis berlaku pada satu instance. |
| F-06 | Diperbaiki | `src/server/{auth,focura,rate-limit,api-handler}.js`, `src/app/api/auth/[...nextauth]/route.js`, `scripts/serve.js`, `.env.example` | Perubahan password mencabut sesi lain, kredensial salah 401, rate limit dengan header palsu | Lima kegagalan mengunci kombinasi NIS/NIP + IP selama 15 menit. Login punya batas 20 permintaan per IP per 10 menit. Kombinasi ini membatasi penguncian akun dari IP lain. Pengguna yang berbagi IP masih berbagi batas tersebut. |
| F-07 | Sebagian | `next.config.js`, `src/templates/index.html`, `src/utils/ui.js`, `src/app/shell.js`, `src/app/assets/vendor/sheetjs/route.js`, `package*.json` | Header, sandbox Drive, aset SheetJS lokal | CSP berjalan dalam mode Report-Only. Script bootstrap Next.js dan gaya inline perlu izin inline atau penggantinya sebelum CSP ditegakkan. Halaman memakai `DENY`; tiga PDF bawaan memakai `SAMEORIGIN` dan penampil PDF bawaan browser. Iframe Drive tetap disandbox. OAuth dan Drive asli memerlukan verifikasi dengan lingkungan pengujian Google. |
| F-08 | Diperbaiki | `src/server/{guards,focura}.js` | Redirect ruang staf, Admin boleh ke BK, perubahan peran atau sekolah mencabut sesi | Guard SSR mencegah HTML ruang staf dikirim ke siswa. |
| F-09 | Diperbaiki | `src/server/focura.js`, `src/modules/{app,staff/monitor}.js`, `src/services/storage.js` | Pendaftar ditolak, kelas yatim, klaim akun, validasi status dan nama kelas, hapus NIS | Siswa dengan kelas yatim masuk filter Belum Memiliki Kelas. Perpindahan atau pengeluaran dari kelas meminta konfirmasi. Nama kelas ikut diperbarui ketika tab siswa dibuka kembali. |
| F-10 | Diperbaiki | `src/server/focura.js`, `src/modules/student/focus-timer.js`, `README.md` | Tenggat, idempotensi, retry online, impor tugas selesai | Tugas impor yang selesai memakai waktu impor sebagai `completedAt`. Payload `weeklyMinutes` dihapus setelah pencarian pemakaian di UI. Definisi aktivitas RPL masuk daftar keputusan. |
| F-11 | Diperbaiki | `src/server/focura.js`, `src/app/{selamat-datang/welcome-card,persetujuan/consent-form}.js`, `src/constants/consent.js` | Password spasi, umum, atau sama dengan identitas ditolak. Butir wali hanya untuk siswa. | Welcome dan persetujuan mengikuti peran. Versi persetujuan akhir adalah `2.0.0`. |
| F-12 | Diperbaiki | `src/utils/{excel-sync,pagination}.js`, `src/modules/{app,staff/monitor}.js`, `src/templates/index.html`, `src/constants/{config,consent}.js`, `src/server/{focura,sheets}.js` | Sanitasi kedua ekspor, halaman 50 baris, versi persetujuan, cooldown reset, promosi Admin | Periksa ulang semua item di bagian 4. Edit NIS dikerjakan bersama F-09. Pencarian dan filter diterapkan pada seluruh daftar sebelum paginasi. |
| B7 | Diperbaiki | `src/server/{focura,auth,api-handler}.js`, `src/app/api/auth/[...nextauth]/route.js`, `src/modules/{auth/login,staff/monitor}.js` | Browser kedua ditolak, 401 generik, JWT yang sama, logout, idle, reset, balapan, BK lintas sekolah, Admin dan demo | Sesi aktif lama tetap berlaku. Callback kredensial mengembalikan 409 `SessionActive`. Callback Google mengarahkan ke pesan yang sama setelah OAuth. Antrean menjamin satu pemenang dalam satu instance. |

Skrip reproduksi lama dipindahkan menjadi tes permanen di `test/`. Permintaan tes isolasi URL per sekolah dari bagian 8 audit **tidak berlaku untuk demo** karena F-01 ditunda. Tes sekarang mengunci keputusan mempertahankan satu URL global.

## Perlu keputusan

| Topik | Default dan alasan | Pemutus |
| --- | --- | --- |
| F-01, syarat sebelum produksi atau sebelum menerima data siswa nyata | URL global dibatasi untuk demo. Sebelum go-live atau penggunaan data nyata, konfigurasi formulir dan akses keluhan harus dipisahkan per sekolah agar keluhan sensitif mengikuti penugasan layanan. | Sekolah, produk, penasihat hukum |
| F-03, akses individual | Guru BK sekolah penugasan dan Admin melihat identitas serta angka progres untuk pendampingan individual berdasarkan butir akses wajib. Evaluasi gabungan memerlukan izin terpisah. | Sekolah, penasihat hukum |
| F-04, retensi bukti persetujuan | Hapus catatan belajar sesuai pilihan Admin. Simpan bukti persetujuan dengan HMAC berahasia server saat penghapusan permanen. Tetapkan jadwal retensi dan tata kelola rahasia sebelum memakai data nyata. | Penasihat hukum, sekolah |
| B7, batas idle | 30 menit sejak aktivitas sesi terakhir yang dicatat, dengan interval penulisan minimal lima menit. Nilai ini membatasi akses dari komputer yang ditinggalkan. Pertimbangkan 10–15 menit untuk lab yang dipakai bergantian. | Sekolah, produk |
| F-10, batas pencatatan fokus | Maksimal 15 menit setelah tenggat. Sesi yang lebih terlambat tercatat sebagai `focusDiscarded` dan memberi pesan singkat kepada siswa. | Produk, Guru BK |
| F-10, indikator “0/4 Aktivitas” | Tugas belum selesai dan sesi satu menit sama-sama memenuhi indikator masing-masing. Progres bersifat kumulatif. Pilihan untuk ditinjau mencakup minimal satu tugas selesai, durasi fokus minimum, dan periode evaluasi per semester. | Produk, Guru BK |
| F-12, promosi Admin | Email harus tercatat di tab `Email` sebelum akun menjadi Admin. Pemilik spreadsheet menyetujui perubahan akses di sumber izin. | Pengelola Admin, sekolah |

## Tindakan operasional

- Gunakan `npm start` untuk menjalankan **satu instance** Node. `TRUSTED_PROXY_COUNT=0` memakai IP koneksi. Pada deployment dengan proxy, masukkan jumlah proxy tepercaya sesuai topologi, batasi akses langsung ke server, dan atur tiap proxy untuk menambahkan alamat koneksi ke `X-Forwarded-For`.
- Siapkan `FOCURA_CONSENT_PSEUDONYM_SALT` sebagai rahasia server yang stabil jika akan memisahkannya dari `NEXTAUTH_SECRET`. Simpan cadangannya dengan akses terbatas.
- Versi akhir `2.0.0` meminta semua pengguna dengan versi sebelumnya menyetujui ulang. Catatan persetujuan lama tetap tersimpan. Perubahan peran meminta persetujuan sesuai peran baru jika bukti terakhir mencatat peran sebelumnya.
- Jadwalkan backup privat kedua spreadsheet. Periksa akses service account, status berbagi **Dibatasi**, dan prosedur pemulihan dari salinan. Lihat bagian “Batasan Google Sheets” pada README untuk kuota dan skala yang diterima.
- Login dan tes di bawah memakai store sintetis atau adaptor Google yang ditirukan. Format delapan tab operasional tetap `A=id`, `B=JSON`. Penambahan field sesi dan persetujuan bersifat opsional untuk data lama. Pembersihan sesi rutin memakai jalur aplikasi.

## Verifikasi

| Tahap | Hasil `npm test` |
| --- | --- |
| Baseline audit `d43c807` | 41/41 lulus, termasuk skrip reproduksi lama |
| Kelompok A `0bc80e1` | 43/43 lulus, termasuk skrip reproduksi yang tersisa saat itu |
| Kelompok B | 44/44 tes permanen lulus |
| Kelompok C | 52/52 tes permanen lulus |
| Kelompok D | 57/57 tes permanen lulus |

`npm run build` juga lulus di salinan proyek tanpa konfigurasi Google.

| Skenario | Hasil verifikasi lokal |
| --- | --- |
| Login siswa baru | Chromium membuka selamat datang, persetujuan, tutorial, lalu Beranda setelah tutorial dilewati. |
| Login Guru BK | Chromium membuka onboarding Guru BK tanpa butir wali lalu Beranda Konselor. |
| Login di dua browser dan tab kedua | Profil browser kedua menerima 409, percobaan password salah menerima 401, dan tab kedua dengan cookie yang sama membuka profil. |
| Logout lalu login ulang | Login baru diterima setelah endpoint logout NextAuth mencabut sesi. |
| Tutup tab dan tunggu batas idle | Jam server uji dimajukan 30 menit setelah tab ditutup. Login baru diterima. Tes regresi juga memeriksa pencabutan sesi lama. |
| Ubah password dengan dua sesi | Dua cookie dari sesi lama diuji lewat HTTP. Perubahan password mempertahankan sesi yang dipakai dan mencabut sesi lainnya. |
| Pemulihan lewat reset dan Akhiri sesi aktif | Aksi BK di Chromium mengakhiri sesi siswa dan memungkinkan login ulang. Endpoint reset BK mencabut sesi dan password sementara diterima. Tes regresi menolak tindakan BK lintas sekolah. |
| Hapus akun dengan atau tanpa catatan belajar | Kedua pilihan diuji di dialog Admin Chromium. Pilihan awal kosong. Store sintetis mempertahankan belajar untuk hapus akun saja dan menyimpan bukti berpengenal pengganti untuk hapus permanen. |
| Keluarkan siswa dari kelas | Chromium menampilkan konfirmasi dan nama kelas berubah di tab siswa tanpa muat ulang setelah tab kembali terlihat. |
| Timer selesai saat offline lalu online | Koneksi Chromium diputus saat timer berjalan. Sesudah koneksi dipulihkan tercatat satu sesi. |
| Paginasi dan SheetJS | Chromium membuka halaman kedua di daftar siswa, akun, dan tugas serta menguji pencarian dan lebar ponsel. SheetJS lokal dipakai untuk impor CSV dan unduh XLSX. |
| Pratinjau modul | PDF bawaan dilayani dengan `SAMEORIGIN`. Pratinjau Drive diuji dengan dokumen sintetis yang dibuka di iframe bersandbox. |
| Rate limit login | Callback login Chromium mengembalikan 429 setelah 20 permintaan dari IP proxy yang sama meski entri kiri `X-Forwarded-For` berubah. |

Verifikasi UI antislop untuk perubahan terbatas ini lulus pada alur di tabel. Tombol konfirmasi, reset, dan paginasi menjalankan aksi yang dimaksud. Halaman siswa diuji pada lebar 390 px tanpa luapan horizontal, tindakan Admin dan Guru BK diuji di desktop, dan statistik izin bersumber dari tes persetujuan BK maupun Admin.

## Risiko dan verifikasi tersisa

- Google OAuth, Drive yang dihosting Google, dan kuota Sheets aktual perlu diuji di spreadsheet dan akun uji sekolah. Fixtures lokal memakai data sintetis dan simulasi respons Google.
- CSP Report-Only perlu ditinjau dengan inventaris aset saat deployment. Gaya inline digunakan oleh shell dan modul interaktif. Script inline berasal dari bootstrap Next.js. HSTS hanya dikirim oleh build produksi.
- Cache 3 detik dan antrean Node memberi jaminan pada satu instance. Hindari perubahan baris manual ketika aplikasi sedang berjalan. Perubahan di spreadsheet daftar email dan spreadsheet operasional merupakan dua operasi terpisah.
- Jika timer berlangsung lebih lama dari batas idle tanpa aktivitas yang memvalidasi sesi, siswa mungkin perlu masuk kembali sebelum pencatatan. Tenggat timer tetap disimpan dan toleransi pencatatan tetap berlaku.
- Bukti persetujuan dan backup spreadsheet memerlukan prosedur retensi sekolah. F-01 dan pilihan kebijakan pada tabel di atas tetap terbuka.
