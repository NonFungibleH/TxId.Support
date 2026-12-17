import { CHAIN_CONFIGS } from "./types"
import { sanitizeChainText } from "./text"
import type { DecodedRevert } from "./types"
import { explorerQuery, explorerRead } from "./blockscout"
import { functionSelector } from "./keccak"
import { nodesFor, pastNodesFor } from "./nodes"

const ERROR_SELECTOR = "08c379a0" // Error(string)
const PANIC_SELECTOR = "4e487b71" // Panic(uint256)

const PANIC_MESSAGES: Record<number, string> = {
  0x01: "An assertion check failed inside the contract",
  0x11: "An arithmetic overflow or underflow occurred",
  0x12: "A division by zero was attempted",
  0x21: "An invalid enum value was used",
  0x22: "Incorrectly encoded storage byte array",
  0x31: "An array .pop() was called on an empty array",
  0x32: "An array index was out of bounds",
  0x41: "The contract ran out of memory",
  0x51: "A zero-initialized function pointer was called",
}

/**
 * Replay a transaction via eth_call at the block it was mined.
 * The revert reason shows up in the error.data field of the JSON-RPC response.
 */
/**
 * The replay either RAN or it did not, and the two must never be confused.
 *
 * A node that refuses the call (no archive state, rate limit, auth required,
 * timeout) returns an error with a message and NO data, which is byte for byte
 * what a genuine reason-less revert looks like here. Collapsing them made the
 * decoder report "the contract reverted but did not return an error message",
 * i.e. a claim about the CONTRACT, when the truth was that we never got to
 * look. That produced a fluent, confident and wrong diagnosis on a transaction
 * whose reason was in fact readable.
 */
type RevertProbe =
  /** The node replayed the call. `reverted: false` means it SUCCEEDED, which for
   *  a transaction that failed on-chain is a finding of its own (see below). */
  | { ran: true; reverted: boolean; hex: string | null }
  | { ran: false; note: string }

/** Node messages that mean "I cannot serve this", not "the call reverted". */
const CANNOT_SERVE =
  /missing trie node|archive|not available|unauthorized|personal token|api key|rate ?limit|too many requests|exceed|unsupported|method not found|header not found|state.*unavailable/i

async function fetchRevertHex(
  from: string,
  to: string,
  value: string,
  input: string,
  blockNumber: string,
  rpcUrl: string,
  { gas, after = false }: { gas?: number; after?: boolean } = {},
): Promise<RevertProbe> {
  try {
    // Replay against the state at the START of the transaction's block, which is
    // the end of the previous one. eth_call at block N runs against the state
    // AFTER every transaction in N, including the ones that came after ours.
    const blockHex = "0x" + Math.max(0, parseInt(blockNumber, 10) - (after ? 0 : 1)).toString(16)
    const valueHex = "0x" + BigInt(value || "0").toString(16)
    const res = await fetch(rpcUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        method: "eth_call",
        params: [{ from, to, value: valueHex, data: input || "0x", ...(gas ? { gas: "0x" + gas.toString(16) } : {}) }, blockHex],
        id: 1,
      }),
      signal: AbortSignal.timeout(6000),
    })
    if (!res.ok) return { ran: false, note: `RPC returned HTTP ${res.status}` }
    const json = (await res.json()) as {
      result?: unknown
      error?: { data?: string; message?: string }
    }
    if (json.error?.data) return { ran: true, reverted: true, hex: json.error.data }
    const message = json.error?.message ?? ""
    if (message && CANNOT_SERVE.test(message)) return { ran: false, note: message.slice(0, 160) }
    // These two used to be one case, and they are opposite facts. An error with
    // no data is a contract that reverted silently. A clean RESULT is a call
    // that succeeded on replay, for a transaction that failed on-chain: the
    // failure depended on state that changed within its block. On an exchange
    // that is the commonest failure there is, and it was being reported as
    // "the contract gave no reason" followed by a guess.
    if (json.error) return { ran: true, reverted: true, hex: null }
    return { ran: true, reverted: false, hex: null }
  } catch (e) {
    return { ran: false, note: e instanceof Error ? e.message.slice(0, 160) : "replay failed" }
  }
}

/** Look up a 4-byte error selector on 4byte.directory. */
async function lookup4Byte(selector: string): Promise<string | null> {
  try {
    const res = await fetch(
      `https://www.4byte.directory/api/v1/signatures/?hex_signature=0x${selector}`,
      { signal: AbortSignal.timeout(3000) },
    )
    if (!res.ok) return null
    const data = (await res.json()) as { results?: Array<{ text_signature: string }> }
    const sig = data.results?.[0]?.text_signature
    // 4byte is a public, writable registry. Anyone can register any text.
    return sig ? sanitizeChainText(sig, 120) : null
  } catch {
    return null
  }
}

