# Deploy ERP Forma Elan 4.1 — kandidat staging

Container menjalankan **RAB dan API** pada satu origin, bukan situs pemasaran. GitHub Pages hanya untuk demo statis. Jangan masukkan transaksi riil ke mode demo. Jangan gunakan workflow Neon untuk container ini.

1. Siapkan PostgreSQL Supabase staging terpisah. Cadangkan sebelum migrasi. Cocokkan versi `supabase/migrations` dengan riwayat target; jalankan hanya versi yang belum diterapkan, berurutan. Fitur gudang memakai tabel event yang sama. Jangan jalankan `backend/integration.mjs` pada database perusahaan: skrip itu untuk PostgreSQL lokal kosong saja (port 55439).
2. Gunakan akun DB khusus server, TLS terverifikasi, akses hanya tabel aplikasi. Siapkan kebijakan RLS untuk akun server; jangan beri akses langsung browser. Server perlu baca profil, proyek, anggota, event, tulis event serta izin kunci baris proyek dan anggota. Bootstrap dan survei juga membutuhkan izin sesuai endpoint. Pastikan akun Supabase Auth email terverifikasi, `user_profiles.auth_subject` sesuai UUID, provider `supabase`, profil dan membership aktif. Gunakan ID proyek yang sesuai saat masuk. Akses data biaya berlaku untuk seluruh anggota aktif organisasi proyek, bukan pembatasan per proyek.
3. Build dari root: `docker build -t forma-erp:staging .`. Masukkan variabel berikut lewat secret manager saat runtime, bukan build args atau Git:
   - `APP_ORIGIN`: origin HTTPS tanpa slash akhir.
   - `SUPABASE_URL`: https://<ref>.supabase.co tanpa slash akhir.
   - `SUPABASE_PUBLISHABLE_KEY`: kunci sb_publishable_ proyek tersebut.
   - `SUPABASE_DB_URL`: URI postgres pooler proyek yang sama tanpa query string, password URL-encoded. Bila perlu pasang CA tepercaya melalui NODE_EXTRA_CA_CERTS.
   - `NODE_ENV=production` (default image), `PORT=8080`.
4. Contoh host dengan variabel sudah diinjeksikan: `docker run --rm -p 127.0.0.1:8080:8080 -e APP_ORIGIN -e SUPABASE_URL -e SUPABASE_PUBLISHABLE_KEY -e SUPABASE_DB_URL forma-erp:staging`. Gunakan reverse proxy HTTPS, rate limit dan batas request. `/health` untuk proses, `/ready` untuk konektivitas dan pemeriksaan dasar tabel, bukan bukti semua kebijakan RLS berfungsi.
5. Sebelum go-live: verifikasi login asli, penolakan lintas organisasi, setiap peran, satu siklus PR–PO–penerimaan–transfer–pemakaian–pembayaran dan muat ulang dari browser lain. Pastikan jurnal seimbang. Uji restore backup. Jangan rilis jika salah satu gagal. Mode produksi tidak memakai localStorage untuk transaksi.

## Gudang dan kompatibilitas
Manager/owner membuat `warehouse` (doc=kode unik, name). Warehouse/owner mencatat `transfer` (doc,id,quantity,location,destination) langsung dalam satu proyek; `delivery` dan `issue` memakai location. Mutasi lama tanpa lokasi diasumsikan PUSAT. Konfirmasi saldo fisik awal sebelum migrasi operasional. Kuantitas per gudang, rata-rata biaya per komponen proyek. Transfer bukan biaya atau pembelian baru. Belum ada barang dalam perjalanan, retur pemasok atau perpindahan antarproyek.

## Rollback
Hentikan penulisan, simpan snapshot dan periksa jenis event terbaru. Hanya rollback ke image yang dapat membaca seluruh riwayat. Setelah event gudang ditulis, gunakan perbaikan maju jika image sebelumnya tidak kompatibel. Jangan hapus dokumen untuk memulihkan layanan.

