import { CHAIN_CONFIGS } from "./types"
import { rpcSentHistory } from "./rpc-history"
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
 * Free explorers are asked before Moralis on purpose: the Moralis quota is
 * shared with the live widget, and a support lookup must never spend the
 * capacity a customer's own users depend on.
 */
export interface SentTx {
  hash: string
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
  /** `complete` is false when the source's page was full, so older ones exist. */
  | { kind: "ok"; txs: SentTx[]; complete: boolean }
  | { kind: "unavailable"; reason: string }
  | { kind: "unsupported" }

const PAGE = 100
const TIMEOUT_MS = 9000

/**
 * Keyless explorers speaking the Etherscan `txlist` dialect, each checked live
 * on 2026-12-16. Base, Polygon and Arbitrum are absent because their Blockscout
 * instances refuse server requests with a 403, and BNB Chain has none.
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

type Attempt = { kind: "ok"; txs: SentTx[]; complete: boolean } | { kind: "failed"; reason: string }

async function getJson(url: string, headers?: Record<string, string>): Promise<{ body: unknown } | { error: string }> {
  try {
    const res = await fetch(url, { ...(headers ? { headers } : {}), signal: AbortSignal.timeout(TIMEOUT_MS) })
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

function isoFromText(s: string | undefined): string | null {
  const t = s ? Date.parse(s) : NaN
  return Number.isFinite(t) ? new Date(t).toISOString() : null
}

/** "repayBorrow(uint256 amount)" to "repayBorrow". Bounded, because it is chain text. */
function methodName(fn: string | undefined): string | null {
  const name = (fn ?? "").split("(")[0]!.trim()
  return /^[A-Za-z_$][A-Za-z0-9_$]{0,63}$/.test(name) ? name : null
}

/**
 * Names for the calls people make most. Some sources (every Moralis network:
 * Base, BNB Chain, Polygon, Arbitrum, Monad) return no function name, and a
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
const commonName = (input: string | null | undefined): string | null => COMMON_CALLS.get(selectorOf(input) ?? "") ?? null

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
      .map(t => ({
        hash: t.hash!,
        blockNumber: t.blockNumber ?? "",
        timestamp: isoFromSeconds(t.timeStamp),
        to: t.to || null,
        failed: t.isError === "1" || t.txreceipt_status === "0",
        method: methodName(t.functionName) ?? commonName(t.input),
        selector: selectorOf(t.input),
        plainTransfer: !t.input || t.input === "0x",
      })),
  }
}

async function fromMoralis(address: string, chain: string, key: string): Promise<Attempt> {
  const r = await getJson(`https://deep-index.moralis.io/api/v2.2/${address}?chain=${chain}&limit=${PAGE}`, { "X-API-Key": key })
  if ("error" in r) return { kind: "failed", reason: r.error }
  const rows = (r.body as { result?: unknown } | null)?.result
  if (!Array.isArray(rows)) return { kind: "failed", reason: "gave no list" }
  const me = address.toLowerCase()
  return {
    kind: "ok",
    complete: rows.length < PAGE,
    txs: (rows as Record<string, string | null | undefined>[])
      .filter(t => t.hash && t.from_address?.toLowerCase() === me)
      .map(t => ({
        hash: t.hash!,
        blockNumber: t.block_number ?? "",
        timestamp: isoFromText(t.block_timestamp ?? undefined),
        to: t.to_address || null,
        failed: t.receipt_status !== "1",
        method: commonName(t.input),
        selector: selectorOf(t.input),
        plainTransfer: t.input === "0x",
      })),
  }
}

async function fromArchiveNode(address: string, chainId: string): Promise<Attempt> {
  try {
    const h = await rpcSentHistory(address, chainId, 5)
    return {
      kind: "ok",
      complete: h.txs.length >= h.sent,
      txs: h.txs.map(t => ({
        hash: t.hash, blockNumber: t.blockNumber, timestamp: isoFromText(t.timestamp), to: t.to,
        failed: t.status === "failed", method: t.method ?? null, selector: null, plainTransfer: false,
      })),
    }
  } catch (e) {
    return { kind: "failed", reason: e instanceof Error ? e.message : "did not answer" }
  }
}

/** Every source that could answer for this chain, best first. */
function sourcesFor(address: string, chainId: string): (() => Promise<Attempt>)[] {
  const cfg = CHAIN_CONFIGS[chainId]
  if (!cfg) return []
  const out: (() => Promise<Attempt>)[] = []
  const qs = `module=account&action=txlist&address=${address}&sort=desc&page=1&offset=${PAGE}`
  const base = HISTORY_BASES[cfg.id]
  if (base) out.push(() => fromTxlist(`${base}?${qs}`, address))
  const etherscan = process.env.ETHERSCAN_API_KEY
  if (etherscan) out.push(() => fromTxlist(`https://api.etherscan.io/v2/api?chainid=${parseInt(cfg.id, 16)}&${qs}&apikey=${etherscan}`, address))
  const moralis = process.env.MORALIS_API_KEY
  if (moralis && cfg.moralisChain) out.push(() => fromMoralis(address, cfg.moralisChain!, moralis))
  if (cfg.rpcHistory) out.push(() => fromArchiveNode(address, cfg.id))
  return out
}

/** Whether a wallet's history can be read on this chain in this environment. */
export function historyCoverage(chainId: string): boolean {
  return sourcesFor("", chainId).length > 0
}

/** A wallet's sent transactions, or a plain statement that they were not read. */
export async function readSentHistory(address: string, chainId: string): Promise<SentHistoryRead> {
  const sources = sourcesFor(address, chainId)
  if (sources.length === 0) return { kind: "unsupported" }
  let reason = "no source answered"
  for (const read of sources) {
    const a = await read()
    if (a.kind === "ok") return a
    reason = a.reason
  }
  return { kind: "unavailable", reason }
}
