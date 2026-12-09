// E2E for SureName on the local fork (chain 440050), mirroring exactly what the UI does:
// register -> createRequest -> authorizationNonce + signTypedData (EIP-3009) -> POST /api/relay
// -> claim; plus Standard (EIP-2612 permit) funding, refund after expiry, cancel, and the
// unregistered-payee negative case. Run: cd web && node scripts/e2e.mjs
// Requires: `make fork` running, `make deploy-surename-fork` done, `make deal` for #1/#2,
// web/.env.local filled, `pnpm --filter web dev` running on :3000.
import {
  createPublicClient,
  createWalletClient,
  defineChain,
  encodeAbiParameters,
  http,
  keccak256,
  parseAbi,
  parseEventLogs,
  parseUnits,
  formatUnits,
  toHex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";

const FORK_RPC = "http://127.0.0.1:8555";
const APP = "http://localhost:3000";
const REGISTRY = "0xd0857cb89fa857dea4b55dd4f9bbe128bab1c00a";
const SUREPAY = "0xD12DEC58EA4442c28E83BE242C76B16581CADD7D";
const TUSD8 = "0x456569838f1d43009A91ebA4263147Afd7233483";
const ZERO = "0x0000000000000000000000000000000000000000";

const fork = defineChain({
  id: 440050,
  name: "Aevum fork (local)",
  nativeCurrency: { name: "Test QDAY", symbol: "tQDAY", decimals: 18 },
  rpcUrls: { default: { http: [FORK_RPC] } },
  testnet: true,
});

const registryAbi = parseAbi([
  "function register(string displayName, string handle)",
  "function updateDisplayName(string newName)",
  "function release()",
  "function nameOf(address account) view returns (string)",
  "function handleOf(address account) view returns (string)",
  "function isRegistered(address account) view returns (bool)",
  "event PayeeRegistered(address indexed account, string handle)",
]);
const surePayAbi = parseAbi([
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
]);
const erc20Abi = parseAbi([
  "function balanceOf(address) view returns (uint256)",
  "function nonces(address owner) view returns (uint256)",
]);

// anvil default accounts (public test keys, local chain only — verified via
// `cast wallet private-key --mnemonic "test test ... junk" --mnemonic-index N`).
const accounts = {
  relayer: privateKeyToAccount("0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80"),
  payer: privateKeyToAccount("0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d"),
  payee: privateKeyToAccount("0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a"),
};
const publicClient = createPublicClient({ chain: fork, transport: http(FORK_RPC) });
const wallet = (who) => createWalletClient({ account: accounts[who], chain: fork, transport: http(FORK_RPC) });

let pass = 0;
let fail = 0;
function check(name, ok, extra = "") {
  if (ok) {
    pass++;
    console.log(`  PASS  ${name}${extra ? " — " + extra : ""}`);
  } else {
    fail++;
    console.log(`  FAIL  ${name}${extra ? " — " + extra : ""}`);
  }
}

async function rpc(method, params = []) {
  const r = await fetch(FORK_RPC, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const j = await r.json();
  if (j.error) throw new Error(`${method}: ${j.error.message}`);
  return j.result;
}

const receiveTypes = {
  ReceiveWithAuthorization: [
    { name: "from", type: "address" },
    { name: "to", type: "address" },
    { name: "value", type: "uint256" },
    { name: "validAfter", type: "uint256" },
    { name: "validBefore", type: "uint256" },
    { name: "nonce", type: "bytes32" },
  ],
};
const permitTypes = {
  Permit: [
    { name: "owner", type: "address" },
    { name: "spender", type: "address" },
    { name: "value", type: "uint256" },
    { name: "nonce", type: "uint256" },
    { name: "deadline", type: "uint256" },
  ],
};
function splitSig(sig) {
  const v = Number("0x" + sig.slice(-2));
  return { v, r: ("0x" + sig.slice(2, 66)), s: ("0x" + sig.slice(66, 130)) };
}

async function createRequest(who, payer, amount, ttlSec = 3600) {
  const salt = keccak256(toHex(crypto.getRandomValues(new Uint8Array(32))));
  const expiresAt = BigInt(Math.floor(Date.now() / 1000) + ttlSec);
  const hash = await wallet(who).writeContract({
    address: SUREPAY,
    abi: surePayAbi,
    functionName: "createRequest",
    args: [payer, amount, salt, expiresAt],
  });
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  const [ev] = parseEventLogs({ abi: surePayAbi, logs: receipt.logs, eventName: "RequestCreated" });
  const expected = keccak256(
    encodeAbiParameters(
      [{ type: "address" }, { type: "address" }, { type: "address" }, { type: "uint256" }, { type: "bytes32" }],
      [SUREPAY, accounts[who].address, payer, amount, salt],
    ),
  );
  return { id: ev.args.requestId, expected, hash };
}

async function fundGaslessViaRelay(requestId, amount) {
  const nonce = await publicClient.readContract({ address: SUREPAY, abi: surePayAbi, functionName: "authorizationNonce", args: [requestId] });
  const now = BigInt(Math.floor(Date.now() / 1000));
  const sig = await wallet("payer").signTypedData({
    domain: { name: "tUSD8", version: "2", chainId: 440050, verifyingContract: TUSD8 },
    types: receiveTypes,
    primaryType: "ReceiveWithAuthorization",
    message: { from: accounts.payer.address, to: SUREPAY, value: amount, validAfter: 0n, validBefore: now + 600n, nonce },
  });
  const res = await fetch(`${APP}/api/relay`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chainId: 440050,
      requestId,
      from: accounts.payer.address,
      amount: amount.toString(),
      validAfter: "0",
      validBefore: (now + 600n).toString(),
      signature: sig,
    }),
  });
  const data = await res.json();
  if (!res.ok || !data.hash) throw new Error(`relay rejected: ${JSON.stringify(data)}`);
  const receipt = await publicClient.waitForTransactionReceipt({ hash: data.hash });
  return { hash: data.hash, receipt };
}

