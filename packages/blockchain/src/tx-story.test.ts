import { afterEach, describe, expect, it, vi } from "vitest"
import { eventTopic0 } from "./keccak"
import { coinChange, readTxStory, storyFrom } from "./tx-story"

const ME = "0x" + "1".repeat(40), APP = "0x" + "2".repeat(40), POOL = "0x" + "3".repeat(40), OTHER = "0x" + "4".repeat(40)
const TOKEN = "0x" + "a".repeat(40), WAVAX = "0xb31f66aa3c1e785363f0875a1b74e27b85fd66c7", ZERO = "0x" + "0".repeat(40)
const ENTRY = "0x0000000071727de22e5e9d8baf0edac6f37da032", COW = "0x9008d19f58aabd9ed0d60971565aa8510560ab41"

const pad = (x: bigint | number | string) => (typeof x === "string" ? x.slice(2) : (x < 0 ? (1n << 256n) + BigInt(x) : BigInt(x)).toString(16)).padStart(64, "0")
const words = (...n: (bigint | number)[]) => "0x" + n.map(pad).join("")
const log = (address: string, event: string, indexed: string[] = [], data = "0x") => ({ address, topics: [eventTopic0(event), ...indexed.map(i => "0x" + pad(i))], data })
const move = (token: string, from: string, to: string, n: bigint | number) => log(token, "Transfer(address,address,uint256)", [from, to], words(n))

const read = (logs: object[], o: { tx?: object; receipt?: object; chain?: string } = {}) => storyFrom(
  o.chain ?? "0xa86a",
  { from: ME, to: APP, value: "0x0", input: "0x12345678", blockNumber: "0x10", ...o.tx } as never,
  { from: ME, to: APP, status: "0x1", gasUsed: "0x64", effectiveGasPrice: "0xa", logs, ...o.receipt } as never,
)

describe("whose transaction it is", () => {
  const op = (wallet: string, ok: 0 | 1, at = ENTRY) => log(at, "UserOperationEvent(bytes32,address,address,uint256,bool,uint256,uint256)", ["0x1", wallet, ZERO], words(1, ok, 5, 5))

  it("is the sender's, normally", () => expect(read([])).toMatchObject({ person: ME, relayed: false, innerFailed: false }))
  it("is the smart wallet's when one was used, and says when its own action failed", () => {
    expect(read([op(OTHER, 1)])).toMatchObject({ person: OTHER, relayed: true, innerFailed: false })
    expect(read([op(OTHER, 0)])).toMatchObject({ person: OTHER, innerFailed: true })
  })
  it("is nobody's we can name when several were bundled together", () => expect(read([op(OTHER, 1), op(POOL, 1)]).person).toBeNull())
  // Anyone can emit the event, and would be naming somebody else's wallet.
  it("ignores the event from a contract that isn't an entry point", () => expect(read([op(OTHER, 0, POOL)])).toMatchObject({ person: ME, innerFailed: false }))

  const order = (who: string, at = COW) => log(at, "Trade(address,address,address,uint256,uint256,uint256,bytes)", [who], words(0, 0, 0, 0, 0))
  it("is the person who signed the order, not whoever sent it", () => {
    expect(read([order(OTHER)])).toMatchObject({ person: OTHER, relayed: true, signals: ["swap"] })
    expect(read([order(OTHER), order(POOL)]).person).toBeNull()
    expect(read([order(OTHER, POOL)]).person).toBe(ME)
  })
  it("is the Safe's when a Safe was called", () => {
    const r = read([log(APP, "ExecutionSuccess(bytes32,uint256)", [], words(1, 0))])
    expect(r).toMatchObject({ person: APP, relayed: true })
  })
})

describe("what moved", () => {
  it("reads transfers, and leaves out the ones that moved nothing", () => {
    expect(read([move(TOKEN, ME, POOL, 5), move(TOKEN, ME, POOL, 0)]).moves).toEqual([{ token: TOKEN, from: ME, to: POOL, amount: "5" }])
  })
  it("names which one, for a one-of-a-kind token", () => {
    const l = { ...log(TOKEN, "Transfer(address,address,uint256)", [ZERO, ME]), data: "0x" }
    l.topics.push("0x" + pad(77))
    expect(read([l]).moves).toEqual([{ token: TOKEN, from: ZERO, to: ME, amount: "1", id: "77" }])
  })
  it("counts wrapping by the customer, once, and only on the real wrapped coin", () => {
    const dep = (at: string) => log(at, "Deposit(address,uint256)", [ME], words(9))
    expect(read([dep(WAVAX)]).moves).toEqual([{ token: WAVAX, from: WAVAX, to: ME, amount: "9" }])
    expect(read([dep(WAVAX), move(WAVAX, ZERO, ME, 9)]).moves).toHaveLength(1)
    expect(read([dep(POOL)]).moves).toEqual([])
  })
  it("says nothing moved when the transaction failed, whatever the logs hold", () => {
    expect(read([move(TOKEN, ME, POOL, 5)], { receipt: { status: "0x0" } })).toMatchObject({ moves: [], signals: [] })
  })
})

