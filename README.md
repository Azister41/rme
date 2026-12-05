# RME Klinik — CarePlus Medical

Aplikasi Rekam Medis Elektronik (RME) Klinik terintegrasi BPJS.
1 file HTML, tanpa build, tanpa install. Data demo tersimpan di `localStorage` browser.

## Demo
Buka: https://azister41.github.io/rme-klinik-careplus/

Login demo:
- Admin: `admin` / `admin123`
- Dokter: `dokter` / `dokter123`
- Kasir: `kasir` / `kasir123`

> Jangan pakai data pasien asli di mode demo. Pindahkan ke server sebelum dipakai produksi.

## Fitur
- Beranda + 5 tahap kunjungan: Terdaftar → SEP terbit → Diperiksa → Klaim diajukan → Dibayar
- Daftar pasien + cek kepesertaan (simulasi)
- Terbitkan SEP (BPJS Kesehatan / JKK / Umum)
- Pemeriksaan SOAP + diagnosis ICD-10 (wajib) + ICD-9 + resep
- Klaim + tandai dibayar + tarif klaim
- Pasien + koreksi data (wajib alasan, tercatat di Log)
- Laporan bulanan + unduh CSV
- Log aktivitas + manajemen akun (admin)
- Master ICD (mode server/API)

## Peran
| Peran | Bisa |
|---|---|
| Admin | Semua: Daftar, Periksa, Klaim, Pasien, Laporan, Log, Akun |
| Dokter | Beranda, Periksa, Pasien (cetak resume/SEP) |
| Kasir | Beranda, Daftar, Klaim, Pasien, Laporan |

## Cara jalanin lokal
Buka `index.html` di browser. Selesai.

## Struktur repo
```
rme-klinik-careplus/
├── index.html      # aplikasi utama (dulu: RME-Klinik-CarePlus.html)
├── README.md
└── .gitignore
```

## Nanti kalau nambah backend
```
├── frontend/  # index.html pindah ke sini
└── backend/   # API SEP / database
```
