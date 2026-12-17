export interface TokenBalance {
  tokenAddress: string
  symbol: string
  name: string
  decimals: number
  balance: string        // raw balance string
  balanceFormatted: string // human-readable (e.g. "1,234.56")
  usdValue: string | null
  logo: string | null
}

export interface NativeBalance {
  balance: string
  balanceFormatted: string
  symbol: string
}

export interface DecodedRevert {
  cause: "out_of_gas" | "revert_reason" | "custom_error" | "panic" | "unknown_revert" | "state_dependent"
  reason: string           // raw error string or description
  errorName?: string       // e.g. "SlippageTooHigh", used to match error glossary entries
  errorSignature?: string  // e.g. "SlippageTooHigh(uint256,uint256)"
  rawHex?: string
  /**
   * True when the reason is unknown because the REPLAY could not run (no
   * archive state, rate limit, timeout), not because the contract was silent.
   * The two are opposite facts and an answer must not confuse them.
   */
  replayUnavailable?: boolean
  gasInfo: { used: number; limit: number; percentUsed: number }
}

// Diagnosis for a hash that is NOT a mined transaction — pending, stuck,
// dropped, or unaffordable. Produced by diagnosePendingTx via raw JSON-RPC.
export interface PendingDiagnosis {
  cause:
    | "pending_stuck_nonce"      // an earlier pending tx is blocking this one
    | "pending_underpriced"      // gas fee below current network rate
    | "pending_congestion"       // in mempool, just waiting to be mined
    | "dropped"                  // unknown to the node: dropped/replaced/never broadcast
    | "insufficient_gas_balance" // wallet has no native token to pay gas
    // The network refuses this sender before anything runs (Arc: the address is
    // on the USDC blocklist, and USDC is the gas token). Read from the chain,
    // never inferred: an unanswered blocklist check does not produce this.
    | "sender_blocklisted"
    // The node could not be asked at all. NOT a statement about the transaction.
    // This exists because a timed-out RPC used to fall through to "dropped",
    // which the resolver turns into "nothing moved, submit it again".
    | "lookup_failed"
  reason: string                 // plain-English description
  detail?: string                // extra specifics (fees, nonce gap) when available
}

export interface Transaction {
  hash: string
  blockNumber: string
  timestamp: string
  /**
   * How long ago, COMPUTED HERE so the model never subtracts two clocks. It got
   * that wrong by an hour on a real answer (see @txid/shared relativeAge).
   * Null means the timestamp was unusable, never "just now".
   */
  age: string | null
  from: string
  to: string | null
  value: string          // in native currency, formatted
  gasLimit: string       // gas limit set by the sender
  gasUsed: string        // actual gas consumed (gasUsed ≈ gasLimit → out-of-gas)
  status: "success" | "failed"
  summary: string        // human-readable one-liner
  method?: string        // decoded function name from the input selector (when ABI known)
  /**
   * The contracts actually called, when `to` is a router that forwards the call
   * with the user's wallet as sender (Arc's Memo and Multicall3From). Absent
   * when `to` is itself the target. Match protocols on `targets ?? [to]`.
   */
  targets?: string[]
  decodedRevert?: DecodedRevert  // present for failed transactions
}

export interface ChainConfig {
  id: string
  name: string
  nativeCurrency: string
  explorer: string
  /** Moralis chain identifier. Omitted for chains Moralis doesn't index (e.g.
   *  Etherlink) — those route the wallet tools through blockscoutApi + RPC. */
  moralisChain?: string
  rpcUrl: string
  /** Blockscout v2 REST API base (e.g. https://explorer.etherlink.com/api).
   *  Set for non-Moralis chains; the wallet adapter falls back to it. */
  blockscoutApi?: string
  /**
   * The RPC keeps archive state, so a wallet's SENT history can be walked by
   * nonce (see rpc-history.ts): exact, failures included, no indexer needed.
   * Set only where it was verified live; a pruning node would answer old
   * nonce reads with errors, and the walk treats that as unavailable.
   */
  rpcHistory?: boolean
  /**
   * The tokens checked when there is no indexer to enumerate holdings. A
   * balance list built from this says which tokens were checked; it is never a
   * claim that the wallet holds nothing else.
   */
  knownTokens?: { address: string; symbol: string; name: string; decimals: number }[]
  /**
   * An ERC-20 interface over the NATIVE balance (Arc's USDC at 0x3600…). Same
   * money, second view: never list it as a separate holding.
   */
  nativeErc20?: string
}

