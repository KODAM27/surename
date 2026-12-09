# SureName — Deploy Testnet (QDay Aevum Testnet)

**Tanggal deploy:** 7 Des 2026 ~21:40 WIB
**Chain:** QDay Aevum Testnet, chain ID 44005
**RPC:** https://rpc-test.qday.info
**Explorer:** https://explorer-test.qday.info

## Kontrak ter-deploy

| Kontrak | Alamat | Tx hash |
|---|---|---|
| PayeeRegistry | `0x237d238B032E7be71aC9F76c946d940D944063f4` | `0x49a90aaeff10f061c08e6eea0f507aa76f9b41eba09337d4960a9dc948dc48f7` |
| SurePay | `0x0a4094BD5F902163829C69748A1A45Ea2dF051d1` | `0x47ac10f592d5491170fa8f4736d92839e2c1702b334243995dda3642718d4af7` |

Link explorer:
- PayeeRegistry: https://explorer-test.qday.info/address/0x237d238B032E7be71aC9F76c946d940D944063f4
- SurePay: https://explorer-test.qday.info/address/0x0a4094BD5F902163829C69748A1A45Ea2dF051d1
- Tx Registry: https://explorer-test.qday.info/tx/0x49a90aaeff10f061c08e6eea0f507aa76f9b41eba09337d4960a9dc948dc48f7
- Tx SurePay: https://explorer-test.qday.info/tx/0x47ac10f592d5491170fa8f4736d92839e2c1702b334243995dda3642718d4af7

## Detail deploy

- Token tUSD8: `0x456569838f1d43009A91ebA4263147Afd7233483` (6 desimal, EIP-2612 + EIP-3009)
- Deployer: `0x2f5828e1775AaBaB9d94E1C00e4B5026f3c6C378`
- Script: `contracts/script/DeployTestnet.s.sol` (forge script, legacy tx, EVM Shanghai)
- Total gas terpakai: 2.311.515 gas @ 1 gwei = 0,002311515 tQDAY
- Saldo deployer sebelum deploy: 0,003 tQDAY (klaim zalalena #1 20:17 WIB + klaim #2 manual oleh user 21:38 WIB)
- **Sisa saldo deployer sesudah deploy: 0,001221911 tQDAY**
- Bytecode kedua kontrak terverifikasi ada di chain (cast code, 7 Des 21:40 WIB).
- Broadcast receipt: `contracts/broadcast/DeployTestnet.s.sol/44005/run-latest.json`

## Catatan

- Klaim zalalena ke-2 via browser otomatis GAGAL 21:21–21:34 WIB (Cloudflare Turnstile tidak bisa dilewati, 8 percobaan); klaim berhasil dilakukan manual oleh user di Chrome-nya 21:38 WIB.
- Faucet resmi QDay tetap kosong + paused; faucet Discord tetap kosong. Deployer tUSD8 masih 0 — E2E token asli tetap menunggu tUSD8.
