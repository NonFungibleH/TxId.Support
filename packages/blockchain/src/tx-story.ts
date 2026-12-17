import { AVALANCHE, coinsMoved } from "./avalanche-data"
import { eventTopic0 } from "./keccak"
import { BUSY, nodesFor, pastNodesFor } from "./nodes"
import { readReceipt, type QuietCheck } from "./quiet-refusal"
import { preciseName } from "./sent-history"
import { sanitizeChainText } from "./text"
import { decodeString } from "./token"
import { CHAIN_CONFIGS } from "./types"

/**
 * What a transaction actually did: whose it was, every token that moved, what
 * the network's own coin did, and what kind of thing it was. Facts only. The
 * words are the caller's.
 *
 * WHY. "It went through" is the least useful true answer there is. A customer
 * writes in about a transaction that worked because they can't see the result,
 * and the support person needs what was swapped, for how much, and where it went.
 *
 * No key and no AI: one receipt, one block, and two balances of the wallet.
 */
export interface StoryMove {
  token: string
  /** Null when the source only gives one side, as Aptos does. */
  from: string | null
  to: string | null
  /** In the token's smallest unit. */
  amount: string
  /** Set for an NFT: which one. */
  id?: string
}

export interface StoryToken { symbol: string | null; decimals: number | null }

/** What the events say was done. Several can be true of one transaction. */
export type Signal = "swap" | "add" | "remove" | "supply" | "withdraw" | "borrow" | "repay" | "bridge" | "collateral_on" | "collateral_off"

export interface TxStory {
  chain: string
  block: string
  at: string | null
  sender: string
  to: string | null
  selector: string | null
  /** What was called, when its data says so better than its name does. */
  method?: string
  /** The network marked it failed. Nothing moved, and the reason is somebody else's job. */
  failed?: true
  /** Coins attached to the call, in the smallest unit. */
  value: string
  /** Paid for gas, in the coin's smallest unit. */
  fee: string
  /**
   * Whose transaction this is. A smart wallet's, and a signed order's, is sent
   * by somebody else, and the sender is then not the customer. Null when one
   * transaction carries several customers' and it can't be said which is meant.
   */
  person: string | null
  /** Somebody else sent it, and paid the fee. */
  relayed: boolean
  /** A smart wallet's own action failed inside a transaction marked successful. */
  innerFailed: boolean
  /** Change in the person's coins, the fee left out. Null when it wasn't read. */
  coin: string | null
  /** It wasn't read, and nothing else rules out that some moved. */
  unsure?: true
  /** Coins were unwrapped somewhere in here, so some may have come back. */
  unwrapped: boolean
  moves: StoryMove[]
  tokens: Record<string, StoryToken>
  /** This network's token version of its own coin (WETH, WAVAX). */
  wrapped: string | null
  signals: Signal[]
  /** The contract behind each swap, in order. The same one twice is two swaps. */
  swaps: string[]
  approval: { token: string; spender: string; amount: string; unlimited: boolean } | null
  quiet: QuietCheck
}

interface Log { address: string; topics: string[]; data: string }
interface Tx { from: string; to: string | null; value: string; input: string; blockNumber: string | null }
interface Receipt { from: string; to: string | null; status: string; gasUsed: string; effectiveGasPrice?: string; l1Fee?: string; operatorFeeScalar?: string; operatorFeeConstant?: string; daFootprintGasScalar?: string; logs: Log[] }

const t = eventTopic0
const TRANSFER = t("Transfer(address,address,uint256)")
const TRANSFER_ONE = t("TransferSingle(address,address,address,uint256,uint256)")
const WRAP = t("Deposit(address,uint256)")
const UNWRAP = t("Withdrawal(address,uint256)")
const USER_OP = t("UserOperationEvent(bytes32,address,address,uint256,bool,uint256,uint256)")
const SAFE_OK = t("ExecutionSuccess(bytes32,uint256)")
const SAFE_FAILED = t("ExecutionFailure(bytes32,uint256)")

