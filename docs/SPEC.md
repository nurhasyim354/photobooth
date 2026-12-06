---
doc: photobooth-product-spec
version: 0.1.0
status: draft
audience: [human, coding-agent]
prose: id
identifiers: en
source_of_truth: this file
---

# Photobooth — Spesifikasi Produk

Dokumen ini adalah sumber kebenaran untuk membangun aplikasi photobooth. Jika kode dan dokumen bentrok, ikuti dokumen ini sampai ada revisi versi.

## 0. Cara memakai dokumen ini

Coding agent wajib:

1. Baca bagian 4 (keputusan terkunci) sebelum memilih library atau pola baru.
2. Jangan menambah fitur di luar fase yang sedang dikerjakan. Fase ada di bagian 3.
3. Pakai nama field, enum, endpoint, dan kode error persis seperti tertulis. Jangan menerjemahkan identifier ke bahasa Indonesia.
4. Setiap fitur dianggap selesai hanya jika kriteria di bagian 10 terpenuhi dan uji di bagian 20 relevan lulus.
5. Jangan mengubah arti peran. Matriks bagian 7 adalah kontrak otorisasi.
6. Simpan snapshot template pada session. Edit template tidak boleh mengubah hasil sesi lama (INV-3, INV-4).
7. Jika ada hal di bagian 21, pilih opsi bertanda `DEFAULT` dan catat di kode. Jangan berhenti untuk bertanya kecuali blokir benar-benar tidak bisa dijalankan.

Invarian:

| ID | Aturan |
| --- | --- |
| INV-1 | `client` dan `guest` hanya melihat project yang punya baris `project_grants` aktif untuk user itu. Mengetahui UUID tidak memberi akses. |
| INV-2 | `owner` dan `project_admin` melihat semua project dalam organisasi tanpa grant. |
| INV-3 | Render adalah fungsi murni dari `template_snapshot` + file capture sesi itu + opsi render yang tersimpan. |
| INV-4 | Mengedit template membuat `template_version` baru. Session menyimpan `template_version_id` dan salinan JSON snapshot. |
| INV-5 | Token unduh publik satu session tidak memberi akses galeri project. |
| INV-6 | Satu `booth_device` memegang paling banyak satu koneksi kamera pada satu waktu. |
| INV-7 | Role global tidak disimpan sebagai grant. Grant hanya untuk peran scoped. |
| INV-8 | Semua query data tenant memfilter `organization_id`. V1 punya tepat satu organisasi. |

## 1. Ringkasan

Photobooth adalah sistem untuk acara. Tamu berfoto di mesin yang menambatkan kamera Canon DSLR lewat USB. Sistem menyusun foto ke dalam satu lembar cetak sesuai template, lalu menampilkan QR agar foto bisa diunduh. Owner dan admin mengelola semua acara. Client dan guest hanya masuk ke acara yang diberikan kepada mereka.

V1 melayani **satu bisnis photobooth** (satu organisasi). Skema tetap membawa `organization_id` supaya nanti bisa menjadi multi-tenant tanpa migrasi yang merusak.

Hasil yang harus ada di akhir V1:

- Login dan peran.
- CRUD project dan grant akses.
- CRUD template: jumlah foto per sesi, posisi slot di satu lembar, unggah overlay, pratinjau hasil.
- Mesin booth menjalankan sesi, memotret lewat DSLR, mengomposit gambar, mengunggah, menampilkan QR.
- Galeri per project untuk peran yang berhak.
- Halaman unduh publik per session lewat kode di QR.

## 2. Glosarium

| Istilah | Arti |
| --- | --- |
| Organization | Bisnis pemilik mesin. V1: satu baris. |
| Project | Satu acara atau pekerjaan untuk seorang client. Punya galeri dan template. |
| Template | Aturan lembar cetak dan aturan sesi foto. Berversi. |
| Template version | Revisi template yang tidak diubah lagi setelah dipakai session. |
| Slot | Persegi tempat satu foto diletakkan di lembar. |
| Shot | Satu kali rana dalam sesi. `shot_index` mulai dari 0. |
| Capture | File JPEG mentah satu shot. |
| Render | Gambar jadi satu lembar setelah foto dipasang ke template. |
| Session | Satu putaran tamu: dari mulai sampai render siap. |
| Grant | Izin satu user scoped ke satu project. |
| Booth device | Komputer mesin photobooth, identitas sendiri, bukan user manusia. |
| Public code | Kode acak untuk URL unduh. Bukan id berurutan. |

## 3. Fase

### V1 — wajib

- Auth email + kata sandi, peran, grant.
- CRUD project, status project, grant client dan guest.
- CRUD template + versi + unggah overlay + pratinjau komposit.
- Session di booth, capture DSLR, render, unggah, QR unduh session.
- Galeri project dan unduh file.
- Sembunyikan session dari galeri (`hidden_at`) oleh owner, project admin, atau client project itu.
- Aplikasi Print Station terpisah di Windows, terhubung ke printer DNP. Booth memilih station di jaringan yang sama. Sesi tetap selesai bila tidak ada station.

### V1.1 — segera setelah alur acara berjalan

- Antrian unggah ulang bila internet acara putus.
- PIN operator di kiosk.
- Peran `designer` bila tim desain terpisah. Jangan dibangun di V1.

### V2 — jangan dikerjakan dalam V1

- Hotspot lokal supaya ponsel mengunduh dari mesin tanpa internet.
- Multi-organisasi / SaaS berbayar.
- GIF, boomerang, filter AI, bayar di tempat.
- WhatsApp Business API. Berbagi tautan biasa boleh di V1 (tombol salin tautan).
- Pilih N foto terbaik dari M shot (`guest_picks`).
- Beberapa template aktif per project.
- CCAPI (Wi-Fi). Mesin V1 hanya USB.

## 4. Keputusan terkunci

| ID | Keputusan |
| --- | --- |
| D-1 | Monorepo TypeScript (pnpm workspace). Adapter kamera adalah proses .NET terpisah. V1 tidak memakai Python. |
| D-2 | Frontend semua permukaan manusia: Next.js App Router + React + TypeScript + Tailwind CSS + shadcn/ui. |
| D-3 | API produk: NestJS + Prisma + PostgreSQL. Bukan Route Handler Next.js sebagai API utama. |
| D-4 | Antrian render dan unggah: BullMQ + Redis. |
| D-5 | File gambar disimpan di disk VM yang menjalankan API, root `MEDIA_ROOT`. Bukan S3, MinIO, R2, atau bucket lain. |
| D-6 | Kompositor satu-satunya: paket `packages/renderer` memakai Sharp. Booth dan API memakai paket yang sama. |
| D-7 | Skema template divalidasi Zod di `packages/template-schema`, dipakai bersama web, API, dan booth. |
| D-8 | Mesin booth: Windows 11 64-bit. Kamera V1: Canon DSLR lewat USB dan EDSDK, di proses `camera-agent` terpisah. Bukan `gphoto2`, bukan CCAPI, bukan webcam sebagai kamera utama. |
| D-9 | UI kiosk: Electron `kiosk: true` yang memuat rute `/booth`. EDSDK tidak dimuat di proses Electron. |
| D-10 | Auth manusia: email + password, sandi `argon2id`, JWT HS256. Access token di header `Authorization: Bearer`. Refresh token adalah JWT terpisah. Bukan sesi cookie dan bukan `localStorage`. |
| D-11 | Booth memakai kredensial device (API key acak, di-hash di server), terpisah dari user owner. |
| D-12 | Satu sesi memotret 1 sampai 4 foto (`shotCount`). Di luar rentang itu ditolak. |
| D-13 | Overlay PNG wajib berukuran persis `canvas.width` × `canvas.height`. |
| D-14 | Koordinat slot dalam pixel kanvas, origin kiri-atas, sumbu Y ke bawah. Shot dipetakan ke slot lewat `shot_index`. Satu shot boleh mengisi beberapa slot. |
| D-15 | Bahasa UI default: Indonesia. Identifier kode: Inggris. |
| D-16 | Cetak fisik hanya dilakukan aplikasi Print Station. Proses Electron booth tidak memanggil spooler Windows. |
| D-17 | Print Station adalah aplikasi web lokal di Windows yang mencetak ke antrian driver DNP. Booth memilih station di LAN yang sama. Station boleh berjalan di PC booth (`127.0.0.1`) atau di laptop Windows lain. |

