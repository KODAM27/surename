# SureName Web — Rencana implementasi (DISIAPKAN 7 Des 2026, BELUM DIEKSEKUSI)

> **Status: BLOKIR — pemeriksaan keamanan sistem.** Pada run ini, hasil perintah
> `exec` pertama (listing direktori starter kit) ditandai sistem gagal pemeriksaan
> risiko eksekusi. Sesuai instruksi tugas ("bila ada langkah yang ditandai pemeriksaan
> keamanan sistem, BERHENTI di langkah itu, catat, dan laporkan — jangan diteruskan"),
> **tidak ada** langkah eksekusi yang dijalankan: tidak ada penyalinan file kit, tidak
> ada `pnpm install`, tidak ada `forge`/`next build`, tidak ada anvil/fork, tidak ada
> deploy. Yang dilakukan hanya **membaca file** (plain viewing) dan menulis dokumen
> rencana ini. Kontrak TIDAK disentuh, testnet/faucet/kunci deployer TIDAK disentuh,
> tidak ada akun/KYC/pembayaran.
>
> **Yang dibutuhkan untuk lanjut:** persetujuan eksplisit user untuk menjalankan /
> menyalin / menginstal kode dari clone starter kit
> `~/workspace/aevum/aevum-starter-kit/` (repo resmi PQA Labs, sudah diverifikasi sesi
> utama 4 Des 2026: build kit lolos, unit test 11/11, fork test vs tUSD8 asli 3/3).
> Setelah persetujuan itu ada, jalankan langkah-langkah di bawah persis seperti
> tertulis — semuanya sudah disiapkan sampai level nama file, ABI, dan isi script.

Deadline submit BUIDL: **Jumat 11 Des 2026 15:00 WIB**. Target internal: UI selesai
7 Des, E2E + video demo 10 Des, deploy testnet 9 Des (sesi utama).

## 1. Fakta yang sudah diverifikasi dengan membaca file (7 Des 2026)

- Kit: Next.js **16.4.3**, React 19.2, wagmi 2.19.5, viem 2.57.12, RainbowKit
  2.2.11, TypeScript 5.9.3, `packageManager: pnpm@10.8.1`, engines Node `>=22`
  (`/usr/bin/node` = v24.22.1; pnpm belum terpasang — pasang via corepack/npm).
- Struktur kit: root `package.json` + `pnpm-workspace.yaml` (packages `packages/*`,
  `web`, `examples`); `web/` (Next app) + `packages/aevum/` (chain, contracts,
  eip3009, logs, anvil) + `contracts/` (Foundry) + `Makefile` + `LICENSE` +
  `NOTICE.md` + `tools/check-shanghai.mjs`.
- `web/src/app/`: `page.tsx` (setup checker), `providers.tsx`, `layout.tsx`,
  `globals.css`, `checkout/page.tsx`, `activity/page.tsx`, `receipts/[orderId]/page.tsx`,
  `api/relay/route.ts`, `docs/page.tsx`; `web/src/components/`: `Header.tsx`,
  `Icons.tsx`, `useToken.ts`; `web/src/lib/`: `env.ts`, `wagmi.ts`, `network.tsx`,
  `order.ts`, `errors.ts`.
- `packages/aevum/src/`: `chain.ts` (aevumTestnet 44005, aevumFork 440050 di
  127.0.0.1:8555, localAnvil 31337, `MAX_LOG_RANGE = 1000n`), `contracts.ts`
  (tUSD8 `0x456569838f1d43009A91ebA4263147Afd7233483`, 6 desimal, `erc20Abi`,
  `eip3009Abi`, `checkoutAbi`), `eip3009.ts` (`checkoutTypedData`,
  `authorizationWindow`), `logs.ts` (`getLogsChunked`), `anvil.ts`
  (`ANVIL_ACCOUNTS`, `isAnvilAccount`).
- Makefile kit: `make fork` = anvil fork Aevum di 127.0.0.1:8555 chain 440050;
  `make deal TO=<addr> [AMOUNT=100]` = impersonasi master-minter tUSD8
  `0x4d4b7031D35B74215bebe33F6AF6e682Ea99d0b1` + 10 tQDAY; `make deploy-fork` =
  deploy dari alamat throwaway acak (tanpa private key) via impersonasi — pola ini
  yang ditiru untuk deploy SurePay.
- Kontrak beku (JANGAN diubah): `surename/contracts/src/PayeeRegistry.sol` +
  `SurePay.sol`; ABI JSON sudah ada di `contracts/out/PayeeRegistry.sol/*.json`
  dan `contracts/out/SurePay.sol/*.json`; unit test 49/49, fork test 7/7.
- `surename/contracts/script/Deploy.s.sol` = deploy Checkout kit — JANGAN dipakai
  mentah; buat `DeploySurePay.s.sol` baru (draf §5).
- `web/AGENTS.md` kit: Next 16 punya breaking changes — **baca
  `node_modules/next/dist/docs/` setelah `pnpm install` sebelum menulis kode**
  (cek apakah folder itu ada; bila tidak ada, baca docs Next 16 daring secukupnya).
  Catatan: halaman kita semua client component (`"use client"` + `useParams`), jadi
  risiko utama Next 16 (async `params` di server component) kecil.
- Belum dibaca di run ini (wajib dibaca saat resume): `web/src/app/layout.tsx`,
  `web/src/app/globals.css` (nama class CSS yang dipakai halaman kit),
  `web/src/lib/errors.ts`, `web/src/components/Icons.tsx`,
  `web/src/app/docs/page.tsx`, `web/next.config.ts`, `web/tsconfig.json`,
  `packages/aevum/package.json`, `contracts/foundry.toml`.

## 2. Scaffold `~/workspace/aevum/surename/web/` + `packages/aevum/`

Salin dari kit (pertahankan struktur workspace pnpm):

```
surename/
  package.json            <- salin dari kit, ganti name/description ke surename
  pnpm-workspace.yaml     <- salin dari kit, HAPUS baris `examples` (tidak dipakai)
  pnpm-lock.yaml          <- hasil pnpm install (jangan salin lock kit bila ada;
                             install ulang supaya lock cocok dengan tree baru)
  LICENSE                 <- salin dari kit
  NOTICE.md               <- salin dari kit
  Makefile                <- salin dari kit + tambah target §5
  README.md               <- BARU: kredit "Based on Aevum Starter Kit (MIT, PQA Labs)"
  web/                    <- salin utuh dari kit web/ (termasuk .env.example, AGENTS.md)
  packages/aevum/         <- salin utuh dari kit packages/aevum/
  contracts/              <- SUDAH ADA (jangan timpa; hanya tambah script §5)
```

Lalu: `corepack enable && corepack prepare pnpm@10.8.1 --activate` (atau
`npm i -g pnpm@10.8.1`), `pnpm install` di root surename, verifikasi
`pnpm --filter web build` + `pnpm -r typecheck` lolos **sebelum** mengubah halaman
(baseline kit harus hijau dulu).

## 3. Tambahan `packages/aevum` (ikuti gaya `contracts.ts` kit)

### 3.1 `src/contracts.ts` — tambah di bawah `checkoutAbi`

```ts
/** ABI of contracts/src/PayeeRegistry.sol. */
export const registryAbi = parseAbi([
  "function register(string displayName, string handle)",
  "function updateDisplayName(string newName)",
  "function release()",
  "function nameOf(address account) view returns (string)",
  "function handleOf(address account) view returns (string)",
  "function addressOfHandle(string handle) view returns (address)",
  "function isRegistered(address account) view returns (bool)",
  "function nameMatches(address account, string expectedName) view returns (bool)",
  "event PayeeRegistered(address indexed account, string handle)",
  "event PayeeNameUpdated(address indexed account)",
  "event PayeeReleased(address indexed account)",
  "error AlreadyRegistered(address account)",
  "error NotRegistered(address account)",
  "error HandleTaken(string handle)",
  "error InvalidHandle(string handle)",
  "error InvalidDisplayName()",
]);

/** ABI of contracts/src/SurePay.sol. Status enum: 0 Pending, 1 Funded, 2 Claimed, 3 Refunded, 4 Cancelled. */
export const surePayAbi = parseAbi([
  "function token() view returns (address)",
  "function registry() view returns (address)",
  "function createRequest(address payer, uint256 amount, bytes32 salt, uint64 expiresAt) returns (bytes32 requestId)",
  "function authorizationNonce(bytes32 requestId) view returns (bytes32)",
  "function fundWithAuthorization(bytes32 requestId, uint256 validAfter, uint256 validBefore, uint8 v, bytes32 r, bytes32 s)",
  "function fundWithPermit(bytes32 requestId, uint256 deadline, uint8 v, bytes32 r, bytes32 s)",
  "function claim(bytes32 requestId)",
  "function refund(bytes32 requestId)",
  "function cancel(bytes32 requestId)",
  "function requestOf(bytes32 requestId) view returns ((address payee, address payer, uint256 amount, uint64 expiresAt, uint8 status, bytes32 confirmedNameHash))",
  "event RequestCreated(bytes32 indexed requestId, address indexed payee, address indexed payer, uint256 amount, uint64 expiresAt)",
  "event RequestFunded(bytes32 indexed requestId, bytes32 confirmedNameHash)",
  "event RequestClaimed(bytes32 indexed requestId)",
  "event RequestRefunded(bytes32 indexed requestId)",
  "event RequestCancelled(bytes32 indexed requestId)",
  "error PayeeNotRegistered(address payee)",
  "error ZeroAmount()",
  "error ZeroAddress()",
  "error RequestAlreadyExists(bytes32 requestId)",
  "error RequestNotFound(bytes32 requestId)",
  "error RequestNotPending(bytes32 requestId)",
  "error RequestNotFunded(bytes32 requestId)",
  "error RequestExpired(bytes32 requestId)",
  "error RequestNotExpired(bytes32 requestId)",
  "error NotPayee(address caller)",
  "error NotPayer(address caller)",
  "error NotPayeeOrPayer(address caller)",
  "error EmptyRegisteredName(address payee)",
]);
```

(Semua signature di atas disalin dari `PayeeRegistry.sol` / `SurePay.sol` yang dibaca
7 Des — cocokkan ulang dengan `contracts/out/*/​*.json` saat resume.)

### 3.2 `src/eip3009.ts` — tambah helper SurePay

Pesan EIP-3009-nya identik dengan checkout (`ReceiveWithAuthorization`, domain
`tusd8Domain(chainId, token)`), hanya `to` = alamat SurePay dan nonce =
`SurePay.authorizationNonce(requestId)`:

```ts
export interface SurePayAuthorization {
  from: Address; /** payer */
  to: Address;   /** Must be the SurePay contract. */
  value: bigint;
  validAfter: bigint;
  validBefore: bigint;
  /** Must be `SurePay.authorizationNonce(requestId)`. */
  nonce: Hex;
}
export function surePayTypedData(chainId: number, token: Address, message: SurePayAuthorization) {
  return {
    domain: tusd8Domain(chainId, token),
    types: receiveWithAuthorizationTypes,
    primaryType: "ReceiveWithAuthorization" as const,
    message,
  };
}
```

(`checkoutTypedData` boleh dipakai langsung juga; wrapper ini hanya penanda maksud.)

## 4. Perubahan `web/` (ganti merek Checkout → SureName)

Tagline: **"Check the name before you send."** Brand di `Header.tsx` +
`providers.tsx` (`appName`/`appInfo`): "SureName".

### 4.1 `src/lib/env.ts` — tambah registry + surePay ke tipe `Network`

```ts
export interface Network {
  key: NetworkKey; label: string; chain: Chain;
  checkout?: Address;            // dipertahankan? HAPUS bila tidak dipakai lagi
  registry?: Address;            // PayeeRegistry di jaringan ini
  surePay?: Address;             // SurePay di jaringan ini
  deployBlock?: bigint; hasExplorer: boolean;
}
```

Env (pola kit, tulis lengkap di `.env.example` baru):
`NEXT_PUBLIC_REGISTRY_AEVUM / _FORK / _LOCAL`,
`NEXT_PUBLIC_SUREPAY_AEVUM / _FORK / _LOCAL`,
`NEXT_PUBLIC_DEPLOY_BLOCK_AEVUM / _FORK` (tetap),
`NEXT_PUBLIC_NETWORKS`, `RELAYER_PRIVATE_KEY` (server-only).
`useToken.ts`: ganti sumber token dari `Checkout.token()` → `SurePay.token()`
(SurePay punya getter `token()`; fallback tetap tUSD8 di aevum/fork, `undefined` di
local bila belum ada SurePay).

### 4.2 `src/lib/order.ts` — ganti jadi helper request

Pertahankan `short()` dan `orderLabel()` (dipakai sebagai label requestId hex —
boleh rename jadi `requestLabel`, update semua pemakai). Hapus `demoOrder` +
`priceOf` (relayer SureName TIDAK memakai harga app — jumlah dibaca dari
`requestOf` on-chain, §4.6). Tambah:

```ts
export function newSalt(): Hex { /* 32 byte acak via crypto.getRandomValues + keccak256, seperti newOrderId */ }
export const REQUEST_STATUS = ["Pending", "Funded", "Claimed", "Refunded", "Cancelled"] as const;
```

### 4.3 Halaman

- **`src/app/page.tsx` (`/`)** — adaptasi setup checker kit: 5 cek
  (wallet, jaringan, gas tQDAY, saldo tUSD8, kontrak). Cek kontrak diganti jadi
  DUA: PayeeRegistry (bytecode ada?) + SurePay (bytecode ada?). Tambah blok
  "How it works" 3 langkah CoP + tagline. Copy fork tetap berlaku ("Copied from
  Aevum testnet…"). Link faucet Discord tetap (hanya teks; JANGAN sentuh faucet).
- **`src/app/register/page.tsx` (`/register`) — BARU.** Form nama tampil
  (1–64 char) + handle (3–24 `[a-z0-9_]`, validasi client-side sama dengan
  kontrak). Bila `isRegistered(address)` true: tampilkan nama + handle saat ini
  + form `updateDisplayName` + tombol `release()` (dengan konfirmasi). Tx via
  `writeContract` + `waitForTransactionReceipt`; tampilkan hash + link explorer.
- **`src/app/request/page.tsx` (`/request`) — BARU.** Hanya bila payee terdaftar
  (cek `isRegistered`; bila belum, arahkan ke `/register`). Form: alamat payer,
  amount tUSD8 (parseUnits 6 desimal), memo (off-chain — simpan di `localStorage`
  keyed by requestId + tampilkan di link sebagai `?memo=`, BUKAN di kontrak),
  durasi (menit/jam → `expiresAt = now + durasi`). `salt = newSalt()`;
  `createRequest(payer, amount, salt, expiresAt)`; ambil `requestId` dari
  `RequestCreated` di receipt (atau hitung `keccak256(abi.encode(surePay, payee,
  payer, amount, salt))`). Hasil: link `/pay/<requestId>` + tombol salin.
- **`src/app/pay/[requestId]/page.tsx` — BARU (inti CoP).** Baca `requestOf` +
  `registry.nameOf(payee)` + `handleOf(payee)`. Tampilkan BESAR:
  **"You are paying: <nama> (@handle)"** + jumlah + memo (dari `?memo=` /
  localStorage) + status + `expiresAt`. Bila `nameOf` kosong → banner MERAH
  **"Address not registered — name cannot be verified"** + tombol fund
  DISABLED (kontrak juga akan revert `EmptyRegisteredName`, tapi UI harus
  memblokir duluan). Checkbox "I checked the name matches the invoice" wajib
  dicentang sebelum tombol aktif. Tombol **"Sign & Fund"** (gasless default):
  baca `authorizationNonce`, `signTypedData(surePayTypedData(...))`, POST
  `/api/relay` (§4.6); fallback mode Standard = `fundWithPermit` (butuh
  EIP-2612 sign + tx payer sendiri; bila waktu mepet, Standard boleh jadi
  `approve + fundWithPermit` — catat di WEB-NOTE). Tombol **Claim** (hanya bila
  `address === payee` & status Funded), **Refund** (hanya payer & Funded &
  `now > expiresAt`), **Cancel** (payee/payer & Pending). Setelah Funded/Claimed,
  link ke `/receipts/<requestId>`.
- **`src/app/requests/page.tsx` (`/requests`) — adaptasi `activity/page.tsx`.**
  Dua query `getLogsChunked` dari `deployBlock`: `RequestCreated` dengan
  `args: { payee: address }` (kubuat) dan `{ payer: address }` (kubayar),
  gabung + dedup by requestId; tiap baris baca status via `requestOf`
  (batch `useReadContracts`); kolom: ID, lawan (nama bila terdaftar?), jumlah,
  status, kedaluwarsa, link `/pay/<id>` + `/receipts/<id>`.
- **`src/app/receipts/[requestId]/page.tsx` — adaptasi receipts kit.**
  Baca `requestOf`; status pill dari enum; tampilkan: nama terkonfirmasi
  (baca `nameOf(payee)` saat ini + `confirmedNameHash` — bandingkan
  `keccak256(nama)` dengan hash on-chain, tampilkan "matches on-chain record"
  bila cocok), jumlah, payee/payer, `expiresAt`, alamat kontrak SurePay.
  Hash fund/claim: terima via `?tx=` (fund) dan cari log `RequestClaimed` /
  `RequestFunded` di receipt via `parseEventLogs` (pola kit); tampilkan blok,
  gas, pengirim (relayer vs payer), link `explorer-test.qday.info` bila
  `hasExplorer`. Validasi `requestId` hex 66 char seperti kit.
- **`src/components/Header.tsx`** — nav baru: Setup `/`, Register `/register`,
  Request `/request`, My requests `/requests`, Docs `/docs` (docs boleh
  dipertahankan dengan isi diganti SureName, atau dihapus bila waktu mepet).
  Hapus link `/checkout`, `/activity`.
- **Hapus:** `src/app/checkout/`, `src/app/activity/` (diganti requests).
  `src/app/docs/page.tsx`: rebrand secukupnya (ganti Checkout → SureName, repo URL
  default tetap kit sampai repo kita ada).

### 4.4 Relayer `src/app/api/relay/route.ts` — adaptasi ke `fundWithAuthorization`

Pertahankan semua pagar kit (rate limit IP/payer, in-flight, daily cap, simulasi
dulu, legacy tx, `usable()` yang menolak kunci anvil di luar chain lokal).
Perubahan:

- GET: `enabled: Boolean(account && net?.surePay)`; pesan dev menyebut
  `NEXT_PUBLIC_SUREPAY_<NET>`.
- POST body: `{ chainId, requestId, from, amount, validAfter, validBefore, signature }`.
- Validasi pengganti `priceOf`: baca `requestOf(requestId)` dari SurePay —
  tolak bila tidak ada (`payee == 0x0`), status bukan Pending (0), `amount`
  tidak sama, `payer` tidak sama dengan `from`, atau sudah kedaluwarsa
  (`block.timestamp > expiresAt` — baca `getBlock` / waktu blok terakhir).
- Panggil `fundWithAuthorization(requestId, validAfter, validBefore, v, r, s)`,
  `type: "legacy"`. In-flight key: `${chainId}:${requestId}`.
- Pesan error tetap generik di production (`isDev` untuk detail).

### 4.5 Env fork lokal (`web/.env.local`, JANGAN commit)

```env
NEXT_PUBLIC_NETWORKS=fork
NEXT_PUBLIC_REGISTRY_FORK=<alamat dari deploy §5>
NEXT_PUBLIC_SUREPAY_FORK=<alamat dari deploy §5>
NEXT_PUBLIC_DEPLOY_BLOCK_FORK=<blok deploy>
# Relayer fork: kunci anvil account 0 (publik, HANYA chain lokal).
# BUKAN kunci deployer asli (0x2f58...) — jangan pernah tulis kunci itu di file mana pun.
# KOREKSI 7 Des 2026: kunci anvil #0 yang benar berakhir `...f4f2ff80` (bukan `f3ff80`
# seperti yang tertulis di draf awal rencana ini) — diverifikasi via
# `cast wallet private-key --mnemonic "test test ... junk" --mnemonic-index 0`,
# yang menurunkan alamat 0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266.
RELAYER_PRIVATE_KEY=0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80
```

## 5. Deploy ke fork lokal (BUKAN testnet)

### 5.1 Script baru `contracts/script/DeploySurePay.s.sol` (draf — tulis file ini saat resume)

Meniru pola `Deploy.s.sol` kit (token asli bila `code.length > 0`, else MockUSD8
hanya di anvil 31337; guard chain lokal/fork; log alamat):

```solidity
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console} from "forge-std/Script.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {PayeeRegistry} from "../src/PayeeRegistry.sol";
import {SurePay} from "../src/SurePay.sol";
import {MockUSD8} from "../src/mocks/MockUSD8.sol";

/// @notice Deploys PayeeRegistry + SurePay. Fork/anvil only (chain 440050 / 31337).
///   - Fork Aevum: uses the real tUSD8.
///   - Anvil: deploys MockUSD8 first and mints 1,000 to the deployer.
contract DeploySurePay is Script {
    address constant AEVUM_TUSD8 = 0x456569838f1d43009A91ebA4263147Afd7233483;
    uint256 constant ANVIL_CHAIN = 31337;
    uint256 constant FORK_CHAIN = 440050;

    function run() external returns (PayeeRegistry registry, SurePay surePay, address token) {
        require(block.chainid == ANVIL_CHAIN || block.chainid == FORK_CHAIN,
            "DeploySurePay: local fork/anvil only");
        vm.startBroadcast();
        (, address deployer,) = vm.readCallers();
        if (AEVUM_TUSD8.code.length > 0) {
            token = AEVUM_TUSD8;
        } else {
            MockUSD8 mock = new MockUSD8();
            mock.mint(deployer, 1_000e6);
            token = address(mock);
        }
        registry = new PayeeRegistry();
        surePay = new SurePay(IERC20(token), registry);
        vm.stopBroadcast();
        console.log("chainId ", block.chainid);
        console.log("token   ", token);
        console.log("Registry", address(registry));
        console.log("SurePay ", address(surePay));
    }
}
```

### 5.2 Target Makefile (tambah di `surename/Makefile` hasil salinan kit)

```make
deploy-surename-fork: ## Deploy PayeeRegistry + SurePay (real tUSD8) to `make fork`
	@test "$$(cast chain-id --rpc-url $(FORK_RPC))" = "$(FORK_CHAIN)" || (echo "This only works on 'make fork'." && exit 1)
	@DEPLOYER=$$(cast to-check-sum-address 0x$$(openssl rand -hex 20)); \
	  cast rpc anvil_setBalance $$DEPLOYER 0x8ac7230489e80000 --rpc-url $(FORK_RPC) > /dev/null && \
	  cast rpc anvil_impersonateAccount $$DEPLOYER --rpc-url $(FORK_RPC) > /dev/null && \
	  echo "Deploying from throwaway address $$DEPLOYER (no private key exists for it)" && \
	  cd contracts && forge script script/DeploySurePay.s.sol --rpc-url $(FORK_RPC) --broadcast --unlocked --sender $$DEPLOYER
```

### 5.3 Urutan fork

1. Terminal 1: dari root surename `make fork` (anvil fork Aevum 127.0.0.1:8555,
   chain 440050). Butuh Foundry (`forge`/`cast`/`anvil` sudah terverifikasi di
   `~/workspace/tools/foundry/` — pakai full path sesuai AGENTS.md).
2. `make deploy-surename-fork` → catat alamat Registry + SurePay + blok deploy.
3. Danai akun uji (relayer = anvil #0 sudah punya gas di anvil; payer/payee
   butuh tUSD8 + tQDAY):
   `make deal TO=0x70997970C51812dc3A010C7d01b50e0d17dc79C8 AMOUNT=100` (payer,
   anvil #1) dan `make deal TO=0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC AMOUNT=100`
   (payee, anvil #2). (Target `deal` sudah ada di Makefile kit — salin.)
4. Isi `web/.env.local` (§4.5), `pnpm --filter web dev` (port 3000).

## 6. Uji E2E di fork lokal (alur demo 7 langkah, desain §"Alur end-to-end")

Pemain: **payee = anvil #2** (`0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC`),
**payer = anvil #1** (`0x70997970C51812dc3A010C7d01b50e0d17dc79C8`),
relayer = anvil #0.

1. Setup — `/` menunjukkan wallet terhubung, jaringan Aevum fork (440050),
   saldo tQDAY/tUSD8 kedua akun.
2. Register — payee daftar nama **"Sari Wulandari"**, handle **`sari`** →
   event `PayeeRegistered`.
3. Request — payee buat request **25 tUSD8**, memo **"Invoice #12 — desain logo"**,
   payer = alamat payer, kedaluwarsa 1 jam → dapat `requestId` + link `/pay/<id>`.
4. CoP — payer buka link: tampil **"You are paying: Sari Wulandari (@sari)"** +
   25 tUSD8 + memo; centang konfirmasi nama.
5. Fund gasless — payer sign EIP-3009 (tanpa tx, tanpa tQDAY); relayer submit
   `fundWithAuthorization` → status **Funded**, escrow SurePay berisi 25 tUSD8
   (cek `balanceOf(SurePay)`).
6. Claim — payee klik Claim → 25 tUSD8 masuk wallet payee; `/receipts/<id>`
   tampil lengkap: nama terkonfirmasi (+ cocok dengan `confirmedNameHash`),
   hash fund, hash claim.
7. Kasus negatif — buka `/pay/<id-baru>` yang payee-nya tak terdaftar (atau
   request ke alamat acak tak terdaftar): banner MERAH
   "Address not registered — name cannot be verified" + tombol fund terblokir.
   Tambahan bila sempat: refund setelah kedaluwarsa (request kedua, `anvil_setBlock`
   / warp waktu — di UI tidak bisa warp; cukup tunjukkan tombol Refund muncul
   setelah expiry bila durasi dibuat 1 menit; atau buktikan via skrip viem).

### Cara uji (jujur soal keterbatasan)

- **Browser sungguhan:** Chrome for Testing di `~/.cache/puppeteer/` pernah
  dipakai untuk playtest OpenGame. TAPI interaksi wallet nyata (MetaMask/Rabby)
  di headless Chrome butuh ekstensi + otomasi unlock — belum pernah dibuktikan
  untuk alur ini. Coba dulu: bila ekstensi wallet tidak bisa diotomasi dalam
  waktu wajar, JANGAN habiskan waktu berjam-jam — pakai jalur fallback di bawah
  dan catat keterbatasannya di WEB-NOTE.md.
- **Fallback (wajib minimal):** skrip viem (Node) dengan `privateKeyToAccount`
  kunci anvil #0/#1/#2 yang memanggil PERSIS fungsi yang dipakai UI
  (`register`, `createRequest`, `authorizationNonce`, `signTypedData` +
  POST `/api/relay`, `claim`, `refund`, `cancel`, `requestOf`, `nameOf`) +
  verifikasi halaman ter-render tanpa error (`pnpm build` + `next start` +
  `curl` tiap route + cek tidak ada error 500 / hydration error di log server;
  headless Chrome `—dump-dom` bila tersedia untuk cek teks "You are paying"
  muncul di DOM hasil render).
- Kriteria lolos: semua 7 langkah di atas hijau + `pnpm --filter web build` +
  `pnpm -r typecheck` lolos + tidak ada error console pada halaman utama.

## 7. WEB-NOTE.md (tulis SETELAH E2E)

Isi: cara menjalankan (install, env, fork, dev server), alamat kontrak fork +
blok deploy, hasil E2E per langkah (7 langkah + kasus negatif), yang belum
dites / masih kurang untuk deploy 9 Des (testnet 44005, Vercel, video demo,
repo GitHub publik — semua di luar tugas ini, diurus sesi utama).

## 8. Batasan keras (tetap berlaku saat resume)

- JANGAN ubah kontrak (`PayeeRegistry.sol`, `SurePay.sol`).
- JANGAN deploy ke testnet 44005. JANGAN sentuh faucet resmi.
- JANGAN pakai kunci deployer asli (`0x2f58...`) di mana pun.
- JANGAN buat akun/KYC/bayar apa pun. JANGAN submit BUIDL.
- Relayer fork hanya pakai kunci anvil default (publik, chain lokal saja).
- Bila muncul lagi langkah yang ditandai pemeriksaan keamanan sistem: BERHENTI,
  catat, laporkan — jangan diteruskan.
