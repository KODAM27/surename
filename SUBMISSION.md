# SureName — Submission Documentation (DRAFT)

**Hackathon:** Aevum Builder Challenge #1 (DoraHacks / QDay)
**Team:** @kodam27, solo
**Status of this draft:** filled 9 Dec 2026 ~21:15 WIB — repo + video URLs in place;
live demo intentionally not hosted (Vercel skipped by team decision 9 Dec 2026).
Ready to submit. Everything else below is verified fact as of 8 Dec 2026.
**Submission deadline:** Friday 11 Dec 2026, 15:00 WIB (internal target: before 12:00 WIB).
**CANONICAL:** this file is the single canonical submission text (reconciled 9 Dec
2026 ~00:00 WIB). The goal-files draft
(`goals/aevum-builder-challenge-1-dorahacks-hackathon-usdt/files/draf-submisi-buidl.md`)
is the BUIDL-form paste version derived from this file — if the two ever disagree,
this file wins.

---

## Tagline

**Check the name before you send.**

## The problem

Sending crypto to the wrong address is a one-character mistake with no undo button.
Addresses are 42 unreadable hex characters, and scammers use lookalike addresses
that share the same start and end. UK banks solved this in 2020 with Confirmation
of Payee: before money moves, the bank shows you the registered name behind the
account. Crypto never got that — until now.

## The solution

SureName brings Confirmation of Payee to stablecoin payments on Aevum. It has two
small contracts:

1. **PayeeRegistry** — anyone registers one display name and one unique handle
   (e.g. `@sari`) tied to their address. One address, one handle, no admin,
   fully self-service.
2. **SurePay** — a payment request with escrow. The payee creates a request, the
   payer checks the registered name, funds it — and the money stays locked in
   escrow until the payee claims it. If nobody claims it before expiry, the payer
   gets a full refund.

The payer never pays gas: funding uses EIP-3009, so the payer just signs one
message and a relayer submits it. The name the payer saw is recorded on-chain at
funding time (`confirmedNameHash`) — proof of exactly who they thought they were
paying. An EIP-2612 permit path (`fundWithPermit`) is available as an alternative.

If the payee is not registered, the pay screen turns red —
"Address not registered — name cannot be verified" — and funding is blocked.
That warning is the whole product.

## Architecture

```
Payee (registers name) ──► PayeeRegistry (address ↔ display name + handle)
Payee ──► SurePay.createRequest(payer, amount, salt, expiresAt)
Payer ──► reads PayeeRegistry.nameOf(payee) → CoP screen
Payer ──► signs EIP-3009 message (no gas, no tQDAY)
Relayer ──► SurePay.fundWithAuthorization(...) → escrow funded, confirmedNameHash recorded
Payee ──► SurePay.claim(...) → funds released
   (or, after expiry) Payer ──► SurePay.refund(...) → full refund
   (or, while Pending) either side ──► SurePay.cancel(...)
```

**Contracts** (Foundry, solc 0.8.24, EVM Shanghai, OpenZeppelin v5.1.0):

| Contract | Role | Key functions |
|---|---|---|
| `PayeeRegistry` | Name registry | `register`, `updateDisplayName`, `release`, `nameOf`, `handleOf`, `addressOfHandle`, `isRegistered`, `nameMatches` |
| `SurePay` | Escrowed payment requests | `createRequest`, `fundWithAuthorization` (EIP-3009), `fundWithPermit` (EIP-2612), `claim`, `refund`, `cancel`, `requestOf`, `authorizationNonce` |

Request lifecycle: `Pending → Funded → Claimed`, `Funded → Refunded`,
`Pending → Cancelled`. Request IDs are
`keccak256(abi.encode(address(this), payee, payer, amount, salt))` so they cannot
be front-run. Security: OpenZeppelin `ReentrancyGuard` on all fund-moving
functions, `SafeERC20`, checks-effects-interactions, all state transitions
validated, zero amounts and zero addresses rejected. No admin/owner role anywhere.

**Web app** (Next.js 16, in `web/`): Setup checker, Register, Request, Pay (CoP
screen), My requests, Receipts, plus a gasless relayer (`/api/relay`) that
validates each request (exists, Pending, amount and payer match, not expired)
before submitting, with in-flight protection, rate limiting and a daily cap.

**Token:** tUSD8 `0x456569838f1d43009A91ebA4263147Afd7233483` (6 decimals,
EIP-2612 permit + EIP-3009) on QDay Aevum Testnet, chain ID 44005.