/** The four published EntryPoint contracts. Anyone can emit the event; only these mean it. */
const ENTRY_POINTS = new Set([
  "0x5ff137d4b0fdcd49dca30c7cf57e578a026d2789", "0x0000000071727de22e5e9d8baf0edac6f37da032",
  "0x4337084d9e255ff0702461cf8895ce9e3b5ff108", "0x433709009b8330fda32311df1c2afa402ed8d009",
])

const COW_TRADE = t("Trade(address,address,address,uint256,uint256,uint256,bytes)")
const UNISWAPX_FILL = t("Fill(bytes32,address,address,uint256)")
/**
 * Apps where the customer signs an order and somebody else sends it. The event
 * names the customer, in the topic given here. Addresses seen live 2026-12-17.
 */
const ORDERS = new Map<string, [string, number]>([
  ["0x9008d19f58aabd9ed0d60971565aa8510560ab41", [COW_TRADE, 1]],
  ["0x00000011f84b9aa48e5f8aa8b9897600006289be", [UNISWAPX_FILL, 3]], ["0x6000da47483062a0d734ba3dc7576ce6a0b645c4", [UNISWAPX_FILL, 3]],
  ["0xb274d5f4b833b61b340b654d600a864fb604a87c", [UNISWAPX_FILL, 3]], ["0x000000008a8330b5d1f43a62bf4c673a49f27ba0", [UNISWAPX_FILL, 3]],
])

/**
 * Event to meaning. Every one was seen on a live network on 2026-12-17. The
 * number is how many topics it must have, where two protocols share a
 * signature: a lender's Mint and a trading pair's Mint differ only in that.
 */
const MEANS = new Map<string, [Signal, number?]>(([
  ["Swap(address,uint256,uint256,uint256,uint256,address)", "swap"],
  ["Swap(address,address,int256,int256,uint160,uint128,int24)", "swap"],
  ["Swap(address,address,int256,int256,uint160,uint128,int24,uint128,uint128)", "swap"],
  ["Swap(address,address,int256,int256,uint160,uint128,int24,uint24,uint24)", "swap"],
  ["Swap(bytes32,address,int128,int128,uint160,uint128,int24,uint24)", "swap"],
  ["Swap(bytes32,address,int128,int128,uint160,uint128,int24,uint24,uint16)", "swap"],
  ["Swap(bytes32,address,int128,int128,uint24,uint24,uint16)", "swap"],
  ["Swap(address,address,uint24,bytes32,bytes32,uint24,bytes32,bytes32)", "swap"],
  ["Swap(address,address,uint256,uint256,uint256,uint256)", "swap"],
  ["Swap(bytes32,address,address,uint256,uint256)", "swap"],
  ["Swap(address,address,address,uint256,uint256,uint256,uint256)", "swap"],
  ["TokenExchange(address,int128,uint256,int128,uint256)", "swap"],
  ["TokenExchange(address,uint256,uint256,uint256,uint256)", "swap"],
  ["TokenExchange(address,uint256,uint256,uint256,uint256,uint256,uint256)", "swap"],
  ["Mint(address,address,int24,int24,uint128,uint256,uint256)", "add"],
  ["IncreaseLiquidity(uint256,uint128,uint256,uint256)", "add"],
  ["IncreaseLiquidity(uint256,uint128,uint128,uint256,uint256,address)", "add"],
  ["DepositedToBins(address,address,uint256[],bytes32[])", "add"],
  ["Burn(address,uint256,uint256,address)", "remove"],
  ["Burn(address,address,uint256,uint256)", "remove"],
  ["Burn(address,int24,int24,uint128,uint256,uint256)", "remove"],
  ["DecreaseLiquidity(uint256,uint128,uint256,uint256)", "remove"],
  ["WithdrawnFromBins(address,address,uint256[],bytes32[])", "remove"],
  ["Supply(address,address,address,uint256,uint16)", "supply"],
  ["Supply(bytes32,address,address,uint256,uint256)", "supply"],
  ["SupplyCollateral(bytes32,address,address,uint256)", "supply"],
  ["Deposit(address,address,uint256,uint256)", "supply", 3],
  ["Withdraw(address,address,address,uint256)", "withdraw"],
  ["Withdraw(bytes32,address,address,address,uint256,uint256)", "withdraw"],
  ["WithdrawCollateral(bytes32,address,address,address,uint256)", "withdraw"],
  ["Withdraw(address,address,address,uint256,uint256)", "withdraw", 4],
  ["Redeem(address,uint256,uint256)", "withdraw", 1],
  ["Borrow(address,address,address,uint256,uint8,uint256,uint16)", "borrow"],
  ["Borrow(address,uint256,uint256,uint256)", "borrow", 1],
  ["Borrow(bytes32,address,address,address,uint256,uint256)", "borrow"],
  ["Repay(address,address,address,uint256,bool)", "repay"],
  ["Repay(bytes32,address,address,uint256,uint256)", "repay"],
  ["RepayBorrow(address,address,uint256,uint256,uint256)", "repay", 1],
  ["MarketEntered(address,address)", "collateral_on"],
  ["MarketExited(address,address)", "collateral_off"],
  ["PacketSent(bytes,bytes,address)", "bridge"],
  ["DepositForBurn(address,uint256,address,bytes32,uint32,bytes32,bytes32,uint256,uint32,bytes)", "bridge"],
  ["FundsDeposited(bytes32,bytes32,uint256,uint256,uint256,uint256,uint32,uint32,uint32,bytes32,bytes32,bytes32,bytes)", "bridge"],
  ["LogMessagePublished(address,uint64,uint32,bytes,uint8)", "bridge"],
] as [string, Signal, number?][]).map(([s, m, n]) => [t(s), n === undefined ? [m] : [m, n]]))
const MINT = t("Mint(address,uint256,uint256)")
const V3_BURN = t("Burn(address,int24,int24,uint128,uint256,uint256)")
const V4_MODIFY = t("ModifyLiquidity(bytes32,address,int24,int24,int256,bytes32)")

