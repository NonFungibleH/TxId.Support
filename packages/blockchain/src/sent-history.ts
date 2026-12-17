import { AVALANCHE, latestOnAvalanche } from "./avalanche-data"
import { CHAIN_CONFIGS } from "./types"
import { askNodes, nodesFor } from "./nodes"
import { RECENT_DAYS, recentSent } from "./recent-sent"
import { functionSelector } from "./keccak"

/**
 * What a wallet SENT, newest first, for a person about to tell a customer
 * "I can't see a failed transaction on your wallet".
 *
 * WHY NOT getRecentTransactions. It cannot tell a wallet with no transactions
 * from a source that did not answer (the Blockscout path returns [] for both),
 * and it carries no function names. A list someone draws a conclusion from has
 * to say whether it was read at all, and whether it is the whole history.
 *
 * MORALIS IS NEVER ASKED. Its quota is shared with the live widget, and a
 * support lookup must not spend the capacity a customer's own users depend on.
 */
export interface SentTx {
  hash: string
  /** Which of the wallet's transactions this is, counting from 0. */
  nonce: number
  blockNumber: string
  /** ISO 8601, or null when the source gave nothing usable. Never "now". */
  timestamp: string | null
  to: string | null
  failed: boolean
  /** Function name when the source decoded one, e.g. "repayBorrow". */
  method: string | null
  /** First four bytes of the call, when the source returned them. */
  selector: string | null
  /** True when the transaction carried no call data: a plain coin transfer. */
  plainTransfer: boolean
}

export type SentHistoryRead =
  /**
   * `complete` is false when older ones exist that are not here. `days` is set
   * when the source only looks back that far, so an empty list means "nothing
   * lately" and not "never used". `behind` is set when some recent ones are
   * known to be missing and could not be read. `since`: nothing sent after
   * this is missing, absent when `complete`.
   */
  | { kind: "ok"; txs: SentTx[]; complete: boolean; days?: number; behind?: true; since?: string }
  | { kind: "unavailable"; reason: string }

const PAGE = 100
const TIMEOUT_MS = 9000

/**
 * Keyless explorers speaking the Etherscan `txlist` dialect, each checked live
 * on 2026-12-16. Networks missing here are read from their own nodes instead.
 *
 * Separate from BLOCKSCOUT_BASES in blockscout.ts so that adding a chain here
 * cannot change what the assistant's other lookups do.
 */
const HISTORY_BASES: Record<string, string> = {
  "0x1": "https://api.routescan.io/v2/network/mainnet/evm/1/etherscan/api",
  "0xa86a": "https://api.routescan.io/v2/network/mainnet/evm/43114/etherscan/api",
  "0x1388": "https://api.routescan.io/v2/network/mainnet/evm/5000/etherscan/api",
  "0xa": "https://optimism.blockscout.com/api",
  "0x82": "https://unichain.blockscout.com/api",
  "0xa729": "https://explorer.etherlink.com/api",
}

type Attempt = Extract<SentHistoryRead, { kind: "ok" }> | { kind: "failed"; reason: string }

async function getJson(url: string): Promise<{ body: unknown } | { error: string }> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) })
    if (!res.ok) return { error: `answered ${res.status}` }
    return { body: await res.json() }
  } catch (e) {
    return { error: e instanceof Error ? e.message : "did not answer" }
  }
}

function isoFromSeconds(s: string | undefined): string | null {
  const n = Number(s)
  return Number.isFinite(n) && n > 0 ? new Date(n * 1000).toISOString() : null
}

/** "repayBorrow(uint256 amount)" to "repayBorrow". Bounded, because it is chain text. */
function methodName(fn: string | undefined): string | null {
  const name = (fn ?? "").split("(")[0]!.trim()
  return /^[A-Za-z_$][A-Za-z0-9_$]{0,63}$/.test(name) ? name : null
}

/**
 * Names for the calls people make most. A node returns no function name, and a
 * list that reads "Contract call" twenty times helps nobody find the one the
 * customer means.
 */
