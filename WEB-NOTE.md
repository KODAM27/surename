# SureName Web — Catatan build + E2E (7 Des 2026)

Status: **UI SELESAI + E2E 36/36 HIJAU di fork lokal.** Kontrak tidak diubah
(PayeeRegistry + SurePay tetap beku: unit test 49/49, fork test 7/7).

## Cara menjalankan

```sh
cd ~/workspace/aevum/surename
pnpm install            # sekali saja (pnpm 10.8.1, Node v24.22.1)
make fork               # terminal 1: anvil fork Aevum 127.0.0.1:8555 (chain 440050)
make deploy-surename-fork   # deploy PayeeRegistry + SurePay (tUSD8 asli)
make deal TO=<addr> AMOUNT=100   # tUSD8 + tQDAY untuk akun uji
pnpm dev                # http://localhost:3000 (baca web/.env.local)
```

`web/.env.local` (JANGAN commit) berisi alamat fork + `RELAYER_PRIVATE_KEY`
kunci anvil #0. **Bukan** kunci deployer asli (0x2f58...) — kunci itu tidak
pernah ditulis di file mana pun.

## Alamat kontrak fork (deploy 7 Des 2026 ~13:1x WIB)

- PayeeRegistry: `0xd0857cb89fa857dea4b55dd4f9bbe128bab1c00a` (blok 5088971)
- SurePay: `0xD12DEC58EA4442c28E83BE242C76B16581CADD7D` (blok 5088972)
- Token: tUSD8 asli `0x456569838f1d43009A91ebA4263147Afd7233483`
- `NEXT_PUBLIC_DEPLOY_BLOCK_FORK=5088971`, `NEXT_PUBLIC_NETWORKS=fork`
- Akun uji: payer = anvil #1 `0x70997970C51812dc3A010C7d01b50e0d17dc79C8`,
  payee = anvil #2 `0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC`,
  relayer = anvil #0 `0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266`.

## Yang dibangun (mengikuti WEB-PLAN.md)

- Scaffold dari starter kit: `web/` + `packages/aevum/` + `Makefile` (+ target
  `deploy-surename-fork`) + `LICENSE`/`NOTICE.md` + `README.md` + `tools/`.
  Baseline kit hijau dulu (`pnpm --filter web build` lolos) sebelum halaman diubah.
- `packages/aevum`: `registryAbi` + `surePayAbi` (cocok dengan `contracts/out/*.json`;
  ditambah error `ReentrancyGuardReentrantCall` + `SafeERC20FailedOperation`),
  `surePayTypedData` (EIP-3009, nonce = `authorizationNonce(requestId)`).
- `web/`: brand SureName ("Check the name before you send"); nav Setup / Register /
  Request / My requests / Docs; halaman `/` (setup checker 6 cek: wallet, jaringan,
  gas, saldo tUSD8, PayeeRegistry, SurePay + "How it works" 3 langkah),
  `/register` (register/update/release + cek handle live),
  `/request` (createRequest + memo off-chain di localStorage + `?memo=`),
  `/pay/[requestId]` (layar CoP: "You are paying: <nama> (@handle)", banner MERAH
  + tombol fund terblokir bila nama tak terdaftar, checkbox konfirmasi nama,
  fund gasless EIP-3009 via relayer + fallback Standard EIP-2612 permit,
  Claim/Refund/Cancel), `/requests` (log `RequestCreated` payee+payer, dedup),
  `/receipts/[requestId]` (status, nama terkonfirmasi vs `confirmedNameHash`,
  hash fund/claim), relayer `/api/relay` (validasi lawan `requestOf`: ada,
  Pending, jumlah sama, payer sama, belum kedaluwarsa; in-flight + rate limit +
  daily cap + simulasi dulu, seperti kit). `checkout/` + `activity/` kit dihapus;
  halaman Docs di-rebrand (bagian "How SureName works", perintah deploy SurePay).
- `contracts/script/DeploySurePay.s.sol` (fork/anvil only) + `web/scripts/e2e.mjs`.

## Hasil E2E (`web/scripts/e2e.mjs`, 7 Des 2026 ~13:2x WIB)

**36/36 lolos, 0 gagal.** Alur demo 7 langkah (Sari Wulandari @sari, 25 tUSD8,
"Invoice #12 — desain logo") penuh:

1. Setup — fork chain 440050, saldo tUSD8 payer/payee, relayer enabled
   (`GET /api/relay?chainId=440050` → relayer 0xf39F…).
