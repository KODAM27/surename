"use client";

import { registryAbi, txUrl } from "@aevum-kit/aevum";
import Link from "next/link";
import { useEffect, useState } from "react";
import { type Hash } from "viem";
import { useAccount, useConfig, useReadContract } from "wagmi";
import { readContract, waitForTransactionReceipt, writeContract } from "wagmi/actions";
import { useNetwork } from "@/lib/network";
import { explain } from "@/lib/errors";
import { short } from "@/lib/order";

type Phase = "idle" | "working" | "done" | "error";

const HANDLE_RE = /^[a-z0-9_]{3,24}$/;

export default function RegisterPage() {
  const { net } = useNetwork();
  const appChain = net.chain;
  const registryAddress = net.registry;
  const hasExplorer = net.hasExplorer;
  const config = useConfig();
  const { address, isConnected, chainId } = useAccount();
  const onChain = isConnected && chainId === appChain.id;

  const [name, setName] = useState("");
  const [handle, setHandle] = useState("");
  const [newName, setNewName] = useState("");
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<string | null>(null);
  const [txHash, setTxHash] = useState<Hash | null>(null);
  const [confirmRelease, setConfirmRelease] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  const registered = useReadContract({
    address: registryAddress,
    abi: registryAbi,
    functionName: "isRegistered",
    args: address ? [address] : undefined,
    chainId: appChain.id,
    query: { enabled: onChain && Boolean(registryAddress) && Boolean(address), refetchInterval: refreshKey ? 2000 : false },
  });
  const currentName = useReadContract({
    address: registryAddress,
    abi: registryAbi,
    functionName: "nameOf",
    args: address ? [address] : undefined,
    chainId: appChain.id,
    query: { enabled: onChain && Boolean(registryAddress) && registered.data === true },
  });
  const currentHandle = useReadContract({
    address: registryAddress,
    abi: registryAbi,
    functionName: "handleOf",
    args: address ? [address] : undefined,
    chainId: appChain.id,
    query: { enabled: onChain && Boolean(registryAddress) && registered.data === true },
  });
  const handleOwner = useReadContract({
    address: registryAddress,
    abi: registryAbi,
    functionName: "addressOfHandle",
    args: [handle],
    chainId: appChain.id,
    query: { enabled: onChain && Boolean(registryAddress) && HANDLE_RE.test(handle) },
  });

  const isRegistered = registered.data === true;
  const handleTaken =
    HANDLE_RE.test(handle) && handleOwner.data !== undefined && handleOwner.data !== "0x0000000000000000000000000000000000000000";
  const nameValid = name.trim().length >= 1 && name.trim().length <= 64;
  const canRegister = onChain && Boolean(registryAddress) && nameValid && HANDLE_RE.test(handle) && !handleTaken && phase !== "working";
  const canUpdate = onChain && Boolean(registryAddress) && newName.trim().length >= 1 && newName.trim().length <= 64 && phase !== "working";

  // Refresh the reads once after a tx confirms (refetchInterval above only runs while refreshKey > 0).
  useEffect(() => {
    if (refreshKey === 0) return;
    const t = setTimeout(() => setRefreshKey(0), 6000);
    return () => clearTimeout(t);
  }, [refreshKey]);

  async function send(fn: () => Promise<Hash>, okMsg?: string) {
    if (!address || !registryAddress) return;
    setError(null);
    setPhase("working");
    setTxHash(null);
    try {
      const hash = await fn();
      setTxHash(hash);
      const receipt = await waitForTransactionReceipt(config, { hash, chainId: appChain.id });
      if (receipt.status !== "success") throw new Error("The transaction reverted on chain. Nothing changed.");
      setPhase("done");
      setRefreshKey((k) => k + 1);
      void registered.refetch();
      void currentName.refetch();
      void currentHandle.refetch();
      if (okMsg) setError(null);
    } catch (e) {
      setError(explain(e));
      setPhase("error");
    }
  }

  async function onRegister() {
    if (!address || !registryAddress) return;
    // Final availability check right before sending (the live read above can lag).
    const owner = await readContract(config, {
      address: registryAddress,
      abi: registryAbi,
      functionName: "addressOfHandle",
      args: [handle],
      chainId: appChain.id,
    });
    if (owner !== "0x0000000000000000000000000000000000000000") {
      setError("That handle was just taken. Pick another one.");
      setPhase("error");
      return;
    }
    await send(() =>
      writeContract(config, {
        account: address,
        address: registryAddress,
        abi: registryAbi,
        functionName: "register",
        args: [name.trim(), handle],
        chainId: appChain.id,
      }),
    );
  }

  async function onUpdateName() {
    if (!address || !registryAddress) return;
    await send(() =>
      writeContract(config, {
        account: address,
        address: registryAddress,
        abi: registryAbi,
        functionName: "updateDisplayName",
        args: [newName.trim()],
        chainId: appChain.id,
      }),
    );
  }

  async function onRelease() {
    if (!address || !registryAddress) return;
    setConfirmRelease(false);
    await send(() =>
      writeContract(config, {
        account: address,
        address: registryAddress,
        abi: registryAbi,
        functionName: "release",
        chainId: appChain.id,
      }),
    );
  }

  return (
    <main className="shell">
      <div className="page-head">
        <div>
          <p className="eyebrow">SureName · Identity</p>
          <h1>Register your name</h1>
          <p className="lede">
            One address holds one display name and one unique handle. Payers see this name before they send you tUSD8 — it is the
            Confirmation of Payee.
          </p>
        </div>
      </div>

      {!registryAddress ? (
        <div className="card empty">
          No PayeeRegistry configured for {net.label}. Set <code>NEXT_PUBLIC_REGISTRY_{net.key.toUpperCase()}</code> in{" "}
          <code>web/.env.local</code>.
        </div>
      ) : !isConnected ? (
        <div className="card empty">Connect a wallet to register a name.</div>
      ) : !onChain ? (
        <div className="card empty">
          Your wallet is on another network. Switch to {appChain.name} ({appChain.id}) to register.
        </div>
      ) : registered.isLoading ? (
        <div className="card empty">Reading the registry…</div>
      ) : isRegistered ? (
        <div className="grid-2">
          <section className="card stack">
            <h2>Your registered name</h2>
            <dl className="kv">
              <dt>Display name</dt>
              <dd>{currentName.data ?? "—"}</dd>
              <dt>Handle</dt>
              <dd>@{currentHandle.data ?? "—"}</dd>
              <dt>Address</dt>
              <dd>{address ? short(address) : "—"}</dd>
              <dt>Registry</dt>
              <dd>{short(registryAddress)}</dd>
            </dl>
            <p className="fine">Payers see this name on the pay screen before they fund a request from you.</p>
          </section>

          <section className="card stack">
            <h2>Change display name</h2>
            <p className="sub">The handle stays bound to your address; only the name changes.</p>
            <label className="fine" htmlFor="new-name">
              New display name (1–64 characters)
            </label>
            <input id="new-name" className="field" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Sari Wulandari" maxLength={64} />
            <button type="button" className="btn" disabled={!canUpdate} onClick={onUpdateName}>
              {phase === "working" ? "Check your wallet…" : "Update name"}
            </button>

            <div className="rule" />
            <h2>Release your name</h2>
            <p className="sub">Frees the handle for anyone else to claim. Your pending requests can no longer be funded afterwards.</p>
            {confirmRelease ? (
              <div className="row">
                <button type="button" className="btn warn" disabled={phase === "working"} onClick={onRelease}>
                  Yes, release it
                </button>
                <button type="button" className="btn ghost" onClick={() => setConfirmRelease(false)}>
                  Keep it
                </button>
              </div>
            ) : (
              <button type="button" className="btn ghost" onClick={() => setConfirmRelease(true)}>
                Release name &amp; handle
              </button>
            )}
          </section>
        </div>
      ) : (
        <section className="card stack" style={{ maxWidth: 560 }}>
          <h2>Claim a name</h2>
          <p className="sub">Registration is permissionless — no admin, no approval. The handle is unique across the whole registry.</p>
          <label className="fine" htmlFor="display-name">
            Display name (1–64 characters)
          </label>
          <input id="display-name" className="field" value={name} onChange={(e) => setName(e.target.value)} placeholder="Sari Wulandari" maxLength={64} />
          <label className="fine" htmlFor="handle">
            Handle (3–24 characters: a–z, 0–9, _)
          </label>
          <input
            id="handle"
            className="field"
            value={handle}
            onChange={(e) => setHandle(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ""))}
            placeholder="sari"
            maxLength={24}
          />
          {HANDLE_RE.test(handle) && (
            <p className="fine" style={{ color: handleTaken ? "var(--bad)" : "var(--good)" }}>
              {handleTaken ? `@${handle} is taken.` : `@${handle} is available.`}
            </p>
          )}
          {name && !nameValid && <p className="fine" style={{ color: "var(--bad)" }}>The display name must be 1–64 characters.</p>}
          {error && (
            <div className="notice bad" role="alert">
              <strong>Registration didn&apos;t go through</strong>
              <span>{error}</span>
            </div>
          )}
          {phase === "done" && txHash && (
            <div className="notice good" role="status">
              <strong>
                Registered as {name.trim()} (@{handle})
              </strong>
              <span className="row-between">
                <Link href="/request">Create a payment request →</Link>
                {hasExplorer && (
                  <a href={txUrl(txHash)} target="_blank" rel="noreferrer">
                    Explorer
                  </a>
                )}
              </span>
            </div>
          )}
          <button type="button" className="btn big block" disabled={!canRegister} onClick={onRegister}>
            {phase === "working" ? "Check your wallet…" : `Register @${handle || "…"}`}
          </button>
          <p className="fine">Registration costs a little gas in tQDAY. The name and handle are stored on-chain, in public.</p>
        </section>
      )}

      {isRegistered && error && (
        <div className="notice bad" role="alert" style={{ marginTop: 20 }}>
          <strong>That didn&apos;t go through</strong>
          <span>{error}</span>
        </div>
      )}
      {isRegistered && phase === "done" && txHash && (
        <div className="notice good" role="status" style={{ marginTop: 20 }}>
          <strong>Done — confirmed on chain.</strong>
          {hasExplorer && (
            <a href={txUrl(txHash)} target="_blank" rel="noreferrer">
              View transaction
            </a>
          )}
        </div>
      )}
    </main>
  );
}
