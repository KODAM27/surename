"use client";

import { registryAbi, surePayAbi, txUrl } from "@aevum-kit/aevum";
import Link from "next/link";
import { useState } from "react";
import { encodeAbiParameters, isAddress, keccak256, parseEventLogs, parseUnits, type Hash, type Hex } from "viem";
import { useAccount, useConfig, useReadContract } from "wagmi";
import { waitForTransactionReceipt, writeContract } from "wagmi/actions";
import { useToken } from "@/components/useToken";
import { useNetwork } from "@/lib/network";
import { explain } from "@/lib/errors";
import { newSalt, requestLabel, short } from "@/lib/order";

type Phase = "idle" | "working" | "done" | "error";

const DURATIONS = [
  { label: "15 minutes", seconds: 900 },
  { label: "1 hour", seconds: 3600 },
  { label: "6 hours", seconds: 21600 },
  { label: "24 hours", seconds: 86400 },
];

function memoKey(requestId: Hex): string {
  return `surename:memo:${requestId}`;
}

export default function RequestPage() {
  const { net } = useNetwork();
  const appChain = net.chain;
  const registryAddress = net.registry;
  const surePayAddress = net.surePay;
  const hasExplorer = net.hasExplorer;
  const config = useConfig();
  const { address, isConnected, chainId } = useAccount();
  const onChain = isConnected && chainId === appChain.id;
  const token = useToken();

  const [payer, setPayer] = useState("");
  const [amount, setAmount] = useState("25");
  const [memo, setMemo] = useState("");
  const [duration, setDuration] = useState(3600);
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<string | null>(null);
  const [txHash, setTxHash] = useState<Hash | null>(null);
  const [requestId, setRequestId] = useState<Hex | null>(null);
  const [copied, setCopied] = useState(false);

  const registered = useReadContract({
    address: registryAddress,
    abi: registryAbi,
    functionName: "isRegistered",
    args: address ? [address] : undefined,
    chainId: appChain.id,
    query: { enabled: onChain && Boolean(registryAddress) && Boolean(address) },
  });

  const payerValid = isAddress(payer);
  const amountNum = Number(amount);
  const amountValid = amount.trim() !== "" && Number.isFinite(amountNum) && amountNum > 0;
  const canCreate =
    onChain && Boolean(surePayAddress) && registered.data === true && payerValid && amountValid && phase !== "working";

  const payLink = requestId ? `/pay/${requestId}${memo.trim() ? `?memo=${encodeURIComponent(memo.trim())}` : ""}` : null;

  async function onCreate() {
    if (!address || !surePayAddress || !canCreate) return;
    setError(null);
    setPhase("working");
    setTxHash(null);
    setRequestId(null);
    try {
      const amountWei = parseUnits(amount.trim(), token.decimals);
      const salt = newSalt();
      const expiresAt = BigInt(Math.floor(Date.now() / 1000) + duration);
      // The id is deterministic (SurePay.createRequest): keccak256(abi.encode(surePay, payee, payer, amount, salt)).
      const expectedId = keccak256(
        encodeAbiParameters(
          [
            { type: "address" },
            { type: "address" },
            { type: "address" },
            { type: "uint256" },
            { type: "bytes32" },
          ],
          [surePayAddress, address, payer as Hex, amountWei, salt],
        ),
      );
      const hash = await writeContract(config, {
        account: address,
        address: surePayAddress,
        abi: surePayAbi,
        functionName: "createRequest",
        args: [payer as Hex, amountWei, salt, expiresAt],
        chainId: appChain.id,
      });
      setTxHash(hash);
      const receipt = await waitForTransactionReceipt(config, { hash, chainId: appChain.id });
      if (receipt.status !== "success") throw new Error("The transaction reverted on chain. No request was created.");
      // Confirm the id against the RequestCreated event in the receipt.
      const created = parseEventLogs({ abi: surePayAbi, logs: receipt.logs, eventName: "RequestCreated" }).find(
        (l) => l.address.toLowerCase() === surePayAddress.toLowerCase(),
      );
      const id = created?.args.requestId ?? expectedId;
      if (created && created.args.requestId !== expectedId) {
        throw new Error("The request id in the receipt doesn't match the expected id. Don't share this link.");
      }
      if (memo.trim()) {
        try {
          localStorage.setItem(memoKey(id), memo.trim());
        } catch {
          // Storage can be blocked. The ?memo= in the link still carries it.
        }
      }
      setRequestId(id);
      setPhase("done");
    } catch (e) {
      setError(explain(e));
      setPhase("error");
    }
  }

  async function copyLink() {
    if (!payLink) return;
    const url = `${window.location.origin}${payLink}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Couldn't copy to the clipboard. Copy the link from the address bar instead.");
    }
  }

  return (
    <main className="shell">
      <div className="page-head">
        <div>
          <p className="eyebrow">SureName · Payment request</p>
          <h1>Request a payment</h1>
          <p className="lede">
            Create an escrowed request for a specific payer. They open your pay link, check your registered name, and fund it — gaslessly.
          </p>
        </div>
      </div>

      {!surePayAddress ? (
        <div className="card empty">
          No SurePay configured for {net.label}. Set <code>NEXT_PUBLIC_SUREPAY_{net.key.toUpperCase()}</code> in{" "}
          <code>web/.env.local</code>.
        </div>
      ) : !isConnected ? (
        <div className="card empty">Connect a wallet to create a request.</div>
      ) : !onChain ? (
        <div className="card empty">
          Your wallet is on another network. Switch to {appChain.name} ({appChain.id}) to create a request.
        </div>
      ) : registered.isLoading ? (
        <div className="card empty">Checking your registration…</div>
      ) : registered.data !== true ? (
        <div className="card empty">
          Only a registered payee can create requests. <Link href="/register">Register your name first →</Link>
        </div>
      ) : phase === "done" && requestId ? (
        <section className="card stack" style={{ maxWidth: 640 }}>
          <div className="notice good" role="status">
            <strong>
              Request {requestLabel(requestId)} created — {amount} {token.symbol} from {short(payer)}
            </strong>
            <span>Share the pay link with your payer. It expires {new Date(Date.now() + duration * 1000).toLocaleString()}.</span>
          </div>
          <dl className="kv">
            <dt>Request id</dt>
            <dd>{requestId}</dd>
            <dt>Pay link</dt>
            <dd>{payLink}</dd>
            {memo.trim() && (
              <>
                <dt>Memo</dt>
                <dd>{memo.trim()}</dd>
              </>
            )}
            {hasExplorer && txHash && (
              <>
                <dt>Transaction</dt>
                <dd>
                  <a href={txUrl(txHash)} target="_blank" rel="noreferrer">
                    {txHash}
                  </a>
                </dd>
              </>
            )}
          </dl>
          <div className="row">
            <button type="button" className="btn" onClick={copyLink}>
              {copied ? "Copied!" : "Copy pay link"}
            </button>
            <Link className="btn secondary" href={payLink ?? "#"}>
              Open pay page
            </Link>
            <Link className="btn ghost" href="/requests">
              My requests
            </Link>
          </div>
          <button
            type="button"
            className="btn ghost"
            onClick={() => {
              setPhase("idle");
              setRequestId(null);
              setTxHash(null);
              setPayer("");
              setMemo("");
            }}
          >
            Create another request
          </button>
        </section>
      ) : (
        <section className="card stack" style={{ maxWidth: 640 }}>
          <h2>New request</h2>
          <p className="sub">
            You are the payee ({address ? short(address) : "—"}). The payer funds this request after checking your registered name.
          </p>
          <label className="fine" htmlFor="payer">
            Payer address
          </label>
          <input
            id="payer"
            className="field"
            value={payer}
            onChange={(e) => setPayer(e.target.value.trim())}
            placeholder="0x…"
            spellCheck={false}
          />
          {payer && !payerValid && <p className="fine" style={{ color: "var(--bad)" }}>That doesn&apos;t look like an address.</p>}
          <label className="fine" htmlFor="amount">
            Amount ({token.symbol})
          </label>
          <input id="amount" className="field" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))} placeholder="25" inputMode="decimal" />
          {amount && !amountValid && <p className="fine" style={{ color: "var(--bad)" }}>Enter an amount above zero.</p>}
          <label className="fine" htmlFor="memo">
            Memo (optional, off-chain — shown on the pay page, never stored in the contract)
          </label>
          <input id="memo" className="field" value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="Invoice #12 — desain logo" maxLength={120} />
          <label className="fine" htmlFor="duration">
            Expires in
          </label>
          <select id="duration" className="field" value={duration} onChange={(e) => setDuration(Number(e.target.value))}>
            {DURATIONS.map((d) => (
              <option key={d.seconds} value={d.seconds}>
                {d.label}
              </option>
            ))}
          </select>
          {error && (
            <div className="notice bad" role="alert">
              <strong>Request wasn&apos;t created</strong>
              <span>{error}</span>
            </div>
          )}
          <button type="button" className="btn big block" disabled={!canCreate} onClick={onCreate}>
            {phase === "working" ? "Check your wallet…" : `Create request for ${amount || "…"} ${token.symbol}`}
          </button>
          <p className="fine">Creating a request costs a little gas in tQDAY. The payer funds it later — gaslessly, via a signature.</p>
        </section>
      )}
    </main>
  );
}