**Built on:** the [Aevum Starter Kit](https://github.com/qday-io/aevum-starter-kit)
(MIT, PQA Labs) — see `LICENSE` and `NOTICE.md`. The kit's `Checkout.sol` is kept
for reference/tests only; SureName's contracts were written from scratch.

## Live deployment (testnet 44005) — 7 Dec 2026 ~21:40 WIB

| Contract | Address |
|---|---|
| PayeeRegistry | `0x237d238B032E7be71aC9F76c946d940D944063f4` |
| SurePay | `0x0a4094BD5F902163829C69748A1A45Ea2dF051d1` |

- Explorer: [PayeeRegistry](https://explorer-test.qday.info/address/0x237d238B032E7be71aC9F76c946d940D944063f4) ·
  [SurePay](https://explorer-test.qday.info/address/0x0a4094BD5F902163829C69748A1A45Ea2dF051d1)
- Deploy txs: Registry
  [`0x49a90aaeff10f061c08e6eea0f507aa76f9b41eba09337d4960a9dc948dc48f7`](https://explorer-test.qday.info/tx/0x49a90aaeff10f061c08e6eea0f507aa76f9b41eba09337d4960a9dc948dc48f7) ·
  SurePay
  [`0x47ac10f592d5491170fa8f4736d92839e2c1702b334243995dda3642718d4af7`](https://explorer-test.qday.info/tx/0x47ac10f592d5491170fa8f4736d92839e2c1702b334243995dda3642718d4af7)
- Deploy cost: 0.002311515 tQDAY (2,311,515 gas @ 1 gwei). Deployer
  `0x2f5828e1775AaBaB9d94E1C00e4B5026f3c6C378` keeps 0.001221911 tQDAY.
- Bytecode of both contracts verified present on-chain (7 Dec 21:40 WIB).
  Full receipt: `DEPLOY-TESTNET.md`.

## Testing evidence

| Suite | Result | When |
|---|---|---|
| Unit tests (Foundry) | **49/49 green** — 11 kit Checkout + 12 PayeeRegistry + 26 SurePay | 6 Dec 2026 |
| Fork tests vs real tUSD8 | **7/7 green** — full EIP-3009 gasless cycle, permit path, unregistered-payee rejection, expiry refund | 7 Dec 2026 |
| Web E2E on local fork | **36/36 green** — full demo flow plus negative cases (unregistered payee blocks funding, refund after expiry, cancel) | 7 Dec 2026 |

Details: `BUILD-NOTE.md` (contracts) and `WEB-NOTE.md` (web + E2E).

## Demo flow (video script — same flow as the Demo Day pitch)

1. Sari registers as **Sari Wulandari, @sari**.
2. Sari sends a request: **25 tUSD8, Invoice #12**, design work.
3. The payer opens the payment link — big on screen:
   **"You are paying: Sari Wulandari (@sari)."** It matches the invoice, so the
   payer signs once. No gas, no tQDAY. The 25 tUSD8 is locked in escrow.
4. Sari claims it; the money lands in her wallet. Full receipt on-chain.
5. Then the negative case: an unregistered address is pasted — the screen turns
   red: "Address not registered — name cannot be verified."

## How to run it

```sh
pnpm install
make fork                 # terminal 1: anvil fork of Aevum on 127.0.0.1:8555 (chain 440050)
make deploy-surename-fork # deploy PayeeRegistry + SurePay (real tUSD8)
make deal TO=<payer> AMOUNT=100
make deal TO=<payee> AMOUNT=100
pnpm dev                  # http://localhost:3000
```

Live demo URL: not hosted — Vercel skipped by team decision on 9 Dec 2026; the demo
runs on a local fork (see 'How to run it' above) and the live contracts are linked
in 'Live deployment' above.

## Honest limitations (stated as-is, not hidden)

- **The registry is permissionless and has no admin.** Anyone can register any
  name; what it guarantees is name ↔ address consistency, not real-world
  identity. A "verified" badge issued by an attester is a recorded stretch goal,
  not a claim made today.
- **No formal audit.** Contracts use OpenZeppelin guards and are fully tested
  (see above), but this is a testnet hackathon entry, not audited code.
- **Demo video uses the local fork with MockUSD8.** The real tUSD8 faucet
  (Discord + web + official contract) has been empty/paused since 4 Dec, and the
  deployer wallet holds 0 tUSD8 despite a request posted to QDay #tech-help on
  7 Dec (no reply as of 8 Dec 18:38 WIB). The fork tests run against the real
  tUSD8 token, so the demo flow is proven against the real token — only the
  recorded demo itself runs on the fork. If real tUSD8 arrives before 11 Dec,
  the video will be re-recorded against testnet.
- **Live web deploy skipped** by team decision on 9 Dec 2026 (no hosted demo).
  The contracts are live and the UI is proven 36/36 on the fork; the submission
  remains valid without a hosted demo, with explorer links as proof of deployment.

## Why this matters for agents, not just humans

Aevum is built for humans and AI agents — and an agent can call `nameOf`
on-chain before it ever signs a payment. That one check stops an agent from
being tricked into paying an impersonator.

---

## BUIDL form — copy-paste fields (for the 11 Dec submission)

- **Project name:** SureName — Confirmation of Payee for tUSD8
- **Tagline:** Check the name before you send.
- **Short description:** On-chain payee-name registry (PayeeRegistry) + escrowed
  payment requests with gasless EIP-3009 funding (SurePay). Before money moves,
  the payer sees the payee's registered name; the name seen is recorded on-chain
  at funding (`confirmedNameHash`); if the payee is unregistered, the screen
  turns red and funding is blocked; if never claimed before expiry, the payer
  gets a full refund.
- **Repo:** https://github.com/KODAM27/surename
- **Live demo:** Not hosted — demo runs on a local fork (see 'How to run it');
  live contracts on the explorer (links above).
- **Video:** https://www.youtube.com/watch?v=w3a5WwPLY98 (recorded 9 Dec 2026, 3:28,
  Unlisted)
- **Live contracts:** PayeeRegistry
  https://explorer-test.qday.info/address/0x237d238B032E7be71aC9F76c946d940D944063f4 ·
  SurePay
  https://explorer-test.qday.info/address/0x0a4094BD5F902163829C69748A1A45Ea2dF051d1
- **Team:** @kodam27, solo.

## Still pending before submit (11 Dec, target before 12:00 WIB)

- [x] Public GitHub repo: https://github.com/KODAM27/surename (808 files pushed
      9 Dec ~20:30 WIB)
- [x] Video pitch & demo recorded 9 Dec (3:28, fork + MockUSD8) and uploaded to
      YouTube (Unlisted): https://www.youtube.com/watch?v=w3a5WwPLY98
- [x] Live demo URL: skipped by team decision 9 Dec (Vercel not used); fork demo
      is the documented fallback and does not block submission
- [x] All `[TODO]` URLs above filled — ready to submit the BUIDL on DoraHacks
