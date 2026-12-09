# SureName — Confirmation of Payee for tUSD8

**Check the name before you send.** SureName is an entry for the
[Aevum Builder Challenge #1](https://dorahacks.io/hackathon/qday/detail)
(DoraHacks, QDay Aevum testnet): an on-chain payee-name registry
(`PayeeRegistry`) plus escrowed payment requests (`SurePay`) with gasless
EIP-3009 funding. Before money moves, the payer sees the payee's registered
name — *"You are paying: Sari Wulandari (@sari)"* — and the exact name is
recorded on-chain when the payment is funded.

Based on the [Aevum Starter Kit](https://github.com/qday-io/aevum-starter-kit)
(MIT, PQA Labs). See `LICENSE` and `NOTICE.md`.

## Layout

- `contracts/` — Foundry: `PayeeRegistry.sol`, `SurePay.sol` (+ kit `Checkout.sol`
  kept for reference/tests), `script/DeploySurePay.s.sol`.
- `web/` — Next.js 16 app: Setup, Register, Request, Pay (CoP screen),
  My requests, Receipts, gasless relayer (`/api/relay`).
- `packages/aevum/` — chain config, ABIs, EIP-3009 helpers, log chunking.
- `WEB-PLAN.md` — implementation plan; `WEB-NOTE.md` — run notes + E2E results.

## Quickstart (local fork)

```sh
pnpm install
make fork                 # terminal 1: anvil fork of Aevum on 127.0.0.1:8555 (chain 440050)
make deploy-surename-fork # deploy PayeeRegistry + SurePay (real tUSD8)
make deal TO=<payer> AMOUNT=100
make deal TO=<payee> AMOUNT=100
# fill web/.env.local with the printed Registry/SurePay addresses + deploy block
pnpm dev                  # http://localhost:3000
```

## Testnet deploy — LIVE (7 Dec 2026 ~21:40 WIB)

QDay Aevum Testnet, chain ID 44005, RPC https://rpc-test.qday.info,
explorer https://explorer-test.qday.info.

| Contract | Address |
|---|---|
| PayeeRegistry | `0x237d238B032E7be71aC9F76c946d940D944063f4` |
| SurePay | `0x0a4094BD5F902163829C69748A1A45Ea2dF051d1` |
| tUSD8 (real) | `0x456569838f1d43009A91ebA4263147Afd7233483` |

Explorer links: [PayeeRegistry](https://explorer-test.qday.info/address/0x237d238B032E7be71aC9F76c946d940D944063f4) ·
[SurePay](https://explorer-test.qday.info/address/0x0a4094BD5F902163829C69748A1A45Ea2dF051d1).
Deploy cost 0.002311515 tQDAY; deployer `0x2f58…C378` keeps 0.001221911 tQDAY.
Full receipt: `DEPLOY-TESTNET.md`.

## Status

- Contracts: unit tests 49/49 green, fork tests vs real tUSD8 7/7 green (7 Dec 2026).
- Contracts deployed live on testnet 44005 (7 Dec 2026, see above).
- Web UI: complete, E2E 36/36 green on the local fork — see `WEB-NOTE.md`.
  Live web deploy + E2E against real testnet still pending (needs hosting +
  a funded testnet relayer wallet); demo video is recorded against the fork
  with MockUSD8 until real tUSD8 is available.
