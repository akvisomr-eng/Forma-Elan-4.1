# FORMA ELAN API (secure foundation)

This API is designed for Neon Functions and uses the branch-injected `DATABASE_URL`, `NEON_AUTH_JWKS_URL`, and `NEON_AUTH_BASE_URL`. It never accepts a user ID from the request body as identity.

## Routes

- `GET /health`: non-sensitive service status only.
- `POST /v1/me/bootstrap`: validates the caller's Neon Auth JWT, loads the corresponding `neon_auth.user` record, and creates/updates only that caller's `user_profiles` row. It does not grant organization membership.
- `POST /v1/onboarding/workspace`: creates a first organization, active owner membership, and starter project for the authenticated profile. The request cannot supply a user ID. A per-subject advisory transaction lock prevents concurrent first-workspace requests from creating duplicate workspaces.
- `GET /v1/surveys?organizationId=<uuid>&projectId=<uuid>`: requires a valid Neon Auth JWT, a provisioned active `user_profiles` row whose `auth_subject` matches the token `sub`, and an active organization membership for the selected project.
- `POST /v1/surveys`: same authorization requirements; accepts project/organization IDs, survey code, client name, site address, notes, and a consent record. Status is always created as `draft`.

## Security boundaries

- JWT signature, issuer, and expiration are checked using Neon Auth JWKS.
- Database operations use parameterized SQL.
- Membership is checked on every read/write because the database owner can bypass table RLS.
- RLS is enabled on survey tables with no browser-facing policies. This function is the only planned application access path for now.
- Uploads, AI analysis, object storage, client-facing sharing, and automatic measurements remain disabled.
- A missing profile mapping fails closed with `profile_not_provisioned`; the authenticated bootstrap route can provision the caller from Neon Auth's own user row. Membership is still separately required.
- Do not deploy a public frontend pointing at this API until sign-up/sign-in, profile mapping, and authorization have passed end-to-end tests.

## Local checks

Run `node --test tests/backend-validation.test.mjs`. Runtime dependencies are listed in `package.json`.

## Deployment

A guarded manual GitHub Actions workflow is available at `.github/workflows/deploy-neon-api.yml`.

1. In GitHub repository Settings → Secrets and variables → Actions, create secret `NEON_API_KEY` using a Neon API key with access only to this project where possible. Do not paste the key into chat or commit it.
2. In Settings → Environments, confirm the `production` environment is available. Add required reviewers if desired.
3. Open Actions → “Deploy FORMA ELAN API to Neon” → Run workflow. Enter `DEPLOY` exactly to confirm the production target.
4. Review the workflow logs and invocation URL, then test `GET /health`, invalid-token rejection, authenticated bootstrap, first-workspace creation, and cross-organization access denial before connecting the public UI.

The workflow deploys only the API source and runs syntax/validation checks first. It does not enable uploads or AI. Do not expose a frontend pointing at this API until authenticated end-to-end tests pass. Do not put database URLs, OAuth secrets, or API keys in GitHub source or the browser.

## Forma Elan 4.1 — Node dan Supabase

Gunakan Node 24, `cd backend && npm ci`. Atur melalui secret manager server:

- `SUPABASE_URL`: URL HTTPS proyek; jika tidak ada, mode lama Neon digunakan.
- `SUPABASE_PUBLISHABLE_KEY`: kunci publik proyek yang sama.
- `SUPABASE_DB_URL`: URI PostgreSQL pooler proyek yang sama, TLS dengan CA tepercaya, tanpa parameter sslmode. Gunakan akun backend khusus dengan hak minimum dan akses tabel melalui RLS. Jangan masukkan URI ke frontend.
- `PORT`: default 8080.

Jalankan `npm start`. Klien mengirim access token Supabase sebagai Bearer ke POST `/v1/me/bootstrap`, lalu POST `/v1/onboarding/workspace`. Server memvalidasi sesi di Auth setiap permintaan. Profil Neon tidak ditautkan otomatis. Gunakan database terpisah dari Neon. Tidak ada akses langsung tabel oleh browser.

Uji dari root dengan `FORMA_API_URL=http://127.0.0.1:8080 node --test tests/*.test.mjs` saat server lokal aktif. Ini tidak menguji transaksi dengan akun nyata.

## Kontrol biaya
Jalankan migrasi project_cost_events. Atur APP_ORIGIN persis sesuai origin HTTPS server (tanpa slash), gunakan key sb_publishable_ untuk login di /. Tanpa login, simulasi localStorage tidak disinkronkan. GET /v1/costs?project=UUID membaca riwayat; POST menerima {version,event}, version = jumlah dokumen sebelumnya. Peran aktif estimator: plan, manager: approve, warehouse: receive/issue, finance: service dan payment, owner: semua. Akun DB server perlu SELECT dan INSERT event serta izin lock proyek dan keanggotaan.

Satu RAB langsung per proyek, saldo awal nol, stok per kode komponen, rata-rata bergerak, transaksi kredit saja. Jurnal diturunkan dari bukti, bukan buku besar final. Belum ada revisi, pembalikan, pajak, tutup periode atau pemisahan wajib pembuat dan penyetuju. Jangan gunakan untuk pembukuan resmi sebelum kontrol tersebut tersedia.

Pembayaran dicatat setelah kas keluar, bukan perintah transfer. Contoh event: `{"type":"payment","doc":"BKK-01","invoice":"R-01","method":"Bank","amount":50000}`. Invoice adalah nomor bukti receive/service dalam proyek yang sama. Metode Kas atau Bank. Neraca saldo hanya untuk mutasi proyek sejak awal pencatatan; tidak mengimpor saldo rekening. Gunakan server versi baru untuk semua klien sebelum membuat event payment.

### Pengadaan proyek
`procurement` mencatat supplier (doc sebagai kode, party, contact) dan purchase (pr, vendor, price). `warehouse` mencatat requisition (id komponen material, quantity) dan delivery (po, quantity). Owner dapat melakukan semua langkah. Gunakan nomor unik lintas jenis bukti proyek. Satu PR menjadi satu PO satu komponen; penerimaan kredit bertahap menghasilkan tagihan per bukti penerimaan, pembulatan kumulatif per PO. PR dan PO tidak menjurnal. Event receive lama tetap dibaca tetapi API menolak receive baru. PR baru dibatasi volume kumulatif dan PO baru dibatasi nilai kumulatif per komponen. Manager atau owner dapat mencatat extension (doc, id, quantity, amount, reason) tanpa mengubah RAB awal. Belum ada persetujuan PO terpisah. Perbarui klien dan server bersama.
