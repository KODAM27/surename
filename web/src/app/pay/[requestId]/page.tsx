"use client";

import { authorizationWindow, erc20Abi, registryAbi, surePayAbi, surePayTypedData, txUrl } from "@aevum-kit/aevum";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { formatUnits, isHex, parseSignature, type Hash, type Hex } from "viem";
import { useAccount, useConfig, useReadContract, useReadContracts } from "wagmi";
import { readContract, signTypedData, waitForTransactionReceipt, writeContract } from "wagmi/actions";
import { CheckIcon } from "@/components/Icons";
import { useToken } from "@/components/useToken";
import { useNetwork } from "@/lib/network";
import { explain } from "@/lib/errors";
import { requestLabel, requestStatusLabel, short } from "@/lib/order";

type Mode = "gasless" | "standard";
type Phase = "idle" | "working" | "done" | "error";

const ZERO = "0x0000000000000000000000000000000000000000";

/** EIP-2612 Permit — tUSD8 / MockUSD8 both use domain name "tUSD8", version "2". */
const permitAbi = [
  "function nonces(address owner) view returns (uint256)",
  "function DOMAIN_SEPARATOR() view returns (bytes32)",
] as const;
const permitTypes = {
  Permit: [
    { name: "owner", type: "address" },
    { name: "spender", type: "address" },
    { name: "value", type: "uint256" },
    { name: "nonce", type: "uint256" },
    { name: "deadline", type: "uint256" },
  ],
} as const;

const FUND_STEPS: Record<Mode, { title: string; who: string }[]> = {
  gasless: [
    { title: "Sign funding authorization", who: "EIP-3009 · your wallet signs, no gas" },
    { title: "Relayer submits transaction", who: "fundWithAuthorization · the relayer pays gas" },
    { title: "Confirmed on Aevum", who: "The escrow now holds the funds" },
  ],
  standard: [
    { title: "Sign permit", who: "EIP-2612 · your wallet signs, no gas" },
    { title: "Fund request", who: "fundWithPermit · you pay gas" },
    { title: "Confirmed on Aevum", who: "The escrow now holds the funds" },
  ],
};