const DEFAULT_CHAIN_CONFIGS: Record<string, ChainConfig> = {
  "0x1": {
    id: "0x1",
    name: "Ethereum",
    nativeCurrency: "ETH",
    explorer: "https://etherscan.io",
    moralisChain: "eth",
    // cloudflare-eth.com was decommissioned (returns -32046 "Cannot fulfill
    // request"); PublicNode is a reliable keyless replacement.
    rpcUrl: "https://ethereum-rpc.publicnode.com",
  },
  "0x2105": {
    id: "0x2105",
    name: "Base",
    nativeCurrency: "ETH",
    explorer: "https://basescan.org",
    moralisChain: "base",
    rpcUrl: "https://mainnet.base.org",
  },
  "0x38": {
    id: "0x38",
    name: "BNB Chain",
    nativeCurrency: "BNB",
    explorer: "https://bscscan.com",
    moralisChain: "bsc",
    rpcUrl: "https://bsc-dataseed.binance.org",
  },
  "0x89": {
    id: "0x89",
    name: "Polygon",
    nativeCurrency: "MATIC",
    explorer: "https://polygonscan.com",
    moralisChain: "polygon",
    // polygon-rpc.com now returns "tenant disabled" (403); PublicNode is a
    // reliable keyless replacement.
    rpcUrl: "https://polygon-bor-rpc.publicnode.com",
  },
  "0xa4b1": {
    id: "0xa4b1",
    name: "Arbitrum",
    nativeCurrency: "ETH",
    explorer: "https://arbiscan.io",
    moralisChain: "arbitrum",
    rpcUrl: "https://arb1.arbitrum.io/rpc",
  },
  "0xa": {
    id: "0xa",
    name: "Optimism",
    nativeCurrency: "ETH",
    explorer: "https://optimistic.etherscan.io",
    moralisChain: "optimism",
    rpcUrl: "https://mainnet.optimism.io",
  },
  "0xaa36a7": {
    id: "0xaa36a7",
    name: "Sepolia (Testnet)",
    nativeCurrency: "ETH",
    explorer: "https://sepolia.etherscan.io",
    // No moralisChain ON PURPOSE: Moralis testnet coverage is not verified
    // here, and naming a chain it may not serve would turn an unsupported
    // read into a confident wrong one. Without it, getNativeBalance takes the
    // RPC fallback and getTokenBalances THROWS "no indexer configured", which
    // is the honest degradation. Add it only with a response to point at.
    //
    // rpc.sepolia.org answers HTTP 200 with HTML, so it is not used: a 200 is
    // not an answer.
    rpcUrl: "https://ethereum-sepolia-rpc.publicnode.com",
  },
  "0xa86a": {
    id: "0xa86a",
    name: "Avalanche",
    nativeCurrency: "AVAX",
    explorer: "https://snowtrace.io",
    moralisChain: "avalanche",
    rpcUrl: "https://api.avax.network/ext/bc/C/rpc",
  },
  "0x8f": {
    id: "0x8f",
    name: "Monad",
    nativeCurrency: "MON",
    explorer: "https://monadscan.com",
    // Moralis indexes Monad (its own supported-chains table lists 0x8f), so
    // this is an ordinary Moralis chain and needs no fallback wallet path.
    moralisChain: "0x8f",
    rpcUrl: "https://rpc.monad.xyz",
  },
  "0x3e7": {
    id: "0x3e7",
    name: "HyperEVM",
    nativeCurrency: "HYPE",
    explorer: "https://hyperevmscan.io",
    // RPC-ONLY, like Robinhood Chain. Moralis does not list 999 in its own
    // supported-chains table, and there is no reachable Blockscout (both
    // obvious hosts 404). Etherscan V2 covers the chain for ABI and contract
    // verification, which needs no wallet path at all.
    //
    // What that costs, and it is the same trade Robinhood takes: token balances
    // and transaction history need an index, so they are UNAVAILABLE and throw
    // rather than reporting an empty wallet. Single-transaction lookup, revert
    // decoding, native balance, nonce and gas all run on the RPC, which is the
    // failed-transaction path and the reason anyone opens the assistant.
    //
    // NOTE ON THE CHAIN ID: chainid.network still lists 999 as a legacy
    // "Wanchain Testnet". That registration is stale. Etherscan V2's own
    // chainlist reports 999 as HyperEVM Mainnet with explorer hyperevmscan.io,
    // and the RPC below returns 0x3e7. Do not "correct" this against that list.
    rpcUrl: "https://rpc.hyperliquid.xyz/evm",
  },
  "0x13b2": {
    id: "0x13b2",
    name: "Arc",
    // Circle's L1 (5042). Gas IS USDC, held natively at 18 decimals; the ERC-20
    // at 0x3600… is the same balance at 6 decimals (see nativeErc20).
    nativeCurrency: "USDC",
    explorer: "https://explorer.arc.io",
    rpcUrl: "https://rpc.mainnet.arc.io",
    // No free indexer, measured 2026-11-25: Moralis's OpenAPI chain enum has no
    // Arc, there is no Blockscout API, explorer.arc.io sits behind a Cloudflare
    // challenge, and Etherscan V2 lists 5042 as "Paid Plan required". The
    // public RPC DOES keep archive state (eth_getTransactionCount answers at
    // block 1,000,000), so sent history is walked by nonce instead.
    rpcHistory: true,
    nativeErc20: "0x3600000000000000000000000000000000000000",
    // From docs.arc.io/arc/references/contract-addresses, mainnet tab.
    knownTokens: [
      { address: "0xbEf5f6d51CB62b58e6A8f77868681825C6fe21c1", symbol: "EURC", name: "Euro Coin", decimals: 6 },
      { address: "0x8a5D989Bbb96929F689B0200f435f53dA42bF490", symbol: "USYC", name: "US Yield Coin", decimals: 6 },
      { address: "0x171A4217b86A807A64eB94757Db6849fb4bDbAA0", symbol: "cirBTC", name: "Circle Wrapped Bitcoin", decimals: 8 },
      { address: "0x128cC466B61f542da60c70e3aA11c10e19B84EDB", symbol: "WETH", name: "Wrapped Ether", decimals: 18 },
    ],
  },
  "0x1237": {
    id: "0x1237",
    name: "Robinhood Chain",
    nativeCurrency: "ETH",
    explorer: "https://robinhoodchain.blockscout.com",
    rpcUrl: "https://rpc.mainnet.chain.robinhood.com",
    // NO blockscoutApi, deliberately. The explorer is Blockscout, but its API
    // sits behind a Cloudflare bot challenge that returns the interstitial to
    // any non-browser client; only a spoofed browser User-Agent gets through,
    // and we do not defeat bot detection to read a public API. The explorer URL
    // above is still correct for links a user clicks.
    //
    // What that costs: token balances and recent-transaction lists need an
    // indexer, so they are UNAVAILABLE here and getTokenBalances throws "No
    // indexer configured" rather than reporting an empty wallet. Single
    // transaction lookup, revert decoding, native balance, nonce and gas all
    // run on the RPC and work normally, which is the failed-transaction path.
    //
    // To light up the rest: Alchemy indexes this chain and is Robinhood's own
    // recommended provider. Point RPC_URLS at it for a keyed endpoint today
    // ({"robinhood":"https://robinhood-mainnet.g.alchemy.com/v2/KEY"}); the
    // indexed lists need an Alchemy wallet adapter alongside Moralis/Blockscout.
  },
  "0x82": {
    id: "0x82",
    name: "Unichain",
    nativeCurrency: "ETH",
    explorer: "https://uniscan.xyz",
    rpcUrl: "https://mainnet.unichain.org",
    // Moralis does not index 130 (checked against Moralis's own chain list), but
    // Blockscout v2 is live and complete, so this takes the Etherlink route and
    // gets the FULL wallet path. Verified against a live address: token-balances
    // returned 20 holdings and transactions returned 50 items.
    blockscoutApi: "https://unichain.blockscout.com/api",
  },
  "0x2611": {
    id: "0x2611",
    name: "Plasma",
    nativeCurrency: "XPL",
    explorer: "https://plasmascan.to",
    // RPC-ONLY, like HyperEVM and Robinhood Chain. Moralis does not index 9745,
    // and there is NO Blockscout: plasmascan.to answers /api/v2/... with HTML,
    // and its /api tells you to use api.plasmascan.to, which is Etherscan-family
    // and V2-only. So token balances and transaction history are UNAVAILABLE and
    // throw rather than reporting an empty wallet. Single-transaction lookup,
    // revert decoding, native balance, nonce and gas all run on the RPC, which is
    // the failed-transaction path and the reason anyone opens the assistant.
    //
    // WORTH KNOWING: 9745 IS in Etherscan V2 at status 1, so an Etherscan-based
    // wallet path would light this chain up along with Mantle and HyperEVM. That
    // is the one piece of work that would upgrade three chains at once.
    rpcUrl: "https://rpc.plasma.to",
  },
  "0x1388": {
    id: "0x1388",
    name: "Mantle",
    nativeCurrency: "MNT",
    explorer: "https://mantlescan.xyz",
    // RPC-ONLY. Moralis does not index 5000 and no Blockscout answered at either
    // obvious host. Same trade as Plasma above, and the same upgrade path via
    // Etherscan V2, which covers 5000 at status 1.
    //
    // nativeCurrency is MNT, not ETH. Mantle is an L2 whose gas token is its own,
    // so a "top up your ETH" answer here would be wrong on a chain that has none.
    rpcUrl: "https://rpc.mantle.xyz",
  },
  "0xa729": {
    id: "0xa729",
    name: "Etherlink",
    nativeCurrency: "XTZ",
    explorer: "https://explorer.etherlink.com",
    rpcUrl: "https://node.mainnet.etherlink.com",
    blockscoutApi: "https://explorer.etherlink.com/api",
    // No moralisChain — Moralis doesn't index Etherlink; wallet tools use
    // Blockscout (recent txs, balances) + RPC (single tx, revert decode).
  },
}

