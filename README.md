# Anak Tongkrongan di Warteg

Game web multiplayer asimetris: 1 Penjual (host) lawan 1-5 Pembeli. 100% statis (HTML, CSS, ES Modules, PeerJS), tanpa backend dan tanpa build.

## Jalankan di komputer

ES Modules tidak jalan dari `file://`, jadi butuh server lokal:

```powershell
python -m http.server 8000
```

Buka <http://localhost:8000>. Untuk coba sendirian: satu tab "Buka Warteg", tab lain "Jadi Anak Tongkrongan".

## Deploy ke GitHub Pages

1. Buat repository baru di GitHub (misal `warteg-tongkrongan`, Public).
2. Unggah **isi** folder ini sehingga `index.html` ada di root repo:

```powershell
git init -b main
git add .
git commit -m "Game Anak Tongkrongan di Warteg"
git remote add origin https://github.com/NAMA_KAMU/warteg-tongkrongan.git
git push -u origin main
```

3. Di repo: **Settings → Pages → Deploy from a branch → `main` / `(root)` → Save**.
4. Tunggu 1-2 menit, buka `https://NAMA_KAMU.github.io/warteg-tongkrongan/`.

## Cara main

- Penjual tekan **Buka Warteg**, bagikan kode 4 karakter atau **Salin link**.
- 3 ronde: 10 dtk persiapan, 45 dtk transaksi, 5 dtk rekap.
- Penjual: atur harga ±Rp1.000 (Rp1.000-Rp25.000), satu skill per ronde (Flash Sale **atau** Kuah Habis).
- Pembeli: isi Piring Seng, bayar sebelum waktu habis.

## Aturan yang perlu diketahui

- Pembeli hanya bisa bayar **sekali per ronde**. Kalau belum kenyang, tombol bayar harus diketuk dua kali.
- Target gagal = 0 poin, tanpa bonus. Sisa Rp0 = +150 (tidak ditumpuk dengan bonus sisa ≤ Rp2.000).
- Target kenyang tiap pembeli acak sekitar 50-70%, diturunkan kalau uangnya tidak cukup untuk mencapainya.
- Stok dan harga kembali ke awal tiap ronde.
- Penjual menang jika total profit mencapai target (per pembeli per ronde: Tanggal Tua Rp3.000, Hujan Deras Rp5.000, Gajian Rp9.000).
- Semua angka bisa diubah di `js/config.js`.

## Kalau bermasalah

- Butuh internet: PeerJS dipakai dari CDN dan server sinyal publiknya.
- Sebagian jaringan seluler memblokir koneksi P2P. Coba sambungkan semua HP ke WiFi yang sama.
- HP Penjual harus tetap menyala dan halaman game tetap terbuka. Kalau halamannya ditutup atau dimuat ulang, room hilang.
- Pembeli yang terputus bisa tekan **Sambung lagi**; skornya tetap ada.