export default function PayPage() {
  const { net } = useNetwork();
  const appChain = net.chain;
  const registryAddress = net.registry;
  const surePayAddress = net.surePay;
  const hasExplorer = net.hasExplorer;
  const config = useConfig();
  const { address, isConnected, chainId } = useAccount();
  const onChain = isConnected && chainId === appChain.id;
  const token = useToken();

  const params = useParams<{ requestId: string }>();
  const search = useSearchParams();
  const requestId = params.requestId;
  const validId = isHex(requestId) && requestId.length === 66;
  const memoParam = search.get("memo") ?? "";

  const [mode, setMode] = useState<Mode>("gasless");
  const [step, setStep] = useState(0);
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<string | null>(null);
  const [txHash, setTxHash] = useState<Hash | null>(null);
  const [block, setBlock] = useState<bigint | null>(null);
  const [nameChecked, setNameChecked] = useState(false);
  const [memo, setMemo] = useState(memoParam);
  const [actionDone, setActionDone] = useState<string | null>(null);

  // Memo also lives in localStorage (set by /request on the payee's machine).
  useEffect(() => {
    if (memoParam) return;
    try {
      const saved = localStorage.getItem(`surename:memo:${requestId}`);
      if (saved) setMemo(saved);
    } catch {
      // Storage can be blocked. No memo is fine.
    }
  }, [memoParam, requestId]);

  const request = useReadContract({
    address: surePayAddress,
    abi: surePayAbi,
    functionName: "requestOf",
    args: validId ? [requestId as Hex] : undefined,
    chainId: appChain.id,
    query: { enabled: validId && Boolean(surePayAddress), refetchInterval: phase === "done" ? 2000 : false },
  });
  const req = request.data;
  const exists = Boolean(req && req.payee !== ZERO);
  const payee = req?.payee as Hex | undefined;
  const payer = req?.payer as Hex | undefined;
  const amount = req?.amount ?? 0n;
  const status = req?.status ?? 0;
  const expiresAt = req ? Number(req.expiresAt) : 0;
  const expired = expiresAt > 0 && Date.now() / 1000 > expiresAt;

  const names = useReadContracts({
    contracts:
      payee && registryAddress
        ? [
            { address: registryAddress, abi: registryAbi, functionName: "nameOf", args: [payee], chainId: appChain.id },
            { address: registryAddress, abi: registryAbi, functionName: "handleOf", args: [payee], chainId: appChain.id },
          ]
        : [],
    query: { enabled: Boolean(payee && registryAddress) },
  });
  const payeeName = (names.data?.[0]?.result as string | undefined) ?? "";
  const payeeHandle = (names.data?.[1]?.result as string | undefined) ?? "";
  const nameVerified = payeeName.length > 0;

  const balance = useReadContract({
    address: token.address,
    abi: erc20Abi,
    functionName: "balanceOf",
    args: address ? [address] : undefined,
    chainId: appChain.id,
    query: { enabled: onChain && Boolean(token.address) },
  });
  const escrowBal = useReadContract({
    address: token.address,
    abi: erc20Abi,
    functionName: "balanceOf",
    args: surePayAddress ? [surePayAddress] : undefined,
    chainId: appChain.id,
    query: { enabled: Boolean(token.address && surePayAddress) && status === 1 },
  });

  const relay = useQuery({
    queryKey: ["relay-status", appChain.id],
    queryFn: async () => (await fetch(`/api/relay?chainId=${appChain.id}`)).json() as Promise<{ enabled: boolean; relayer: string | null }>,
  });
  const gaslessAvailable = relay.data?.enabled ?? false;
  useEffect(() => {
    if (relay.data) setMode(relay.data.enabled ? "gasless" : "standard");
  }, [relay.data]);

  const isPayer = address !== undefined && payer !== undefined && address.toLowerCase() === payer.toLowerCase();
  const isPayee = address !== undefined && payee !== undefined && address.toLowerCase() === payee.toLowerCase();
  const busy = phase === "working";
  const enoughBalance = balance.data === undefined || balance.data >= amount;

  // Funding is only possible while Pending, by the payer, with a verified name and the checkbox ticked.
  const canFund =
    exists &&
    status === 0 &&
    !expired &&
    isPayer &&
    nameVerified &&
    nameChecked &&
    onChain &&
    Boolean(surePayAddress && token.address) &&
    enoughBalance &&
    !busy &&
    (mode === "standard" || gaslessAvailable);

  async function fundGasless() {
    if (!address || !surePayAddress || !token.address || !validId) return;
    const nonce = await readContract(config, {
      address: surePayAddress,
      abi: surePayAbi,
      functionName: "authorizationNonce",
      args: [requestId as Hex],
      chainId: appChain.id,
    });
    const { validAfter, validBefore } = authorizationWindow(600);
    const signature = await signTypedData(config, {
      account: address,
      ...surePayTypedData(appChain.id, token.address, { from: address, to: surePayAddress, value: amount, validAfter, validBefore, nonce }),
    });
    setStep(1);
    const res = await fetch("/api/relay", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chainId: appChain.id,
        requestId,
        from: address,
        amount: amount.toString(),
        validAfter: validAfter.toString(),
        validBefore: validBefore.toString(),
        signature,
      }),
    });
    const data = (await res.json()) as { hash?: Hash; error?: string };
    if (!res.ok || !data.hash) throw new Error(data.error ?? "The relayer didn't accept the funding.");
    setTxHash(data.hash);
    setStep(2);
    return data.hash;
  }

  async function fundStandard() {
    if (!address || !surePayAddress || !token.address || !validId) return;
    const nonce = (await readContract(config, {
      address: token.address,
      abi: permitAbi,
      functionName: "nonces",
      args: [address],
      chainId: appChain.id,
    })) as bigint;
    const deadline = BigInt(Math.floor(Date.now() / 1000) + 600);
    const signature = await signTypedData(config, {
      account: address,
      domain: { name: "tUSD8", version: "2", chainId: appChain.id, verifyingContract: token.address },
      types: permitTypes,
      primaryType: "Permit",
      message: { owner: address, spender: surePayAddress, value: amount, nonce, deadline },
    });
    const { v, r, s, yParity } = parseSignature(signature);
    const vNum = v !== undefined ? Number(v) : 27 + (yParity ?? 0);
    setStep(1);
    const hash = await writeContract(config, {
      account: address,
      address: surePayAddress,
      abi: surePayAbi,
      functionName: "fundWithPermit",
      args: [requestId as Hex, deadline, vNum, r, s],
      chainId: appChain.id,
    });
    setTxHash(hash);
    setStep(2);
    return hash;
  }

  async function onFund() {
    setError(null);
    setPhase("working");
    setStep(0);
    try {
      const hash = mode === "gasless" ? await fundGasless() : await fundStandard();
      if (!hash) throw new Error("Connect your wallet first.");
      const receipt = await waitForTransactionReceipt(config, { hash, chainId: appChain.id });
      if (receipt.status !== "success") throw new Error("The transaction reverted on chain. Nothing was charged.");
      setBlock(receipt.blockNumber);
      setStep(3);
      setPhase("done");
      setActionDone("funded");
      void request.refetch();
      void escrowBal.refetch();
      void balance.refetch();
    } catch (e) {
      setError(explain(e));
      setPhase("error");
    }
  }

  async function act(fn: "claim" | "refund" | "cancel") {
    if (!address || !surePayAddress || !validId) return;
    setError(null);
    setPhase("working");
    setActionDone(null);
    try {
      const hash = await writeContract(config, {
        account: address,
        address: surePayAddress,
        abi: surePayAbi,
        functionName: fn,
        args: [requestId as Hex],
        chainId: appChain.id,
      });
      setTxHash(hash);
      const receipt = await waitForTransactionReceipt(config, { hash, chainId: appChain.id });
      if (receipt.status !== "success") throw new Error("The transaction reverted on chain. Nothing changed.");
      setBlock(receipt.blockNumber);
      setPhase("done");
      setActionDone(fn === "claim" ? "claimed" : fn === "refund" ? "refunded" : "cancelled");
      void request.refetch();
      void balance.refetch();
    } catch (e) {
      setError(explain(e));
      setPhase("error");
    }
  }

  const fundCta = (() => {
    if (!isConnected) return "Connect a wallet to fund";
    if (!onChain) return "Switch network to fund";
    if (!exists) return "Request not found";
    if (status !== 0) return `Request is ${requestStatusLabel(status).toLowerCase()}`;
    if (expired) return "Request expired";
    if (!isPayer) return "Only the payer can fund this request";
    if (!nameVerified) return "Payee name cannot be verified";
    if (!nameChecked) return "Tick the name check to continue";
    if (phase === "done") return "Funded";
    if (phase === "error") return mode === "gasless" ? "Sign again" : "Try again";
    if (busy) return ["Check your wallet…", mode === "gasless" ? "Waiting for relayer…" : "Check your wallet…", "Confirming…"][step] ?? "Working…";
    return mode === "gasless"
      ? `Sign & fund ${formatUnits(amount, token.decimals)} ${token.symbol}`
      : `Sign permit & fund ${formatUnits(amount, token.decimals)} ${token.symbol}`;
  })();

  if (!validId) {
    return (
      <main className="shell">
        <h1>Request not found</h1>
        <p className="lede">That request id isn&apos;t valid. Request ids are 32-byte hex values (0x + 64 characters).</p>
      </main>
    );
  }

  return (
    <main className="shell">
      <div className="page-head">
        <div>
          <p className="eyebrow">SureName · Pay</p>
          <h1>Request {requestLabel(requestId as Hex)}</h1>
          <p className="lede">Check the name before you send. The amount moves into escrow until the payee claims it.</p>
        </div>
        {exists && <span className={`status-pill ${status === 2 ? "good" : status === 0 ? "warn" : ""}`}>{requestStatusLabel(status)}</span>}
      </div>

      {!surePayAddress ? (
        <div className="card empty">
          No SurePay configured for {net.label}. Set <code>NEXT_PUBLIC_SUREPAY_{net.key.toUpperCase()}</code> in{" "}
          <code>web/.env.local</code>.
        </div>
      ) : request.isLoading ? (
        <div className="card empty">Reading the request from the chain…</div>
      ) : !exists ? (
        <div className="card empty">
          No request with this id exists on {appChain.name}. Check the link, or the request may live on another network.
        </div>
      ) : (
        <div className="grid-2">
          <section className="card stack">
            {nameVerified ? (
              <div className="notice good" role="status">
                <strong style={{ fontSize: 20 }}>
                  You are paying: {payeeName} (@{payeeHandle})
                </strong>
                <span>This name is registered on-chain for {short(payee ?? "")}.</span>
              </div>
            ) : (
              <div className="notice bad" role="alert">
                <strong>Address not registered — name cannot be verified</strong>
                <span>
                  {short(payee ?? "")} has no registered name in PayeeRegistry. Do not fund this request until the payee registers — the
                  contract will refuse it too.
                </span>
              </div>
            )}

            <div className="lines">
              <div className="line" style={{ alignItems: "baseline" }}>
                <span style={{ fontWeight: 600 }}>Amount</span>
                <span className="total">
                  {formatUnits(amount, token.decimals)} <small>{token.symbol}</small>
                </span>
              </div>
              {memo && (
                <div className="line">
                  <span>Memo (off-chain)</span>
                  <span>{memo}</span>
                </div>
              )}
              <div className="line muted">
                <span>Payee</span>
                <span className="mono">{short(payee ?? "")}</span>
              </div>
              <div className="line muted">
                <span>Payer</span>
                <span className="mono">{short(payer ?? "")}</span>
              </div>
              <div className="line muted">
                <span>Expires</span>
                <span>{expiresAt ? new Date(expiresAt * 1000).toLocaleString() : "—"}</span>
              </div>
              {status === 1 && escrowBal.data !== undefined && (
                <div className="line muted">
                  <span>In escrow (SurePay balance)</span>
                  <span className="num">
                    {formatUnits(escrowBal.data, token.decimals)} {token.symbol}
                  </span>
                </div>
              )}
            </div>

            {status === 0 && isPayer && (
              <label style={{ display: "flex", gap: 10, alignItems: "flex-start", fontSize: 14, color: "var(--text-2)" }}>
                <input type="checkbox" checked={nameChecked} onChange={(e) => setNameChecked(e.target.checked)} disabled={!nameVerified} />
                <span>
                  I checked the name matches the invoice: <strong>{payeeName}</strong>
                  {payeeHandle ? ` (@${payeeHandle})` : ""}.
                </span>
              </label>
            )}

            {status === 0 && !enoughBalance && isPayer && (
              <div className="notice warn" role="status">
                <strong>Not enough {token.symbol}</strong>
                <span>
                  This request needs {formatUnits(amount, token.decimals)} {token.symbol}. See the <Link href="/">Setup</Link> page for how to
                  get test tokens.
                </span>
              </div>
            )}

            {error && (
              <div className="notice bad" role="alert">
                <strong>That didn&apos;t go through</strong>
                <span>{error}</span>
              </div>
            )}

            {phase === "done" && actionDone === "funded" && txHash && (
              <div className="notice good" role="status">
                <div className="row-between">
                  <strong>
                    Funded {formatUnits(amount, token.decimals)} {token.symbol}
                    {block !== null ? ` · confirmed in block ${block.toLocaleString("en-US")}` : ""}
                  </strong>
                  <Link href={`/receipts/${requestId}?tx=${txHash}&chain=${appChain.id}`}>View receipt</Link>
                </div>
              </div>
            )}
            {phase === "done" && actionDone && actionDone !== "funded" && txHash && (
              <div className="notice good" role="status">
                <div className="row-between">
                  <strong>Request {actionDone}.</strong>
                  <Link href={`/receipts/${requestId}?tx=${txHash}&chain=${appChain.id}`}>View receipt</Link>
                </div>
              </div>
            )}
          </section>

          <section className="card stack">
            {status === 0 ? (
              <>
                <div className="modes" role="radiogroup" aria-label="Funding mode">
                  {(
                    [
                      { id: "gasless", title: "Gasless", tag: "EIP-3009", desc: gaslessAvailable ? "Sign once. A relayer submits it. You need no tQDAY." : "Off: set RELAYER_PRIVATE_KEY in web/.env.local to enable." },
                      { id: "standard", title: "Standard", tag: "EIP-2612 permit", desc: "Sign a permit, then fund in one transaction. You pay gas in tQDAY." },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      role="radio"
                      className="mode"
                      aria-checked={mode === m.id}
                      disabled={busy || (m.id === "gasless" && !gaslessAvailable)}
                      onClick={() => {
                        setMode(m.id);
                        setPhase("idle");
                        setStep(0);
                        setError(null);
                      }}
                    >
                      <span className="mode-top">
                        {m.title}
                        <span className="tag">{m.tag}</span>
                      </span>
                      <span className="mode-desc">{m.desc}</span>
                    </button>
                  ))}
                </div>

                <ol className="steps">
                  {FUND_STEPS[mode].map((s, i) => {
                    const done = step > i;
                    const active = busy && step === i;
                    return (
                      <li key={s.title} className={`step ${done ? "done" : active ? "active" : ""}`}>
                        <div className="step-dot">{done ? <CheckIcon /> : i + 1}</div>
                        <div className="step-body">
                          <div className="step-top">
                            <span className="step-title">{s.title}</span>
                            <span className="step-state">{done ? "Done" : active ? "In progress…" : "Waiting"}</span>
                          </div>
                          <p className="step-who">{s.who}</p>
                        </div>
                      </li>
                    );
                  })}
                </ol>

                <button type="button" className="btn big block" disabled={!canFund} onClick={onFund}>
                  {fundCta}
                </button>
                <p className="fine">
                  {mode === "gasless"
                    ? "The signature is valid for 10 minutes, for this exact amount, and only for this request."
                    : "The permit is for the exact request amount, never unlimited."}
                </p>
              </>
            ) : (
              <>
                <h2>Request {requestStatusLabel(status)}</h2>
                <p className="sub">
                  {status === 1 && "Funded — the escrow holds the amount until the payee claims it, or the payer refunds it after expiry."}
                  {status === 2 && "Claimed — the payee received the escrowed amount."}
                  {status === 3 && "Refunded — the amount went back to the payer after expiry."}
                  {status === 4 && "Cancelled — this request will never be funded."}
                </p>
                <Link className="btn secondary block" href={`/receipts/${requestId}?chain=${appChain.id}`}>
                  View receipt
                </Link>
              </>
            )}

            {status === 1 && isPayee && (
              <button type="button" className="btn big block" disabled={busy || !onChain} onClick={() => act("claim")}>
                {busy ? "Check your wallet…" : `Claim ${formatUnits(amount, token.decimals)} ${token.symbol}`}
              </button>
            )}
            {status === 1 && isPayer && expired && (
              <button type="button" className="btn big block secondary" disabled={busy || !onChain} onClick={() => act("refund")}>
                {busy ? "Check your wallet…" : `Refund ${formatUnits(amount, token.decimals)} ${token.symbol}`}
              </button>
            )}
            {status === 1 && isPayer && !expired && (
              <p className="fine">Refund opens after the request expires ({expiresAt ? new Date(expiresAt * 1000).toLocaleString() : "—"}).</p>
            )}
            {status === 0 && (isPayee || isPayer) && (
              <button type="button" className="btn ghost block" disabled={busy || !onChain} onClick={() => act("cancel")}>
                {busy ? "Check your wallet…" : "Cancel request"}
              </button>
            )}
            {status === 0 && !isPayee && !isPayer && isConnected && (
              <p className="fine">Only the payer can fund this request; only the payee or the payer can cancel it.</p>
            )}
          </section>
        </div>
      )}
    </main>
  );
}
