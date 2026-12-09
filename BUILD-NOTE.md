# SureName — draf build hari Jumat 5 Des 2026 (DRAFT, belum dikompilasi)

Tenggat submisi Aevum Builder Challenge #1: **Jumat 11 Des 2026, 15:00 WIB**.
Sumber desain: `~/workspace/aevum/design.md` (kontrak §1 + test §3).
Status: draf kontrak + test ditulis dari desain pada 5 Des 2026 siang, **belum pernah
dijalankan** (`forge build` / `forge test` TIDAK dijalankan di run riset ini).

## Isi draf ini

- `contracts/src/PayeeRegistry.sol` — registri nama penerima (1 alamat ↔ 1 nama tampil
  + 1 handle unik 3–24 karakter `[a-z0-9_]`), fungsi CoP `nameOf` / `nameMatches`,
  `updateDisplayName`, `release`, tanpa admin/owner, sesuai desain §1.
- `contracts/test/PayeeRegistry.t.sol` — 13 unit test forge-std: register happy path,
  handle duplikat, alamat sudah terdaftar, handle tidak valid (pendek/panjang/karakter),
  nama kosong, bacaan alamat tak terdaftar, update nama, release + pakai ulang handle.

## Yang masih harus dilakukan sesi utama

1. Scaffold repo proyek dari starter kit (`~/workspace/aevum/aevum-starter-kit/`):
   salin `contracts/` sebagai basis (pertahankan LICENSE/NOTICE kit + kredit di README),
   lalu salin kedua file draf ini ke `contracts/src/` dan `contracts/test/`.
2. `forge build` + `forge test` di `contracts/` (toolchain sudah terverifikasi 4 Des:
   build kit lolos, unit test 11/11, fork test vs tUSD8 asli 3/3).
3. Lanjut sesuai checklist desain: Sabtu 6 Des `SurePay.sol` + test siklus penuh;
   Minggu 7 Des fork test + bekukan kontrak; Senin 8 Des UI; Selasa 9 Des deploy testnet.

## Tambahan 6 Des 2026 — SurePay (TERVERIFIKASI sesi utama 6 Des ~18:15 WIB)

- Verifikasi sesi utama: `forge build` LOLOS; `forge test --no-match-path "test/fork/*"`
  = **49/49 HIJAU** (11 Checkout kit + 12 PayeeRegistry + 26 SurePay). SurePay selesai
  untuk tahap unit test; lanjut checklist: 7 Des fork test vs tUSD8 asli + bekukan kontrak.

## Tambahan 7 Des 2026 — Fork test (TERVERIFIKASI sesi utama 7 Des ~07:05 WIB)

- `contracts/test/fork/SurePayFork.t.sol` (draf latar 6 Des 23:57 WIB, 4 test): `forge test
  --match-path 'test/fork/*' --fork-url https://rpc-test.qday.info --evm-version shanghai`
  = **7/7 HIJAU** (4 SurePayFork + 3 kit AevumFork) lawan tUSD8 ASLI di fork chain 44005.
  Langkah checklist 7 Des (fork test + bekukan kontrak) SELESAI lebih awal; kontrak siap
  dibekukan, lanjut UI 8 Des.

- `contracts/src/SurePay.sol` — payment request ber-escrow + Confirmation of Payee,
  sesuai desain §2: `createRequest` (payee wajib terdaftar, id terikat
  kontrak+payee+payer+amount+salt), `fundWithAuthorization` (EIP-3009 gasless,
  `confirmedNameHash` dicatat saat pendanaan), `fundWithPermit` (EIP-2612,
  jalur alternatif), `claim` (hanya payee), `refund` (hanya payer, setelah
  kedaluwarsa), `cancel` (payee/payer, saat Pending), `authorizationNonce`,
  `requestOf`; `ReentrancyGuard` + `SafeERC20`, checks-effects-interactions.
- `contracts/test/SurePay.t.sol` — 26 unit test forge-std mengikuti desain §3:
  siklus penuh fund→claim, refund setelah kedaluwarsa (vm.warp), cancel,
  penolakan (klaim bukan payee, refund sebelum kedaluwarsa, pendanaan ganda,
  tanda tangan nonce request lain, payee melepas registrasi sebelum didanai,
  fund setelah kedaluwarsa), plus jalur permit dengan token uji `PermitUSD8`
  (MockUSD8 kit tidak punya permit — JANGAN ubah MockUSD8 kit).
- Yang masih harus dilakukan sesi utama: `forge build` + `forge test` di
  `contracts/` (bila ada yang merah, perbaiki dari hasil test, jangan tebak);
  lanjut checklist: 7 Des fork test + bekukan kontrak; 8 Des UI; 9 Des deploy.

## Catatan faucet (per 4 Des 22:20 WIB, BELUM dicek ulang)

Kontrak faucet resmi `0xE5074CBbd046AFb491EB8692abD6cF7ECCC6dEE5`: saldo 0 dan
`paused=true` — klaim Discord 1 tQDAY + 5 tUSD8 menunggu tim QDay isi ulang.
Cek ulang dari sesi utama (POST ke `https://rpc-test.qday.info` ditolak di run riset
ini oleh kebijakan persiapan latar belakang, bukan oleh RPC-nya). Deployer
`0x2f5828e1775AaBaB9d94E1C00e4B5026f3c6C378` terakhir terverifikasi berisi 0,001 tQDAY
(4 Des 22:17 WIB).
