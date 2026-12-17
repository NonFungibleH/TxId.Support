import { relativeAge } from "@txid/shared"
import { CHAIN_CONFIGS, nativeSymbol } from "./types"
import { sanitizeChainText } from "./text"
import { LookupUnavailableError } from "./errors"
export { LookupUnavailableError }
import type { TokenBalance, NativeBalance, Transaction, DecodedRevert } from "./types"
import { decodeTxRevert } from "./decoder"
import { askNodes, nodesFor } from "./nodes"
import { functionSelector } from "./keccak"
import {
  usesBlockscoutWallet,
  bsNativeBalance,
  bsTokenBalances,
  bsRecentTransactions,
  bsContractTransactions,
  bsTransactionByHash,
  bsWalletApprovals,
} from "./blockscout-wallet"
import { rpcSentHistory } from "./rpc-history"
import { functionSelector as selectorOf } from "./keccak"

/** Decode the called function name from a transaction's input selector using the ABI. */
function decodeMethodName(input: string, abiJson: string): string | undefined {
  try {
    if (!input || input.length < 10) return undefined
    const selector = input.slice(0, 10).toLowerCase()
    const abi = JSON.parse(abiJson) as Array<{ type: string; name?: string; inputs?: Array<{ type: string }> }>
    for (const f of abi) {
      if (f.type !== "function" || !f.name) continue
      const sig = `${f.name}(${(f.inputs ?? []).map(i => i.type).join(",")})`
      if (functionSelector(sig).toLowerCase() === selector) return f.name
    }
    return undefined
  } catch {
    return undefined
  }
}

const MORALIS_BASE = "https://deep-index.moralis.io/api/v2.2"

/**
 * The indexer's name for a chain, or null when we have none.
 *
 * NULL IS A REAL ANSWER, and it used to be "eth". A chain we do not recognise,
 * and a chain Moralis does not index (Etherlink has no `moralisChain`), both
 * land here. Defaulting to Ethereum meant asking the wrong chain and then
 * reporting its truthful "no such transaction" as a fact about the user's own
 * transaction. Every caller must now decide what to do without an indexer;
 * none of them may guess a chain.
 */
function moralisChain(chainId: string): string | null {
  return CHAIN_CONFIGS[chainId]?.moralisChain ?? null
}

function moralisHeaders(): Record<string, string> {
  const apiKey = process.env.MORALIS_API_KEY
  if (!apiKey) throw new Error("MORALIS_API_KEY is not set")
  return { "X-API-Key": apiKey, "Content-Type": "application/json" }
}

export interface WalletApproval {
  token: string
  symbol?: string
  spender: string
  spenderLabel?: string
  value: string
  valueFormatted?: string
  isUnlimited: boolean
}

/**
 * What a wallet has approved, or an honest statement that we could not find out.
 *
 * THE EMPTY ARRAY WAS A LIE. This returned [] on every failure: an indexer
 * outage, a missing API key, a chain with no approvals endpoint. The tool above
 * reported that as `count: 0`, and the assistant told the user they had no
 * standing approvals.
 *
 * "What have I approved?" is asked by people who think they have been drained.
 * Answering "nothing" when we did not manage to look is the same bug that told
 * a user their transaction never happened, except it resolves toward safety,
 * so nobody questions it and the user does not revoke. An unanswered question
 * must never render as an all-clear.
 *
 * `none` is a real finding. `unavailable` is our failure. `unsupported` is the
 * chain's. The caller must be able to tell them apart, so they are three
 * states rather than one empty list.
 */
export type ApprovalsLookup =
  | { status: "ok"; approvals: WalletApproval[] }
  | { status: "unavailable" }
  | { status: "unsupported" }

