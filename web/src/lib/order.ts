import { keccak256, toHex, type Hex } from "viem";

/**
 * SureName request ids. A request id binds the SurePay contract, the payee,
 * the payer, the amount and a random salt (see SurePay.createRequest), so it
 * cannot be front-run or re-used. The memo is off-chain only: it lives in the
 * app (localStorage, keyed by request id) and travels in the pay link as
 * `?memo=` — the contract never sees it.
 */
export function newSalt(): Hex {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return keccak256(toHex(bytes));
}

/** SurePay status enum: 0 Pending, 1 Funded, 2 Claimed, 3 Refunded, 4 Cancelled. */
export const REQUEST_STATUS = ["Pending", "Funded", "Claimed", "Refunded", "Cancelled"] as const;

export function requestStatusLabel(status: number): string {
  return REQUEST_STATUS[status] ?? `Unknown (${status})`;
}

/** Short, human-friendly label for a bytes32 request id. */
export function requestLabel(requestId: Hex): string {
  return `#${requestId.slice(2, 6).toUpperCase()}-${requestId.slice(-4).toUpperCase()}`;
}

/** Back-compat alias (kit name). */
export const orderLabel = requestLabel;

export function short(value: string, head = 6, tail = 4): string {
  return value.length > head + tail + 1 ? `${value.slice(0, head)}…${value.slice(-tail)}` : value;
}