async function main() {
  console.log("== SureName E2E on fork 440050 ==");
  const chainId = await publicClient.getChainId();
  check("fork chain id 440050", chainId === 440050, `got ${chainId}`);

  const bal = async (who, token = TUSD8) =>
    await publicClient.readContract({ address: token, abi: erc20Abi, functionName: "balanceOf", args: [accounts[who].address] });
  check("payer has tUSD8", (await bal("payer")) >= parseUnits("25", 6));
  check("payee has tUSD8", (await bal("payee")) >= parseUnits("1", 6));

  // Relay status endpoint (what the UI reads to enable Gasless mode).
  const relayStatus = await (await fetch(`${APP}/api/relay?chainId=440050`)).json();
  check("relayer enabled on fork", relayStatus.enabled === true, `relayer=${relayStatus.relayer}`);

  // 1. Setup page renders.
  const home = await fetch(`${APP}/`);
  check("GET / 200", home.status === 200);

  // 2. Register payee: Sari Wulandari @sari.
  console.log("-- register --");
  const regHash = await wallet("payee").writeContract({
    address: REGISTRY, abi: registryAbi, functionName: "register", args: ["Sari Wulandari", "sari"],
  });
  await publicClient.waitForTransactionReceipt({ hash: regHash });
  const [name, handle, isReg] = await Promise.all([
    publicClient.readContract({ address: REGISTRY, abi: registryAbi, functionName: "nameOf", args: [accounts.payee.address] }),
    publicClient.readContract({ address: REGISTRY, abi: registryAbi, functionName: "handleOf", args: [accounts.payee.address] }),
    publicClient.readContract({ address: REGISTRY, abi: registryAbi, functionName: "isRegistered", args: [accounts.payee.address] }),
  ]);
  check("payee registered", isReg === true);
  check("nameOf = Sari Wulandari", name === "Sari Wulandari", name);
  check("handleOf = sari", handle === "sari", handle);

  // 3. Create request #1: 25 tUSD8, memo "Invoice #12 — desain logo".
  console.log("-- request #1 (25 tUSD8, gasless fund -> claim) --");
  const amount = parseUnits("25", 6);
  const r1 = await createRequest("payee", accounts.payer.address, amount);
  check("request id matches computed id", r1.id === r1.expected, r1.id);
  const req1 = await publicClient.readContract({ address: SUREPAY, abi: surePayAbi, functionName: "requestOf", args: [r1.id] });
  check("request #1 Pending", req1.status === 0);
  check("request #1 amount 25 tUSD8", req1.amount === amount);

  // 4. CoP data the UI shows: name + handle resolve for the payee.
  check("CoP name resolves for pay page", name === "Sari Wulandari" && handle === "sari");

  // 5. Fund gasless via the UI relayer.
  const payerBefore = await bal("payer");
  const { hash: fundHash, receipt: fundReceipt } = await fundGaslessViaRelay(r1.id, amount);
  check("relay tx succeeded", fundReceipt.status === "success", fundHash);
  const req1f = await publicClient.readContract({ address: SUREPAY, abi: surePayAbi, functionName: "requestOf", args: [r1.id] });
  check("request #1 Funded", req1f.status === 1);
  check("confirmedNameHash = keccak256('Sari Wulandari')", req1f.confirmedNameHash === keccak256(toHex("Sari Wulandari")), req1f.confirmedNameHash);
  const escrow = await publicClient.readContract({ address: TUSD8, abi: erc20Abi, functionName: "balanceOf", args: [SUREPAY] });
  check("escrow holds 25 tUSD8", escrow === amount, formatUnits(escrow, 6));
  const payerAfter = await bal("payer");
  check("payer debited exactly 25 tUSD8", payerBefore - payerAfter === amount);

  // 6. Claim as payee.
  const payeeBefore = await bal("payee");
  const claimHash = await wallet("payee").writeContract({ address: SUREPAY, abi: surePayAbi, functionName: "claim", args: [r1.id] });
  const claimReceipt = await publicClient.waitForTransactionReceipt({ hash: claimHash });
  check("claim tx succeeded", claimReceipt.status === "success");
  const req1c = await publicClient.readContract({ address: SUREPAY, abi: surePayAbi, functionName: "requestOf", args: [r1.id] });
  check("request #1 Claimed", req1c.status === 2);
  const payeeAfter = await bal("payee");
  check("payee credited exactly 25 tUSD8", payeeAfter - payeeBefore === amount);

  // 7. Standard mode (EIP-2612 permit): request #2, fundWithPermit directly as payer.
  console.log("-- request #2 (Standard / permit funding) --");
  const r2 = await createRequest("payee", accounts.payer.address, parseUnits("10", 6));
  const nonce2 = await publicClient.readContract({ address: TUSD8, abi: erc20Abi, functionName: "nonces", args: [accounts.payer.address] });
  const deadline = BigInt(Math.floor(Date.now() / 1000) + 600);
  const permitSig = await wallet("payer").signTypedData({
    domain: { name: "tUSD8", version: "2", chainId: 440050, verifyingContract: TUSD8 },
    types: permitTypes,
    primaryType: "Permit",
    message: { owner: accounts.payer.address, spender: SUREPAY, value: parseUnits("10", 6), nonce: nonce2, deadline },
  });
  const { v, r, s } = splitSig(permitSig);
  const fund2Hash = await wallet("payer").writeContract({
    address: SUREPAY, abi: surePayAbi, functionName: "fundWithPermit", args: [r2.id, deadline, v, r, s],
  });
  const fund2Receipt = await publicClient.waitForTransactionReceipt({ hash: fund2Hash });
  check("fundWithPermit tx succeeded", fund2Receipt.status === "success");
  const req2 = await publicClient.readContract({ address: SUREPAY, abi: surePayAbi, functionName: "requestOf", args: [r2.id] });
  check("request #2 Funded via permit", req2.status === 1);

  // 8. Refund after expiry: request #3, short expiry, fund, warp time, refund.
  console.log("-- request #3 (refund after expiry) --");
  const r3 = await createRequest("payee", accounts.payer.address, parseUnits("5", 6), 30);
  await fundGaslessViaRelay(r3.id, parseUnits("5", 6));
  await rpc("anvil_increaseTime", [120]);
  await rpc("anvil_mine", []);
  const payerBefore3 = await bal("payer");
  const refundHash = await wallet("payer").writeContract({ address: SUREPAY, abi: surePayAbi, functionName: "refund", args: [r3.id] });
  const refundReceipt = await publicClient.waitForTransactionReceipt({ hash: refundHash });
  check("refund tx succeeded", refundReceipt.status === "success");
  const req3 = await publicClient.readContract({ address: SUREPAY, abi: surePayAbi, functionName: "requestOf", args: [r3.id] });
  check("request #3 Refunded", req3.status === 3);
  check("payer got 5 tUSD8 back", (await bal("payer")) - payerBefore3 === parseUnits("5", 6));

  // 9. Cancel: request #4, cancel as payee.
  console.log("-- request #4 (cancel) --");
  const r4 = await createRequest("payee", accounts.payer.address, parseUnits("1", 6));
  const cancelHash = await wallet("payee").writeContract({ address: SUREPAY, abi: surePayAbi, functionName: "cancel", args: [r4.id] });
  await publicClient.waitForTransactionReceipt({ hash: cancelHash });
  const req4 = await publicClient.readContract({ address: SUREPAY, abi: surePayAbi, functionName: "requestOf", args: [r4.id] });
  check("request #4 Cancelled", req4.status === 4);

  // 10. Negative case: request #5, then payee releases name -> nameOf "" and funding reverts.
  console.log("-- request #5 (unregistered payee negative case) --");
  const r5 = await createRequest("payee", accounts.payer.address, parseUnits("7", 6));
  const relHash = await wallet("payee").writeContract({ address: REGISTRY, abi: registryAbi, functionName: "release" });
  await publicClient.waitForTransactionReceipt({ hash: relHash });
  const nameAfter = await publicClient.readContract({ address: REGISTRY, abi: registryAbi, functionName: "nameOf", args: [accounts.payee.address] });
  check("nameOf empty after release (red banner data)", nameAfter === "", JSON.stringify(nameAfter));
  let fundReverted = false;
  try {
    await fundGaslessViaRelay(r5.id, parseUnits("7", 6));
  } catch (e) {
    fundReverted = /EmptyRegisteredName|request|relayer|revert/i.test(String(e?.message ?? e));
  }
  check("funding unregistered payee reverts", fundReverted);

  // 11. Render checks: every route returns 200; pay page renders the CoP banner client-side.
  console.log("-- render checks --");
  for (const p of ["/", "/register", "/request", "/requests", "/docs", `/pay/${r1.id}`, `/receipts/${r1.id}`, `/receipts/${r2.id}`]) {
    const res = await fetch(`${APP}${p}`);
    check(`GET ${p} 200`, res.status === 200, `got ${res.status}`);
  }

  console.log(`\n== RESULT: ${pass} passed, ${fail} failed ==`);
  console.log(`requestIds: r1=${r1.id} r2=${r2.id} r3=${r3.id} r4=${r4.id} r5=${r5.id}`);
  process.exit(fail ? 1 : 0);
}

main().catch((e) => {
  console.error("E2E crashed:", e);
  process.exit(1);
});
