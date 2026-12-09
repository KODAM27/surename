"use client";

import { getLogsChunked, registryAbi, surePayAbi, txUrl } from "@aevum-kit/aevum";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { formatUnits, getAbiItem, type Hex, type PublicClient } from "viem";
import { useAccount, usePublicClient, useReadContracts } from "wagmi";
import { useToken } from "@/components/useToken";
import { useNetwork } from "@/lib/network";
import { requestLabel, requestStatusLabel, short } from "@/lib/order";

const WINDOWS = [
  { blocks: 1_000n, label: "Last 1k blocks" },
  { blocks: 5_000n, label: "Last 5k blocks" },
  { blocks: 20_000n, label: "Last 20k blocks" },
];

interface Row {
  requestId: Hex;
  payee: Hex;
  payer: Hex;
  amount: bigint;
  expiresAt: bigint;
  blockNumber: bigint;
  txHash: Hex;
}

export default function RequestsPage() {
  const { net } = useNetwork();
  const appChain = net.chain;
  const surePayAddress = net.surePay;
  const registryAddress = net.registry;
  const deployBlock = net.deployBlock;
  const hasExplorer = net.hasExplorer;
  const client = usePublicClient({ chainId: appChain.id }) as PublicClient | undefined;
  const { address } = useAccount();
  const token = useToken();
  const [windowSize, setWindowSize] = useState(5_000n);
  const [onlyMine, setOnlyMine] = useState(false);
  const [progress, setProgress] = useState(0);

  const logs = useQuery({
    queryKey: ["request-logs", appChain.id, surePayAddress, windowSize.toString(), onlyMine ? address : null],
    enabled: Boolean(client && surePayAddress),
    queryFn: async () => {
      const head = await client!.getBlockNumber();
      let from = head > windowSize ? head - windowSize + 1n : 0n;
      if (deployBlock !== undefined && deployBlock > from) from = deployBlock;
      setProgress(0);
      const event = getAbiItem({ abi: surePayAbi, name: "RequestCreated" });
      const mine = onlyMine && address ? { payee: address } : undefined;
      const theirs = onlyMine && address ? { payer: address } : undefined;
      const [asPayee, asPayer] = await Promise.all([
        getLogsChunked(client!, {
          address: surePayAddress!,
          event,
          args: mine,
          fromBlock: from,
          toBlock: head,
          onProgress: (done, total) => setProgress(total ? Number((done * 100n) / total) / 2 : 50),
        }),
        getLogsChunked(client!, {
          address: surePayAddress!,
          event,
          args: theirs,
          fromBlock: from,
          toBlock: head,
          onProgress: (done, total) => setProgress(50 + (total ? Number((done * 100n) / total) / 2 : 50)),
        }),
      ]);
      const byId = new Map<string, Row>();
      for (const l of [...asPayee, ...asPayer]) {
        const id = l.args.requestId;
        if (!id || byId.has(id)) continue;
        byId.set(id, {
          requestId: id,
          payee: l.args.payee as Hex,
          payer: l.args.payer as Hex,
          amount: l.args.amount ?? 0n,
          expiresAt: l.args.expiresAt ?? 0n,
          blockNumber: l.blockNumber ?? 0n,
          txHash: l.transactionHash as Hex,
        });
      }
      return { from, head, items: [...byId.values()].sort((a, b) => (a.blockNumber > b.blockNumber ? -1 : 1)) };
    },
  });

  const rows = logs.data?.items ?? [];
  const details = useReadContracts({
    contracts: rows.flatMap((r) => [
      { address: surePayAddress!, abi: surePayAbi, functionName: "requestOf", args: [r.requestId], chainId: appChain.id },
      ...(registryAddress
        ? [{ address: registryAddress, abi: registryAbi, functionName: "nameOf", args: [r.payee], chainId: appChain.id }]
        : []),
    ]),
    query: { enabled: rows.length > 0 && Boolean(surePayAddress) },
  });
  const stride = registryAddress ? 2 : 1;
  const detailFor = (i: number) => {
    const req = details.data?.[i * stride]?.result as { status?: number } | undefined;
    const name = stride === 2 ? (details.data?.[i * stride + 1]?.result as string | undefined) : undefined;
    return { status: req?.status, name };
  };

  return (
    <main className="shell">
      <div className="page-head">
        <div>
          <p className="eyebrow">SureName · Payment requests</p>
          <h1>My requests</h1>
          <p className="lede">
            Every <code>RequestCreated</code> event from SurePay. Aevum serves at most 1,000 blocks per <code>eth_getLogs</code> call, so the
            app reads in chunks.
          </p>
        </div>
        {logs.data && (
          <div className="score">
            <span className="score-num">{logs.data.items.length}</span>
            <span className="fine">requests</span>
          </div>
        )}
      </div>

      {!surePayAddress ? (
        <div className="card empty">
          No SurePay configured for {net.label}. Set <code>NEXT_PUBLIC_SUREPAY_{net.key.toUpperCase()}</code> in{" "}
          <code>web/.env.local</code>.
        </div>
      ) : (
        <section className="card flush">
          <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center", padding: "16px 20px", borderBottom: "1px solid var(--line)" }}>
            {WINDOWS.map((w) => (
              <button
                key={w.label}
                type="button"
                className={`btn small ${windowSize === w.blocks ? "" : "secondary"}`}
                aria-pressed={windowSize === w.blocks}
                onClick={() => setWindowSize(w.blocks)}
              >
                {w.label}
              </button>
            ))}
            <label style={{ display: "inline-flex", gap: 8, alignItems: "center", marginLeft: "auto", fontSize: 14, color: "var(--text-muted)" }}>
              <input type="checkbox" checked={onlyMine} disabled={!address} onChange={(e) => setOnlyMine(e.target.checked)} />
              Only mine
            </label>
          </div>

          {logs.isFetching && (
            <div style={{ padding: "16px 20px" }} aria-live="polite">
              <div className="progress" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100}>
                <span style={{ width: `${progress}%` }} />
              </div>
              <p className="fine" style={{ marginTop: 8 }}>
                Scanning {windowSize.toLocaleString("en-US")} blocks, 1,000 at a time… {progress}%
              </p>
            </div>
          )}

          {logs.error && <p className="empty">Couldn&apos;t read events: {(logs.error as Error).message}</p>}

          {logs.data && logs.data.items.length === 0 && !logs.isFetching && (
            <p className="empty">
              No requests in blocks {logs.data.from.toString()}–{logs.data.head.toString()}. <Link href="/request">Create one</Link>.
            </p>
          )}

          {logs.data && logs.data.items.length > 0 && (
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th>Request</th>
                    <th>Payee</th>
                    <th>Payer</th>
                    <th className="right">Amount</th>
                    <th>Status</th>
                    <th>Expires</th>
                    <th>Links</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, i) => {
                    const d = detailFor(i);
                    const me = address?.toLowerCase();
                    const role = me === r.payee.toLowerCase() ? "you pay" : me === r.payer.toLowerCase() ? "you fund" : "";
                    return (
                      <tr key={r.requestId}>
                        <td className="mono">{requestLabel(r.requestId)}</td>
                        <td className="mono">
                          {d.name ? `${d.name} ` : ""}
                          {short(r.payee)}
                          {role === "you pay" ? " (you)" : ""}
                        </td>
                        <td className="mono">
                          {short(r.payer)}
                          {role === "you fund" ? " (you)" : ""}
                        </td>
                        <td className="right num">
                          {formatUnits(r.amount, token.decimals)} {token.symbol}
                        </td>
                        <td>{d.status !== undefined ? requestStatusLabel(d.status) : "…"}</td>
                        <td className="num">{r.expiresAt ? new Date(Number(r.expiresAt) * 1000).toLocaleString() : "—"}</td>
                        <td style={{ display: "flex", gap: 14 }}>
                          <Link href={`/pay/${r.requestId}`}>Pay</Link>
                          <Link href={`/receipts/${r.requestId}?chain=${appChain.id}`}>Receipt</Link>
                          {hasExplorer && (
                            <a href={txUrl(r.txHash)} target="_blank" rel="noreferrer">
                              Tx
                            </a>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </main>
  );
}
