import { log } from "@/lib/logger"

/**
 * What a token was worth when the transaction ran, from DefiLlama's free price
 * history. Only a token's address and a time are sent: never a wallet, a
 * transaction or whose page it is for.
 *
 * A price is decoration on an answer that is already complete, so a slow or
 * missing one costs nothing: the amounts stand on their own.
 */
const SLUG: Record<string, string> = {
  "0x1": "ethereum", "0x2105": "base", "0x38": "bsc", "0x89": "polygon", "0xa4b1": "arbitrum", "0xa": "optimism", "0xa86a": "avax", "0x8f": "monad",
  "0x3e7": "hyperliquid", "0x82": "unichain", "0x2611": "plasma", "0x1388": "mantle", "0xa729": "etlk", "0x1237": "robinhood", "0x13b2": "arc", aptos: "aptos",
}
const COIN = "0x0000000000000000000000000000000000000000"
/** Below this the source itself isn't sure, which is usually a pool nobody trades. */
const SURE = 0.9

/** Dollars per whole token, keyed as asked. "coin" is the network's own. Missing means no price, not worthless. */
export async function pricesAt(chain: string, tokens: string[], at: string | null): Promise<Map<string, number>> {
  const out = new Map<string, number>()
  const slug = SLUG[chain], time = at ? Math.floor(Date.parse(at) / 1000) : NaN
  if (!slug || tokens.length === 0 || !Number.isFinite(time)) return out
  const key = (t: string) => `${slug}:${t === "coin" ? (chain === "aptos" ? "0xa" : COIN) : chain === "aptos" ? t.replace(/^0x0+(?=[0-9a-f]+$)/, "0x") : t}`
  try {
    // A price from after "now" doesn't exist yet, and asking for one finds nothing.
    const when = Math.min(time, Math.floor(Date.now() / 1000) - 60)
    const res = await fetch(`https://coins.llama.fi/prices/historical/${when}/${tokens.map(t => encodeURIComponent(key(t))).join(",")}?searchWidth=4h`, { signal: AbortSignal.timeout(2500), cache: "no-store" })
    if (!res.ok) return out
    const { coins } = (await res.json()) as { coins?: Record<string, { price?: number; confidence?: number }> }
    for (const t of tokens) {
      const p = coins?.[key(t)]
      if (p?.price && p.price > 0 && (p.confidence ?? 0) >= SURE) out.set(t, p.price)
    }
  } catch (err) {
    log.warn("desk.prices_unavailable", { reason: err instanceof Error ? err.message : "unknown" })
  }
  return out
}