export async function getWalletApprovals(
  address: string,
  chainId: string,
  limit = 25,
): Promise<ApprovalsLookup> {
  // Blockscout has no clean approvals endpoint. That is a fact about the chain,
  // not an outage, and it is not "you have approved nothing".
  if (usesBlockscoutWallet(chainId)) return { status: "unsupported" }
  try {
    const chain = moralisChain(chainId)
    if (!chain) return { status: "unsupported" }
    const res = await fetch(
      `${MORALIS_BASE}/wallets/${address}/approvals?chain=${chain}`,
      { headers: moralisHeaders(), signal: AbortSignal.timeout(9000) },
    )
    if (!res.ok) return { status: "unavailable" }
    const json = (await res.json()) as {
      result?: Array<{
        token?: { address?: string; symbol?: string }
        spender?: { address?: string; entity?: string; address_label?: string }
        value?: string
        value_formatted?: string
      }>
    }
    const approvals = (json.result ?? []).slice(0, limit).map(a => {
      const raw = a.value ?? "0"
      let isUnlimited = false
      try { isUnlimited = BigInt(raw) >= 1n << 255n } catch { /* keep false */ }
      const out: WalletApproval = {
        token: a.token?.address ?? "",
        spender: a.spender?.address ?? "",
        value: raw,
        isUnlimited,
      }
      if (a.token?.symbol) out.symbol = a.token.symbol
      const label = a.spender?.entity ?? a.spender?.address_label
      if (label) out.spenderLabel = label
      if (a.value_formatted) out.valueFormatted = a.value_formatted
      return out
    })
    return { status: "ok", approvals }
  } catch {
    return { status: "unavailable" }
  }
}

function formatNative(raw: bigint, chainId: string): NativeBalance {
  return {
    balance: raw.toString(),
    balanceFormatted: (Number(raw) / 1e18).toLocaleString("en-US", { maximumFractionDigits: 6 }),
    symbol: nativeSymbol(chainId),
  }
}

/**
 * A native balance is `eth_getBalance`, and EVERY EVM chain answers it.
 *
 * This used to throw "No indexer configured" on any chain without Moralis or
 * Blockscout, which was wrong twice over. It is wrong as engineering, because
 * the one balance that needs no indexer is the native one: token balances
 * require enumerating holdings and history requires an index, but this is a
 * single RPC call every node serves. And it was wrong as a claim, because
 * Robinhood Chain's own comment in CHAIN_CONFIGS said "native balance, nonce
 * and gas all run on the RPC and work normally" while this function threw for
 * it. Verified against live Robinhood Chain on 2026-09-08: the RPC returned a
 * balance immediately and getNativeBalance threw.
 *
 * The indexer stays PREFERRED where there is one, for the same reason
 * getTransactionByHash prefers it: one call, consistent formatting. The RPC is
 * the backstop, and on an RPC-only chain it is the only source.
 */
export async function getNativeBalance(
  address: string,
  chainId: string,
): Promise<NativeBalance> {
  if (usesBlockscoutWallet(chainId)) return bsNativeBalance(address, chainId)
  const chain = moralisChain(chainId)

  if (chain) {
    try {
      const res = await fetch(
        `${MORALIS_BASE}/${address}/balance?chain=${chain}`,
        { headers: moralisHeaders(), signal: AbortSignal.timeout(8000) },
      )
      if (res.ok) {
        const data = (await res.json()) as { balance: string }
        return formatNative(BigInt(data.balance), chainId)
      }
    } catch { /* fall through to the RPC, which is the point of having one */ }
  }

  const rpcUrl = CHAIN_CONFIGS[chainId]?.rpcUrl
  if (!rpcUrl) throw new LookupUnavailableError(chainId, `No indexer or RPC is configured for chain ${chainId}, so the balance was never read`)
  try {
    const res = await fetch(rpcUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_getBalance", params: [address, "latest"] }),
      signal: AbortSignal.timeout(8000),
    })
    if (!res.ok) throw new Error(`${res.status}`)
    const body = (await res.json()) as { result?: string; error?: { message?: string } }
    // A JSON-RPC error object is a node DECLINING to answer, not an answer of
    // zero. Reporting it as a balance would tell somebody their wallet is empty.
    if (body.error || typeof body.result !== "string") {
      throw new LookupUnavailableError(chainId, `the ${CHAIN_CONFIGS[chainId]?.name ?? chainId} node did not return a balance`)
    }
    return formatNative(BigInt(body.result), chainId)
  } catch (e) {
    if (e instanceof LookupUnavailableError) throw e
    throw new LookupUnavailableError(chainId, `could not read the ${CHAIN_CONFIGS[chainId]?.name ?? chainId} balance: ${e instanceof Error ? e.message : "network error"}`)
  }
}