/** The same question to Sourcify's dictionary, which knows names 4byte doesn't. */
async function lookupSourcify(selector: string): Promise<string | null> {
  try {
    const res = await fetch(`https://api.4byte.sourcify.dev/signature-database/v1/lookup?function=0x${selector}`, { signal: AbortSignal.timeout(3000) })
    if (!res.ok) return null
    const data = (await res.json()) as { result?: { function?: Record<string, { name?: string }[] | null> } }
    const sig = data.result?.function?.[`0x${selector}`]?.[0]?.name
    return sig ? sanitizeChainText(sig, 120) : null
  } catch {
    return null
  }
}

/**
 * Seen only AFTER the block, these may describe what the customer did next
 * (moved the tokens, took the approval back) and not why this one failed.
 */
const MAYBE_LATER = /balance|allowance|transfer_?from|^STF\b|nonce/i
type AbiErrorEntry = { name: string; inputs: Array<{ name: string; type: string }> }
type RawAbiEntry = { type: string; name?: string; inputs?: Array<{ name: string; type: string }> }

function parseAbiErrors(abiJson: string): AbiErrorEntry[] {
  try {
    const abi = JSON.parse(abiJson) as RawAbiEntry[]
    return abi
      .filter((e) => e.type === "error" && e.name)
      .map((e) => ({ name: e.name!, inputs: e.inputs ?? [] }))
  } catch {
    return []
  }
}

/**
 * Fetch the full ABI JSON string for a contract from its block explorer.
 * Tries Etherscan V2, then Blockscout (free) — so Base/Optimism/Polygon/Arbitrum
 * ABIs auto-fetch too. Returns null if the contract is unverified or unreachable.
 */
export async function fetchAbiFromExplorer(address: string, chainId: string): Promise<string | null> {
  try {
    const r = await explorerQuery(chainId, { module: "contract", action: "getabi", address })
    if (!r || r.status !== "1" || typeof r.result !== "string") return null
    JSON.parse(r.result) // validate it's parseable JSON
    return r.result
  } catch {
    return null
  }
}

/** Fetch error entries from a block explorer's ABI endpoint. */
/**
 * The contract's own error definitions, as a THREE-valued answer.
 *
 * An empty list and a failed lookup are not the same claim. One says the
 * contract does not define this error; the other says nobody asked it. Once
 * the ABI is authoritative for naming an error, telling a user the error is
 * "unrecognized" on the strength of a lookup that never completed asserts a
 * check that did not happen.
 */
type AbiErrorLookup =
  | { kind: "ok"; errors: AbiErrorEntry[] }
  | { kind: "unavailable" }

async function fetchContractErrors(address: string, chainId: string): Promise<AbiErrorLookup> {
  // explorerRead, NOT fetchAbiFromExplorer, because that returns null for both
  // "not verified" and "could not be reached". Collapsing them here would put
  // the distinction back one level down, where it is invisible.
  const read = await explorerRead(chainId, { module: "contract", action: "getabi", address })
  if (read.kind === "unavailable") return { kind: "unavailable" }
  // An explorer saying the source is not verified IS an answer about the
  // contract, so an empty error list is a finding rather than a gap.
  if (read.kind === "empty" || typeof read.result !== "string") return { kind: "ok", errors: [] }
  return { kind: "ok", errors: parseAbiErrors(read.result) }
}

/** The 4-byte selector a custom error is raised with, derived from its ABI entry. */
function abiErrorSelector(e: AbiErrorEntry): string {
  return functionSelector(`${e.name}(${e.inputs.map((i) => i.type).join(",")})`).replace(/^0x/, "").toLowerCase()
}

const abiErrorSignature = (e: AbiErrorEntry): string =>
  `${e.name}(${e.inputs.map((i) => i.type).join(",")})`

/** Decode ABI-encoded Error(string) — strips 4-byte selector, reads string value. */
function decodeErrorString(revertHex: string): string | null {
  try {
    const data = revertHex.replace(/^0x/, "").slice(8)
    if (data.length < 128) return null
    const byteLen = parseInt(data.slice(64, 128), 16)
    if (byteLen === 0) return ""
    if (byteLen > 4096) return null
    const strHex = data.slice(128, 128 + byteLen * 2)
    return Buffer.from(strHex, "hex").toString("utf-8")
  } catch {
    return null
  }
}

