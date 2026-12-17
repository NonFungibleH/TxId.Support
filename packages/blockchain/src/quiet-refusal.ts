import { functionSelector } from "./keccak"
import { nodesFor } from "./nodes"

/**
 * A transaction every explorer marks "Success" in which nothing happened.
 *
 * Lending markets built on Compound v2, and there are many, do not
 * revert when they turn someone down. The function RETURNS an error number and
 * emits `Failure(error, info, detail)`, so the transaction itself succeeds. A
 * user who tried to withdraw sees a green tick and no money, and a support
 * person who trusts the status tells them it worked.
 *
 * Measured on one such market over 98 days to 2026-12-16: 190 of them, from 72
 * wallets, mostly withdrawals of assets that were backing a loan.
 */
const FAILURE_TOPIC = "0x45b96fe442630264581b197e84bbada861235052c5a1aadfff9ea4e40a969aa0"
const TRANSFER_TOPIC = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef"

/** The market functions that answer with an error number, by selector. */
const REFUSABLE = new Map([
  "mint(uint256)", "redeem(uint256)", "redeemUnderlying(uint256)", "borrow(uint256)",
  "repayBorrow(uint256)", "repayBorrowBehalf(address,uint256)", "liquidateBorrow(address,uint256,address)", "exitMarket(address)",
].map(s => [functionSelector(s), s.split("(")[0]!]))

/** Whether a call with this selector is worth checking. Token transfers are not: nearly all are ordinary. */
export const canRefuseQuietly = (selector: string | null): boolean => !!selector && REFUSABLE.has(selector.toLowerCase())

export type QuietCheck =
  | { kind: "none" }
  /** `codes` is the event's (error, info, detail). `moved`: tokens left the sender anyway. */
  | { kind: "refused"; codes: [number, number, number]; moved: boolean }
  | { kind: "unavailable" }

interface Receipt { to?: string | null; from?: string; status?: string; logs?: { address: string; topics: string[]; data: string }[] }

const addressIn = (topic: string | undefined) => (topic ? `0x${topic.slice(-40)}`.toLowerCase() : null)

/**
 * Only the contract the person CALLED counts. A bot or a router that tried a
 * market, was refused, and carried on did not fail, and saying so would be a
 * wrong answer about a transaction that worked.
 */
export function readReceipt(r: Receipt): QuietCheck {
  if (r.status !== "0x1" || !r.to || !r.logs) return { kind: "none" }
  const to = r.to.toLowerCase()
  const f = r.logs.find(l => l.topics[0] === FAILURE_TOPIC && l.address.toLowerCase() === to)
  if (!f || f.data.length < 194) return { kind: "none" }
  const word = (i: number) => {
    const n = BigInt(`0x${f.data.slice(2 + 64 * i, 66 + 64 * i)}`)
    return n > 1_000_000n ? -1 : Number(n)
  }
  const from = r.from?.toLowerCase()
  return {
    kind: "refused",
    codes: [word(0), word(1), word(2)],
    moved: r.logs.some(l => l.topics[0] === TRANSFER_TOPIC && l.topics.length === 3 && addressIn(l.topics[1]) === from),
  }
}

/** Check many at once: one request, because a wallet can hold dozens. */
export async function quietRefusals(hashes: string[], chainId: string): Promise<Map<string, QuietCheck>> {
  const out = new Map<string, QuietCheck>(hashes.map(h => [h, { kind: "unavailable" }]))
  const body = JSON.stringify(hashes.map((h, id) => ({ jsonrpc: "2.0", id, method: "eth_getTransactionReceipt", params: [h] })))
  if (hashes.length === 0) return out
  for (const url of nodesFor(chainId, true)) {
    try {
      const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body, signal: AbortSignal.timeout(8000) })
      const rows = res.ok ? ((await res.json()) as unknown) : null
      if (!Array.isArray(rows)) continue
      for (const row of rows as { id?: number; result?: Receipt | null }[]) {
        const h = hashes[row.id ?? -1]
        if (h && row.result && out.get(h)?.kind === "unavailable") out.set(h, readReceipt(row.result))
      }
    } catch {
      continue
    }
    if (![...out.values()].some(v => v.kind === "unavailable")) break
  }
  return out
}
