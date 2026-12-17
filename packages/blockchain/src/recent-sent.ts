import { LookupUnavailableError } from "./errors"
import { askNodes, nodesFor, pastNodesFor } from "./nodes"
import { describeCall, type SentTx } from "./sent-history"

/**
 * What a wallet sent in the last few days, read from the network with no
 * indexer, no key and no quota.
 *
 * HOW. A wallet's count of sent transactions goes up by one each time, failed
 * ones included. So compare the count three days ago with the count now: the
 * same means nothing was sent, which two questions prove. Otherwise keep
 * splitting the stretch of blocks and keep only the parts where it went up.
 *
 * WHY ONLY A FEW DAYS. People ask for help within hours. Free nodes answer for
 * recent state far more reliably than for old, and the cost stays small.
 *
 * Throws when any part goes unanswered: a short list read as a full one becomes
 * "no failed transactions" to a customer who has one.
 *
 * THE WITNESS. One network's own node ignores the block it is asked about and
 * answers for right now, with no error, so every wallet looked idle. So before
 * a node is believed it is asked something we know: somebody else's count just
 * before a transaction of theirs. A node that gets it wrong is not used.
 *
 * "SLOW DOWN" IS NOT "NO". Free nodes allow about 25 questions a second. A
 * refusal moves to the next node, and when all are busy it waits and asks again.
 */
export const RECENT_DAYS = 3
const NEWEST = 10
/** Blocks: the first guess at three days, and as far back as `known` is worth starting from. */
const FIRST_LOOK = 20_000
/** Most nodes take several questions at once. Some take a few, some one. */
const BATCH_SIZES = [20, 8, 1]
const TIMEOUT_MS = 8000
const GIVE_UP_MS = 25_000
const WAITS_MS = [0, 600, 1200, 2000]

interface Block { number: string; timestamp: string; transactions: { hash: string; from: string; to: string | null; nonce: string; input: string; type?: string }[] }
type Question = [address: string, block: number]
/** Transactions a person signed. Networks also write their own, with counts that mean something else. */
const SIGNED = new Set(["0x0", "0x1", "0x2", "0x4"])

const hex = (n: number) => "0x" + n.toString(16)
const pause = (ms: number) => new Promise(r => setTimeout(r, ms))

export interface RecentSent {
  txs: SentTx[]
  /** Everything the wallet ever sent here. */
  complete: boolean
  /** Nothing sent after this is missing. Later than three days ago for a wallet with more than we list. */
  since: string
}

/**
 * `known`: the block of the newest one already in hand. Only what came after it
 * is looked for, which is seconds of blocks and not days of them.
 */
