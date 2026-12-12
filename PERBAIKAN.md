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
| B7 | Diperbaiki | `src/server/{focura,auth,session-policy,login-response,api-handler}.js`, `src/app/api/auth/[...nextauth]/route.js`, `src/components/session-heartbeat.js`, `src/services/auth.js`, `src/modules/auth/login.js`, `scripts/revoke-sessions.js` | Login ulang browser yang sama, browser kedua ditolak, sesi lama tanpa pengenal, idle, logout, pemulihan dan isolasi lingkungan | Browser yang sama dapat mengganti sesi. Callback password mengembalikan 409 `SessionActive` dan perkiraan sisa idle ketika browser lain masih aktif. |

Skrip reproduksi lama dipindahkan menjadi tes permanen di `test/`. Permintaan tes isolasi URL per sekolah dari bagian 8 audit **tidak berlaku untuk demo** karena F-01 ditunda. Tes sekarang mengunci keputusan mempertahankan satu URL global.

## Diagnosis lanjutan B7

Rujukan baris berikut merujuk ke implementasi sebelum perbaikan ini, pada commit `b536ef1`. Reproduksi memakai akun dan tab `Sesi` sintetis. Baris akun yang dilaporkan pada deployment Vercel belum diperiksa, sehingga asal sesi yang memicu 409 pada akun tersebut belum dapat dipastikan.

| Kandidat | Temuan |
| --- | --- |
| a. Logout hanya menghapus cookie | `src/server/auth.js:111–112` sudah meminta pencabutan pada server. Jika penulisan gagal, NextAuth menangkap galat dan tetap menghapus cookie (`node_modules/next-auth/core/routes/signout.js:28–50`). Jalur gagal ini dapat meninggalkan sesi tanpa cookie. |
| b. Sesi dibuat sebelum login selesai | Terbukti. `src/server/auth.js:55` menulis sesi dari `authorize()` setelah password diperiksa. NextAuth memanggil `authorize()` pada `node_modules/next-auth/core/routes/callback.js:328` dan baru mengenkripsi JWT serta menyiapkan cookie pada baris 393–405. Jalur Google juga menulis sebelum JWT dari `signIn()` di `src/server/auth.js:96`. |
| c. Login gagal atau ditolak 409 menulis sesi | Password salah dan penolakan 409 berhenti sebelum `store.write()` (`src/server/focura.js:441–458, 885–924`). Kegagalan setelah penulisan tahap awal adalah celah yang ditemukan pada butir b. |
| d. Tipe waktu dan sesi lama | `src/server/focura.js:143–146` sudah memakai `lastSeenAt` atau `startedAt`, tetapi mengandalkan konversi implisit. `expiresAt` yang tidak valid atau aktivitas dengan timestamp jauh di masa depan dapat membuat baris keliru dianggap aktif. Baris lama tanpa pengenal perangkat juga memenuhi pemeriksaan lama. |
| e. Idle diabaikan saat login | `openSession()` sudah memanggil `liveSession()` pada `src/server/focura.js:441–445`. Masalahnya adalah baris yang lolos pemeriksaan waktu lama langsung memblokir login, termasuk baris tanpa bukti perangkat. |
| f. Cache dan antrean di Vercel | Cache 3 detik (`src/server/sheets.js:7, 69`) dan antrean Promise (`src/server/focura.js:342–345`) bersifat lokal per proses. Pembacaan yang basi dan balapan lintas instance memungkinkan secara teknis. Kedua kondisi tersebut belum dibuktikan pada akun yang dilaporkan. |
| g. Preview, demo, dan lingkungan lain | Preview memakai pemilik data terpisah (`src/server/focura.js:423–425`) dan sesi Admin yang sudah ada. Demo memakai `Sesi` dalam memori (`src/server/demo.js:3, 30`). Lingkungan biasa yang menunjuk spreadsheet yang sama sebelumnya memakai pencocokan sesi berdasarkan akun saja (`src/server/focura.js:441–445`). |

### Perubahan B7 dan perbaikan regresi login

#### Penyebab sebenarnya (diagnosis regresi login -> redirect kosong + 409)