describe("what kind of thing it was", () => {
  it("tells a lender's Mint from a trading pair's, which share a name and a fingerprint", () => {
    expect(read([log(POOL, "Mint(address,uint256,uint256)", [], words(1, 2, 3))]).signals).toEqual(["supply"])
    expect(read([log(POOL, "Mint(address,uint256,uint256)", [ME], words(2, 3))]).signals).toEqual(["add"])
  })
  it("does not call collecting fees a withdrawal", () => {
    const burn = (n: number) => log(POOL, "Burn(address,int24,int24,uint128,uint256,uint256)", [ME, "0x1", "0x2"], words(n, 0, 0))
    expect(read([burn(0)]).signals).toEqual([])
    expect(read([burn(4)]).signals).toEqual(["remove"])
  })
  it("reads the sign of a v4 position change", () => {
    const change = (n: number) => log(POOL, "ModifyLiquidity(bytes32,address,int24,int24,int256,bytes32)", ["0x1", ME], words(0, 0, n, 0))
    expect([5, -5, 0].map(n => read([change(n)]).signals)).toEqual([["add"], ["remove"], []])
  })
  it("reads an approval, and the ways of writing unlimited", () => {
    const approve = (n: bigint) => read([], { tx: { to: TOKEN, input: "0x095ea7b3" + pad(APP) + pad(n) } }).approval
    expect(approve(500n)).toEqual({ token: TOKEN, spender: APP, amount: "500", unlimited: false })
    expect(approve((1n << 96n) - 1n)?.unlimited).toBe(true)
  })
})

describe("the fee", () => {
  it("is gas alone on an ordinary network", () => expect(read([]).fee).toBe("1000"))
  // The shapes three kinds of network answer with, matched to what wallets paid.
  it("adds what some networks charge for posting to Ethereum, and their operator", () => {
    expect(read([], { receipt: { l1Fee: "0x7" } }).fee).toBe("1007")
    expect(read([], { receipt: { operatorFeeScalar: "0xf4240", operatorFeeConstant: "0x3" } }).fee).toBe("1103")
    expect(read([], { receipt: { operatorFeeScalar: "0x2", operatorFeeConstant: "0x3", daFootprintGasScalar: "0x1" } }).fee).toBe("21003")
  })
})

describe("coinChange", () => {
  const h = (n: number) => "0x" + n.toString(16)
  it("leaves the fee out of what the customer spent", () => expect(coinChange({ fee: "10", relayed: false }, [h(1000), h(490), h(4), h(5)])).toBe("-500"))
  it("is not read when they sent anything else in the same block", () => expect(coinChange({ fee: "10", relayed: false }, [h(1000), h(490), h(4), h(6)])).toBeNull())
  it("is not read when a node stayed silent, rather than being zero", () => expect(coinChange({ fee: "10", relayed: false }, [h(1000), undefined, h(4), h(5)])).toBeNull())
  it("does not call a smart wallet's own gas money it spent", () => {
    expect(coinChange({ fee: "10", relayed: true }, [h(1000), h(950), h(4), h(4)])).toBe("0")
    expect(coinChange({ fee: "10", relayed: true }, [h(1000), h(500), h(4), h(4)])).toBe("-500")
  })
})

describe("a token's name", () => {
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })
  const text = (t: string) => words(32, t.length) + Buffer.from(t).toString("hex").padEnd(64, "0")
  /** Every node turns token questions away until `after` of them have been asked. */
  const network = (after: number) => {
    let asked = 0
    vi.stubGlobal("fetch", async (_u: string, i: { body: string }) => {
      const body = JSON.parse(i.body) as { id: number; method: string; params: [{ data?: string }] } | { id: number; method: string; params: [{ data?: string }] }[]
      const list = Array.isArray(body) ? body : [body]
      if (list[0]!.method === "eth_call" && ++asked <= after) return new Response("{}", { status: 429 })
      const out = list.map(c => ({ id: c.id, result: c.method === "eth_getTransactionByHash" ? { from: ME, to: APP, value: "0x0", input: "0x12345678", blockNumber: "0x10" }
        : c.method === "eth_getTransactionReceipt" ? { from: ME, to: APP, status: "0x1", gasUsed: "0x64", effectiveGasPrice: "0xa", logs: [move(TOKEN, ME, POOL, 5)] }
        : c.method === "eth_getBlockByNumber" ? { timestamp: "0x6b1c0000" } : c.method === "eth_call" ? (c.params[0].data === "0x313ce567" ? words(6) : text("USDC")) : "0x1" }))
      return new Response(JSON.stringify(Array.isArray(body) ? out : out[0]))
    })
  }
  const named = async (after: number) => {
    network(after)
    vi.useFakeTimers({ toFake: ["setTimeout"] })
    const ticking = setInterval(() => void vi.runAllTimersAsync(), 0)
    try { return (await readTxStory("0x" + "e".repeat(64), "0xa86a"))!.tokens[TOKEN] } finally { clearInterval(ticking) }
  }
  it("is asked for again when every node was busy", async () => expect(await named(6)).toEqual({ symbol: "USDC", decimals: 6 }))
  it("is left unread, never guessed, when they stay busy", async () => expect(await named(999)).toEqual({ symbol: null, decimals: null }))
})