/** Each network's token version of its own coin, checked by name on every one, 2026-12-17. Arc has none. */
const WRAPPED: Record<string, string> = {
  "0x1": "0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2",
  "0x2105": "0x4200000000000000000000000000000000000006",
  "0xa": "0x4200000000000000000000000000000000000006",
  "0x82": "0x4200000000000000000000000000000000000006",
  "0xa4b1": "0x82af49447d8a07e3bd95bd0d56f35241523fbab1",
  "0x38": "0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c",
  "0x89": "0x0d500b1d8e8ef31e21c99d1db9a6444d3adf1270",
  "0xa86a": "0xb31f66aa3c1e785363f0875a1b74e27b85fd66c7",
  "0x3e7": "0x5555555555555555555555555555555555555555",
  "0x8f": "0x3bd359c1119da7da1d913d1c4d2b7c461115433a",
  "0x2611": "0x6100e367285b01f48d07953803a2d8dca5d19873",
  "0x1388": "0x78c1b0c915c4faa5fffa6cabf0219da63d7f4cb8",
  "0xa729": "0xc9b53ab2679f573e480d01e0f49e2b5cfb7a3eab",
  "0x1237": "0x0bd7d308f8e1639fab988df18a8011f41eacad73",
}

const APPROVE = "0x095ea7b3" // approve(address,uint256)
const MAX_TOKENS = 12
const HALF = 1n << 255n

const word = (data: string, i: number) => BigInt(`0x${data.slice(2 + 64 * i, 66 + 64 * i) || "0"}`)
const addressIn = (w: string) => `0x${w.slice(-40)}`.toLowerCase()