/** Get ERC-20 token balances for a wallet */
/**
 * Balances of a chain's KNOWN tokens, read with balanceOf, for chains with no
 * indexer to enumerate holdings (Arc). This is a list of what was checked, not
 * a claim that the wallet holds nothing else: `knownTokenCoverage` says which
 * tokens those were, so a caller can say so.
 *
 * The native token's ERC-20 view (Arc's USDC at 0x3600…) is never read here.
 * It is the same balance as the native one, and listing both would double it.
 */
async function knownTokenBalances(address: string, chainId: string): Promise<TokenBalance[]> {
  const cfg = CHAIN_CONFIGS[chainId]!
  const mirror = cfg.nativeErc20?.toLowerCase()
  const tokens = (cfg.knownTokens ?? []).filter(t => t.address.toLowerCase() !== mirror)
  if (tokens.length === 0) return []
  const data = selectorOf("balanceOf(address)") + address.slice(2).toLowerCase().padStart(64, "0")
  type Reply = { id: number; result?: string; error?: unknown }
  let body = null as Reply[] | null
  try {
    const res = await fetch(cfg.rpcUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(tokens.map((t, id) => ({ jsonrpc: "2.0", id, method: "eth_call", params: [{ to: t.address, data }, "latest"] }))),
      signal: AbortSignal.timeout(10000),
    })
    if (!res.ok) throw new Error(String(res.status))
    body = (await res.json()) as Reply[] | null
  } catch (e) {
    throw new LookupUnavailableError(chainId, `could not read token balances on ${cfg.name}: ${e instanceof Error ? e.message : "network error"}`)
  }
  if (!Array.isArray(body) || body.length !== tokens.length) {
    throw new LookupUnavailableError(chainId, `the ${cfg.name} node did not return every token balance`)
  }
  const out: TokenBalance[] = []
  for (const r of body) {
    const t = tokens[r.id]
    // One unanswered token makes the whole list unreliable: "no EURC" must
    // never be produced by a read that did not come back.
    if (!t || r.error !== undefined || typeof r.result !== "string" || !/^0x[0-9a-f]*$/i.test(r.result)) {
      throw new LookupUnavailableError(chainId, `a token balance read on ${cfg.name} did not complete`)
    }
    const raw = r.result === "0x" ? 0n : BigInt(r.result)
    if (raw === 0n) continue
    const div = 10n ** BigInt(t.decimals)
    const whole = raw / div
    const frac = raw % div
    const formatted = frac === 0n
      ? whole.toLocaleString("en-US")
      : `${whole.toLocaleString("en-US")}.${frac.toString().padStart(t.decimals, "0").slice(0, 6).replace(/0+$/, "")}`
    out.push({ tokenAddress: t.address, symbol: t.symbol, name: t.name, decimals: t.decimals, balance: raw.toString(), balanceFormatted: formatted, usdValue: null, logo: null })
  }
  return out
}

/** Which tokens a known-token balance read covered, or null when an indexer listed everything. */
export function knownTokenCoverage(chainId: string): string[] | null {
  const cfg = CHAIN_CONFIGS[chainId]
  if (!cfg || cfg.moralisChain || cfg.blockscoutApi || !cfg.knownTokens) return null
  const mirror = cfg.nativeErc20?.toLowerCase()
  return cfg.knownTokens.filter(t => t.address.toLowerCase() !== mirror).map(t => t.symbol)
}