Alasan stack (jangan diganti tanpa revisi dokumen):

- Next.js + shadcn mempercepat admin, galeri, dan halaman QR dengan satu desain.
- NestJS memisahkan API dari UI karena booth, worker, dan web adalah proses berbeda.
- Sharp cukup cepat untuk menyusun lembar JPEG dan punya satu implementasi, sehingga hasil booth dan hasil regenerasi cloud sama.
- Mesin acara memakai Windows dan kabel USB. EDSDK adalah SDK tether USB resmi Canon di Windows. `gphoto2` di Windows kalah oleh driver MTP bawaan Windows, jadi tidak dipakai.
- EDSDK adalah library C tertutup. Proses Electron yang memuatnya akan ikut mati bila SDK atau USB macet. Karena itu SDK hidup di `camera-agent`, dan Electron hanya mengurus layar plus runtime sesi.
- CCAPI tidak dipakai: nirkabel, tidak untuk tether USB, dan tidak tersedia di banyak DSLR.
- Berkas EDSDK tidak di-commit. Unduh dari program pengembang Canon, simpan di luar repo, arahkan lewat `EDSDK_DIR`.
- Foto tinggal di disk VM API supaya unduh tidak bergantung pada layanan objek pihak ketiga. `MEDIA_ROOT` tidak boleh menjadi folder publik web server.
- JWT access berumur pendek. Pencabutan dan user yang dinonaktifkan diperiksa lewat refresh token di database plus muat ulang user pada tiap request.
- QR unduh digambar ke dalam JPEG lembar, jadi hasil cetak dan berkas unduhan memuat kode yang sama.
- Cetak dipisah dari mesin foto supaya meja printer bisa berupa laptop lain. Booth hanya mengirim JPEG jadi ke station yang dipilih di LAN. Internet cloud tidak ikut jalur cetak.

## 5. Aktor

### 5.1 Peran manusia

| Role | Cakupan | V1 | Fungsi |
| --- | --- | --- | --- |
| `owner` | Semua project | Ya | Pemilik bisnis. Satu-satunya yang boleh mengelola owner lain, menghapus organisasi secara logis, dan mencabut `project_admin`. |
| `project_admin` | Semua project | Ya | Operasional harian: project, template, grant client/guest/operator, device, galeri. Tidak bisa mengangkat atau menghapus `owner`. |
| `client` | Grant | Ya | Pelanggan acara. Melihat dan mengunduh galeri project yang diberikan. Boleh menyembunyikan foto. Tidak mengubah template, tidak melihat project lain. |
| `guest` | Grant | Ya | Penonton galeri. Melihat dan mengunduh project yang diberikan. Tidak mengelola grant, tidak menyembunyikan foto. |
| `booth_operator` | Grant | Ya | Petugas di lokasi. Menjalankan sesi pada project yang diberikan. Tidak membuka admin template dan tidak melihat daftar user. |
| `designer` | Semua template, tanpa galeri | Tidak di V1 | Hanya bila desain frame dikerjakan orang yang tidak boleh melihat foto tamu. Sampai peran ini ada, `project_admin` mengurus template. |

`booth_operator` wajib ada di V1. Kiosk tidak boleh dijalankan dengan akun `owner`.

Perbedaan `client` dan `guest`: keduanya bisa memegang banyak project, tetapi `client` adalah pihak acara (boleh moderasi), `guest` hanya menonton dan mengunduh. Undangan guest ke sebuah project dibuat oleh `owner`, `project_admin`, atau `client` project itu.

### 5.2 Aktor non-manusia

| Aktor | Fungsi |
| --- | --- |
| `booth_device` | Mini PC di mesin. Memanggil API booth, mengunggah capture dan render, mengirim JPEG jadi ke Print Station di LAN. Tidak punya akses admin. Tidak memegang driver printer. |
| `print_station` | PC Windows di jaringan yang sama (PC booth atau laptop terpisah). Menerima JPEG dari booth dan mengirimnya ke antrian DNP. Tidak memanggil API cloud untuk mencetak. |
| `worker` | Proses BullMQ. Merender ulang dan membuat turunan gambar. Tidak punya akses di luar job. |

### 5.3 Saran yang ditolak untuk V1

- Peran kasir / pembayaran. Belum ada pembayaran.
- Peran teknisi printer. Terlalu sempit. Printer diurus dari UI Print Station, bukan dari peran baru.
- Akun tamu anonim sebagai role. Pengunduh QR session bukan user. Itu token publik (bagian 9.4).

## 6. Matriks izin

Nilai: `all` = semua project, `grant` = hanya project ber-grant, `—` = tidak boleh.

| Aksi | owner | project_admin | booth_operator | client | guest | booth_device |
| --- | --- | --- | --- | --- | --- | --- |
| Kelola user owner | ya | — | — | — | — | — |
| Kelola project_admin | ya | — | — | — | — | — |
| CRUD template | ya | ya | — | — | — | — |
| CRUD project | ya | ya | — | — | — | — |
| Lihat daftar project | all | all | grant | grant | grant | device terikat |
| Grant client, guest, operator | ya | ya | — | guest pada project sendiri | — | — |
| Cabut grant | ya | ya | — | guest yang ia undang | — | — |
| Mulai session | ya | ya | grant | — | — | device + project terikat |
| Lihat galeri | all | all | grant | grant | grant | — |
| Unduh berkas galeri | all | all | grant | grant | grant | — |
| Sembunyikan session | all | all | — | grant | — | — |
| Hapus session permanen | ya | ya | — | — | — | — |
| Kelola booth device | ya | ya | — | — | — | — |
| Pilih print station dan kirim cetak | — | — | ya, di kiosk | — | — | ya, ke station yang sedang dipilih |
| Unduh lewat public code | siapa pun yang memegang tautan | | | | | |

Sembunyikan bukan hapus. Session `hidden_at != null` hilang dari galeri client, guest, dan halaman publik, tetapi tetap ada untuk owner dan project_admin.

## 7. Model data

ID: UUID v7. Waktu: `timestamptz` UTC. Hapus lunak hanya pada entitas yang menyebut `deleted_at`.

### 7.1 organization

V1: seed tepat satu baris.

| Field | Tipe | Catatan |
| --- | --- | --- |
| id | uuid | PK |
| name | text | |
| slug | text | unik |
| created_at | timestamptz | |

### 7.2 user

| Field | Tipe | Catatan |
| --- | --- | --- |
| id | uuid | PK |
| organization_id | uuid | FK |
| email | citext | unik per organisasi |
| name | text | |
| password_hash | text | argon2id |
| role | enum | `owner` \| `project_admin` \| `client` \| `guest` \| `booth_operator` |
| disabled_at | timestamptz \| null | |
| created_at | timestamptz | |
| updated_at | timestamptz | |

Satu user punya satu role. Seseorang yang menjadi client di acara A dan guest di acara B tetap satu role dasar `client` atau `guest` sesuai hubungan utamanya. Akses per project tidak menaikkan role. Jika satu orang harus menjadi client di satu project dan guest di project lain, simpan role `client` dan pakai `project_grants.role` sebagai peran **di project itu**.

Aturan role efektif di satu project:

1. Jika `user.role` adalah `owner` atau `project_admin`, peran efektif = role global itu. Abaikan grant.
2. Jika tidak, peran efektif = `project_grants.role` untuk pasangan user+project. Tanpa grant = tidak ada akses.
3. `project_grants.role` hanya boleh `client`, `guest`, atau `booth_operator`.
4. `user.role` untuk akun scoped harus sama dengan grant yang paling tinggi yang ia miliki, dengan urutan `booth_operator` > `client` > `guest`, hanya untuk tampilan daftar akun. Otorisasi tetap memakai aturan 1–2, bukan `user.role` semata.