const COMMON_CALLS = new Map([
  "transfer(address,uint256)", "approve(address,uint256)", "transferFrom(address,address,uint256)", "deposit()", "withdraw(uint256)",
  "mint()", "mint(uint256)", "redeem(uint256)", "redeemUnderlying(uint256)", "borrow(uint256)", "repayBorrow()", "repayBorrow(uint256)",
  "liquidateBorrow(address,uint256,address)", "enterMarkets(address[])", "exitMarket(address)",
  "supply(address,uint256,address,uint16)", "borrow(address,uint256,uint256,uint16,address)", "repay(address,uint256,uint256,address)", "withdraw(address,uint256,address)",
  "supplyWithPermit(address,uint256,address,uint16,uint256,uint8,bytes32,bytes32)", "setUserUseReserveAsCollateral(address,bool)",
  "deposit(uint256,address)", "withdraw(uint256,address,address)", "redeem(uint256,address,address)",
  "swapExactTokensForTokens(uint256,uint256,address[],address,uint256)", "swapExactETHForTokens(uint256,address[],address,uint256)",
  "swapExactTokensForETH(uint256,uint256,address[],address,uint256)", "swapExactTokensForTokensSupportingFeeOnTransferTokens(uint256,uint256,address[],address,uint256)",
  "addLiquidity(address,address,uint256,uint256,uint256,uint256,address,uint256)", "addLiquidityETH(address,uint256,uint256,uint256,address,uint256)",
  "removeLiquidity(address,address,uint256,uint256,uint256,address,uint256)", "removeLiquidityETH(address,uint256,uint256,uint256,address,uint256)",
  "exactInputSingle((address,address,uint24,address,uint256,uint256,uint256,uint160))", "exactInputSingle((address,address,uint24,address,uint256,uint256,uint160))",
  "execute(bytes,bytes[],uint256)", "execute(bytes,bytes[])", "multicall(bytes[])", "multicall(uint256,bytes[])",
  "stake(uint256)", "unstake(uint256)", "claim()", "getReward()", "exit()",
].map(s => [functionSelector(s), s.split("(")[0]!]))

const selectorOf = (input: string | null | undefined): string | null => (input && /^0x[0-9a-fA-F]{8}/.test(input) ? input.slice(0, 10).toLowerCase() : null)

/** Calls whose own name says little or misleads: opening a position is a "mint". */
const PRECISE = new Map([
  ["mint((address,address,uint24,int24,int24,uint256,uint256,uint256,uint256,address,uint256))", "increaseLiquidity"],
  ["mint((address,address,int24,int24,int24,uint256,uint256,uint256,uint256,address,uint256))", "increaseLiquidity"],
  ["increaseLiquidity((uint256,uint256,uint256,uint256,uint256,uint256))", "increaseLiquidity"],
  ["addLiquidity((address,address,uint256,uint256,uint256,uint256,uint256,uint256,uint256,int256[],uint256[],uint256[],address,address,uint256))", "addLiquidity"],
  ["addLiquidityNATIVE((address,address,uint256,uint256,uint256,uint256,uint256,uint256,uint256,int256[],uint256[],uint256[],address,address,uint256))", "addLiquidity"],
  ["decreaseLiquidity((uint256,uint128,uint256,uint256,uint256))", "decreaseLiquidity"],
  ["collect((uint256,address,uint128,uint128))", "collectFees"],
  ["exactInputSingle((address,address,uint24,address,uint256,uint256,uint256,uint160))", "swap"], ["exactInputSingle((address,address,uint24,address,uint256,uint256,uint160))", "swap"],
  ["exactInputSingle((address,address,int24,address,uint256,uint256,uint256,uint160))", "swap"], ["exactInput((bytes,address,uint256,uint256,uint256))", "swap"], ["exactInput((bytes,address,uint256,uint256))", "swap"],
  ["exactOutputSingle((address,address,uint24,address,uint256,uint256,uint256,uint160))", "swap"],
].map(([signature, name]) => [functionSelector(signature!), name!]))

const MULTICALLS = new Map([[functionSelector("multicall(bytes[])"), 0], [functionSelector("multicall(uint256,bytes[])"), 1]])
const EXECUTES = new Set([functionSelector("execute(bytes,bytes[],uint256)"), functionSelector("execute(bytes,bytes[])")])
/** The universal router's own numbers for a swap: v3 in and out, v2 in and out, v4. */
const SWAP_STEPS = new Set([0x00, 0x01, 0x08, 0x09, 0x10])