/** Decode ABI-encoded Panic(uint256) — strips 4-byte selector, reads panic code. */
function decodePanicCode(revertHex: string): number | null {
  try {
    const data = revertHex.replace(/^0x/, "").slice(8)
    if (data.length < 64) return null
    return parseInt(data.slice(0, 64), 16)
  } catch {
    return null
  }
}

/**
 * Decode why a failed transaction reverted.
 * Replays the call via eth_call to get the revert data, then decodes it.
 * Falls back through: Error(string) → Panic → 4byte.directory → block explorer ABI → unknown.
 */
export async function decodeTxRevert(params: {
  from: string
  to: string | null
  value: string
  input: string
  blockNumber: string
  gasUsed: string
  gasLimit: string
  chainId: string
  /** Pre-loaded ABI JSON string — skips block explorer fetch if provided */
  preloadedAbi?: string
  /** Also try a node with full history when the usual one cannot replay it. */
  thorough?: boolean
}): Promise<DecodedRevert> {
  const { from, to, value, input, blockNumber, gasUsed, gasLimit, chainId, preloadedAbi, thorough } = params
  const chain = CHAIN_CONFIGS[chainId]

  const gasUsedN = parseInt(gasUsed, 10) || 0
  const gasLimitN = parseInt(gasLimit, 10) || 0
  const percentUsed = gasLimitN > 0 ? Math.round((gasUsedN / gasLimitN) * 100) : 0
  const gasInfo = { used: gasUsedN, limit: gasLimitN, percentUsed }

  // Out-of-gas: gasUsed ≥ 99% of gasLimit
  if (percentUsed >= 99) {
    return {
      cause: "out_of_gas",
      reason: `Out of gas: ${gasUsedN.toLocaleString()} of ${gasLimitN.toLocaleString()} units consumed (${percentUsed}%). Increase the gas limit in your wallet before retrying.`,
      gasInfo,
    }
  }

  // No target contract, or no RPC configured for this chain.
  //
  // "Reverted by the smart contract." is a FINDING, and nothing was read to
  // support it. The branch directly below has said since #76 that a replay
  // which could not run is a limit of our lookup rather than a silent
  // contract; this branch is the same situation one step earlier, where we do
  // not even have a node to ask. Sepolia is selectable in the dashboard and
  // has no CHAIN_CONFIGS entry, so every Sepolia revert took this path.
  if (!to) {
    return {
      cause: "unknown_revert",
      replayUnavailable: true,
      reason:
        "This transaction has no target contract, so there is no contract error to read. The failure was not diagnosed here.",
      gasInfo,
    }
  }
  if (!chain?.rpcUrl) {
    return {
      cause: "unknown_revert",
      replayUnavailable: true,
      reason:
        `The revert reason could not be READ: no RPC is configured for chain ${chainId}, so the transaction was never replayed and the contract's own error was never retrieved. This is a limit of our lookup, NOT a statement that the contract failed silently.`,
      gasInfo,
    }
  }

  // Replay via eth_call to get the encoded revert reason
  const replay = async (how: { gas?: number; after?: boolean } = {}): Promise<RevertProbe> => {
    let got: RevertProbe = { ran: false, note: "no node asked" }
    for (const url of thorough ? pastNodesFor(chainId) : nodesFor(chainId)) {
      got = await fetchRevertHex(from, to, value, input, blockNumber, url, how)
      if (got.ran) break
    }
    return got
  }
  let probe = await replay()

  if (!probe.ran) {
    return {
      cause: "unknown_revert",
      replayUnavailable: true,
      reason:
        "The revert reason could not be READ: this node could not replay the transaction at its block, so the contract's own error was never retrieved. This is a limit of our lookup, NOT a statement that the contract failed silently.",
      gasInfo,
    }
  }

  const changed: DecodedRevert = {
    cause: "state_dependent",
    reason:
      "The transaction failed on-chain, but replaying it against the state just before its block succeeds. The failure depended on something that changed in the same block: most often another trade moving the price past the slippage limit, or a competing transaction taking the liquidity or position first.",
    gasInfo,
  }
  let afterwards = false
  if (!probe.reverted) {
    if (!thorough) return changed
    // The replay had no gas limit. One that ran out of gas inside a call leaves
    // some unspent, so it isn't caught above, and it succeeds here too.
    if (gasLimitN > 0) {
      const limited = await replay({ gas: gasLimitN })
      if (limited.ran && limited.reverted) {
        return {
          cause: "out_of_gas",
          reason: `Out of gas part-way through: ${gasUsedN.toLocaleString()} of ${gasLimitN.toLocaleString()} units were used (${percentUsed}%), and the step it had reached needed more than was left. The same call succeeds with a higher gas limit.`,
          gasInfo,
        }
      }
    }
    // It did depend on the block. The same call against the state just after it
    // usually fails with the contract's own words for what had changed.
    const later = await replay({ after: true })
    if (!later.ran || !later.reverted) return changed
    probe = later
    afterwards = true
  }

  const named = await nameRevert(probe.hex, { to, chainId, gasInfo, preloadedAbi, thorough })
  if (!afterwards) return named
  const told = named.cause === "custom_error" || named.cause === "revert_reason"
  return told && !MAYBE_LATER.test(named.reason) ? named : changed
}