export async function getTokenBalances(
  address: string,
  chainId: string,
): Promise<TokenBalance[]> {
  if (usesBlockscoutWallet(chainId)) return bsTokenBalances(address, chainId)
  if (!moralisChain(chainId) && CHAIN_CONFIGS[chainId]?.knownTokens) return knownTokenBalances(address, chainId)
  const chain = moralisChain(chainId)
  if (!chain) throw new Error(`No indexer configured for chain ${chainId}`)
  const res = await fetch(
    `${MORALIS_BASE}/${address}/erc20?chain=${chain}`,
    { headers: moralisHeaders(), signal: AbortSignal.timeout(8000) },
  )
  if (!res.ok) throw new Error(`Moralis token balances error: ${res.status}`)
  const data = (await res.json()) as Array<{
    token_address: string
    symbol: string
    name: string
    decimals: number
    balance: string
    usd_value: string | null
    logo: string | null
  }>
  return data.map((t) => {
    const raw = BigInt(t.balance)
    const divisor = BigInt(10 ** t.decimals)
    const whole = raw / divisor
    const frac = raw % divisor
    const formatted =
      frac === 0n
        ? whole.toLocaleString("en-US")
        : `${whole.toLocaleString("en-US")}.${frac.toString().padStart(t.decimals, "0").slice(0, 4).replace(/0+$/, "")}`
    return {
      tokenAddress: t.token_address,
      // Written by whoever deployed the token. A link in a token name is the
      // oldest wallet scam there is, and it used to reach the model verbatim.
      symbol: sanitizeChainText(t.symbol, 24),
      name: sanitizeChainText(t.name, 64),
      decimals: t.decimals,
      balance: t.balance,
      balanceFormatted: formatted,
      usdValue: t.usd_value ? `$${Number(t.usd_value).toLocaleString("en-US", { maximumFractionDigits: 2 })}` : null,
      logo: t.logo,
    }
  })
}

/** The fields this module needs from a transaction, whatever the source. */
interface MoralisTx {
  hash: string
  block_number: string
  block_timestamp: string
  from_address: string
  to_address: string | null
  value: string
  gas: string
  input: string | null
  receipt_gas_used: string | null
  receipt_status: string | null
}

/**
 * The same transaction, read straight from the chain's own RPC.
 *
 * Deliberately a fallback rather than the default: this is three round trips
 * (transaction, receipt, block timestamp) where the indexer is one, and the
 * indexer also fills fields the RPC has no concept of. But an RPC that answers
 * beats an indexer that does not.
 */
async function rpcTransactionByHash(hash: string, chainId: string, thorough = false): Promise<MoralisTx | null> {
  const nodes = nodesFor(chainId, thorough)
  if (nodes.length === 0) return null

  // `answered` is the whole point. A node replying null is a fact: it has never
  // seen this hash. A node that timed out is not. They used to be the same null.
  const probe = async (method: string, params: unknown[]) =>
    (await askNodes(nodes, method, params)) as { answered: true; result: Record<string, string> | null } | { answered: false }
  const call = async (method: string, params: unknown[]) => {
    const r = await probe(method, params)
    return r.answered ? r.result : null
  }

  const first = await probe("eth_getTransactionByHash", [hash])
  // The one read whose failure must not be mistaken for an answer. The indexer
  // has already failed to answer by the time we are here, so an unreachable
  // node means nobody was asked, and that must surface as such.
  if (!first.answered) throw new LookupUnavailableError(chainId)
  const tx = first.result
  // A null result here IS the chain saying it has never seen this hash, which
  // is the one case where "not found" is a fact rather than a failure.
  if (!tx || !tx.blockNumber) return null

  const [receipt, block] = await Promise.all([
    call("eth_getTransactionReceipt", [hash]),
    call("eth_getBlockByNumber", [tx.blockNumber, false]),
  ])
  // Mined, so a receipt exists, and without it nobody has said whether the
  // transaction worked. The status below was left null here and then read as
  // "not 1, therefore failed", which told people a payment that had gone
  // through had not. Seen live: the default Ethereum node drops receipts.
  if (!receipt) throw new LookupUnavailableError(chainId)

  const dec = (hex: string | undefined) => (hex ? String(BigInt(hex)) : "0")
  return {
    hash: tx.hash ?? hash,
    block_number: dec(tx.blockNumber),
    block_timestamp: block?.timestamp
      ? new Date(Number(BigInt(block.timestamp)) * 1000).toISOString()
      : new Date().toISOString(),
    from_address: tx.from ?? "",
    to_address: tx.to ?? null,
    value: dec(tx.value),
    gas: dec(tx.gas),
    input: tx.input ?? "0x",
    receipt_gas_used: receipt?.gasUsed ? dec(receipt.gasUsed) : null,
    // Moralis reports "1"/"0"; the RPC reports 0x1/0x0. Normalise, and leave it
    // null when there is no receipt so a caller cannot read a missing receipt
    // as a failed transaction.
    receipt_status: receipt?.status === undefined ? null : receipt.status === "0x1" ? "1" : "0",
  }
}