function meaning(l: Log): Signal | null {
  const topic = l.topics[0] ?? ""
  if (topic === MINT) return l.topics.length === 1 ? "supply" : "add"
  // Collecting fees from a position "burns" nothing at all. That is not a withdrawal.
  if (topic === V3_BURN && word(l.data, 0) === 0n) return null
  if (topic === V4_MODIFY) {
    const delta = word(l.data, 2)
    return delta === 0n ? null : delta >= HALF ? "remove" : "add"
  }
  const m = MEANS.get(topic)
  return m && (m[1] === undefined || m[1] === l.topics.length) ? m[0] : null
}

/** Who the transaction belongs to, when that isn't simply who sent it. */
function owner(r: Receipt): { person: string | null; relayed: boolean; innerFailed: boolean; order?: true } {
  const ops = r.logs.filter(l => l.topics[0] === USER_OP && ENTRY_POINTS.has(l.address.toLowerCase()) && l.topics.length === 4)
  if (ops.length === 1) return { person: addressIn(ops[0]!.topics[2]!), relayed: true, innerFailed: word(ops[0]!.data, 1) === 0n }
  if (ops.length > 1) return { person: null, relayed: true, innerFailed: false }
  const orders = [...new Set(r.logs.flatMap(l => {
    const o = ORDERS.get(l.address.toLowerCase()), who = o && l.topics[0] === o[0] ? l.topics[o[1]] : undefined
    return who ? [addressIn(who)] : []
  }))]
  if (orders.length > 0) return { person: orders.length === 1 ? orders[0]! : null, relayed: true, innerFailed: false, order: true }
  // A Safe: one owner sends, and the money is the Safe's.
  const safe = r.logs.find(l => l.address.toLowerCase() === r.to?.toLowerCase() && (l.topics[0] === SAFE_OK || l.topics[0] === SAFE_FAILED))
  if (safe) return { person: safe.address.toLowerCase(), relayed: true, innerFailed: safe.topics[0] === SAFE_FAILED }
  return { person: r.from.toLowerCase(), relayed: false, innerFailed: false }
}

function movesIn(r: Receipt, person: string | null, wrapped: string | null, mirror: string | null): StoryMove[] {
  const out: StoryMove[] = []
  const add = (m: StoryMove) => { if (m.amount !== "0" && m.token !== mirror) out.push(m) }
  for (const l of r.logs) {
    const token = l.address.toLowerCase()
    const [topic, a, b, c] = l.topics
    if (topic === TRANSFER && a && b && !c && l.data.length >= 66) add({ token, from: addressIn(a), to: addressIn(b), amount: String(word(l.data, 0)) })
    else if (topic === TRANSFER && a && b && c) add({ token, from: addressIn(a), to: addressIn(b), amount: "1", id: String(BigInt(c)) })
    else if (topic === TRANSFER_ONE && b && c) add({ token, from: addressIn(b), to: addressIn(c), amount: String(word(l.data, 1)), id: String(word(l.data, 0)) })
  }
  // Wrapping and unwrapping move the wrapped token without a Transfer. The same
  // event name is used by staking contracts, so only the real one counts, and
  // some networks' version emits a Transfer as well.
  for (const l of r.logs) {
    if (!person || l.address.toLowerCase() !== wrapped || !l.topics[1] || addressIn(l.topics[1]) !== person) continue
    const amount = String(word(l.data, 0)), into = l.topics[0] === WRAP
    if (!into && l.topics[0] !== UNWRAP) continue
    if (!out.some(m => m.token === wrapped && m.amount === amount && (into ? m.to : m.from) === person && BigInt((into ? m.from : m.to) ?? "1") === 0n)) {
      add({ token: wrapped, from: into ? wrapped : person, to: into ? person : wrapped, amount })
    }
  }
  return out
}

function approvalIn(tx: Tx): TxStory["approval"] {
  if (!tx.to || !tx.input.startsWith(APPROVE) || tx.input.length < 138) return null
  const amount = word(`0x${tx.input.slice(10)}`, 1)
  // "Unlimited" is written several ways. Nobody types a number this size by hand.
  return { token: tx.to.toLowerCase(), spender: addressIn(tx.input.slice(34, 74)), amount: String(amount), unlimited: amount >= 1n << 95n }
}