/** Turn revert data into the contract's own words for it. */
async function nameRevert(
  revertHex: string | null,
  { to, chainId, gasInfo, preloadedAbi, thorough }: {
    to: string; chainId: string; gasInfo: DecodedRevert["gasInfo"]; preloadedAbi: string | undefined; thorough: boolean | undefined
  },
): Promise<DecodedRevert> {
  if (!revertHex || revertHex === "0x" || revertHex.length < 10) {
    return { cause: "unknown_revert", reason: "The smart contract reverted but did not return a specific error message.", gasInfo }
  }

  const raw = revertHex.replace(/^0x/, "")
  const selector = raw.slice(0, 8).toLowerCase()

  // Standard revert string: Error(string)
  if (selector === ERROR_SELECTOR) {
    const message = decodeErrorString(revertHex)
    if (message !== null) {
      return { cause: "revert_reason", reason: sanitizeChainText(message, 200) || "Reverted without a reason string.", rawHex: revertHex, gasInfo }
    }
  }

  // Solidity panic
  if (selector === PANIC_SELECTOR) {
    const code = decodePanicCode(revertHex)
    if (code !== null) {
      const reason = PANIC_MESSAGES[code] ?? `Unknown panic code 0x${code.toString(16)}`
      return { cause: "panic", reason, errorSignature: "Panic(uint256)", rawHex: revertHex, gasInfo }
    }
  }

  // Custom error. The contract's own ABI is asked FIRST and matched on the
  // selector, not on a name borrowed from 4byte.
  //
  // The previous order made the ABI useless exactly where it was needed. It
  // was fetched, parsed, then consulted only to refine a 4byte hit, so a
  // selector 4byte had never seen was reported as unrecognized while the
  // verified ABI naming it sat in memory. Measured on Avalanche: Trader Joe's
  // DLMMRouter reverts with 0xd0a4f13b, absent from 4byte, and its ABI calls
  // it LBRouter__WrongNativeLiquidityParameters.
  //
  // ABI over 4byte is also the right precedence on authority. 4byte is a
  // public registry anyone may write any text into; a verified contract is the
  // authority on its own errors.
  const preloadedErrors: AbiErrorLookup | null = preloadedAbi ? { kind: "ok", errors: parseAbiErrors(preloadedAbi) } : null
  const [sig4byte, abiLookup] = await Promise.all([
    lookup4Byte(selector).then(sig => sig ?? (thorough ? lookupSourcify(selector) : null)),
    preloadedErrors ?? fetchContractErrors(to, chainId),
  ])

  const abiMatch = abiLookup.kind === "ok"
    ? abiLookup.errors.find((e) => abiErrorSelector(e) === selector)
    : undefined

  if (abiMatch) {
    const fullSig = abiErrorSignature(abiMatch)
    return {
      cause: "custom_error",
      reason: fullSig,
      errorName: abiMatch.name,
      errorSignature: fullSig,
      rawHex: revertHex,
      gasInfo,
    }
  }

  if (sig4byte) {
    const errorName = sig4byte.split("(")[0]
    return {
      cause: "custom_error",
      reason: sig4byte,
      ...(errorName ? { errorName } : {}),
      errorSignature: sig4byte,
      rawHex: revertHex,
      gasInfo,
    }
  }

  // Nothing resolved it. WHY nothing resolved it changes what may be said: a
  // contract that was read and does not define this error is unrecognized; a
  // contract that could not be read has not been checked at all.
  if (abiLookup.kind === "unavailable") {
    return {
      cause: "unknown_revert",
      reason:
        "The contract reverted with an error we could not name: the contract's ABI could not be read, so its own definitions were never checked. This is a limit of our lookup, NOT a statement that the error is unknown to the contract.",
      rawHex: revertHex,
      gasInfo,
    }
  }

  return {
    cause: "unknown_revert",
    reason: "The contract reverted with an unrecognized error.",
    rawHex: revertHex,
    gasInfo,
  }
}