/**
 * Get the full details of a single transaction by hash.
 * Pass knownAbis (address → ABI JSON) so the decoder can use a pre-stored ABI
 * instead of fetching from the block explorer at decode time.
 */
export async function getTransactionByHash(
  hash: string,
  chainId: string,
  knownAbis: Record<string, string> = {},
  /**
   * `thorough` asks the nodes with full history INSTEAD of the indexer. Far
   * more often right about why something failed, and it never spends the
   * indexer quota the live widget runs on.
   */
  opts: { thorough?: boolean } = {},
): Promise<Transaction | null> {
  if (usesBlockscoutWallet(chainId)) return bsTransactionByHash(hash, chainId, knownAbis, opts)
  const chain = moralisChain(chainId)

  // The indexer is the preferred source because it returns the whole
  // transaction in one call. It is NOT the only source: when it is down, rate
  // limited or out of quota, the chain's own RPC still has the transaction,
  // and the alternative is telling a user their transaction does not exist.
  //
  // This was a real failure. Three successful PancakeSwap swaps, over an hour
  // old and plainly on BNB Chain, were reported to a user as "not found on BNB
  // Chain, most likely rejected in your wallet, no gas was spent". A provider
  // outage was rendered as a statement about the chain, which is the worst
  // answer this product can give: it tells someone nothing happened when their
  // money has already moved.
  let raw: MoralisTx | null = null
  try {
    // No indexer for this chain: the RPC below is the only honest source.
    if (!chain || opts.thorough) throw new Error("no indexer for this read")
    const res = await fetch(
      `${MORALIS_BASE}/transaction/${hash}?chain=${chain}`,
      { headers: moralisHeaders(), signal: AbortSignal.timeout(8000) },
    )
    // 404 is the indexer saying it has no such transaction, which is a real
    // answer but not a final one: it may simply not have indexed it yet. Every
    // other non-OK status is the indexer failing to answer at all.
    if (res.ok) raw = (await res.json()) as MoralisTx
  } catch {
    // Timeout or network failure: fall through to the chain itself.
  }

  if (!raw) raw = await rpcTransactionByHash(hash, chainId, opts.thorough)
  if (!raw) return null
  const tx = raw as {
    hash: string
    block_number: string
    block_timestamp: string
    from_address: string
    to_address: string | null
    value: string
    gas: string
    input: string | null
    receipt_gas_used: string | null
    receipt_status: string | null
  }
  const valueEth = (Number(BigInt(tx.value ?? "0")) / 1e18).toLocaleString("en-US", {
    maximumFractionDigits: 6,
  })
  const symbol = nativeSymbol(chainId)
  const isFailed = tx.receipt_status !== "1"
  const statusStr = isFailed ? "failed" : "success"
  const gasUsed = tx.receipt_gas_used ?? "0"

  // For failed transactions, decode the revert reason in the background.
  // decodeTxRevert does an eth_call replay — gracefully returns "unknown" on any error.
  let decodedRevert: DecodedRevert | undefined
  if (isFailed && tx.to_address) {
    const abi = knownAbis[tx.to_address.toLowerCase()]
    decodedRevert = await decodeTxRevert({
      from: tx.from_address,
      to: tx.to_address,
      value: tx.value ?? "0",
      input: tx.input ?? "0x",
      blockNumber: tx.block_number,
      gasUsed,
      gasLimit: tx.gas,
      chainId,
      ...(abi ? { preloadedAbi: abi } : {}),
      ...(opts.thorough ? { thorough: true } : {}),
    }).catch(() => undefined)
  }

  // Decode which function the transaction called, when we have the ABI.
  let method: string | undefined
  if (tx.input && tx.input !== "0x" && tx.to_address) {
    const abi = knownAbis[tx.to_address.toLowerCase()]
    if (abi) method = decodeMethodName(tx.input, abi)
  }

  return {
    hash: tx.hash,
    blockNumber: tx.block_number,
    timestamp: tx.block_timestamp,
    age: relativeAge(tx.block_timestamp),
    from: tx.from_address,
    to: tx.to_address,
    value: `${valueEth} ${symbol}`,
    gasLimit: tx.gas,
    gasUsed,
    status: statusStr,
    summary: `Transaction ${statusStr}: ${valueEth} ${symbol} to ${tx.to_address ?? "contract creation"}`,
    ...(method ? { method } : {}),
    ...(decodedRevert ? { decodedRevert } : {}),
  }
}