/**
 * Everything charged for running it. Networks built on Ethereum add a charge
 * for posting there, and some an operator's fee on top. Checked against what
 * wallets actually paid on 15 networks, 2026-12-17: exact to the last digit.
 */
function feePaid(r: Receipt): bigint {
  const gas = BigInt(r.gasUsed), scalar = BigInt(r.operatorFeeScalar ?? "0x0")
  const operator = (r.daFootprintGasScalar !== undefined ? gas * scalar * 100n : (gas * scalar) / 1_000_000n) + BigInt(r.operatorFeeConstant ?? "0x0")
  return gas * BigInt(r.effectiveGasPrice ?? "0x0") + BigInt(r.l1Fee ?? "0x0") + operator
}

export function storyFrom(chain: string, tx: Tx, r: Receipt): Omit<TxStory, "at" | "coin" | "tokens"> {
  const cfg = CHAIN_CONFIGS[chain]
  const wrapped = WRAPPED[cfg?.id ?? chain] ?? null
  const { order, ...who } = owner(r)
  const ok = r.status === "0x1"
  const found = ok ? r.logs.map(meaning) : []
  const method = preciseName(tx.input)
  return {
    chain, block: String(BigInt(tx.blockNumber!)), sender: tx.from.toLowerCase(), to: tx.to?.toLowerCase() ?? null,
    selector: tx.input.length >= 10 ? tx.input.slice(0, 10).toLowerCase() : null,
    ...(method ? { method } : {}), ...(ok ? {} : { failed: true as const }),
    value: String(BigInt(tx.value)),
    fee: String(feePaid(r)),
    ...who,
    unwrapped: r.logs.some(l => l.address.toLowerCase() === wrapped && l.topics[0] === UNWRAP),
    moves: ok ? movesIn(r, who.person, wrapped, cfg?.nativeErc20?.toLowerCase() ?? null) : [],
    wrapped,
    signals: [...new Set([...(order && ok ? ["swap" as const] : []), ...found.filter((s): s is Signal => s !== null)])],
    swaps: r.logs.filter((_, i) => found[i] === "swap").map(l => l.address.toLowerCase()),
    approval: ok ? approvalIn(tx) : null,
    quiet: readReceipt(r),
  }
}

type Question = [string, unknown[]]

const REST_MS = 20_000
const busyUntil = new Map<string, number>()

/**
 * Many questions, few requests. A question no node answered stays `undefined`.
 * Round every node, then once more round the ones that were only busy: free ones
 * turn questions away under load, and plain USDC was shown as a bare address
 * with its amount "not readable". One that has just said it is busy goes to the
 * back for a while, rather than being asked first every time.
 * `must`: null means this node hasn't got it, and another might.
 */
async function askMany(nodes: string[], calls: Question[], { must = false, size = 10 } = {}): Promise<unknown[]> {
  const out: unknown[] = calls.map(() => undefined)
  const missing = () => calls.map((_, i) => i).filter(i => out[i] === undefined)
  const resting = (url: string) => (busyUntil.get(url) ?? 0) > Date.now()
  let asking = [...nodes].sort((a, b) => Number(resting(a)) - Number(resting(b)))
  for (let round = 0; round < 2 && asking.length && missing().length; round++) {
    if (round) await new Promise(done => setTimeout(done, 900))
    const busy = new Set<string>()
    for (const url of asking) {
      const left = missing()
      if (left.length === 0) break
      const groups = Array.from({ length: Math.ceil(left.length / size) }, (_, g) => left.slice(g * size, (g + 1) * size))
      await Promise.all(groups.map(async ids => {
        try {
          const res = await fetch(url, {
            method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(6000),
            body: JSON.stringify(ids.map(id => ({ jsonrpc: "2.0", id, method: calls[id]![0], params: calls[id]![1] }))),
          })
          if (res.status === 429) busy.add(url)
          const rows = res.ok ? ((await res.json()) as unknown) : null
          for (const row of (Array.isArray(rows) ? rows : rows ? [rows] : []) as { id?: number; result?: unknown; error?: { message?: string } }[]) {
            const said = row.error?.message ?? ""
            if (BUSY.test(said)) busy.add(url)
            if (!Array.isArray(rows) || row.id === undefined || !ids.includes(row.id)) continue
            if (row.error === undefined && row.result !== undefined && !(must && row.result === null)) out[row.id] = row.result
            // A contract turning the question down IS its answer: it has no such function.
            else if (/revert/i.test(said)) out[row.id] = null
          }
        } catch { /* The next node is asked for whatever is missing. */ }
      }))
    }
    asking = [...busy]
    for (const url of busy) busyUntil.set(url, Date.now() + REST_MS)
  }
  return out
}