1. **Cache baca `Sesi` basi pada request pertama (`src/server/focura.js:377`)**: `context()` hanya memanggil `store.read("Akun", "Sesi", "Consents")` yang memakai cache TTL 3 detik di `src/server/sheets.js:7` tanpa pembacaan ulang tanpa cache saat baris `focuraSessionId` belum ditemukan. Pada deployment multi-instance (Vercel), request pertama pasca-login (`GET /api/auth/session` atau `GET /`) yang masuk ke instance ber-cache lama gagal 401 dan `callbacks.session` (`src/server/auth.js:74-82`) mengembalikan `{}`.
2. **Penolakan clock skew di `activeSessionUntil` (`src/server/session-policy.js:13`)**: syarat ketat `last <= now` menolak sesi baru walau selisih jam antar-instance hanya beberapa milidetik.
3. **Sesi belum terkonfirmasi langsung memblokir dan ketergantungan cookie server `HttpOnly; Secure` (`src/server/login-response.js:11-15`)**: belum ada konsep `confirmedAt` sehingga baris sesi yang tidak pernah dipakai tetap dianggap aktif selama 10 menit. Selain itu, server menulis cookie `focura_device` sendiri dengan `HttpOnly; Secure` dan menolak permintaan tanpa `deviceHash` saat sesi lama memiliki `deviceHash`, sehingga bila cookie tidak tersimpan/terkirim pada percobaan berikutnya, login ulang dari perangkat yang sama langsung ditolak 409 `SessionActive`.
4. **UI login menelan kegagalan sesi (`src/modules/auth/login.js:559-571`)**: setelah `POST /api/auth/callback/password` mengembalikan 200, kegagalan atau nilai `null` dari `getActiveSession()` diabaikan dan klien tetap memanggil `window.location.assign("/")`, memicu `login.show()` yang mengosongkan form tanpa pesan error.
5. **Tab `Consents` belum ada di spreadsheet produksi/lokal (`Pemeriksaan sesi gagal. 400`)**: `POST /api/auth/callback/password` hanya membaca dan menulis tab `Akun` dan `Sesi` (sehingga berhasil 200 dan membuat baris sesi), tetapi `GET /api/auth/session` langsung memanggil `store.read("Akun", "Sesi", "Consents")`. Pada spreadsheet lama sebelum tab `Consents` dibuat (`npm run setup:sheets`), Google Sheets mengembalikan `400 Unable to parse range: Consents!A2:B`, sehingga `callbacks.session` mengembalikan `{}` dan meninggalkan baris sesi yang baru dibuat.
6. **Celah lainnya**: loop pengecekan sesi aktif di `openSession()` belum mengecualikan `entry.id === id`, kegagalan baca `Sesi` saat pengecekan aturan satu-sesi masih *fail-closed*, `context()` selalu membaca tab `Email` allowlist meski bukan akun Admin, dan belum ada pencabutan otomatis bila terjadi kegagalan setelah baris sesi ditulis.

#### Perubahan aturan dan alur login

- **Sesi terkonfirmasi (`confirmedAt`)**: baris `Sesi` baru selalu dibuat dengan `lastSeenAt: startedAt` dan `confirmedAt: null`. `confirmedAt` diisi saat `context()` pertama kali berhasil memvalidasi sesi. Baris lama tanpa field `confirmedAt` dianggap terkonfirmasi bila `lastSeenAt` ada, selain itu belum terkonfirmasi. Sesi yang belum terkonfirmasi dan berusia lebih dari **2 menit** (`UNCONFIRMED_SESSION_TTL_MS`) tidak dianggap aktif, tidak memblokir login baru, dan dicabut saat login berikutnya. Toleransi selisih jam antar-instance dibatasi 30 detik (`SESSION_CLOCK_SKEW_MS`) sambil tetap menolak timestamp masa depan yang rusak.
- **Pengecekan satu-sesi tepat satu kali dan read-your-writes**: pengecekan sesi aktif lain hanya berjalan sekali saat pembuatan sesi (tahap `authorize` untuk NIS/NIP dan `signIn` untuk Google/demo) dengan selalu mengecualikan `id` sesi yang sedang dibuat. `authorize` mengembalikan `{ id, focuraSessionId, expiresAt, accountId }` langsung ke callback `jwt` tanpa membaca ulang Sheets. `context()`, `jwt`, dan `session` callback tidak pernah menjalankan aturan satu-sesi atau menghasilkan 409. Pada `context()`, bila baris `focuraSessionId` tidak ditemukan di hasil baca pertama, dilakukan satu pembacaan ulang tanpa cache (`readFresh("Sesi")`) sebelum menyatakan sesi tidak ada.
- **Identitas perangkat klien (`deviceId`)**: klien membuat `deviceId` acak 128-bit sekali di `src/services/auth.js` (`getOrCreateDeviceId()`), menyimpannya di `localStorage` dan cookie `focura_device` (non-`HttpOnly`, `SameSite=Lax`, `Secure` hanya pada HTTPS), lalu mengirimkannya pada kredensial login. Server hanya menyimpan hash SHA-256 (`deviceHash`) di tab `Sesi`. Urutan aturan setelah verifikasi password:
  - tidak ada sesi aktif -> buat sesi baru;
  - sesi aktif dengan `deviceHash` sama, atau salah satu (lama/baru) tanpa `deviceHash` -> cabut sesi lama dan buat sesi baru dalam satu batch tulis;
  - sesi aktif dengan `deviceHash` berbeda -> 409 `SessionActive` beserta perkiraan sisa menit.