/**
 * Get recent transactions sent TO a contract address.
 * Returns basic status info (no eth_call decode — follow up with getTransactionByHash
 * for full revert decoding on any failed tx found here).
 */
export async function getContractTransactions(
  contractAddress: string,
  chainId: string,
  limit = 10,
): Promise<Transaction[]> {
  if (usesBlockscoutWallet(chainId)) return bsContractTransactions(contractAddress, chainId, limit)
  const chain = moralisChain(chainId)
  if (!chain) throw new Error(`No indexer configured for chain ${chainId}`)
  // Fetch more than we need — Moralis returns both incoming and outgoing; we filter to incoming
  const res = await fetch(
    `${MORALIS_BASE}/${contractAddress}?chain=${chain}&limit=${Math.min(limit * 3, 60)}`,
    { headers: moralisHeaders(), signal: AbortSignal.timeout(8000) },
  )
  if (!res.ok) throw new Error(`Moralis contract transactions error: ${res.status}`)
  const data = (await res.json()) as {
    result: Array<{
      hash: string
      block_number: string
      block_timestamp: string
      from_address: string
      to_address: string | null
      value: string
      gas: string
      receipt_gas_used: string
      receipt_status: string
    }>
  }

  const incoming = (data.result ?? [])
    .filter(tx => tx.to_address?.toLowerCase() === contractAddress.toLowerCase())
    .slice(0, limit)

  return incoming.map(tx => {
    const valueEth = (Number(BigInt(tx.value ?? "0")) / 1e18).toLocaleString("en-US", { maximumFractionDigits: 6 })
    const symbol = nativeSymbol(chainId)
    const isFailed = tx.receipt_status !== "1"

    // Detect out-of-gas locally (no RPC call)
    let decodedRevert: DecodedRevert | undefined
    if (isFailed) {
      const used = parseInt(tx.receipt_gas_used, 10) || 0
      const lim = parseInt(tx.gas, 10) || 0
      const pct = lim > 0 ? Math.round((used / lim) * 100) : 0
      if (pct >= 99) {
        decodedRevert = {
          cause: "out_of_gas" as const,
          reason: `Out of gas: ${used.toLocaleString()} of ${lim.toLocaleString()} units consumed (${pct}%).`,
          gasInfo: { used, limit: lim, percentUsed: pct },
        }
      }
    }

    return {
      hash: tx.hash,
      blockNumber: tx.block_number,
      timestamp: tx.block_timestamp,
      age: relativeAge(tx.block_timestamp),
      from: tx.from_address,
      to: tx.to_address,
      value: `${valueEth} ${symbol}`,
      gasLimit: tx.gas,
      gasUsed: tx.receipt_gas_used,
      status: (isFailed ? "failed" : "success") as "failed" | "success",
      summary: `${isFailed ? "Failed" : "Success"}: ${tx.from_address.slice(0, 6)}…${tx.from_address.slice(-4)} called contract`,
      ...(decodedRevert !== undefined ? { decodedRevert } : {}),
    }
  })
}

