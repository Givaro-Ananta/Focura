# Focura - Ruang Fokus Siswa

Aplikasi Next.js untuk layanan bimbingan dan konseling SMA. Siswa dapat melatih fokus, mengatur tugas, melihat progres, dan menulis refleksi pribadi. Guru BK dan Admin mengelola layanan sesuai perannya. Aplikasi memakai Google Sheets untuk penyimpanan dan NextAuth untuk autentikasi.

## Login demo

Gunakan Node.js 24 dan npm. Jalankan perintah berikut dari folder proyek.

```sh
npm ci
npm run demo
```

1. Buka [http://127.0.0.1:3001](http://127.0.0.1:3001) setelah server siap.
2. Pilih akun demo **Admin**, **Guru BK**, atau **Siswa** di halaman masuk. Ikuti halaman Selamat Datang, persetujuan, dan tutorial sesuai peran.
3. Pilih siswa SMAN 1 untuk menguji tugas, fokus, refleksi, dan materi yang dikelola Guru BK demo. Siswa SMAN 2 dapat dipakai untuk memeriksa pembatasan materi lintas sekolah.

Demo memuat SMA Negeri 1 sampai 5 Bandar Lampung dan dapat dijalankan tanpa konfigurasi Google. Semua perubahan tersimpan di memori dan dihapus saat server dimulai ulang. Gunakan `Ctrl+C` di terminal untuk menghentikan demo.

## Fitur yang tersedia

| Peran | Fitur |
| --- | --- |
| Admin | Masuk melalui Google di `/masuk-admin`. Mengelola sekolah, kelas, akun, dan pendaftaran Guru BK. Melihat status sesi, mengakhiri sesi aktif, serta membuat password sementara. Direktori siswa mendukung filter sekolah dan kelas serta ekspor Excel. Menu Ruang Siswa menyediakan pratinjau dengan data uji terpisah. |
| Guru BK | Masuk dengan NIP dan password. Meninjau pendaftaran, mencari peserta didik, mengelola kelas siswa, mereset password, dan mengakhiri sesi siswa di sekolah penugasan. Guru BK juga dapat mengelola materi, mengimpor angket awal, mengekspor rekap Excel, serta membaca dan mencetak RPL. |
| Siswa | Masuk dengan NIS dan password. Membuka materi sekolah, memetakan hambatan, mengelola tugas, memakai timer fokus, menulis refleksi pribadi, melihat progres, mengimpor tugas, mengekspor Excel, dan membaca atau mencetak RPL. |

Daftar siswa, akun, dan tugas menampilkan maksimal 50 baris per halaman. Pencarian dan filter mencakup seluruh daftar.

### Selamat Datang, tutorial, dan Profil

1. Halaman **Selamat Datang** (`/selamat-datang`) tampil pada setiap sesi masuk baru. Pengguna yang masuk dengan password sementara membuat password baru terlebih dahulu.
2. Pengguna meninjau **Persetujuan Pengguna** (`/persetujuan`) sebelum membuka ruangnya jika belum menyetujui versi yang berlaku. Versi saat ini adalah `2.0.6`. Pengguna dengan versi lama diminta menyetujui ulang.
3. Siswa dan Guru BK dapat mengikuti atau melewati tutorial interaktif. Tur dapat dibuka kembali lewat **Lihat Tutorial** di Profil. Admin langsung menuju **Ringkasan** setelah menyelesaikan tahap yang wajib.

Di Profil (`/profil`), pengguna dapat melihat detail akun dan riwayat persetujuan. Siswa dan Guru BK dapat mengubah password dari halaman itu. Di layar ponsel, seluruh ruang siswa, termasuk Profil, memakai tema biru selama timer menunjukkan **Sedang fokus**. Indikator mini menunjukkan sisa waktu di luar halaman Mulai Fokus.

### Privasi dan data belajar

- Kebijakan Privasi dapat dibuka di `/privasi`. Isi refleksi dan teks tugas hanya dapat dibuka oleh siswa pemilik akun. Untuk pendampingan, Guru BK di sekolah penugasan dan Admin dapat melihat identitas akun, status login, dan ringkasan aktivitas.
- Statistik evaluasi aktivitas belajar hanya mencakup siswa yang memberi izin evaluasi pada persetujuan terakhir. Direktori pendampingan individual mengikuti akses peran di atas.
- Pengguna dapat menghubungi Guru BK atau Admin untuk meminta pembaruan profil, penonaktifan akses, atau penghapusan akun dan catatan belajar. Admin dapat memilih untuk menghapus akun saja atau menghapus akun beserta seluruh catatan belajar. Pada penghapusan lengkap, bukti persetujuan disimpan dengan pengenal pengganti.
- Tautan **Konsultasi Guru BK** membuka satu Google Forms bersama untuk demo. Gunakan data uji pada formulir tersebut. Pemisahan formulir dan akses per sekolah adalah syarat sebelum menerima data siswa nyata.

## Menjalankan dengan Google OAuth dan Google Sheets

Pasang dependensi dengan `npm ci`. Salin `.env.example` ke `.env.local`, lalu isi konfigurasi berikut.

| Konfigurasi | Nilai |
| --- | --- |
| `NEXTAUTH_URL` | URL aplikasi, misalnya `http://localhost:3000` untuk pengembangan. |
| `NEXTAUTH_SECRET` | Rahasia acak yang hanya tersedia di server. Buat dengan `openssl rand -base64 32`. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Kredensial OAuth Web Client. Daftarkan `http://localhost:3000/api/auth/callback/google` sebagai redirect URI untuk pengembangan, dan callback HTTPS yang setara untuk host produksi. |
| `GOOGLE_SERVICE_ACCOUNT_EMAIL`, `GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY` | Email dan private key service account dari proyek dengan Google Sheets API aktif. Simpan private key dalam nilai yang dikutip. Tanda baris baru yang ditulis sebagai `\n` juga didukung. |
| `GOOGLE_ALLOWLIST_SPREADSHEET_ID` | ID Google Sheets privat untuk daftar izin. Buat tab `Email` dengan header `email` di sel A1. Berikan akses Editor kepada service account agar Focura dapat mencabut izin masuk dari menu Akun. |
| `GOOGLE_DATA_SPREADSHEET_ID` | ID spreadsheet operasional yang berbeda. Bagikan dengan akses Editor ke service account. |
| `FOCURA_MASTER_EMAIL` | Email Google Master Admin pertama. Masukkan juga email ini ke tab `Email`. |
| `FOCURA_OAUTH_TESTING` | Opsional. Dalam pengembangan, nilai bawaan `1` menampilkan pengingat Google OAuth Testing di halaman masuk Admin. Setel `0` untuk menyembunyikan pengingat. |
| `TRUSTED_PROXY_COUNT` | Jumlah proxy tepercaya di depan Focura. Bawaan `0` memakai IP koneksi TCP. Jika diisi, Focura memilih entri dari kanan `X-Forwarded-For` sesuai jumlah proxy. Pastikan setiap proxy menambahkan IP koneksi yang benar dan server Focura hanya dapat dijangkau dari proxy terakhir. |
| `SINGLE_SESSION_ENFORCEMENT` | Bawaan aktif pada server lokal atau single-instance. Setel `on` secara eksplisit untuk mengaktifkannya pada build produksi Vercel. Nilai `off` mengizinkan sesi serentak dari browser berbeda. |
| `FOCURA_CONSENT_PSEUDONYM_SALT` | Rahasia opsional untuk mengganti pengenal akun pada bukti persetujuan saat catatan belajar dihapus. Bawaan `NEXTAUTH_SECRET`. |

Siapkan tab operasional, lalu jalankan server pengembangan.

```sh
npm run setup:sheets
npm run dev
```

Siswa dan Guru BK masuk melalui [halaman masuk publik](http://localhost:3000). Master Admin memakai **Masuk dengan Google** di [halaman masuk Admin](http://localhost:3000/masuk-admin), lalu menyiapkan sekolah dan kelas dari menu **Sekolah & Kelas**. Jika Google OAuth masih dalam status **Testing**, daftarkan akun yang dipakai sebagai penguji. Halaman `/privasi` menyediakan tautan Kebijakan Privasi untuk konfigurasi aplikasi OAuth.

### Pendaftaran dan pengelolaan akun

- **Siswa** mendaftar dengan NIS, sekolah, kelas opsional, dan password. Guru BK sekolahnya meninjau pengajuan di **Data Peserta Didik**.
- **Guru BK** mendaftar dengan NIP, sekolah, dan password. Admin meninjau pengajuan di menu **Guru BK**.
- Admin dapat memilih **Tambah akun** di menu **Akun** untuk membuat profil Guru BK atau siswa tanpa email. Admin dapat membiarkan kolom NIS/NIP kosong agar pendaftar mengisinya saat mendaftar.
- Permintaan **Lupa Password** siswa muncul untuk Guru BK di sekolahnya. Permintaan Guru BK muncul untuk Admin. Setelah petugas mereset password, petugas memberikan password sementara yang ditampilkan sekali. Pengguna diminta menggantinya saat masuk.
- Sesi berakhir setelah 8 jam atau setelah 10 menit tanpa aktivitas tercatat. Halaman yang terlihat memeriksa sesi tiap dua menit. Tab dalam browser yang sama berbagi sesi, dan login ulang di browser dengan cookie perangkat yang sama mengganti sesi sebelumnya.
- Jika pembatasan satu sesi aktif, perangkat lain menerima `409 SessionActive` selama sesi sebelumnya masih aktif. Pesan login menampilkan perkiraan sisa waktu idle. Catatan sesi lama tanpa pengenal perangkat diganti saat pengguna berhasil masuk.
- Keluar dan reset password oleh petugas mencabut sesi. Mengganti password dari Profil mempertahankan sesi yang sedang dipakai dan mencabut sesi lain. Admin dan Guru BK dapat menggunakan **Akhiri sesi aktif** sesuai cakupan aksesnya.
- Batas login berlaku per alamat IP dan penguncian sementara berlaku per kombinasi NIS/NIP dan IP. Pendaftaran serta permintaan lupa password juga dibatasi per IP. Gunakan `npm run dev` atau `npm start` agar handler menerima alamat koneksi Node.js.
- Untuk akun Admin, tambahkan email ke tab `Email` terlebih dahulu. Setelah itu buat profil atau ubah peran akun yang sudah ada dari menu **Akun**.

### Memulihkan sesi

Admin atau Guru BK dapat memakai **Akhiri sesi aktif** pada daftar akun atau siswa sesuai kewenangannya. Pengelola server juga dapat menjalankan salah satu perintah berikut secara manual.

```sh
node --env-file-if-exists=.env.local scripts/revoke-sessions.js --all-stale
node --env-file-if-exists=.env.local scripts/revoke-sessions.js --account NIS_ATAU_NIP
node --env-file-if-exists=.env.local scripts/revoke-sessions.js --account NIS_ATAU_NIP --include-active
```

Dua perintah pertama mencabut sesi yang sudah tidak aktif. Perintah ketiga juga mencabut sesi yang masih aktif untuk akun yang disebutkan. Periksa spreadsheet tujuan sebelum menjalankan perintah.

### Batasan Google Sheets

- Gunakan satu instance Next.js untuk menjamin pengecekan sesi dan keunikan NIS/NIP/email serta nama kelas secara berurutan. Pada Vercel, pembatasan sesi bersifat *best-effort* saat `SINGLE_SESSION_ENFORCEMENT=on`. Antrean dalam memori dan Google Sheets tidak menjamin penguncian atomik lintas instance. [Variabel lingkungan Vercel](https://vercel.com/docs/environment-variables/system-environment-variables)
- Tetapkan `NEXTAUTH_URL` untuk tiap lingkungan. Aplikasi memakai origin URL ini untuk membedakan sesi, misalnya localhost dan host deployment yang memakai spreadsheet sama.
- Perkirakan skala puluhan hingga beberapa ratus siswa, bergantung pada seberapa sering mereka mengakses aplikasi secara bersamaan. Sheets mengizinkan 60 operasi baca dan 60 operasi tulis per menit per pengguna per proyek, serta 300 masing-masing per menit per proyek. Focura memakai cache baca 3 detik, mengirim perubahan beberapa tab dalam satu batch, dan mencoba ulang kegagalan sementara. [Kuota Google Sheets API](https://developers.google.com/workspace/sheets/api/limits)
- Batasi akses kedua spreadsheet ke pemilik yang ditunjuk dan service account. Setel akses umum ke **Dibatasi** dan hindari membagikan tautan ke publik.
- Buat salinan privat kedua spreadsheet sesuai jadwal sekolah dan sebelum perubahan operasional. Catat tanggal serta akses salinan, lalu periksa berkala bahwa tab dan data dapat dipulihkan dari backup.
- Sesi yang sudah kedaluwarsa atau dicabut lebih dari tujuh hari dibersihkan saat login atau saat sesi valid diperiksa. Focura menggunakan kembali baris sesi yang dikosongkan.

### Struktur spreadsheet operasional

Skrip `npm run setup:sheets` menambahkan tab operasional yang belum ada dan membuat header `id` serta `data`. Setiap baris menyimpan ID di kolom A dan JSON di kolom B. Daftar izin Google berada di tab `Email` pada spreadsheet terpisah.

| Tab | Data |
| --- | --- |
| `Modul` | Metadata dengan `schoolId` dan `moduleId`. Tiga modul dari konfigurasi langsung tersedia. Perubahan atau penghapusan berlaku pada sekolah Guru BK yang membuatnya. Penghapusan disimpan sebagai penanda agar modul bawaan yang disembunyikan tetap tersembunyi setelah muat ulang. |
| `Angket` | Respons anonim berisi `schoolId`, kode unik per sekolah, dan skor per pernyataan. Rekap menampilkan distribusi skor serta jumlah respons. |
| `Akun`, `Sekolah`, `Kelas` | Profil, peran, sekolah penugasan, dan keanggotaan kelas. |
| `Sesi`, `Consents` | Status sesi masuk dan riwayat persetujuan pengguna. |
| `Belajar` | Tugas, refleksi, pemetaan hambatan, dan fokus berdasarkan ID akun. Timer berubah dari `focusTimer` ke `focus` jika tercatat tepat waktu atau ke `focusDiscarded` saat direset atau pencatatannya terlambat. |

Berikan izin Google Drive langsung ke siswa atau kelompok yang dituju. Focura membatasi tautan yang ditampilkan berdasarkan sekolah. Google tetap mengatur akses ke isi berkas dan pratinjau.

### Impor dan ekspor

- **Guru BK** mengunduh template melalui **Database Excel & Form**. Gunakan tab Excel `Angket_Awal` atau CSV dengan kolom `Kode_Respons`, `konsentrasi`, `target`, `strategi`, dan `evaluasi`. Gunakan kode teks unik yang bukan identitas siswa dan skor bilangan bulat 1–5. Kode yang sama di sekolah yang sama dihitung sebagai duplikat.
- **Siswa** mengimpor tugas dari tab Excel `Atur_Tugas` atau CSV. Kolom wajib `Tugas`, `Prioritas` (Tinggi, Sedang, Rendah), dan `Status` (Selesai, Belum Selesai). Kolom `Tanggal` opsional. Duplikat dideteksi per akun berdasarkan judul yang dinormalisasi dan prioritas. Workbook siswa tetap berisi tab `Ringkasan_Siswa`, `Atur_Tugas`, `Sesi_Fokus`, dan `Refleksi_Belajar`.
- Kedua impor menerima XLSX, XLS, atau CSV hingga 5 MB dan 500 baris data. Pratinjau server melaporkan baris valid, duplikat, dan tidak valid. Setelah pengguna mengonfirmasi, server memeriksa ulang dan menyimpan baris yang valid. File asli diproses di browser. Operasi impor terbatas pada data angket Guru BK atau tugas pemilik akun.
- Ekspor Guru BK memuat tab `Rekap_Layanan_BK`, `Rekap_Angket_Awal`, dan `Rekap_Hambatan` dari **Database Excel & Form**. SheetJS `0.20.2` dilayani dari aplikasi.

### Aturan aktivitas dan API

- Ketercapaian RPL memakai empat indikator yang sama pada ruang siswa dan rekap Guru BK. Indikatornya adalah pemilihan hambatan, penyusunan tugas, sesi fokus selesai, dan pencatatan refleksi. Target RPL tercapai pada minimal tiga indikator.
- Timer mendukung 10, 25, 50, dan 1–180 menit untuk durasi kustom. Server menyimpan tenggat serta waktu sisa saat dijeda. Timer dapat dilanjutkan setelah muat ulang. Focura mencatat sesi hingga 15 menit setelah tenggat, termasuk saat koneksi kembali tersedia dalam jangka tersebut. Riwayat tanggal memakai WIB (`Asia/Jakarta`).
- `GET /api/bk/summary` menyediakan rekap agregat sekolah. `POST /api/bk/survey` menerima `rows` dan opsi `preview: true`.
- `GET/POST /api/bk/modules` menampilkan atau menambah modul. `PATCH/DELETE /api/bk/modules/:id` mengubah atau menyembunyikannya di sekolah penugasan. `GET /api/me/modules` menyediakan daftar untuk sekolah siswa.
- `GET /api/me/learning` tetap menyediakan catatan pemilik akun. `POST /api/me/learning` menangani perubahan tugas, refleksi, dan hambatan, serta aksi timer `startFocus`, `pauseFocus`, `resumeFocus`, `resetFocus`, dan `recordFocus`. Penulisan tetap memerlukan sesi berperan sesuai dan origin aplikasi.
- `POST /api/public/register` menerima `role`, `identifier`, `fullName`, `schoolId`, `classId` opsional, dan `password`. `POST /api/public/forgot` mencatat permintaan reset tanpa mengungkap apakah NIS/NIP terdaftar.
- `POST /api/staff/registrations/:id/approve` dan `/reject` meninjau pendaftaran sesuai peran. `POST /api/staff/accounts/:id/reset-password` membuat password sementara dan mencabut sesi akun. `POST /api/me/password` mengganti password sendiri dan tetap tersedia saat pengguna wajib mengganti password.
- `POST /api/staff/accounts/:id/revoke-sessions` mengakhiri sesi akun sesuai kewenangan petugas. `GET /api/me/consent` membuka riwayat persetujuan akun, dan `POST /api/me/consent` menyimpan pilihan untuk versi yang berlaku.

## Verifikasi

- `npm test` menjalankan pengujian sesi, peran, isolasi sekolah, persetujuan, timer, impor/ekspor, serta adaptor Sheets dengan data uji.
- `npm run build` membuat build produksi.
- `npm start` menjalankan build produksi secara lokal.

Lihat [catatan perbaikan audit](PERBAIKAN.md) untuk hasil verifikasi dan keputusan yang masih terbuka sebelum memakai data siswa nyata.