- **Rollback pasca-tulis & fail-open**: bila terjadi kegagalan setelah baris sesi ditulis (di hook `afterWrite` atau bila respons NextAuth gagal menerbitkan cookie JWT / mengembalikan error di `finalizeAuthResponse`), sesi yang baru dibuat langsung dicabut agar tidak yatim. Bila `SINGLE_SESSION_ENFORCEMENT` tidak aktif atau pembacaan `Sesi` gagal saat pengecekan satu-sesi (error Sheets/kuota), login tetap dilanjutkan (*fail-open*) dan error dicatat ke log server.
- **Pesan error login yang jelas**: `src/modules/auth/login.js` memverifikasi `getActiveSession()` setelah login berhasil; bila sesi gagal terbentuk atau terdapat error generik, halaman menampilkan pesan `"Login berhasil diproses tetapi sesi gagal dibuat. Coba lagi."` dan mencatat kode error ke console alih-alih kembali diam-diam ke form kosong.
- **Pemulihan sesi tidak terkonfirmasi**: `scripts/revoke-sessions.js` (`--all-stale` maupun `--account`) dan tombol/API "Akhiri sesi aktif" (`revokeAccountSessions`) keduanya menjangkau sesi yang belum terkonfirmasi.
- **Pemulihan otomatis tab spreadsheet & hemat kuota `Email`**: [src/server/sheets.js](src/server/sheets.js) kini otomatis membuat tab operasional yang belum ada (mis. `Consents` dengan header `id`, `data`) saat `batchGet` mengembalikan `400` atau saat tulis ke tab baru, lalu mengulang baca sekali. `context()` hanya membaca tab `Email` allowlist untuk akun `admin`. Log error `src/server/auth.js` juga menampilkan pesan detail dari Google Sheets API agar diagnosa tidak hanya berupa kode angka `400`.
- **Pengaturan lain tetap dipertahankan**: masa berlaku sesi 8 jam, batas idle 10 menit dengan heartbeat `lastSeenAt` maksimal sekali per 2 menit, logout mencabut sesi sebelum cookie dihapus, isolasi `sessionScope` dari `NEXTAUTH_URL`, dan opt-in `SINGLE_SESSION_ENFORCEMENT=on` untuk Vercel produksi.

## Perlu keputusan