### 7.3 refresh_token

| Field | Tipe | Catatan |
| --- | --- | --- |
| id | uuid | PK. Sama dengan claim `jti` pada refresh JWT. |
| user_id | uuid | FK |
| token_hash | text | sha256 dari refresh JWT utuh. Simpan hash saja. |
| expires_at | timestamptz | 30 hari sejak diterbitkan. Tidak digeser. |
| revoked_at | timestamptz \| null | terisi saat logout atau saat diganti |
| created_at | timestamptz | |

Access JWT, HS256, rahasia `JWT_ACCESS_SECRET`, umur 15 menit. Claim wajib: `sub` (user id), `typ` = `access`. Jangan taruh sandi atau API key.

Refresh JWT, HS256, rahasia `JWT_REFRESH_SECRET` (berbeda dari access), umur 30 hari. Claim wajib: `sub`, `jti`, `typ` = `refresh`.

Web menyimpan access token di memori tab dan mengirimnya sebagai `Authorization: Bearer`. Refresh token disimpan di `sessionStorage` pada kunci `pb_refresh`, dikirim hanya ke `POST /v1/auth/refresh` dan `POST /v1/auth/logout`. Jangan simpan kedua token di `localStorage`.

Setiap request user memuat baris user dari database lewat `sub`. Claim tidak dipakai sebagai sumber role. User yang hilang atau `disabled_at` terisi ditolak `UNAUTHENTICATED`.

### 7.4 project

| Field | Tipe | Catatan |
| --- | --- | --- |
| id | uuid | PK |
| organization_id | uuid | FK |
| name | text | |
| slug | text | unik per organisasi |
| venue | text \| null | |
| event_starts_at | timestamptz \| null | |
| event_ends_at | timestamptz \| null | |
| status | enum | `draft` \| `live` \| `closed` \| `archived` |
| template_version_id | uuid \| null | versi yang dipakai sesi baru. Null hanya saat `draft`. |
| countdown_seconds_override | int \| null | menimpa template bila diisi. Rentang 1–10. |
| allow_retake_override | bool \| null | |
| created_by | uuid | FK user |
| created_at | timestamptz | |
| updated_at | timestamptz | |
| deleted_at | timestamptz \| null | |

Transisi status:

- `draft` → `live` hanya jika `template_version_id` terisi.
- `live` → `closed` → `archived`.
- `archived` → `closed` boleh (buka lagi untuk galeri).
- `live` → `draft` tidak boleh.
- Session baru hanya pada status `live`.

Galeri:

- `client` dan `guest` melihat project `live`, `closed`, dan tidak melihat `archived` atau `deleted_at`.
- `owner` dan `project_admin` melihat semua status yang belum terhapus.

### 7.5 project_grants

| Field | Tipe | Catatan |
| --- | --- | --- |
| id | uuid | PK |
| project_id | uuid | FK |
| user_id | uuid | FK |
| role | enum | `client` \| `guest` \| `booth_operator` |
| invited_by | uuid | FK user |
| created_at | timestamptz | |
| revoked_at | timestamptz \| null | |

Unik: (`project_id`, `user_id`) bila `revoked_at` null.

### 7.6 template dan template_version

`template` adalah kepala yang stabil. Isi yang dirender ada di `template_version`.

template:

| Field | Tipe | Catatan |
| --- | --- | --- |
| id | uuid | PK |
| organization_id | uuid | |
| name | text | |
| status | enum | `active` \| `archived` |
| current_version_id | uuid \| null | |
| created_at | timestamptz | |
| updated_at | timestamptz | |
| deleted_at | timestamptz \| null | |

template_version:

| Field | Tipe | Catatan |
| --- | --- | --- |
| id | uuid | PK |
| template_id | uuid | FK |
| version | int | naik 1 per template |
| definition | jsonb | skema bagian 8. Salinan kanonik. |
| overlay_key | text | object key PNG |
| background_key | text \| null | |
| preview_key | text \| null | pratinjau dengan gambar contoh |
| created_by | uuid | |
| created_at | timestamptz | |

Versi tidak di-update. Perbaikan kecil pun membuat versi baru. `current_version_id` pindah ke versi baru. Project yang sudah menunjuk versi lama tetap di versi lama sampai admin menggantinya.

### 7.7 booth_device

| Field | Tipe | Catatan |
| --- | --- | --- |
| id | uuid | PK |
| organization_id | uuid | |
| name | text | contoh: "Mesin A" |
| api_key_hash | text | sha256 |
| status | enum | `active` \| `disabled` |
| last_seen_at | timestamptz \| null | |
| created_at | timestamptz | |

booth_device_projects:

| Field | Tipe |
| --- | --- |
| device_id | uuid |
| project_id | uuid |

Device hanya boleh membuat session untuk project di tabel ini yang statusnya `live`.

API key ditampilkan sekali saat dibuat. Simpan hash saja.

### 7.8 session

| Field | Tipe | Catatan |
| --- | --- | --- |
| id | uuid | PK |
| organization_id | uuid | |
| project_id | uuid | |
| device_id | uuid | |
| operator_user_id | uuid \| null | bila kiosk terbuka dengan user operator |
| template_version_id | uuid | |
| template_snapshot | jsonb | salinan `definition` saat sesi dibuat |
| status | enum | lihat 9.1 |
| shot_count | int | disalin dari snapshot. Wajib 1–4. |
| public_code | text | unik, 21 karakter, alfabet URL-safe |
| hidden_at | timestamptz \| null | |
| failure_code | text \| null | |
| started_at | timestamptz | |
| completed_at | timestamptz \| null | |
| created_at | timestamptz | |

### 7.9 capture

| Field | Tipe | Catatan |
| --- | --- | --- |
| id | uuid | PK |
| session_id | uuid | |
| shot_index | int | 0 .. shot_count-1 |
| attempt | int | mulai 1. Retake menambah attempt. |
| selected | bool | tepat satu `true` per `shot_index` |
| object_key | text | JPEG |
| width | int | |
| height | int | |
| bytes | int | |
| created_at | timestamptz | |

### 7.10 render_output

| Field | Tipe | Catatan |
| --- | --- | --- |
| id | uuid | PK |
| session_id | uuid | unik di V1 (satu lembar) |
| object_key | text | JPEG jadi |
| thumb_key | text | lebar maksimum 800 px |
| width | int | |
| height | int | |
| bytes | int | |
| created_at | timestamptz | |

### 7.11 Path file di disk VM

`object_key` adalah path relatif terhadap `MEDIA_ROOT`. API menolak key yang memuat `..` atau diawali `/`.

```
org/{orgId}/templates/{templateId}/v{version}/overlay.png
org/{orgId}/templates/{templateId}/v{version}/background.jpg
org/{orgId}/templates/{templateId}/v{version}/preview.jpg
org/{orgId}/projects/{projectId}/sessions/{sessionId}/captures/{shotIndex}-a{attempt}.jpg
org/{orgId}/projects/{projectId}/sessions/{sessionId}/render.jpg
org/{orgId}/projects/{projectId}/sessions/{sessionId}/thumb.jpg
```

Berkas ditulis hanya oleh proses API. Web server tidak memetakan `MEDIA_ROOT` sebagai URL statis.

## 8. Skema definition template

JSON ini isi field `definition`. Validasi dengan Zod. Tolak simpan bila gagal.