2. Register — payee daftar "Sari Wulandari" @sari; `nameOf`/`handleOf` cocok.
3. Request — request #1 `0x007f228d…b7be`, 25 tUSD8; id cocok dengan hitungan
   `keccak256(abi.encode(SurePay, payee, payer, amount, salt))` + event.
4. CoP — nama + handle terbaca untuk halaman pay.
5. Fund gasless — payer sign EIP-3009, relayer submit `fundWithAuthorization`;
   status Funded; `confirmedNameHash` = `keccak256("Sari Wulandari")`
   (`0x748114d7…defde`); escrow 25 tUSD8; payer terdebit tepat 25 tUSD8.
6. Claim — payee klaim; status Claimed; payee terkredit tepat 25 tUSD8.
7. Kasus negatif — request #5 dibuat, payee `release()` → `nameOf` "" (data
   banner merah) dan pendanaan via relayer revert (EmptyRegisteredName).
   Tambahan: Standard/permit (`fundWithPermit`, request #2) lolos; refund
   setelah kedaluwarsa via `anvil_increaseTime` (request #3, 5 tUSD8 kembali);
   cancel (request #4) lolos.
- Render: semua route GET 200 (`/`, `/register`, `/request`, `/requests`,
  `/docs`, `/pay/<id>`, `/receipts/<id>`). Headless Chrome `--dump-dom`
  memverifikasi halaman pay me-render "You are paying: Sari Wulandari (@sari)"
  + status Claimed; `/requests` menampilkan ke-5 request + nama Sari;
  `/receipts/<r1>` menampilkan "Matches the payee's current registered name"
  + hash yang cocok. Log dev server: tidak ada error/hydration error.
- `pnpm -r typecheck` lolos; `pnpm --filter web build` lolos (8 route) —
  termasuk build ulang dengan `.env.local` fork; `next start` di port 3100
  diverifikasi melayani `/` + `/api/relay` (enabled, relayer benar).

## Dua bug yang ketemu & diperbaiki saat build ini

1. **Kunci anvil salah ketik di draf rencana** — WEB-PLAN.md §4.5 menulis kunci
   anvil #0 berakhir `...f4f3ff80`; yang benar (verifikasi
   `cast wallet private-key --mnemonic ... --mnemonic-index N`) berakhir
   `...f4f2ff80`, dan kunci anvil #2 yang benar adalah
   `0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a`.
   Akibat sebelum diperbaiki: relayer menunjuk alamat tanpa dana dan E2E gagal
   "Out of gas". Sudah dikoreksi di WEB-PLAN.md, `web/.env.local`, `e2e.mjs`.
   (Catatan: `mnemonicToAccount` viem menurunkan alamat yang berbeda dari akun
   anvil — jangan pakai itu untuk akun anvil; pakai kunci hasil `cast wallet`.)
2. **Typecheck** — `permitAbi` (array string polos) membuat `nonces()` bertipe
   `unknown`; diperbaiki dengan cast `as bigint` di halaman pay. Cache `.next`
   basi sempat merujuk route kit yang sudah dihapus (`checkout`, `activity`,
   `receipts/[orderId]`); dihapus dan typecheck lolos.

## Yang masih kurang untuk deploy 9 Des (di luar tugas ini, sesi utama)

- Deploy ke testnet 44005 (butuh deployer terdanai tQDAY + tUSD8 untuk demo;
  faucet resmi masih kosong/paused per cek terakhir — pantau `paused()`/saldo
  kontrak faucet; `make deal` tidak berlaku di testnet).
- Isi `NEXT_PUBLIC_REGISTRY_AEVUM` / `NEXT_PUBLIC_SUREPAY_AEVUM` + deploy block
  di Vercel (atau `.env.local` untuk demo lokal testnet).
- Deploy web ke Vercel + E2E lawan testnet asli (relayer key testnet harus
  wallet baru, BUKAN kunci anvil).
- Video demo (10 Des) + repo GitHub publik + submit BUIDL (11 Des, target
  sebelum 12:00 WIB) + finalisasi paket Demo Day (draf pitch sudah ada).

## Proses yang masih jalan (7 Des ~13:3x WIB)

- anvil fork: `127.0.0.1:8555` (pid 6271 saat ditulis).
- Dev server: `http://localhost:3000` (log `/tmp/surename-web.log`).
- `next start` port 3100 sudah dimatikan. Matikan fork/dev bila sudah tidak dipakai.