/**
 * What a bundle of calls was for. "Multicall" only names the envelope. Null when
 * it did two different things, or anything in it doesn't add up: the data is
 * whatever the sender wrote.
 */
function inside(input: string): string | null {
  const data = input.slice(10)
  const number = (byte: number) => {
    const hex = data.slice(byte * 2, byte * 2 + 64)
    const n = hex.length === 64 ? Number(BigInt(`0x${hex}`)) : NaN
    return n <= data.length ? n : NaN
  }
  const selector = selectorOf(input) ?? ""
  if (EXECUTES.has(selector)) {
    const at = number(0), steps = number(at)
    for (let i = 0; i < steps; i++) if (SWAP_STEPS.has(parseInt(data.slice((at + 32 + i) * 2, (at + 33 + i) * 2), 16) & 0x3f)) return "swap"
    return null
  }
  const place = MULTICALLS.get(selector)
  if (place === undefined) return null
  const list = number(place * 32), count = number(list), did = new Set<string>()
  for (let i = 0; i < Math.min(count, 50); i++) {
    const call = list + 32 + number(list + 32 + i * 32) + 32
    const name = PRECISE.get(`0x${data.slice(call * 2, call * 2 + 8)}`)
    if (name) did.add(name)
  }
  // Earnings are paid out along the way, so collecting only counts alone.
  if (did.size > 1) did.delete("collectFees")
  return did.size === 1 ? [...did][0]! : null
}

/** A better name than the function's own, when the data gives one. */
export const preciseName = (input: string | null | undefined): string | null => (input ? PRECISE.get(selectorOf(input) ?? "") ?? inside(input) : null)

/** What can be said about a call from its data alone. */
export const describeCall = (input: string | null | undefined): Pick<SentTx, "method" | "selector" | "plainTransfer"> => ({
  method: preciseName(input) ?? COMMON_CALLS.get(selectorOf(input) ?? "") ?? null, selector: selectorOf(input), plainTransfer: !input || input === "0x",
})

async function fromTxlist(url: string, address: string): Promise<Attempt> {
  const r = await getJson(url)
  if ("error" in r) return { kind: "failed", reason: r.error }
  const body = r.body as { status?: string; message?: string; result?: unknown } | null
  // A real miss says "No transactions found". A rate limit or a missing key has
  // the same status and a 200, so the message is the only thing separating them.
  if (body?.status !== "1") {
    return /^no .*found/i.test(String(body?.message ?? ""))
      ? { kind: "ok", txs: [], complete: true }
      : { kind: "failed", reason: typeof body?.result === "string" ? body.result : body?.message ?? "gave no usable answer" }
  }
  if (!Array.isArray(body.result)) return { kind: "failed", reason: "gave no list" }
  const rows = body.result as Record<string, string | undefined>[]
  const me = address.toLowerCase()
  return {
    kind: "ok",
    complete: rows.length < PAGE,
    txs: rows
      .filter(t => t.hash && t.from?.toLowerCase() === me)
      .map(t => {
        const call = describeCall(t.input)
        return {
          hash: t.hash!,
          nonce: Number(t.nonce ?? -1),
          blockNumber: t.blockNumber ?? "",
          timestamp: isoFromSeconds(t.timeStamp),
          to: t.to || null,
          failed: t.isError === "1" || t.txreceipt_status === "0",
          ...call,
          method: preciseName(t.input) ?? methodName(t.functionName) ?? call.method,
        }
      }),
  }
}

/** Ready-made lists: further back and with function names, but often minutes behind. */
async function fromExplorers(address: string, chainId: string): Promise<Attempt> {
  const qs = `module=account&action=txlist&address=${address}&sort=desc&page=1&offset=${PAGE}`
  const base = HISTORY_BASES[chainId]
  const key = process.env.ETHERSCAN_API_KEY
  let last: Attempt = { kind: "failed", reason: "no explorer covers this network" }
  for (const url of [
    ...(base ? [`${base}?${qs}`] : []),
    ...(key ? [`https://api.etherscan.io/v2/api?chainid=${parseInt(chainId, 16)}&${qs}&apikey=${key}`] : []),
  ]) {
    last = await fromTxlist(url, address)
    if (last.kind === "ok") return last
  }
  return last
}