```json
{
  "schemaVersion": 1,
  "name": "Strip 4 foto",
  "canvas": {
    "width": 1200,
    "height": 1800,
    "dpi": 300,
    "preset": "4x6"
  },
  "session": {
    "shotCount": 4,
    "countdownSeconds": 3,
    "gapSeconds": 1,
    "allowRetake": true,
    "maxRetakesPerShot": 2,
    "mirrorPreview": true
  },
  "slots": [
    { "id": "slot-1", "shotIndex": 0, "x": 60, "y": 40, "width": 1080, "height": 360, "rotationDeg": 0, "fit": "cover", "mirror": false },
    { "id": "slot-2", "shotIndex": 1, "x": 60, "y": 420, "width": 1080, "height": 360, "rotationDeg": 0, "fit": "cover", "mirror": false },
    { "id": "slot-3", "shotIndex": 2, "x": 60, "y": 800, "width": 1080, "height": 360, "rotationDeg": 0, "fit": "cover", "mirror": false },
    { "id": "slot-4", "shotIndex": 3, "x": 60, "y": 1180, "width": 1080, "height": 360, "rotationDeg": 0, "fit": "cover", "mirror": false }
  ],
  "qr": { "x": 980, "y": 1580, "size": 160 },
  "layers": ["background", "photos", "overlay"],
  "output": {
    "format": "jpeg",
    "quality": 90
  }
}
```

Aturan:

| Field | Aturan |
| --- | --- |
| schemaVersion | Wajib `1` di V1. |
| canvas.width / height | Bilangan bulat 400–6000. |
| canvas.dpi | 150, 200, atau 300. Metadata. Renderer memakai pixel, bukan dpi. |
| canvas.preset | `2x6` \| `4x6` \| `6x4` \| `custom`. |
| session.shotCount | Bilangan bulat 1–4. Ini jumlah foto per sesi (D-12). |
| countdownSeconds | 1–10. |
| gapSeconds | 0–5. Jeda setelah satu shot sebelum hitung mundur berikutnya. |
| maxRetakesPerShot | 0–5. Diabaikan bila `allowRetake` false. |
| mirrorPreview | Hanya membalik video tinjauan di kiosk. Tidak membalik file capture. |
| slots | Minimal 1. Maksimal 8. |
| qr | Wajib. Persegi tempat QR unduh digambar di lembar jadi. |
| qr.x / qr.y / qr.size | Bilangan bulat. Persegi harus seluruhnya di dalam kanvas. `size` 96–400. |
| slots[].shotIndex | 0 .. shotCount-1. Setiap shotIndex 0..shotCount-1 wajib dipakai minimal satu slot. |
| slots[].x/y/width/height | Bilangan bulat. Slot harus seluruhnya di dalam kanvas. `width` dan `height` ≥ 50. |
| rotationDeg | -180 sampai 180. |
| fit | `cover` (isi slot, crop tengah) atau `contain` (muat utuh, sisa transparan lalu latar). |
| mirror | true membalik foto itu secara horizontal pada lembar, bukan pada file asli. |
| layers | Urutan gambar dari bawah ke atas. V1 wajib tepat `["background", "photos", "overlay"]`. `background` dilewati bila tidak ada berkas latar. |
| output.format | V1 hanya `jpeg`. |
| output.quality | 70–95. |

Preset pixel pada 300 dpi (admin boleh memakai preset lalu mengubah pixel hanya dengan berpindah ke `custom`):

| Preset | Pixel |
| --- | --- |
| `2x6` | 600 × 1800 |
| `4x6` | 1200 × 1800 |
| `6x4` | 1800 × 1200 |

Berkas:

- Overlay: PNG, boleh berkanal alpha, ukuran persis kanvas, maksimum 15 MB.
- Latar: JPEG atau PNG, ukuran persis kanvas, maksimum 15 MB, opsional.
- Capture kamera: JPEG, sisi panjang maksimum disimpan 3000 px (perkecil di booth sebelum unggah bila lebih besar), maksimum 12 MB per shot.

Pratinjau template memakai 1 gambar contoh per `shotIndex` (unggahan admin, atau pola abu-abu bawaan bila belum ada) plus QR contoh yang tidak menunjuk ke session sungguhan. Pratinjau bukan session dan tidak masuk galeri.

## 9. Mesin state

### 9.1 Session

```
created → countdown → capturing → captured
captured → countdown            (shot berikutnya)
captured → review               (bila masih boleh retake dan operator/tamu meminta)
review → countdown              (retake shot yang sama, attempt + 1)
captured → rendering            (semua shot terpilih lengkap)
rendering → ready
countdown|capturing|rendering → failed
created|countdown|captured|review → cancelled
```

`ready` adalah status selesai V1. Tidak ada status `printed` di V1.

Retake mengganti `selected` pada shot itu. Attempt lama tetap disimpan.

### 9.2 Kegagalan kamera

| failure_code | Arti | Tindakan kiosk |
| --- | --- | --- |
| CAMERA_NOT_FOUND | EDSDK tidak melihat tepat satu bodi | Tampilkan periksa USB. Jangan buat file capture. |
| CAMERA_BUSY | PTP sibuk | Satu ulang otomatis setelah 1 detik. Gagal lagi → `failed`. |
| CAPTURE_TIMEOUT | Rana tidak kembali dalam 8 detik | `failed`. |
| FOCUS_FAILED | Lensa tidak dapat fokus | Pesan: pindah ke manual focus. `failed`. |
| RENDER_FAILED | Sharp gagal | Session `failed`. Capture yang sudah ada tetap disimpan. |

## 10. Alur dan kriteria selesai

ID persyaratan memakai bentuk `REQ-*`. Uji terkait ada di bagian 20.

### 10.1 Akun dan masuk

REQ-AUTH-01. Owner pertama dibuat lewat seed, bukan lewat halaman daftar publik. Tidak ada registrasi terbuka.

REQ-AUTH-02. Login benar mengembalikan access JWT dan refresh JWT. Login salah mengembalikan error yang sama untuk email tidak ada maupun sandi salah: `INVALID_CREDENTIALS`.

REQ-AUTH-03. User `disabled_at` tidak bisa masuk dan tidak bisa menukar refresh token.

REQ-AUTH-04. Logout mengisi `revoked_at` pada baris refresh dan menolak JWT refresh itu setelahnya.

REQ-AUTH-05. Access token yang kedaluwarsa atau rusak mengembalikan `UNAUTHENTICATED`. `POST /v1/auth/refresh` dengan refresh JWT yang masih berlaku dan belum dicabut mengembalikan access token baru serta refresh token baru, lalu mencabut `jti` lama.

### 10.2 Project

REQ-PRJ-01. `owner` dan `project_admin` dapat membuat, mengubah, dan menghapus lunak project.

REQ-PRJ-02. Project `live` tanpa template ditolak.

REQ-PRJ-03. Daftar project untuk `client`, `guest`, dan `booth_operator` hanya berisi grant aktif.

REQ-PRJ-04. `GET /projects/:id` untuk user tanpa hak mengembalikan `404`, bukan `403`, supaya keberadaan project tidak bocor.

### 10.3 Grant

REQ-GRT-01. Membuat grant untuk email yang belum punya akun: buat user dengan sandi acak yang tidak dikirim, lalu buat grant. V1 mengembalikan tautan atur-sandi sekali pakai (token 1 jam) yang disalin admin. Jangan mengirim email otomatis di V1.

REQ-GRT-02. `client` pada project P boleh membuat grant `guest` pada P saja.

REQ-GRT-03. Grant ganda aktif untuk user+project yang sama ditolak `GRANT_EXISTS`.

REQ-GRT-04. Mencabut grant mengisi `revoked_at`. Tidak menghapus baris.

### 10.4 Template

REQ-TPL-01. Buat template menyimpan versi 1.

REQ-TPL-02. Ubah definition atau ganti overlay membuat versi baru dan mengarahkan `current_version_id` ke versi itu. Versi lama tetap utuh.

REQ-TPL-03. Unggah overlay yang ukurannya beda dari kanvas ditolak `OVERLAY_DIMENSION_MISMATCH`.

REQ-TPL-04. Definition yang melanggar bagian 8 ditolak `TEMPLATE_INVALID` beserta daftar path field.

REQ-TPL-05. `POST /template-versions/:id/preview` menghasilkan JPEG pratinjau dan mengisi `preview_key`.

REQ-TPL-06. Template `archived` tidak bisa dipilih untuk project, tetapi session lama yang sudah mereferensinya tetap bisa dirender ulang.

### 10.5 Sesi booth

REQ-SES-01. Hanya device `active` yang terikat pada project `live` yang boleh `POST /booth/sessions`.