/**
 * The change in somebody's coins across a block is only THIS transaction's if
 * they sent nothing else in it. Anything else is "could not be read". `sent` is
 * how many in that block were theirs, counted from the block itself.
 */
export function coinChange(s: Pick<TxStory, "fee" | "relayed">, before: unknown, after: unknown, sent: number | null): string | null {
  if (typeof before !== "string" || typeof after !== "string" || sent !== (s.relayed ? 0 : 1)) return null
  const change = BigInt(after) - BigInt(before)
  return s.relayed ? theirs(s, change) : String(change + BigInt(s.fee))
}

/** A smart wallet may put a little aside for its own gas. Less than ten times the fee is that, not money the customer moved. */
const theirs = (s: Pick<TxStory, "fee" | "relayed">, change: bigint) => String(s.relayed && change < 0n && -change < BigInt(s.fee) * 10n ? 0n : change)

/** What somebody gives to a lender or a pool. The tokens that left are the whole of it. */
const GIVEN: readonly Signal[] = ["add", "supply", "repay"]

/**
 * Could the wallet's own coins have moved with nothing else to show for it?
 * Coins leave no event, and reading old balances is the slowest thing here, so
 * it is only asked when the answer isn't already known.
 */
function coinCouldMove(s: Omit<TxStory, "at" | "coin" | "tokens">): boolean {
  if (s.person === null || s.failed) return false
  if (s.value !== "0" || s.unwrapped || s.relayed) return true
  const came = s.moves.some(m => m.to === s.person), went = s.moves.some(m => m.from === s.person)
  return !s.approval && !came && !(went && s.signals.some(x => GIVEN.includes(x)))
}

/** A token doesn't change its name, so it is asked once. Only full answers are kept. */
const known = new Map<string, StoryToken>()
const MAX_KNOWN = 3000

async function namesOf(tokens: string[], chain: string, urls: string[]): Promise<void> {
  const ask = tokens.filter(t => !known.has(chain + t))
  if (ask.length === 0) return
  const read = await askMany(urls, ask.flatMap((to): Question[] => [["eth_call", [{ to, data: "0x95d89b41" }, "latest"]], ["eth_call", [{ to, data: "0x313ce567" }, "latest"]]]))
  if (known.size > MAX_KNOWN) known.clear()
  ask.forEach((token, i) => {
    const [name, raw] = [read[2 * i], read[2 * i + 1]]
    if (name === undefined || raw === undefined) return
    known.set(chain + token, readName(name, raw))
  })
}

function readName(name: unknown, raw: unknown): StoryToken {
  const symbol = sanitizeChainText(decodeString((name as string | null | undefined) ?? null), 24)
  const decimals = typeof raw === "string" && raw.length > 2 ? Number(BigInt(raw)) : NaN
  return { symbol: symbol || null, decimals: decimals <= 36 ? decimals : null }
}

/**
 * What each of these did, read together: ten take about as many requests as one
 * did. One that nobody would give us, or that hasn't been processed yet, is left
 * out. Being left out is never "nothing happened".
 *
 * `coins`: "read" looks at the wallet's own coins where they could have moved,
 * "always" looks whatever the events say, and "skip" doesn't, for an answer in
 * half a second. Those that needed it come back `unsure`.
 */