/**
 * Swap any chain's RPC endpoint from the environment, without a deploy.
 *
 * WHY. Every EVM chain above defaults to a FREE PUBLIC endpoint with no key,
 * no quota and no SLA: bsc-dataseed for BNB Chain, publicnode for Ethereum,
 * and so on. They are fine for development and they throttle under real
 * traffic, which surfaces as the assistant telling a user it cannot read the
 * chain. That happened in a live demo, and the URL being a hardcoded constant
 * meant the only fix was a commit and a deploy.
 *
 * The RPC is not a minor path. `diagnose_wallet` reads balance, nonce and
 * pending count through it, `get_network_status` reads gas through it, and the
 * failed-transaction decoder replays through it. When it throttles, the most
 * valuable answers are the ones that stop working.
 *
 * Set RPC_URLS to a JSON object keyed by chain id OR by chain name:
 *
 *   RPC_URLS={"bnb":"https://bnb.example.com/v2/KEY","ethereum":"https://eth.example.com/KEY"}
 *
 * Names are accepted because `0x38` tells a human nothing, and an env var
 * nobody can read is one nobody maintains. Matching ignores case and spaces,
 * so "BNB Chain", "bnbchain" and "bsc" all resolve. Hex ids keep working.
 *
 * Unlisted chains keep their default. A malformed value is ignored rather than
 * thrown, because a typo in an env var must not take every chain down.
 */
