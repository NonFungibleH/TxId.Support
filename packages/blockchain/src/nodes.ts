import { CHAIN_CONFIGS, hasOwnRpc } from "./types"

/**
 * Free public nodes that keep old state, best first, measured 2026-12-16 by
 * replaying a call and reading a wallet 1 and 3 days back on each.
 *
 * WHY THEY EXIST. Saying why a transaction failed means replaying it against
 * the state just before it, and most free nodes throw that state away within
 * minutes. On Ethereum the default refuses outright, so of 70 real failures
 * sampled across ten protocols nearly all came back "could not be read". It is
 * also a pool whose members disagree: the same hash answers null on one request
 * and is found on the next.
 *
 * WHY MORE THAN ONE. They are free, and they refuse under load (429), some at
 * 25 questions a second. So there are two or three from different companies,
 * and one refusal does not lose the answer.
 *
 * Used only when a caller asks for `thorough`.
 */
const FULL_HISTORY: Record<string, string[]> = {
  "0x1": ["https://mainnet.gateway.tenderly.co", "https://eth.api.pocket.network", "https://eth-pokt.nodies.app"],
  "0x38": ["https://bnb.gateway.tenderly.co", "https://bsc.api.pocket.network", "https://bsc-mainnet.public.blastapi.io"],
  "0x89": ["https://polygon.gateway.tenderly.co", "https://poly.api.pocket.network", "https://polygon.drpc.org"],
  "0xa4b1": ["https://arbitrum.gateway.tenderly.co", "https://arb-one.api.pocket.network", "https://arb-pokt.nodies.app"],
  "0x3e7": ["https://hyperliquid.drpc.org", "https://hyperliquid.api.pocket.network"],
  "0x1237": ["https://robinhood.api.pocket.network", "https://robinhood.drpc.org"],
  "0x2105": ["https://base.gateway.tenderly.co", "https://mainnet.base.org", "https://base.api.pocket.network"],
  "0xa": ["https://optimism.gateway.tenderly.co", "https://mainnet.optimism.io", "https://op.api.pocket.network"],
  "0xa86a": ["https://avalanche.gateway.tenderly.co", "https://api.avax.network/ext/bc/C/rpc", "https://43114.rpc.thirdweb.com"],
  "0x8f": ["https://monad.gateway.tenderly.co", "https://rpc.monad.xyz", "https://monad.drpc.org"],
  "0x13b2": ["https://arc.gateway.tenderly.co", "https://rpc.mainnet.arc.io", "https://rpc.drpc.mainnet.arc.io"],
  "0xa729": ["https://node.mainnet.etherlink.com", "https://42793.rpc.thirdweb.com"],
  "0x82": ["https://unichain.gateway.tenderly.co", "https://mainnet.unichain.org", "https://unichain.drpc.org"],
  "0x2611": ["https://plasma.gateway.tenderly.co", "https://rpc.plasma.to", "https://9745.rpc.thirdweb.com"],
  "0x1388": ["https://mantle.gateway.tenderly.co", "https://rpc.mantle.xyz", "https://mantle.drpc.org"],
}

/** The nodes to ask, best first. A node set in RPC_URLS always goes first. */
export function nodesFor(chainId: string, thorough = false): string[] {
  const cfg = CHAIN_CONFIGS[chainId]
  if (!cfg?.rpcUrl) return []
  const full = thorough ? FULL_HISTORY[cfg.id] ?? [] : []
  return [...new Set(hasOwnRpc(cfg.id) ? [cfg.rpcUrl, ...full] : [...full, cfg.rpcUrl])]
}

/**
 * Answers every question about the past with the state of right now, and no
 * error. A replay there blames today's balances for yesterday's failure, and a
 * wallet's history reads as "nothing sent". Measured 2026-12-16.
 */
const NOW_ONLY = new Set(["https://rpc.hyperliquid.xyz/evm"])

/** The nodes that can be asked about a past block, for a thorough read. */
export const pastNodesFor = (chainId: string): string[] => nodesFor(chainId, true).filter(u => !NOW_ONLY.has(u))

export type NodeAnswer = { answered: true; result: unknown } | { answered: false }

async function askNode(url: string, method: string, params: unknown[]): Promise<NodeAnswer> {
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      signal: AbortSignal.timeout(8000),
    })
    if (!res.ok) return { answered: false }
    const body = (await res.json()) as { result?: unknown; error?: unknown }
    if (body.error && body.result === undefined) return { answered: false }
    return { answered: true, result: body.result ?? null }
  } catch {
    return { answered: false }
  }
}

/**
 * Ask each node until one HAS the thing.
 *
 * Null is a finding ("never seen it"), so it is only passed on when the best
 * node said it. A lesser node saying null while the best one stayed silent is
 * not an answer.
 */
export async function askNodes(urls: string[], method: string, params: unknown[]): Promise<NodeAnswer> {
  let bestSaidNo = false
  for (const [i, url] of urls.entries()) {
    const r = await askNode(url, method, params)
    if (r.answered && r.result !== null) return r
    if (r.answered && i === 0) bestSaidNo = true
  }
  return bestSaidNo ? { answered: true, result: null } : { answered: false }
}