REQ-SES-02. Session menyalin definition ke `template_snapshot`, menyimpan `shot_count` (1–4), dan membuat `public_code` pada saat sesi dibuat, sebelum foto pertama.

REQ-SES-03. Urutan shot mengikuti `shot_index` naik. Kiosk menampilkan hitung mundur `countdownSeconds` (atau override project), lalu memanggil capture.

REQ-SES-04. Setelah capture, kiosk menampilkan hasil shot itu. Bila retake masih tersedia, ada aksi retake dan aksi lanjut.

REQ-SES-05. Saat semua shot punya tepat satu capture `selected`, booth meminta render. Renderer memasang tiap capture terpilih ke setiap slot dengan `shotIndex` yang sama, lalu menggambar QR di atas overlay.

REQ-SES-06. Setelah `ready`, kiosk menampilkan JPEG lembar yang sama dengan berkas yang dicetak. QR unduh sudah ada di dalam gambar itu dan menunjuk ke `{WEB_ORIGIN}/s/{publicCode}`.

REQ-SES-07. Mengubah template setelah session `ready` tidak mengubah objek render session itu.

REQ-SES-08. `mirrorPreview` tidak menulis ulang byte JPEG dari kamera.

### 10.6 QR dan unduh

REQ-QR-01. `GET /s/{publicCode}` publik, tanpa login, menampilkan render dan tombol unduh JPEG bila session `ready` dan `hidden_at` null.

REQ-QR-02. `publicCode` tidak ada, session belum `ready`, atau session tersembunyi → halaman 404 yang sama.

REQ-QR-03. Unduh memakai `GET /v1/media` dengan query `exp` dan `sig` HMAC, umur maksimum 5 menit. Path file di disk tidak menjadi URL permanen.

REQ-QR-04. Halaman ini tidak menampilkan session lain dan tidak menampilkan nama user.

REQ-QR-05. QR di lembar jadi berisi tepat `{WEB_ORIGIN}/s/{publicCode}` session itu. Memindai hasil cetak membuka halaman unduh yang sama dengan memindai gambar di kiosk.

REQ-QR-06. Render tanpa persegi `qr` yang sah ditolak. Pratinjau template tetap menggambar QR, dengan URL tetap `{WEB_ORIGIN}/s/preview`.

### 10.8 Print Station

REQ-PRT-01. Electron booth tidak mengimpor API spooler dan tidak memilih nama antrian Windows.

REQ-PRT-02. Print Station hanya berjalan di Windows yang sudah memasang driver DNP. UI web-nya memilih satu antrian printer Windows. Cetak memakai antrian itu.

REQ-PRT-03. Booth menemukan station lewat mDNS `_photobooth-print._tcp.local` dan lewat URL yang diketik operator (`http://<ip>:4780`). Daftar station tidak diambil dari API cloud.

REQ-PRT-04. Station yang dipilih disimpan di konfigurasi lokal booth: `baseUrl`, `name`, `stationKey`. Pilihan boleh `http://127.0.0.1:4780` bila Print Station dipasang di PC booth yang sama.

REQ-PRT-05. Setelah lembar `ready` di kiosk, bila ada station terpilih, booth mengirim JPEG lembar yang sama ke station. Kegagalan cetak tidak mengubah status session. Kiosk menampilkan peringatan dan tombol kirim ulang.

REQ-PRT-06. Bila tidak ada station terpilih, booth tidak mengirim apa pun dan sesi tetap `ready`.

REQ-PRT-07. `POST /jobs` tanpa `stationKey` yang benar mengembalikan `401` dan tidak masuk spooler.

REQ-PRT-08. `Idempotency-Key` yang sama, selama job itu masih `queued` atau `printing`, tidak membuat cetakan kedua. Cetak ulang memakai `POST /jobs/:id/reprint`.

### 10.7 Galeri

REQ-GAL-01. Halaman galeri project menampilkan session `ready` yang tidak tersembunyi, urutan `completed_at` terbaru dulu.

REQ-GAL-02. `owner` dan `project_admin` juga melihat session tersembunyi, dengan tanda visual.

REQ-GAL-03. Membuka satu session menampilkan lembar jadi dan tiap capture terpilih.

REQ-GAL-04. User tanpa grant mendapat 404 pada galeri project.

REQ-GAL-05. `client` boleh menyembunyikan dan menampilkan kembali session pada project-nya. `guest` tidak.

## 11. Renderer

Satu fungsi:

```
renderSheet(input) -> jpeg bytes
```

Input:

- `definition`
- byte overlay PNG
- byte background atau null
- daftar `{ shotIndex, jpegBytes }` untuk setiap shot terpilih. Panjang daftar shot terpilih = `shotCount`, dan `shotCount` 1–4
- `qrPng`: byte PNG QR yang sudah jadi, digambar ke persegi `definition.qr`

Langkah, wajib berurutan:

1. Buat kanvas RGBA seukuran `canvas`.
2. Jika ada background dan `layers` memuat `background`, gambar background memenuhi kanvas.
3. Untuk setiap slot sesuai urutan array `slots`: ambil JPEG `shotIndex`, terapkan `mirror` bila true, pasangkan dengan `fit`, lalu rotasi `rotationDeg` di sekitar pusat slot, lalu gambar ke (`x`,`y`,`width`,`height`). Area di luar slot terpotong.
4. Gambar overlay di atas seluruh kanvas bila `layers` memuat `overlay`.
5. Gambar `qrPng` memenuhi persegi `qr`, di atas overlay. QR ini bagian dari berkas JPEG, bukan lapisan yang hanya ada di layar.
6. Ekspor JPEG dengan `output.quality`, tanpa profil warna tambahan.

Pemanggil yang membuat `qrPng` memakai koreksi kesalahan level M. Renderer tidak merakit URL dan tidak membuat QR sendiri.

`fit=cover`: skala seragam sampai slot tertutup, crop sisi yang berlebih, jangkar tengah.
`fit=contain`: skala seragam sampai seluruh foto masuk slot, rata tengah, piksel kosong tetap transparan (latar di bawahnya terlihat).

Fungsi ini tidak membaca jaringan dan tidak membaca basis data.

## 12. API

Basis: `/v1`. JSON. Error:

```json
{ "error": { "code": "TEMPLATE_INVALID", "message": "....", "details": [] } }
```

Kode yang dipakai V1: `INVALID_CREDENTIALS`, `UNAUTHENTICATED`, `TEMPLATE_INVALID`, `OVERLAY_DIMENSION_MISMATCH`, `GRANT_EXISTS`, `PROJECT_NOT_LIVE`, `DEVICE_FORBIDDEN`, `CAMERA_NOT_FOUND`, `SESSION_STATE`, `NOT_FOUND`, `VALIDATION`.

Autentikasi manusia: `Authorization: Bearer <accessJwt>` pada semua rute selain `/v1/booth/*` dan rute publik. Autentikasi device: `Authorization: Bearer <deviceApiKey>` hanya pada `/v1/booth/*`. API tidak menerima access JWT sebagai kunci device, dan tidak menerima kunci device sebagai access JWT.

### 12.1 Auth

| Metode | Path | Auth | Fungsi |
| --- | --- | --- | --- |
| POST | `/v1/auth/login` | — | body `{ email, password }`. Respons `{ accessToken, refreshToken, expiresIn, user }` |
| POST | `/v1/auth/refresh` | — | body `{ refreshToken }`. Menerbitkan pasangan baru dan mencabut `jti` lama |
| POST | `/v1/auth/logout` | user | body `{ refreshToken }`. Mencabut refresh itu |
| GET | `/v1/auth/me` | user | user + role dari database |
| POST | `/v1/auth/password-reset` | token undangan | body `{ token, password }` |

### 12.2 Users dan grant

| Metode | Path | Auth | Fungsi |
| --- | --- | --- | --- |
| GET | `/v1/users` | owner, project_admin | daftar user organisasi |
| POST | `/v1/projects/:projectId/grants` | sesuai matriks | body `{ email, name, role }` |
| POST | `/v1/projects/:projectId/grants/:grantId/revoke` | sesuai matriks | |