export async function recentSent(address: string, chainId: string, known?: number): Promise<RecentSent> {
  const nodes = nodesFor(chainId, true)
  const gone = () => new LookupUnavailableError(chainId)
  const started = Date.now()

  /** Asks until something answers, waiting between rounds. */
  const insist = async <T>(ask: () => Promise<T | null>): Promise<T> => {
    for (const wait of WAITS_MS) {
      if (Date.now() - started + wait > GIVE_UP_MS) break
      if (wait) await pause(wait)
      const r = await ask()
      if (r !== null) return r
    }
    throw gone()
  }
  const need = <T>(method: string, params: unknown[]): Promise<T> => insist(async () => {
    const r = await askNodes(nodes, method, params)
    return r.answered ? (r.result as T | null) : null
  })

  const head = await need<Block>("eth_getBlockByNumber", ["latest", false])
  const top = Number(head.number)
  const now = Number(head.timestamp)

  let witness: { who: string; block: number; max: number } | null = null
  for (let n = top; !witness && n > Math.max(0, top - 60); n -= 10) {
    const blocks = await Promise.all(Array.from({ length: n === top ? 1 : 10 }, (_, i) => need<Block>("eth_getBlockByNumber", [hex(Math.max(1, n - i)), true])))
    const t = blocks.flatMap(b => b.transactions.filter(x => SIGNED.has(x.type ?? "")).slice(-1).map(x => ({ who: x.from, block: Number(b.number) - 1, max: Number(x.nonce) })))[0]
    if (t) witness = t
  }
  if (!witness) throw gone()
  const sure = witness

  const honest = new Map<string, boolean>()
  // Whatever worked last is asked first, so one refusal is not paid every round.
  let ways = pastNodesFor(chainId).flatMap(url => BATCH_SIZES.map(size => ({ url, size })))
  const counts = (blocks: number[]): Promise<number[]> => insist(async () => {
    for (const way of ways) {
      if (!honest.has(way.url)) {
        const said = await countsFrom(way.url, [[sure.who, sure.block]])
        if (said) honest.set(way.url, said[0]! <= sure.max)
      }
      if (!honest.get(way.url)) continue
      const parts = Array.from({ length: Math.ceil(blocks.length / way.size) }, (_, i) => blocks.slice(i * way.size, (i + 1) * way.size))
      const got = await Promise.all(parts.map(p => countsFrom(way.url, p.map((b): Question => [address, b]))))
      if (got.every((g): g is number[] => g !== null)) {
        ways = [way, ...ways.filter(w => w !== way)]
        return got.flat()
      }
    }
    return null
  })

  // Block times drift, so the first guess at "three days ago" is checked and stretched.
  let start = top
  let startedAt = now
  const near = known !== undefined && known <= top && known > top - FIRST_LOOK
  if (near) {
    start = known
    startedAt = Number((await need<Block>("eth_getBlockByNumber", [hex(start), false])).timestamp)
  }
  for (let back = Math.min(FIRST_LOOK, top), i = 0; !near && i < 4 && start > 0; i++) {
    start = Math.max(0, top - back)
    startedAt = Number((await need<Block>("eth_getBlockByNumber", [hex(start), false])).timestamp)
    const age = now - startedAt
    if (age >= RECENT_DAYS * 86_400) break
    back = Math.ceil((back * RECENT_DAYS * 86_400 * 1.05) / Math.max(age, 1))
  }

  const [before, total] = (await counts([start, top])) as [number, number]
  const oldest = Math.max(before, total - NEWEST)

  // Each part is a stretch of blocks with the count just before it and at its end.
  let parts = total > oldest ? [{ lo: start + 1, hi: top, at: before, end: total }] : []
  const found: number[] = []
  while (parts.length) {
    const open = parts.filter(p => { if (p.lo === p.hi) found.push(p.hi); return p.lo < p.hi })
    // Fewer rounds when there is little to find, fewer questions when there is a lot.
    const split = open.length > 3 ? 2 : 4
    const cuts = open.map(p => {
      const step = Math.ceil((p.hi - p.lo + 1) / split)
      return Array.from({ length: split - 1 }, (_, i) => p.lo + step * (i + 1) - 1).filter(b => b < p.hi)
    })
    const read = open.length ? await counts(cuts.flat()) : []
    parts = open.flatMap((p, i) => {
      let { lo, at } = p
      const ends = [...cuts[i]!.map(b => ({ hi: b, end: read.shift()! })), { hi: p.hi, end: p.end }]
      return ends.map(({ hi, end }) => { const part = { lo, hi, at, end }; lo = hi + 1; at = end; return part })
    }).filter(p => p.end > p.at && p.end > oldest)
  }

  const me = address.toLowerCase()
  const txs = (await Promise.all(found.map(async n => {
    const block = await need<Block>("eth_getBlockByNumber", [hex(n), true])
    return Promise.all(block.transactions.filter(t => t.from?.toLowerCase() === me).map(async t => {
      const receipt = await need<{ status?: string }>("eth_getTransactionReceipt", [t.hash])
      return {
        nonce: Number(t.nonce), hash: t.hash, blockNumber: String(n), timestamp: new Date(Number(block.timestamp) * 1000).toISOString(),
        to: t.to, failed: receipt.status === "0x0", ...describeCall(t.input),
      }
    }))
  }))).flat().sort((a, b) => b.nonce - a.nonce)

  const since = (oldest > before ? txs.at(-1)?.timestamp : null) ?? new Date(startedAt * 1000).toISOString()
  return { txs, complete: before === 0 && oldest === 0, since }
}

/** The answers from one node, or null when it did not give every one. */
async function countsFrom(url: string, asked: Question[]): Promise<number[] | null> {
  const calls = asked.map(([who, b], id) => ({ jsonrpc: "2.0", id, method: "eth_getTransactionCount", params: [who, hex(b)] }))
  try {
    const res = await fetch(url, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(calls.length === 1 ? calls[0] : calls), signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if (!res.ok) return null
    const body = (await res.json()) as unknown
    const byId = new Map((Array.isArray(body) ? body : [body]).map((r: { id: number; result?: unknown }) => [r.id, r.result]))
    const out = asked.map((_, id) => { const v = byId.get(id); return typeof v === "string" ? Number(v) : NaN })
    return out.every(Number.isFinite) ? out : null
  } catch {
    return null
  }
}
