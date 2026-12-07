# Photobooth

Aplikasi acara di Windows: admin dan galeri di web, mesin booth (Electron), camera agent untuk Canon DSLR lewat USB, dan Print Station untuk printer DNP.

## Kebutuhan

- Windows 11 64-bit untuk mesin booth, camera agent, dan cetak
- Node.js 22
- pnpm 9.15.9 (lewat Corepack)
- Docker, untuk PostgreSQL 16
- .NET SDK 8 untuk camera agent (SDK 9 juga bisa membangun target `net8.0`)
- EDSDK Canon, di luar repo, hanya bila kamera USB dipakai
- Driver DNP di Windows, hanya bila mencetak

## Pasang

Di akar repo, PowerShell:

```powershell
corepack enable
corepack prepare pnpm@9.15.9 --activate
Copy-Item .env.example .env
Copy-Item .env apps\api\.env
```

Ganti tiga rahasia di `.env` (`JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `MEDIA_SIGNING_SECRET`) dan sandi pemilik bila perlu. Jangan commit `.env`.

API membaca `.env` di akar repo. Prisma membaca `.env` di `apps\api`, jadi kedua salinan harus sama.

```powershell
pnpm install
docker compose up -d
pnpm --filter @photobooth/api exec prisma generate
pnpm --filter @photobooth/api exec prisma db push
pnpm db:seed
```

`pnpm install` membangun `@photobooth/template-schema` dan `@photobooth/renderer`. Bila langkah itu gagal karena `pnpm` belum ada di PATH, jalankan `corepack prepare` di atas lalu:

```powershell
pnpm --filter @photobooth/template-schema build
pnpm --filter @photobooth/renderer build
```

Belum ada berkas migrasi Prisma. `pnpm db:migrate` (`prisma migrate deploy`) baru dipakai setelah migrasi dibuat. Untuk pengembangan, `prisma db push` membuat tabel dari `schema.prisma`.

Akun awal dari `.env`:

| | |
| --- | --- |
| Email | `SEED_OWNER_EMAIL` (bawaan `owner@photobooth.local`) |
| Sandi | `SEED_OWNER_PASSWORD` (bawaan `GantiSandi123`) |

## Menjalankan admin, API, dan Print Station

```powershell
pnpm dev
```

Perintah itu menjalankan tiga proses:

| Proses | Alamat |
| --- | --- |
| Web (Next.js) | http://localhost:3000 |
| API (NestJS, prefiks `/v1`) | http://localhost:4000 |
| Print Station | http://127.0.0.1:4780 |

Masuk lewat http://localhost:3000/login. Web memakai `http://localhost:4000` bila `NEXT_PUBLIC_API_BASE_URL` tidak di-set. Bila API pindah alamat, tulis variabel itu di `apps\web\.env.local`, lalu jalankan ulang web.

Tanpa stasiun cetak, tamu tetap mendapat foto di layar. Print Station hanya mengirim ke spooler Windows. Nama antrian bawaan `DNP`. Ubah lewat lingkungan sebelum `pnpm dev` bila perlu:

```powershell
$env:PRINT_STATION_NAME = "Meja cetak"
$env:PRINT_STATION_KEY = "ganti-kunci-station"
$env:PRINTER_QUEUE_NAME = "DNP"
$env:PRINT_STATION_PORT = "4780"
```

Kunci bawaan proses ini adalah `dev-station-key`. Jangan memakai kunci itu di acara.

## Menjalankan mesin booth

1. Biarkan web dan API tetap jalan.
2. Di web, buka **Perangkat**, buat perangkat, salin kunci API yang ditampilkan sekali, lalu ikat proyek yang akan dipakai tamu.
3. Salin contoh konfigurasi:

```powershell
New-Item -ItemType Directory -Force "$env:APPDATA\photobooth" | Out-Null
Copy-Item apps\booth\booth.config.example.json "$env:APPDATA\photobooth\booth.json"
```

4. Isi `deviceApiKey` di `%APPDATA%\photobooth\booth.json`. Biarkan `printStation` `null` bila belum mencetak. Contoh isian:

```json
{
  "apiBaseUrl": "http://127.0.0.1:4000",
  "deviceApiKey": "kunci-dari-halaman-perangkat",
  "webBoothUrl": "http://127.0.0.1:3000/booth",
  "cameraAgentUrl": "http://127.0.0.1:4777",
  "cameraAgentExe": "",
  "printStation": null
}
```

`webBoothUrl` harus sama dengan asal halaman yang dibuka Electron, termasuk port.

5. Jalankan kiosk:

```powershell
pnpm --filter @photobooth/booth dev
```

Jendela memuat `/booth`. Runtime lokal ada di http://127.0.0.1:4778 dan hanya menjawab halaman booth. Panel operator: tahan pojok kanan bawah layar sekitar satu detik. Dari situ stasiun cetak bisa dipindai, alamat diketik (`http://<ip>:4780`), dan kunci station ditempel.

Antrian unggah dan berkas sesi ada di `%APPDATA%\photobooth\data`.

## Camera agent

Agent hanya mendengar `http://127.0.0.1:4777`. Tanpa SDK, `GET /health` menjawab `{"camera":"missing"}` dan booth tetap bisa dibuka.

Untuk kamera Canon:

1. Unduh EDSDK dari program pengembang Canon. Simpan di luar repo.
2. Arahkan `EDSDK_DIR` ke folder yang berisi `EDSDK.dll` dan `EdsImage.dll`.
3. Jalankan:

```powershell
$env:EDSDK_DIR = "C:\path\ke\folder\EDSDK"
dotnet run --project services\camera-agent\src
```

Agar Electron yang menjalankan agent, bangun dulu lalu isi `cameraAgentExe` dengan path exe, misalnya `services\camera-agent\src\bin\Debug\net8.0\Photobooth.CameraAgent.exe` (path penuh). Proses Electron tidak memuat `EDSDK.dll`.

Di bodi: mode manual, JPEG, Wi-Fi kamera mati, dan tidak ada aplikasi lain (EOS Utility, impor Windows) yang memegang kamera yang sama.

## Uji

```powershell
pnpm test
pnpm test:camera
```

`pnpm test` tidak memanggil kamera. Uji USB (sepuluh foto, live view lima menit, cabut-pasang) dijalankan manual di mesin yang kameranya terpasang.

## Mode produksi

```powershell
pnpm build
pnpm --filter @photobooth/api start
pnpm --filter @photobooth/web start
pnpm --filter @photobooth/print-station start
pnpm --filter @photobooth/booth start
```

API dan web tetap memakai `.env` seperti di atas. Camera agent dan konfigurasi booth tidak berubah.