### 12.3 Project

| Metode | Path | Fungsi |
| --- | --- | --- |
| GET | `/v1/projects` | daftar sesuai peran |
| POST | `/v1/projects` | body `{ name, slug, venue, eventStartsAt, eventEndsAt }` status awal `draft` |
| GET | `/v1/projects/:id` | |
| PATCH | `/v1/projects/:id` | field yang boleh diubah, termasuk status dan templateVersionId |
| DELETE | `/v1/projects/:id` | isi `deleted_at` |

### 12.4 Template

| Metode | Path | Fungsi |
| --- | --- | --- |
| GET | `/v1/templates` | |
| POST | `/v1/templates` | body `{ name, definition }`. Overlay menyusul. |
| GET | `/v1/templates/:id` | termasuk versi terkini |
| POST | `/v1/templates/:id/versions` | body `{ definition }` membuat versi baru |
| POST | `/v1/template-versions/:id/overlay` | `multipart` field `file` |
| POST | `/v1/template-versions/:id/background` | `multipart` field `file` |
| POST | `/v1/template-versions/:id/preview` | jalankan renderer dengan gambar contoh |
| GET | `/v1/template-versions/:id` | definition + URL media bertanda tangan untuk overlay dan preview |

### 12.5 Booth

| Metode | Path | Auth | Fungsi |
| --- | --- | --- | --- |
| POST | `/v1/booth/sessions` | device | body `{ projectId }`. Respons: session (termasuk `publicCode` dan `shotCount`), snapshot, tujuan unggah |
| POST | `/v1/booth/sessions/:id/captures` | device | multipart: `shotIndex`, `attempt`, file JPEG. Menandai selected. |
| POST | `/v1/booth/sessions/:id/render` | device | menyusun lembar, atau menaruh job bila dipanggil dengan `{ "mode": "queue" }`. V1 kiosk default: booth merender lokal lalu `PUT` hasilnya. |
| PUT | `/v1/booth/sessions/:id/render-file` | device | multipart JPEG jadi. Server membuat thumb, status → `ready`. |
| POST | `/v1/booth/sessions/:id/cancel` | device | |
| POST | `/v1/booth/sessions/:id/fail` | device | body `{ failureCode }` |

Unggah capture V1: request multipart langsung ke API. API menulis berkas di bawah `MEDIA_ROOT`. Jangan membuat URL publik permanen ke berkas itu.

`POST render` dengan mode `queue` adalah jalur regenerasi admin, bukan jalur kiosk. Kiosk selalu merender lokal lalu mengirim file jadi supaya tamu tidak menunggu antrian cloud.

### 12.6 Galeri dan publik

| Metode | Path | Auth | Fungsi |
| --- | --- | --- | --- |
| GET | `/v1/projects/:id/sessions` | user berhak | query `includeHidden=1` hanya owner dan project_admin |
| GET | `/v1/sessions/:id` | user berhak | detail + URL media bertanda tangan |
| POST | `/v1/sessions/:id/hide` | owner, project_admin, client | |
| POST | `/v1/sessions/:id/unhide` | owner, project_admin, client | |
| GET | `/v1/public/sessions/:publicCode` | — | DTO aman: url render, url thumb, `completedAt`. Tanpa email, tanpa project lain. |

Halaman Next.js `/s/[publicCode]` memanggil endpoint publik ini.

## 13. Arsitektur

```
Canon DSLR --USB--> Windows 11 booth PC
                      |-- camera-agent (.NET 8 + EDSDK.dll)
                      |     127.0.0.1:4777, hanya kamera
                      |-- Electron
                      |     proses utama = runtime sesi
                      |       (state, Sharp, unggah)
                      |     jendela kiosk memuat /booth
                      |
                      |  LAN (JPEG lembar, bukan lewat cloud)
                      v
              Print Station (Windows, web)
              di PC booth atau di laptop lain
                      |-- browser ke http://<host>:4780
                      |-- Windows Print Spooler
                      v
                    Printer DNP

              HTTPS (unggah galeri, bukan cetak)
                      v
              apps/api (NestJS) -- PostgreSQL
                    |-- Redis/BullMQ worker (regenerasi, thumb cadangan)
                    |-- disk VM (MEDIA_ROOT)
                      ^
                      |
              apps/web (Next.js): admin, galeri, halaman QR, UI /booth
```

Aliran data sesi:

1. Kiosk (`/booth`) sudah terikat ke satu device lewat konfigurasi lokal.
2. Operator memilih project `live` yang terikat ke device itu.
3. Proses utama Electron membuat session di API.
4. Untuk setiap shot, sampai `shotCount` (paling banyak 4): UI hitung mundur, proses utama meminta `camera-agent` memotret, JPEG kembali ke runtime.
5. Setelah shot lengkap, `packages/renderer` membuat lembar dan menggambar QR `{WEB_ORIGIN}/s/{publicCode}` pada persegi `qr`. `publicCode` sudah ada sejak langkah 3.
6. Runtime mengunggah capture terpilih dan JPEG jadi.
7. Kiosk menampilkan JPEG itu. QR yang terlihat adalah QR di dalam gambar, bukan lapisan terpisah.
8. Bila booth punya Print Station terpilih, runtime mengirim JPEG yang sama ke station itu lewat LAN. Layar tidak menunggu printer selesai.
9. Ponsel memindai QR pada layar atau pada kertas cetak dan membuka `/s/{publicCode}`.

Kontrak lokal kamera, HTTP di `127.0.0.1` saja. Electron dan renderer tidak memuat `EDSDK.dll`.

| Metode | Path | Fungsi |
| --- | --- | --- |
| GET | `/health` | `{ "camera": "ready" \| "missing" \| "busy" }` |
| GET | `/liveview` | stream MJPEG tinjauan |
| POST | `/capture` | respons body JPEG. Timeout 8 detik. |

`camera-agent` tidak mengenal project, user, atau template.

Urutan hidup proses di mesin:

1. User Windows `booth` masuk otomatis.
2. Electron jalan saat logon, `kiosk: true`, tanpa menu dan tanpa DevTools pada build produksi.
3. Proses utama men-spawn `camera-agent` bila port 4777 belum menjawab, dan men-spawn ulang bila proses itu mati.
4. Jendela memuat `WEB_BOOTH_URL`. Default `http://127.0.0.1:3000/booth` supaya layar acara tetap ada saat internet putus. Admin dan galeri tetap di server.

### 13.3 Print Station

Aplikasi terpisah, `apps/print-station`. Satu proses Node di Windows membuka UI web dan API lokal pada port `4780`, bind `0.0.0.0`. Operator membuka `http://127.0.0.1:4780` di browser laptop printer. Booth di mesin lain memakai `http://<ip-laptop>:4780`.

Dua letak yang sah:

| Letak | Alamat yang dipilih booth |
| --- | --- |
| Laptop Windows terpisah di LAN yang sama (letak yang biasa) | `http://<ip-laptop>:4780` |
| Proses yang sama di PC booth | `http://127.0.0.1:4780` |

Station tidak terdaftar di PostgreSQL. Pilihan hidup di konfigurasi booth.

UI web station:

- Nama station.
- Daftar antrian printer Windows. Operator memilih antrian driver DNP.
- Status antrian: `ready`, `missing`, atau `error`.
- Kunci station, untuk ditempel di booth.
- Daftar job lokal dan tombol cetak ulang.

Kontrak LAN:

| Metode | Path | Auth | Fungsi |
| --- | --- | --- | --- |
| GET | `/health` | — | `{ "id", "name", "printer": "ready" \| "missing" \| "error" }` |
| POST | `/jobs` | `Authorization: Bearer <stationKey>` | multipart field `file` (JPEG lembar) dan field `copies`, `preset`, `sessionId`. Header `Idempotency-Key` wajib. Respons `202` `{ "id", "status": "queued" }` |
| GET | `/jobs/:id` | stationKey | `{ "status": "queued" \| "printing" \| "printed" \| "failed", "error": null }` |
| POST | `/jobs/:id/reprint` | stationKey | job baru dari JPEG yang sudah disimpan |
| GET | `/jobs` | stationKey | job terbaru, untuk UI station |

