import { getAptosMoves, getAptosTransactionByHash, normalizeAptosAddress } from "@txid/aptos"
import { readTxStories, readTxStory, sanitizeChainText, type TxStory } from "@txid/blockchain"

export type Story = TxStory

const APT = new Set(["0x1::aptos_coin::AptosCoin", normalizeAptosAddress("0xa")])

/** Aptos in the same shape as everything else, so there is one set of words. */
async function readAptos(hash: string): Promise<Story | null> {
  const tx = await getAptosTransactionByHash(hash)
  if (!tx) return null
  const read = tx.success ? await getAptosMoves(tx.version) : { moves: [], tokens: {} }
  if (!read) return null
  const sender = normalizeAptosAddress(tx.sender)
  const [module = "", name = "", fn] = (tx.functionId ?? "").split("::")
  const moves = read.moves.map(m => ({
    token: APT.has(m.token) ? "coin" : m.token, amount: m.amount,
    from: m.out ? m.owner : null, to: m.out ? null : m.owner,
  }))
  const coin = moves.reduce((sum, m) => (m.token !== "coin" ? sum : m.from === sender ? sum - BigInt(m.amount) : m.to === sender ? sum + BigInt(m.amount) : sum), 0n)
  return {
    chain: "aptos", block: tx.version, at: tx.timestamp, sender, to: module ? normalizeAptosAddress(module) : null,
    selector: tx.functionId, value: "0", fee: tx.feeOctas, person: sender,
    relayed: !!tx.feePayer && normalizeAptosAddress(tx.feePayer) !== sender, innerFailed: false,
    coin: String(coin), unwrapped: false, moves,
    tokens: Object.fromEntries(Object.entries(read.tokens).map(([k, v]) => [k, { symbol: sanitizeChainText(v.symbol, 24) || null, decimals: v.decimals }])),
    wrapped: null, signals: [], swaps: [], approval: null, quiet: { kind: "none" },
    // "swap::entry" says what it does in the module's name, not the function's.
    ...(tx.success ? {} : { failed: true as const }),
    ...(fn ? { method: /^(entry|run|execute|main)$/i.test(fn) ? `${name}_${fn}` : fn } : {}),
  }
}

/** What it did, on any network. Null when it couldn't be read. */
export const readStory = (hash: string, chain: string): Promise<Story | null> => (chain === "aptos" ? readAptos(hash) : readTxStory(hash, chain))

/** The same for a list. One that couldn't be read is left out. */
export async function readStories(hashes: string[], chain: string, coins: "skip" | "read"): Promise<Map<string, Story>> {
  if (chain !== "aptos") return readTxStories(hashes, chain, coins)
  const read = await Promise.all(hashes.map(h => readAptos(h).catch(() => null)))
  return new Map(hashes.flatMap((h, i) => (read[i] ? [[h, read[i]!] as const] : [])))
}
