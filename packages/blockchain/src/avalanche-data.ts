/**
 * Avalanche's own data service. Free, and no key.
 *
 * WHY IT IS ASKED FIRST, measured 17 December 2026. Five seconds after a
 * transaction it had 13 of 13, where the explorer had 6, and "seconds ago" is
 * what customers write in about. It also lists the coins that moved inside a
 * transaction, which otherwise means asking a node for two old balances at half
 * a second or more each. On 27 transactions the two agreed to the last digit.
 *
 * Anything it can't say is null, and the callers go on as they do elsewhere.
 */
const BASE = "https://glacier-api.avax.network/v1/chains/43114"
export const AVALANCHE = "0xa86a"
const PAGE = 100
const TIMEOUT_MS = 4000
/** Younger than this, "no coins moved inside" might only mean "not looked at yet". */
const SETTLED_S = 120

interface Party { address?: string }
export interface LiveTx {
  txHash: string; nonce: string; blockNumber: string; blockTimestamp: number; txStatus: string; value: string
  from?: Party; to?: Party; method?: { callType?: string; methodHash?: string; methodName?: string }
}
interface Inside { from?: Party; to?: Party; value?: string; internalTxType?: string; isReverted?: boolean }

async function get<T>(path: string): Promise<T | null> {
  try {
    const res = await fetch(BASE + path, { signal: AbortSignal.timeout(TIMEOUT_MS) })
    return res.ok ? ((await res.json()) as T) : null
  } catch {
    return null
  }
}

/** The newest hundred to or from a wallet. Null when it didn't answer. */
export async function latestOnAvalanche(address: string): Promise<{ txs: LiveTx[]; complete: boolean } | null> {
  const r = await get<{ transactions?: LiveTx[]; nextPageToken?: string }>(`/addresses/${address}/transactions:listNative?pageSize=${PAGE}&sortOrder=desc`)
  return Array.isArray(r?.transactions) ? { txs: r.transactions, complete: !r.nextPageToken } : null
}

/** What a wallet's own coins changed by, the fee left out. Null when it can't be said for certain. */
export async function coinsMoved(hash: string, wallet: string): Promise<string | null> {
  const r = await get<{ nativeTransaction?: LiveTx | null; internalTransactions?: Inside[] }>(`/transactions/${hash}`)
  const top = r?.nativeTransaction
  if (!top || typeof top.value !== "string") return null
  const inside = r?.internalTransactions ?? []
  // A call that was undone takes everything inside it along, and only it is marked.
  if (inside.length >= PAGE || inside.some(x => x.isReverted)) return null
  if (inside.length === 0 && Date.now() / 1000 - top.blockTimestamp < SETTLED_S) return null
  const is = (p: Party | undefined) => p?.address?.toLowerCase() === wallet
  const carries = inside.filter(x => !/DELEGATE|STATIC|CALLCODE/i.test(x.internalTxType ?? ""))
  return String([top, ...carries].reduce((sum, x) => sum + (is(x.to) ? BigInt(x.value ?? 0) : 0n) - (is(x.from) ? BigInt(x.value ?? 0) : 0n), 0n))
}