/** How much longer to wait for the explorer, which is only wanted for its names. */
const FOR_NAMES_MS = 500

/**
 * On Avalanche, its own service has the newest and the explorer has the fuller
 * record. Both are asked, and joined only where they overlap: two lists with a
 * hole between them are not one list.
 */
async function newestFirst(address: string, chainId: string): Promise<Attempt> {
  const listed = fromExplorers(address, chainId)
  if (chainId !== AVALANCHE) return listed
  const live = await latestOnAvalanche(address)
  if (!live) return listed
  const me = address.toLowerCase()
  const txs: SentTx[] = live.txs.filter(t => t.from?.address?.toLowerCase() === me).map(t => ({
    ...describeCall(t.method?.methodHash),
    hash: t.txHash, nonce: Number(t.nonce), blockNumber: t.blockNumber, timestamp: isoFromSeconds(String(t.blockTimestamp)), to: t.to?.address ?? null, failed: t.txStatus === "0",
    method: preciseName(t.method?.methodHash) ?? methodName(t.method?.methodName), plainTransfer: t.method?.callType === "NATIVE_TRANSFER",
  }))
  const older = await Promise.race([listed, new Promise<null>(done => setTimeout(() => done(null), FOR_NAMES_MS))])
  const seen = new Set(txs.map(t => t.hash))
  if (older?.kind !== "ok" || !older.txs.some(t => seen.has(t.hash))) return { kind: "ok", complete: live.complete, txs }
  return {
    kind: "ok", complete: live.complete || older.complete,
    txs: [...new Map([...txs, ...older.txs].map(t => [t.hash, t])).values()].sort((a, b) => b.nonce - a.nonce),
  }
}

/**
 * A wallet's sent transactions, or a plain statement that they were not read.
 *
 * AN EXPLORER'S LIST IS CHECKED BEFORE IT IS BELIEVED. People ask minutes after
 * something fails, and that is exactly the part a lagging explorer is missing:
 * on 2026-12-16 two of them returned clean lists for wallets whose last
 * transaction had just failed. The wallet's own count says how many there
 * should be, so a list that stops short is topped up from the network.
 */
export async function readSentHistory(address: string, chainId: string): Promise<SentHistoryRead> {
  const id = CHAIN_CONFIGS[chainId]?.id
  if (!id) return { kind: "unavailable", reason: "not a network we read" }
  const [listed, count] = await Promise.all([newestFirst(address, id), askNodes(nodesFor(id, true), "eth_getTransactionCount", [address, "latest"])])
  const total = count.answered && typeof count.result === "string" ? Number(count.result) : null
  const reach = (txs: SentTx[], complete: boolean) => { const at = complete ? null : txs.at(-1)?.timestamp; return at ? { since: at } : {} }
  if (listed.kind === "ok" && total !== null && (listed.txs[0]?.nonce ?? -1) + 1 >= total) return { ...listed, ...reach(listed.txs, listed.complete) }

  try {
    // A list that is only a little behind is picked up from where it stops.
    const upTo = listed.kind === "ok" ? Number(listed.txs[0]?.blockNumber) : NaN
    const lately = await recentSent(address, id, upTo > 0 ? upTo : undefined)
    if (listed.kind !== "ok") {
      const { since, ...rest } = lately
      return { kind: "ok", ...rest, days: RECENT_DAYS, ...(rest.complete ? {} : { since }) }
    }
    const txs = [...new Map([...lately.txs, ...listed.txs].map(t => [t.hash, t])).values()].sort((a, b) => b.nonce - a.nonce)
    // The network was asked for the newest few only, so there can be some between the two lists.
    const oldest = lately.txs.at(-1)
    const gap = !!oldest && oldest.nonce > (listed.txs[0]?.nonce ?? -1) + 1
    const complete = total !== null && txs.length >= total
    return { kind: "ok", txs, complete, ...(gap ? { behind: true as const } : {}), ...reach(txs, complete) }
  } catch (e) {
    if (listed.kind === "ok") return { ...listed, complete: false, behind: true }
    return { kind: "unavailable", reason: e instanceof Error ? e.message : "did not answer" }
  }
}
