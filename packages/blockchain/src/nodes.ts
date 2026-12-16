import { CHAIN_CONFIGS, hasOwnRpc } from "./types"

/**
 * Free public nodes that keep FULL history, measured 2026-12-16 by replaying a
 * call 2,000, 200,000 and 3,000,000 blocks back on each.
 *
 * WHY THEY EXIST. Saying why a transaction failed means replaying it against
 * the state just before it, and most free nodes throw that state away within
 * minutes. On Ethereum the default refuses outright, so of 70 real failures
 * sampled across ten protocols nearly all came back "could not be read". It is
 * also a pool whose members disagree: the same hash answers null on one request
 * and is found on the next.
 *
 * Used only when a caller asks for `thorough`. Networks missing here either
 * keep full history on their own node (HyperEVM, Etherlink) or have no free
 * node that does (Robinhood Chain).
 */
const FULL_HISTORY: Record<string, string> = {
  "0x1": "https://mainnet.gateway.tenderly.co",
  "0x2105": "https://base.gateway.tenderly.co",
  "0x38": "https://bnb.gateway.tenderly.co",
  "0x89": "https://polygon.gateway.tenderly.co",
  "0xa4b1": "https://arbitrum.gateway.tenderly.co",
  "0xa": "https://optimism.gateway.tenderly.co",
  "0xa86a": "https://avalanche.gateway.tenderly.co",
  "0x8f": "https://monad.gateway.tenderly.co",
  "0x13b2": "https://arc.gateway.tenderly.co",
  "0x82": "https://unichain.gateway.tenderly.co",
  "0x2611": "https://plasma.gateway.tenderly.co",
  "0x1388": "https://mantle.gateway.tenderly.co",
}

/**
 * A second one from somebody else, for the four networks whose own node keeps
 * no history. Without it a single free service refusing us (it answers 429
 * under load) loses the reason for every failure on these.
 */
const FULL_HISTORY_BACKUP: Record<string, string> = {
  "0x1": "https://eth-pokt.nodies.app",
  "0x38": "https://bsc-mainnet.public.blastapi.io",
  "0x89": "https://polygon.drpc.org",
  "0xa4b1": "https://arb-pokt.nodies.app",
}

/** The nodes to ask, best first. A node set in RPC_URLS always goes first. */
export function nodesFor(chainId: string, thorough = false): string[] {
  const cfg = CHAIN_CONFIGS[chainId]
  if (!cfg?.rpcUrl) return []
  const full = thorough ? FULL_HISTORY[cfg.id] : undefined
  if (!full || full === cfg.rpcUrl) return [cfg.rpcUrl]
  const free = FULL_HISTORY_BACKUP[cfg.id] ? [full, FULL_HISTORY_BACKUP[cfg.id]!] : [full]
  return hasOwnRpc(cfg.id) ? [cfg.rpcUrl, ...free] : [...free, cfg.rpcUrl]
}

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