/**
 * Each transaction found by nonce walk costs several round trips to a public
 * node, so a chat answer reads the most recent few, not a page of fifty.
 */
export const RPC_HISTORY_MAX = 5

/** Get recent transactions for a wallet (last 10) */
export async function getRecentTransactions(
  address: string,
  chainId: string,
  limit = 10,
): Promise<Transaction[]> {
  if (usesBlockscoutWallet(chainId)) return bsRecentTransactions(address, chainId, limit)
  // No indexer, but an archive RPC: walk the sent history by nonce, failures
  // included. See rpc-history.ts.
  if (!moralisChain(chainId) && CHAIN_CONFIGS[chainId]?.rpcHistory) return (await rpcSentHistory(address, chainId, Math.min(limit, RPC_HISTORY_MAX))).txs
  const chain = moralisChain(chainId)
  if (!chain) throw new Error(`No indexer configured for chain ${chainId}`)
  const res = await fetch(
    `${MORALIS_BASE}/${address}?chain=${chain}&limit=${limit}`,
    { headers: moralisHeaders(), signal: AbortSignal.timeout(8000) },
  )
  if (!res.ok) throw new Error(`Moralis transactions error: ${res.status}`)
  const data = (await res.json()) as {
    result: Array<{
      hash: string
      block_number: string
      block_timestamp: string
      from_address: string
      to_address: string | null
      value: string
      gas: string
      receipt_gas_used: string
      receipt_status: string
    }>
  }
  return (data.result ?? []).map((tx) => {
    const valueEth = (Number(BigInt(tx.value)) / 1e18).toLocaleString("en-US", {
      maximumFractionDigits: 6,
    })
    const symbol = nativeSymbol(chainId)
    const isOut = tx.from_address.toLowerCase() === address.toLowerCase()
    const isFailed = tx.receipt_status !== "1"
    const summary = `${isOut ? "Sent" : "Received"} ${valueEth} ${symbol} ${isOut ? "to" : "from"} ${isOut ? (tx.to_address ?? "contract") : tx.from_address}`

    // Detect out-of-gas locally (no RPC call needed — just compare gas figures).
    // For other failure causes, call get_transaction_by_hash for a full decode.
    let decodedRevert: DecodedRevert | undefined
    if (isFailed) {
      const used = parseInt(tx.receipt_gas_used, 10) || 0
      const limit = parseInt(tx.gas, 10) || 0
      const pct = limit > 0 ? Math.round((used / limit) * 100) : 0
      if (pct >= 99) {
        decodedRevert = {
          cause: "out_of_gas",
          reason: `Out of gas: ${used.toLocaleString()} of ${limit.toLocaleString()} units consumed (${pct}%).`,
          gasInfo: { used, limit, percentUsed: pct },
        }
      }
    }

    return {
      hash: tx.hash,
      blockNumber: tx.block_number,
      timestamp: tx.block_timestamp,
      age: relativeAge(tx.block_timestamp),
      from: tx.from_address,
      to: tx.to_address,
      value: `${valueEth} ${symbol}`,
      gasLimit: tx.gas,
      gasUsed: tx.receipt_gas_used,
      status: isFailed ? "failed" : "success",
      summary,
      ...(decodedRevert !== undefined ? { decodedRevert } : {}),
    }
  })
}