Aturan cetak:

- `copies` bilangan 1–3. Default 1.
- `preset` `2x6`, `4x6`, `6x4`, atau `custom`, disalin dari template. Station mengatur ukuran kertas spooler sesuai preset. `2x6` yang tidak didukung driver itu membuat job `failed` dengan `PAPER_UNSUPPORTED`, tanpa mencetak ukuran lain.
- JPEG disimpan di disk station sampai 24 jam untuk cetak ulang, lalu dihapus.
- Kunci station dibuat pada pertama kali proses jalan bila belum ada. Jangan di-commit dan jangan ditulis ke log.
- mDNS mengumumkan nama dan port. Selain itu operator booth boleh mengetik URL, karena banyak Wi-Fi acara memblokir mDNS.

Kiosk booth punya panel operator: pindai station, tempel kunci, simpan pilihan, kirim ulang lembar sesi terakhir. Tamu tidak melihat panel itu.

### 13.1 Permukaan web

| Rute | Siapa |
| --- | --- |
| `/login` | publik |
| `/reset-password` | pemegang token |
| `/projects` | user |
| `/projects/[id]` | user berhak. Tab detail dan galeri. |
| `/projects/[id]/access` | yang boleh mengundang |
| `/templates` | owner, project_admin |
| `/templates/[id]` | editor slot + unggah overlay + pratinjau |
| `/devices` | owner, project_admin |
| `/booth` | kiosk. Layout tanpa navigasi admin. |
| `/s/[publicCode]` | publik |

Editor template V1: daftar angka (x, y, width, height, shotIndex, fit) plus pratinjau kanvas. Seret-lepas slot boleh bila tidak menunda CRUD. Angka adalah sumber kebenaran, bukan hanya gambar.

### 13.2 Booth runtime lokal

File konfigurasi di mesin, bukan di repo publik:

```
API_BASE_URL=
DEVICE_API_KEY=
WEB_BOOTH_URL=http://127.0.0.1:3000/booth
CAMERA_AGENT_URL=http://127.0.0.1:4777
```

Pilihan Print Station (`baseUrl`, `name`, `stationKey`) ditulis oleh panel operator kiosk ke konfigurasi lokal yang sama. Kosong berarti sesi tidak mencetak.

`camera-agent` membaca `EDSDK_DIR` (folder yang berisi `EDSDK.dll` dan `EdsImage.dll`). Variabel itu tidak masuk repo.

Simpan antrian lokal SQLite bila unggah gagal: capture dan render tetap di disk mesin, status lokal `pending_upload`, ulang dengan backoff. JPEG di kiosk sudah memuat QR. Halaman yang dituju QR menjawab 404 sampai API berstatus `ready`. Bila internet mati, kiosk menampilkan hasil di layar dan kalimat bahwa unduhan belum bisa dibuka, plus tombol coba unggah lagi. Hotspot unduh lokal bukan V1.

## 14. Mesin dan kamera

### 14.1 Komputer mesin

| Komponen | Pilihan V1 |
| --- | --- |
| OS | Windows 11 64-bit, user khusus `booth`, masuk otomatis |
| CPU | Mini PC x86_64, setara Intel NUC, 4 inti atau lebih |
| RAM | 16 GB |
| Disk | SSD 512 GB |
| Layar kiosk | Sentuh, 1920×1080, lanskap atau potret sesuai desain UI `/booth` |
| USB | Port USB langsung ke kamera. Hindari hub tidak berdaya. |
| Jaringan | Ethernet ke router acara. Wi-Fi cadangan. |
| Proses | `camera-agent` (.NET + EDSDK), Electron kiosk |

Mini PC Windows adalah mesin V1. Raspberry Pi dan jalur Linux tidak dipakai.

### 14.2 Kamera

Jalur resmi V1: Canon EOS DSLR lewat USB, dikendalikan EDSDK. Bodi harus ada di daftar remote shooting paket EDSDK yang dipasang di mesin.

Pilihan yang layak untuk mesin, setelah dicocokkan ke daftar EDSDK itu:

| Prioritas | Bodi | Catatan |
| --- | --- | --- |
| Utama | EOS 2000D atau 1500D | Murah, mudah didapat, tether lengkap. |
| Lebih baik di cahaya acara | EOS 250D atau 850D | Masih DSLR, live view lebih baru. |
| Bila anggaran longgar | EOS 6D Mark II atau 5D Mark IV | Full frame. Uji satu unit sebelum membeli banyak. |

Lensa: pada bodi crop, EF-S 24mm f/2.8 STM untuk foto grup. EF 50mm f/1.8 hanya bila jarak dan ruang cukup untuk setengah badan. Kunci lensa ke manual focus saat acara bila autofocus sering gagal di cahaya panggung. Itu selaras dengan kegagalan `FOCUS_FAILED`.

Pengaturan bodi saat dipasang ke mesin:

- Mode manual, JPEG (bukan RAW, bukan RAW+JPEG).
- Wi-Fi kamera mati.
- AutoPlay Windows mati, supaya dialog impor foto tidak muncul.
- EOS Utility, aplikasi Kamera Windows, dan proses lain tidak memegang bodi yang sama.
- Kartu memori boleh terpasang. Arsip produk adalah disk mesin booth lalu disk VM API (`MEDIA_ROOT`), bukan isi kartu.
- Satu proses saja yang membuka kamera: `camera-agent`.

Perilaku `camera-agent` yang wajib:

- `EdsInitializeSDK` sekali per proses. `EdsTerminateSDK` saat proses berhenti.
- `EdsGetCameraList`. Tepat satu kamera. Selain itu `/health` = `missing`.
- Buka sesi, set simpan ke host (`kEdsSaveTo_Host`) plus kapasitas host, supaya bodi tidak menolak rana karena kartu penuh atau tidak ada.
- Kualitas gambar JPEG.
- Live view lewat EVF. Hentikan EVF sebelum still capture, unduh JPEG still, lalu nyalakan EVF lagi.
- Still capture menunggu object event, mengunduh berkas, lalu melepas item.
- Satu perintah kamera pada satu waktu. Permintaan kedua mendapat `409`.
- Rana yang tidak selesai dalam 8 detik menghasilkan `CAPTURE_TIMEOUT`.

Uji perangkat, di mesin Windows dengan USB terpasang:

1. `GET /health` mengembalikan `camera: ready`.
2. Sepuluh `POST /capture` beruntun, tiap body adalah JPEG yang bisa dibuka.
3. `GET /liveview` tampil di kiosk minimal 5 menit, lalu still capture berikutnya tetap berhasil.
4. Cabut dan pasang USB: `/health` kembali `ready` tanpa reboot.

Bodi lulus bila keempat langkah itu berhasil. Catat model, firmware, dan versi EDSDK di README perangkat, bukan dengan mengubah spesifikasi ini.

CCAPI tidak masuk jalur mesin ini.

### 14.3 Cetak fisik

Cetak tidak dijalankan oleh Electron. File lembar tetap dihasilkan booth, sudah memuat QR.

Print Station berjalan di Windows 11 dan memakai driver DNP yang terpasang sebagai antrian Windows. Model yang dituju: DNP DS620 (kertas 4×6 dan potongan 2×6). Antrian DNP lain (misalnya RX1) boleh dipakai bila operator memilih antrian itu dan preset kertasnya didukung driver.

Printer tidak wajib untuk menyelesaikan sesi. Tanpa station, tamu tetap mendapat JPEG di layar dan QR unduh. Dengan station, kertas adalah JPEG yang sama dengan yang tampil di kiosk.

## 15. Keamanan dan privasi

