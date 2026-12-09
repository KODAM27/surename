"use client";

import { addressUrl, registryAbi, surePayAbi, txUrl } from "@aevum-kit/aevum";
import { keccak256, toHex } from "viem";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { formatUnits, isHash, isHex, parseEventLogs, type Hex } from "viem";
import { useReadContract, useReadContracts, useTransactionReceipt } from "wagmi";
import { useToken } from "@/components/useToken";
import { networkByChainId } from "@/lib/env";
import { useNetwork } from "@/lib/network";
import { requestLabel, requestStatusLabel } from "@/lib/order";

const ZERO = "0x0000000000000000000000000000000000000000";

export default function ReceiptPage() {
  const { net: appNet } = useNetwork();
  const params = useParams<{ requestId: string }>();
  const search = useSearchParams();
  // Receipt links carry their chain, so they still work after you switch networks.
  const net = networkByChainId(Number(search.get("chain"))) ?? appNet;
  const appChain = net.chain;
  const surePayAddress = net.surePay;
  const registryAddress = net.registry;
  const hasExplorer = net.hasExplorer;
  const requestId = params.requestId;
  const rawTx = search.get("tx");
  // Anything else in ?tx= is ignored, never shown: a receipt must not display text from the URL.
  const tx = rawTx && isHash(rawTx) ? rawTx : undefined;
  const validId = isHex(requestId) && requestId.length === 66;
  const token = useToken();

  const request = useReadContract({
    address: surePayAddress,
    abi: surePayAbi,
    functionName: "requestOf",
    args: validId ? [requestId as Hex] : undefined,
    chainId: appChain.id,
    query: { enabled: validId && Boolean(surePayAddress) },
  });
  const receipt = useTransactionReceipt({ hash: tx, chainId: appChain.id, query: { enabled: Boolean(tx) } });

  const req = request.data;
  const exists = Boolean(req && req.payee !== ZERO);
  const names = useReadContracts({
    contracts:
      exists && registryAddress
        ? [
            { address: registryAddress, abi: registryAbi, functionName: "nameOf", args: [req!.payee], chainId: appChain.id },
            { address: registryAddress, abi: registryAbi, functionName: "handleOf", args: [req!.payee], chainId: appChain.id },
          ]
        : [],
    query: { enabled: exists && Boolean(registryAddress) },
  });
  const currentName = (names.data?.[0]?.result as string | undefined) ?? "";
  const currentHandle = (names.data?.[1]?.result as string | undefined) ?? "";
  const nameMatchesOnChain =
    exists && req!.confirmedNameHash !== "0x0000000000000000000000000000000000000000000000000000000000000000" && currentName.length > 0
      ? keccak256(toHex(currentName)) === req!.confirmedNameHash
      : undefined;

  if (!validId) {
    return (
      <main className="shell">
        <h1>Receipt not found</h1>
        <p className="lede">That request id isn&apos;t valid. Request ids are 32-byte hex values (0x + 64 characters).</p>
      </main>
    );
  }

  // Only show transaction details if that transaction really emitted an event for this request.
  const fundedLog =
    receipt.data && surePayAddress
      ? parseEventLogs({ abi: surePayAbi, logs: receipt.data.logs, eventName: "RequestFunded" }).find(
          (l) => l.address.toLowerCase() === surePayAddress.toLowerCase() && l.args.requestId.toLowerCase() === requestId.toLowerCase(),
        )
      : undefined;
  const claimedLog =
    receipt.data && surePayAddress
      ? parseEventLogs({ abi: surePayAbi, logs: receipt.data.logs, eventName: "RequestClaimed" }).find(
          (l) => l.address.toLowerCase() === surePayAddress.toLowerCase() && l.args.requestId.toLowerCase() === requestId.toLowerCase(),
        )
      : undefined;
  const txMatches = Boolean(fundedLog || claimedLog);

  return (
    <main className="shell" style={{ maxWidth: 760 }}>
      <div>
        <p className="eyebrow">Receipt · read from {appChain.name}</p>
        <h1>Request {requestLabel(requestId as Hex)}</h1>
      </div>

      <section className="card stack">
        {!surePayAddress ? (
          <div className="stack">
            <span className="status-pill warn">Can&apos;t check</span>
            <p style={{ color: "var(--text-muted)" }}>No SurePay is configured for {appChain.name} in this app.</p>
          </div>
        ) : request.isLoading ? (
          <p className="empty">Reading SurePay.requestOf…</p>
        ) : request.isError ? (
          <div className="stack">
            <span className="status-pill warn">Can&apos;t check</span>
            <p style={{ color: "var(--text-muted)" }}>
              Couldn&apos;t read the request from {appChain.name}. The RPC may be busy.{" "}
              <button type="button" className="btn small" onClick={() => request.refetch()}>
                Try again
              </button>
            </p>
          </div>
        ) : !exists ? (
          <div className="stack">
            <span className="status-pill warn">No request</span>
            <p style={{ color: "var(--text-muted)" }}>
              No request with this id exists on {appChain.name}. If it was just created, wait a few seconds and refresh.
            </p>
          </div>
        ) : (
          <>
            <div className="check-top" style={{ alignItems: "center" }}>
              <span className={`status-pill ${req!.status === 2 ? "good" : req!.status === 0 ? "warn" : ""}`}>
                {requestStatusLabel(req!.status)}
              </span>
              <span className="fine">Expires {new Date(Number(req!.expiresAt) * 1000).toLocaleString()}</span>
            </div>
            <div className="receipt-amount">
              {formatUnits(req!.amount, token.decimals)} <small style={{ fontSize: "0.4em", color: "var(--text-muted)" }}>{token.symbol}</small>
            </div>
            <dl className="kv">
              <dt>Request id</dt>
              <dd>{requestId}</dd>
              <dt>Payee</dt>
              <dd>
                {currentName ? `${currentName}${currentHandle ? ` (@${currentHandle})` : ""} — ` : ""}
                {hasExplorer ? <a href={addressUrl(req!.payee)} target="_blank" rel="noreferrer">{req!.payee}</a> : req!.payee}
              </dd>
              <dt>Payer</dt>
              <dd>{hasExplorer ? <a href={addressUrl(req!.payer)} target="_blank" rel="noreferrer">{req!.payer}</a> : req!.payer}</dd>
              <dt>SurePay</dt>
              <dd>{surePayAddress}</dd>
              {req!.confirmedNameHash !== "0x0000000000000000000000000000000000000000000000000000000000000000" && (
                <>
                  <dt>Confirmed name hash</dt>
                  <dd>{req!.confirmedNameHash}</dd>
                  <dt>Name check</dt>
                  <dd>
                    {nameMatchesOnChain === true
                      ? "Matches the payee's current registered name — the payer funded after seeing this exact name."
                      : nameMatchesOnChain === false
                        ? "Does not match the payee's current name (the payee may have changed it after funding)."
                        : "The payee is no longer registered, so the name can't be checked now."}
                  </dd>
                </>
              )}
              {txMatches && receipt.data && (
                <>
                  <dt>Block</dt>
                  <dd>{receipt.data.blockNumber.toString()}</dd>
                  <dt>Gas used</dt>
                  <dd>{receipt.data.gasUsed.toString()}</dd>
                  <dt>Submitted by</dt>
                  <dd>{receipt.data.from}</dd>
                  <dt>Transaction</dt>
                  <dd>{hasExplorer ? <a href={txUrl(tx!)} target="_blank" rel="noreferrer">{tx}</a> : tx}</dd>
                </>
              )}
            </dl>
            {tx && receipt.data && !txMatches && (
              <p className="fine">The transaction in this link isn&apos;t the funding or claim for this request, so it isn&apos;t shown.</p>
            )}
            {txMatches && receipt.data && req && receipt.data.from.toLowerCase() !== req.payer.toLowerCase() && (
              <p className="fine">The payer didn&apos;t send this transaction: a relayer submitted the payer&apos;s signature (gasless mode).</p>
            )}
            <div className="row">
              <Link className="btn secondary" href={`/pay/${requestId}`}>
                Open pay page
              </Link>
              <Link className="btn ghost" href="/requests">
                My requests
              </Link>
            </div>
          </>
        )}
      </section>

      <p className="fine">
        This page trusts nothing but the chain: it calls <code>SurePay.requestOf(requestId)</code> and compares the confirmed name hash with
        the payee&apos;s registered name. <Link href="/request">New request</Link>
      </p>
    </main>
  );
}