/**
 * One canonical spelling for a chain id, so two representations of the SAME
 * chain never compare as different.
 *
 * WHY THIS EXISTS. Chain ids reach us in both forms: wallets return hex from
 * `eth_chainId` ("0x38"), while interfaces and humans use decimal ("56"). They
 * were compared as raw strings, so "56" did not match "0x38" and the assistant
 * told users on BNB Chain that they were on the wrong network and should
 * switch. That is the most damaging shape of wrong answer we can produce:
 * confident, specific, actionable, and sending someone to fix something that
 * was never broken. Found on the public demo, where every connected wallet hit
 * it, because /check uses decimal and its contract list uses hex.
 *
 * Convention is the one wallets use: a leading 0x means hex, otherwise
 * decimal. Non-EVM ids ("solana", "aptos") pass through untouched.
 */
export function canonicalChainId(chain: string): string {
  const raw = chain.trim().toLowerCase()
  if (!raw) return raw
  if (/^0x[0-9a-f]+$/.test(raw)) {
    const n = Number.parseInt(raw, 16)
    return Number.isFinite(n) ? `0x${n.toString(16)}` : raw
  }
  if (/^[0-9]+$/.test(raw)) {
    const n = Number.parseInt(raw, 10)
    return Number.isFinite(n) ? `0x${n.toString(16)}` : raw
  }
  return raw
}

/** Extra spellings people actually type for a chain. */
const CHAIN_ALIASES: Record<string, string> = {
  robinhood: "0x1237",
  rhc: "0x1237",
  bsc: "0x38",
  binance: "0x38",
  eth: "0x1",
  mainnet: "0x1",
  matic: "0x89",
  arb: "0xa4b1",
  op: "0xa",
  avax: "0xa86a",
}