- `MEDIA_ROOT` privat. Akses berkas hanya lewat URL API bertanda tangan.
- `public_code` minimal 128 bit entropy (nanoid 21 sudah cukup).
- API key device dan refresh JWT disimpan sebagai hash. Jangan log access token, refresh token, atau `sig`.
- Batasi login: 10 gagal per email per 15 menit → `429`.
- Batasi `GET` publik session: 60 per menit per IP.
- Halaman publik tidak mengindeks: `noindex`.
- Jangan tulis API key, kunci Print Station, atau URL bertanda tangan ke log.
- Grant dan cabut grant menulis `invited_by` / waktu. Tabel audit terpisah tidak wajib di V1.
- Foto tamu adalah data pribadi. Ekspor massal dan penghapusan akun tidak wajib di V1, tetapi hapus lunak project tidak boleh menghapus berkas di `MEDIA_ROOT` sebelum proses hapus permanen yang hanya dimiliki owner (boleh menyusul V1.1). V1: hapus lunak cukup menyembunyikan dari API.

## 16. NFR

| ID | Target |
| --- | --- |
| NFR-1 | Dari rana selesai sampai JPEG tampil di kiosk (tanpa unggah) < 2 detik pada mini PC bagian 14 untuk JPEG 12 MP ke lembar 1200×1800. |
| NFR-2 | Dari render lokal selesai sampai QR tampil < 5 detik pada unggahan 4 capture + 1 render di jaringan 10 Mbps. |
| NFR-3 | Live view bukan syarat selesai sesi. Bila live view gagal tetapi still capture berhasil, kiosk menampilkan bingkai terakhir dan tetap boleh memotret. |
| NFR-4 | API daftar galeri 100 session pertama < 300 ms di jaringan lokal ke database, tidak termasuk unduh gambar. |
| NFR-5 | Jendela Electron yang macet dimuat ulang ke `/booth` tanpa menutup `camera-agent`. |
| NFR-6 | Kiosk menampilkan lembar tanpa menunggu status `printed` dari DNP. Pengiriman ke station tidak memblokir layar hasil. |

## 17. Struktur repo

```
apps/web                 Next.js. Admin, galeri, QR, UI kiosk.
apps/api                 NestJS. Modul auth, users, projects, grants, templates, sessions, booth, public.
apps/api/prisma          schema.prisma dan seed owner + organisasi.
apps/booth               Electron. Proses utama = runtime sesi (API, camera-agent, packages/renderer). Jendela kiosk memuat /booth. Tidak mencetak.
apps/print-station       Web app + API lokal Windows, port 4780. Hanya spooler DNP.
services/camera-agent    .NET 8. HTTP localhost. Hanya EDSDK.
packages/template-schema Zod schema definition + tipe.
packages/renderer        renderSheet.
packages/config          tsconfig bersama.
docs/SPEC.md             dokumen ini.
```

Versi awal yang harus di-pin pada saat scaffold (naikkan patch bila perlu, jangan ganti generasi tanpa mengubah bagian 4):

- Node.js 22 LTS
- pnpm 9
- TypeScript 5.6+
- Next.js 15
- React 19
- NestJS 11
- Prisma 6
- PostgreSQL 16
- Redis 7
- Sharp 0.33+
- Electron (stabil saat scaffold)
- .NET 8
- EDSDK dari Canon, di luar repo, versi dicatat di README perangkat

UI: Tailwind + shadcn/ui. Formulir: react-hook-form + resolver Zod yang mengimpor `packages/template-schema` untuk definition.

## 18. Urutan implementasi

Kerjakan berurutan. Jangan mulai kamera sebelum 18.4 lulus dengan berkas JPEG contoh.

1. **Scaffold.** Workspace, paket schema, Prisma, seed organisasi + owner, healthcheck API dan web.
2. **Auth dan users.** REQ-AUTH-*.
3. **Project dan grant.** REQ-PRJ-* dan REQ-GRT-*.
4. **Template, unggah, pratinjau.** REQ-TPL-* dan renderer diuji tanpa kamera.
5. **Galeri dan halaman publik** memakai session yang di-seed. REQ-GAL-* dan REQ-QR-*.
6. **Booth API** menerima JPEG contoh dari skrip, bukan dari kamera. REQ-SES-01, 02, 05, 06, 07.
7. **camera-agent** di mesin Windows yang ada DSLR USB-nya. REQ-SES-03, 04, 08, kode kegagalan bagian 9.2, dan uji bagian 14.2.
8. **Electron `/booth`** tersambung ke runtime. EDSDK tidak diimpor dari proses Electron. Spooler tidak dipanggil dari Electron.
9. **Print Station** di Windows dengan antrian DNP. REQ-PRT-*. Uji dua letak: `127.0.0.1` di PC booth, dan laptop lain di LAN yang sama.

## 19. Lingkungan

Variabel API:

```
DATABASE_URL=
REDIS_URL=
MEDIA_ROOT=
WEB_ORIGIN=
JWT_ACCESS_SECRET=
JWT_REFRESH_SECRET=
MEDIA_SIGNING_SECRET=
```

Variabel web:

```
NEXT_PUBLIC_API_BASE_URL=
```

Jangan commit `.env`. Sediakan `.env.example` tanpa rahasia.

## 20. Uji minimum

| ID | Meliputi |
| --- | --- |
| UT-REN-1 | Empat slot `cover` menghasilkan pixel yang berbeda bila foto contoh berbeda, dan ukuran JPEG sama dengan kanvas. |
| UT-REN-2 | Overlay alpha menutup tepi slot. Latar terlihat di luar foto pada `contain`. |
| UT-REN-3 | `mirror: true` membalik slot. Byte capture masukan tidak berubah. |
| UT-REN-4 | Definition dengan slot di luar kanvas, `shotIndex` hilang, `shotCount` 0 atau 5, persegi `qr` di luar kanvas, atau overlay salah ukuran ditolak. |
| UT-REN-5 | JPEG hasil memuat QR yang terbaca sebagai URL yang diberikan ke pemanggil, pada persegi `qr`. |
| UT-AUTH-1 | Dua project. User guest hanya pada project A. `GET` project B mengembalikan 404. |
| UT-AUTH-2 | Owner melihat kedua project tanpa grant. |
| UT-AUTH-3 | Client project A membuat guest pada A, gagal membuat guest pada B. |
| UT-SES-1 | Session menyimpan snapshot. Versi template baru tidak mengubah `template_snapshot` session lama. |
| UT-SES-2 | Sesi `shotCount` 4 menolak render bila capture `selected` kurang dari 4, dan menolak `shotCount` di atas 4. |
| UT-AUTH-4 | Login mengembalikan access JWT. Request tanpa Bearer mendapat `UNAUTHENTICATED`. Refresh yang sudah di-logout ditolak. |
| UT-QR-1 | public code session tersembunyi mengembalikan 404. |
| UT-QR-2 | Halaman publik tidak memuat id session lain. |
| UT-PRT-1 | `POST /jobs` tanpa kunci station mengembalikan 401 dan tidak memanggil spooler. |
| UT-PRT-2 | `Idempotency-Key` yang sama saat job masih `queued` tidak membuat job kedua. `reprint` membuat job baru. |

Uji kamera tidak jalan di CI tanpa perangkat. Tandai sebagai uji manual bagian 14.2.

## 21. Default untuk hal yang belum ditanyakan

| Topik | DEFAULT |
| --- | --- |
| OS mesin booth | Windows 11 64-bit, kamera USB, EDSDK |
| Cetak | Print Station web di Windows, printer DNP. Lokasi biasa: laptop terpisah di LAN yang sama. Boleh juga di PC booth. |
| Bahasa UI | Indonesia |
| Zona waktu tampilan | `Asia/Jakarta` |
| Satu lembar per session | Ya. Lembar itu memuat 1–4 foto plus QR unduh. |
| Template per project | Tepat satu `template_version_id` |
| Retake oleh siapa | Tombol di kiosk, tanpa akun tamu |
| Berbagi | Salin tautan. Tidak ada email/WhatsApp API. |
| Watermark | Tidak ada |
| Pendaftaran publik | Tidak ada |
| Multi organisasi | Skema siap, produk tidak. Jangan buat UI ganti organisasi. |