export async function readTxStories(hashes: string[], chain: string, coins: "skip" | "read" | "always" = "read"): Promise<Map<string, TxStory>> {
  const urls = nodesFor(chain, true)
  const read = await askMany(urls, hashes.flatMap((h): Question[] => [["eth_getTransactionByHash", [h]], ["eth_getTransactionReceipt", [h]]]), { must: true })
  const all = hashes.flatMap((hash, i) => {
    const tx = read[2 * i] as Tx | undefined, receipt = read[2 * i + 1] as Receipt | undefined
    if (!tx?.blockNumber || !receipt?.logs) return []
    const s = storyFrom(chain, tx, receipt)
    // The customer's own tokens first, so a long route can't push them out.
    const mine = s.moves.filter(m => m.from === s.person || m.to === s.person)
    const tokens = [...new Set([...(s.approval ? [s.approval.token] : []), ...mine.map(m => m.token), ...s.moves.map(m => m.token)])].slice(0, MAX_TOKENS)
    const could = coinCouldMove(s)
    return [{ hash, s, block: tx.blockNumber, tokens, could, look: coins !== "skip" && (could || (coins === "always" && !!s.person && !s.failed && !s.approval)) }]
  })
  if (all.length === 0) return new Map()
  const names = namesOf([...new Set(all.flatMap(e => e.tokens))], chain, urls)
  // Where the network keeps its own record of coins moving, two old balances aren't needed.
  const each = await Promise.all(all.map(async e => {
    const said = CHAIN_CONFIGS[chain]?.id === AVALANCHE && (e.could || e.look) ? await coinsMoved(e.hash, e.s.person!) : null
    return said === null ? { ...e, said } : { ...e, look: false, said: theirs(e.s, BigInt(said)) }
  }))

  const hex = (n: bigint) => `0x${n.toString(16)}`
  // The whole block when we need to see who else sent something in it.
  const blocks = [...new Set(each.map(e => e.block))].map(block => ({ block, whole: each.some(e => e.block === block && e.look) }))
  const looking = each.filter(e => e.look)
  const [times, balances] = await Promise.all([
    askMany(urls, blocks.map((b): Question => ["eth_getBlockByNumber", [b.block, b.whole]]), { size: coins === "skip" ? 10 : 2 }),
    // Two for each, and a request for each: nodes work through old ones in order.
    askMany(pastNodesFor(chain), looking.flatMap(({ s, block }): Question[] => [["eth_getBalance", [s.person, hex(BigInt(block) - 1n)]], ["eth_getBalance", [s.person, block]]]), { size: 2 }),
    names,
  ])

  return new Map(each.map(e => {
    const { hash, s, block, tokens, could, said } = e
    const i = looking.indexOf(e)
    const found = times[blocks.findIndex(b => b.block === block)] as { timestamp?: string; transactions?: ({ from?: string } | string)[] } | null | undefined
    const sent = i >= 0 && found?.transactions ? found.transactions.filter(t => typeof t === "object" && t.from?.toLowerCase() === s.person).length : null
    // A failure moves nothing but the fee, whatever was attached to it.
    const coin = s.failed ? "0" : said !== null ? said : i >= 0 ? coinChange(s, balances[2 * i], balances[2 * i + 1], sent) : null
    const seconds = Number(found?.timestamp)
    return [hash, {
      ...s,
      at: Number.isFinite(seconds) && seconds > 0 ? new Date(seconds * 1000).toISOString() : null,
      coin, ...(could && coin === null ? { unsure: true as const } : {}),
      tokens: Object.fromEntries(tokens.map(t => [t, known.get(chain + t) ?? { symbol: null, decimals: null }])),
    }]
  }))
}

/** Null when nobody would say, or it has not been processed yet. Never "nothing happened". */
export const readTxStory = async (hash: string, chain: string): Promise<TxStory | null> => (await readTxStories([hash], chain, "always")).get(hash) ?? null
