# PDF TTD

Aplikasi web open source untuk **mengonversi dokumen ke PDF** dan **membubuhkan tanda tangan**. Semua proses berjalan di browser: tidak ada server, tidak ada unggahan, tidak ada akun.

## Fitur

- **Konversi ke PDF**: DOCX, TXT, MD, HTML, JPG, PNG. File PDF yang sudah ada juga bisa dibuka untuk ditandatangani.
- **Tanda tangan** dengan tiga cara:
  - **Gambar** langsung dengan mouse atau jari
  - **Ketik** nama dengan gaya tulisan tangan
  - **Unggah** foto/scan tanda tangan (latar putih bisa dihapus otomatis)
- Tanda tangan bisa **digeser, diubah ukuran, dihapus**, dan ditempatkan di halaman mana pun, termasuk memakai keyboard (panah, Delete).
- Bisa **menyimpan tanda tangan di browser** (localStorage) untuk dipakai lagi.
- Mendukung tema terang/gelap dan layar sentuh.

## Menjalankan

Tidak ada langkah build. Cukup sajikan folder ini sebagai situs statis:

```bash
python3 -m http.server 8000
# buka http://localhost:8000
```

Membuka `index.html` langsung dari disk juga umumnya bisa. Pustaka dimuat dari CDN (cdnjs), jadi butuh koneksi internet.

## Deploy ke GitHub Pages

1. Buat repositori baru dan unggah semua file ini.
2. Buka **Settings → Pages**, pilih sumber **Deploy from a branch**, branch `main`, folder `/ (root)`.
3. Situs akan tersedia di `https://<username>.github.io/<nama-repo>/`.

## Struktur

```
index.html   Kerangka halaman dan dialog tanda tangan
style.css    Tampilan
app.js       Konversi, penampil PDF, penempatan dan ekspor tanda tangan
LICENSE      MIT
```

## Pustaka yang dipakai

| Pustaka | Fungsi |
| --- | --- |
| [pdf-lib](https://pdf-lib.js.org/) | Membuat PDF (TXT, gambar) dan menempelkan tanda tangan |
| [PDF.js](https://mozilla.github.io/pdf.js/) | Menampilkan halaman PDF |
| [mammoth.js](https://github.com/mwilliamson/mammoth.js) | DOCX → HTML |
| [html2pdf.js](https://github.com/eKoopmans/html2pdf.js) | HTML → PDF |
| [DOMPurify](https://github.com/cure53/DOMPurify) | Membersihkan HTML sebelum dirender |

## Batasan yang perlu diketahui

- **Tanda tangan bersifat visual** (gambar yang ditempel di PDF). Ini bukan tanda tangan digital bersertifikat (PAdES/X.509), jadi tidak ada verifikasi identitas atau deteksi perubahan dokumen. Untuk dokumen yang butuh kekuatan hukum tertentu, gunakan penyedia tanda tangan elektronik tersertifikasi.
- **DOCX, HTML**: hasil PDF berupa gambar per halaman (teks tidak bisa diseleksi) dan tata letak kompleks bisa berbeda dari Word. **TXT dan MD** menghasilkan PDF dengan teks asli, tetapi MD dirender sebagai teks polos dan hanya karakter Latin (WinAnsi) yang didukung; karakter lain diganti `?`.
- Halaman PDF yang **dirotasi** bisa membuat posisi tanda tangan meleset.
- PDF yang **terenkripsi/dilindungi password** tidak bisa ditandatangani.
- Pustaka dimuat dari CDN tanpa SRI. Untuk penggunaan serius, salin pustaka ke repositori (vendoring) atau tambahkan atribut `integrity`.

## Ide pengembangan

- Tanda tangan digital kriptografis (PAdES) dengan sertifikat
- Konversi DOCX dengan teks yang bisa diseleksi
- Teks, tanggal, dan paraf otomatis
- Gabung/pisah PDF, dukungan PPTX dan XLSX
- Mode offline penuh (vendoring pustaka + service worker)

## Berkontribusi

Issue dan pull request sangat diterima. Proyek ini sengaja tanpa build tool agar mudah dibaca dan dimodifikasi.

## Lisensi

[MIT](LICENSE)