const normalise = (s: string) => s.toLowerCase().replace(/[\s_-]/g, "")

/** A chain id, or a chain name, to a chain id. Null if it matches nothing. */
function resolveChainKey(key: string): string | null {
  if (DEFAULT_CHAIN_CONFIGS[key]) return key
  const k = normalise(key)
  const alias = CHAIN_ALIASES[k]
  if (alias && DEFAULT_CHAIN_CONFIGS[alias]) return alias
  for (const [id, cfg] of Object.entries(DEFAULT_CHAIN_CONFIGS)) {
    if (normalise(cfg.name) === k || normalise(id) === k) return id
  }
  return null
}

function rpcOverrides(): Record<string, string> {
  const raw = process.env.RPC_URLS
  if (!raw) return {}
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== "object") return {}
    const out: Record<string, string> = {}
    for (const [key, url] of Object.entries(parsed as Record<string, unknown>)) {
      // Only http(s). A wrong scheme here would fail on every call instead of
      // falling back, which is worse than ignoring it.
      if (typeof url !== "string" || !/^https?:\/\//i.test(url)) continue
      const chainId = resolveChainKey(key)
      if (chainId) out[chainId] = url
    }
    // A SET-BUT-USELESS VALUE IS THE DANGEROUS CASE. Ignoring bad input keeps a
    // typo from taking every chain down, but it also means someone can believe
    // they have moved off the public endpoints when they have not. Say so.
    if (Object.keys(out).length === 0) {
      console.warn("[chains] RPC_URLS parsed but contained no usable http(s) endpoints. Still using the free public ones.")
    }
    return out
  } catch {
    console.warn("[chains] RPC_URLS is set but is not valid JSON. Ignoring it and using the free public endpoints.")
    return {}
  }
}

/**
 * Every chain, reachable by BOTH spellings of its id.
 *
 * WHY BOTH. A chain id arrives in two forms: wallets and our own integration
 * snippet use hex ("0x38"), while wagmi and viem hand the host page a NUMBER
 * (56) that `window.txid.identify` stringifies to "56". Every lookup in this
 * package is a raw `CHAIN_CONFIGS[chainId]`, so the decimal form missed and
 * fell through to whatever default the call site named. For Moralis that
 * default was "eth": we asked for a BNB Chain transaction on Ethereum, got a
 * truthful "no such transaction", and told the user their swap never happened
 * while their money had already moved. Registering both spellings fixes all
 * thirty-eight lookups at once, with no call-site changes.
 *
 * `cfg.id` stays hex, so anything reading the config back still sees one
 * canonical spelling. DEFAULT_CHAIN_CONFIGS is deliberately left hex-only:
 * resolveChainKey enumerates it and must not see every chain twice.
 */
/**
 * The native token's symbol, or an honest placeholder.
 *
 * Seven call sites did `CHAIN_CONFIGS[chainId]?.nativeCurrency ?? "ETH"`. After
 * both chain id spellings were registered that default became unreachable for
 * every supported chain, but it is still the wrong shape: an unknown chain
 * would have labelled a BNB balance as ETH. "native token" is what we know.
 */
export function nativeSymbol(chainId: string): string {
  return CHAIN_CONFIGS[chainId]?.nativeCurrency ?? "native token"
}

/** True when RPC_URLS names a node for this chain, i.e. somebody chose it. */
export const hasOwnRpc = (id: string): boolean =>
  !!CHAIN_CONFIGS[id] && CHAIN_CONFIGS[id]!.rpcUrl !== DEFAULT_CHAIN_CONFIGS[id]?.rpcUrl

export const CHAIN_CONFIGS: Record<string, ChainConfig> = (() => {
  const overrides = rpcOverrides()
  const merged: Record<string, ChainConfig> = {}
  for (const [id, cfg] of Object.entries(DEFAULT_CHAIN_CONFIGS)) {
    merged[id] = overrides[id] ? { ...cfg, rpcUrl: overrides[id]! } : cfg
  }
  for (const [id, cfg] of Object.entries({ ...merged })) {
    if (!id.startsWith("0x")) continue
    const decimal = String(Number.parseInt(id, 16))
    if (!merged[decimal]) merged[decimal] = cfg
  }
  return merged
})()