| Topik | Default dan alasan | Pemutus |
| --- | --- | --- |
| F-01, syarat sebelum produksi atau sebelum menerima data siswa nyata | URL global dibatasi untuk demo. Sebelum go-live atau penggunaan data nyata, konfigurasi formulir dan akses keluhan harus dipisahkan per sekolah agar keluhan sensitif mengikuti penugasan layanan. | Sekolah, produk, penasihat hukum |
| F-03, akses individual | Guru BK sekolah penugasan dan Admin melihat identitas serta angka progres untuk pendampingan individual berdasarkan butir akses wajib. Evaluasi gabungan memerlukan izin terpisah. | Sekolah, penasihat hukum |
| F-04, retensi bukti persetujuan | Hapus catatan belajar sesuai pilihan Admin. Simpan bukti persetujuan dengan HMAC berahasia server saat penghapusan permanen. Tetapkan jadwal retensi dan tata kelola rahasia sebelum memakai data nyata. | Penasihat hukum, sekolah |
| B7, batas idle | 10 menit sejak aktivitas terakhir tercatat. Interval penulisan dua menit membatasi penggunaan kuota Sheets. Tinjau nilai ini jika perangkat sekolah dipakai bergantian atau jaringan sekolah sering putus. | Sekolah, produk |
| B7, deployment | Satu instance tetap menjadi pilihan untuk penegakan atomik. Pengelola Vercel perlu menentukan apakah pembatasan *best-effort* diaktifkan secara eksplisit. | Pengelola deployment, sekolah |
| F-10, batas pencatatan fokus | Maksimal 15 menit setelah tenggat. Sesi yang lebih terlambat tercatat sebagai `focusDiscarded` dan memberi pesan singkat kepada siswa. | Produk, Guru BK |
| F-10, indikator “0/4 Aktivitas” | Tugas belum selesai dan sesi satu menit sama-sama memenuhi indikator masing-masing. Progres bersifat kumulatif. Pilihan untuk ditinjau mencakup minimal satu tugas selesai, durasi fokus minimum, dan periode evaluasi per semester. | Produk, Guru BK |
| F-12, promosi Admin | Email harus tercatat di tab `Email` sebelum akun menjadi Admin. Pemilik spreadsheet menyetujui perubahan akses di sumber izin. | Pengelola Admin, sekolah |

## Tindakan operasional

- Gunakan `npm start` untuk menjalankan **satu instance** Node. `TRUSTED_PROXY_COUNT=0` memakai IP koneksi. Pada deployment dengan proxy, masukkan jumlah proxy tepercaya sesuai topologi, batasi akses langsung ke server, dan atur tiap proxy untuk menambahkan alamat koneksi ke `X-Forwarded-For`. Tetapkan `NEXTAUTH_URL` yang tepat untuk masing-masing lingkungan.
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
| Perbaikan regresi login B7 (`confirmedAt`, `deviceId`, read-your-writes, fail-open, auto-create tab `Consents`) | 71/71 tes permanen lulus |

`npm run build` juga lulus di salinan proyek tanpa konfigurasi Google.

#### Hasil uji end-to-end perbaikan login B7 (server produksi Next.js lokal + adaptor Sheets sintetis)

| Skenario | Hasil |
| --- | --- |
| Login normal langsung masuk Beranda | Lulus. `POST /api/auth/callback/password` mengembalikan 200 dengan cookie JWT, `GET /api/auth/session` pertama langsung terautentikasi dan mengisi `confirmedAt`, onboarding selesai lalu `GET /` mengembalikan 200 Beranda tanpa kembali ke form login. |
| Tutup tab tanpa logout lalu login lagi di browser yang sama | Lulus. Cookie sesi dikosongkan sementara `deviceId` tetap sama; login ulang mengembalikan 200, sesi lama langsung dicabut (`revokedAt` terisi), dan sesi baru terkonfirmasi. |
| Login dari browser lain saat sesi pertama aktif | Lulus. Browser kedua dengan `deviceId` berbeda ditolak 409 `SessionActive` beserta `retryAfterMinutes`, sementara sesi browser pertama tetap valid. |
| Logout lalu login ulang | Lulus. `POST /api/auth/signout` mencabut sesi di Sheets; percobaan login ulang berikutnya (termasuk dari browser lain) langsung berhasil 200 dan terautentikasi. |
| Login saat Sheets lambat | Lulus. Dengan simulasi latensi Sheets 350 ms per permintaan (total 1818 ms) dan instance pembaca kedua yang memegang cache `Sesi` basi, login tetap berhasil 200 dan `context()` pertama membaca ulang tanpa cache sehingga sesi langsung terautentikasi dan terkonfirmasi. |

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
- Ketika respons login terputus setelah Sheets menerima penulisan, browser mungkin belum menyimpan cookie yang disiapkan. Sesi tersebut mengikuti batas idle baru. Pada beberapa instance, pembacaan dan penulisan Sheets masih dapat saling mendahului.