## Opname dan retur proyek
Petugas warehouse mencatat `count` per material dan lokasi. Manager atau owner yang berbeda mencatat `reconcile` beserta keputusan dan alasan. Mutasi lokasi atau hitungan baru membatalkan kelayakan persetujuan hitungan lama. Simulasi lokal tidak memisahkan pengguna. Selisih disetujui menggunakan rata-rata proyek saat posting (harga RAB bila stok nol) dan akun 4900/5900; validasi kebijakan tersebut dengan akuntan sebelum produksi. `return` oleh warehouse mengembalikan sisa pemakaian ke gudang pada nilai bukti awal, bukan retur pembelian. Deploy API dan browser bersamaan; versi lama tidak mengenali ketiga jenis bukti ini.

## Siklus pelanggan (per proyek, IDR sebelum pajak)
Sales (`sales`) mendaftarkan customer. Manager mencatat contract setelah RAB disahkan. Finance mencatat advance yang diterima, invoice termin dan receipt aktual. Manager mencatat release seluruh retensi per invoice dengan dasar pelepasan. Semua peran ini juga dapat dilakukan owner. Uang muka masuk kewajiban 2200, bukan pendapatan. Hanya gunakan invoice ketika BA progres sudah disahkan di luar aplikasi dan nilai bruto layak diakui sebagai pendapatan 4100. Retensi masuk 1210 sampai dilepas ke piutang 1200. Tidak ada transfer bank otomatis. Tidak mencakup pajak, pengakuan beban pokok, verifikasi dokumen, jatuh tempo atau nota kredit. Uji siklus ini di staging sebelum go-live. Jangan gunakan data kontak asli di simulasi browser. Deploy klien dan server bersama sebelum menulis event baru.

## Laporan kumulatif per proyek
Finance mencatat `cogs` (doc, id komponen, invoice, amount, reason) berdasarkan alokasi yang telah ditinjau: D 5100 / K 1500. Manager dapat membuat `reverseCogs` (doc, reference nomor HPP, reason) satu kali per bukti, membalik seluruh alokasi. Jika retur membuat realisasi lebih kecil dari HPP, balik alokasi terkait dahulu lalu catat ulang nilai yang benar. Owner juga dapat menjalankan kedua tindakan. Pengakuan tidak otomatis mengikuti persentase termin. Pastikan semua alokasi sudah dicatat sebelum membaca laba kotor. Buku besar, mutasi kas, posisi keuangan dan hasil sebelum pajak hanya mencakup jurnal proyek sejak awal, tanpa saldo awal, biaya kantor pusat, konsolidasi atau penutupan periode. Deploy klien dan API bersamaan.

## Dashboard dan alur operasional
Dashboard proyek menghitung biaya terekspos = realisasi + stok tersisa + sisa PO belum diterima. Skenario kebutuhan dana bukan proyeksi jatuh tempo. Portofolio `GET /v1/costs?project=UUID&view=portfolio` hanya untuk owner, manager, finance; konteks organisasi berasal dari proyek terotorisasi. Total bukan konsolidasi fiskal. Semua anggota aktif dapat membaca event proyek di organisasinya: jangan simpan identitas pribadi atau penggajian individu di sini.

- HR (`hr`) mencatat regu bertarif per OH dan satu rekap per regu/komponen/bulan. Finance yang berbeda memposting upah bruto dengan potongan manual terverifikasi. Neto dibayar melalui utang, pajak upah dicatat terpisah di 2300. Ini bukan HRIS personalia, perhitungan PPh otomatis atau pengiriman SPT. Hindari pencatatan rangkap sebagai jasa.
- Finance mencatat aset kredit khusus satu proyek. Penyusutan garis lurus tanpa residu mulai bulan perolehan, berurutan, masuk ke 1500 dan 1690. Harga perolehan bukan sekaligus biaya proyek. Belum ada pelepasan atau alokasi lintas proyek.
- Manager menutup periode operasional setelah rekap dan penyusutan lengkap. Urutkan posting sebelum bulan berikutnya. Snapshot berdasarkan urutan bukti, bukan tanggal efektif akuntansi. Tutup hanya mengunci bulan regu/aset, bukan seluruh buku fiskal. API memakai UTC. Mode simulasi lokal tidak memeriksa identitas atau batas bulan berjalan.
- Untuk rollback, image lama tidak dapat membaca jenis event baru. Validasi salinan data dan backup terlebih dahulu. Uji browser: `CHROME_BIN=/path/to/chrome FORMA_API_URL=http://127.0.0.1:8080 node backend/browser.mjs` dengan server mode test dan dependensi dev backend.
