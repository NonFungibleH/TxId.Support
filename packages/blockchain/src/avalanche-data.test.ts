import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { coinsMoved } from "./avalanche-data"
import { readSentHistory } from "./sent-history"
import { readTxStories } from "./tx-story"

const ME = "0x" + "1".repeat(40), APP = "0x" + "2".repeat(40), OTHER = "0x" + "3".repeat(40)
const AVAX = "0xa86a"
const H = (n: number) => "0x" + n.toString(16).padStart(64, "0")
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status })

/** Avalanche's own service, the explorer, and the network's nodes, each with its own answer. */
let posts: string[]
function world(o: { live?: (path: string) => Response | Promise<Response>; explorer?: () => Response | Promise<Response>; node?: (method: string, params: unknown[]) => unknown }) {
  posts = []
  vi.stubGlobal("fetch", async (u: string | URL, i?: { body?: string }) => {
    const url = String(u)
    if (!i?.body) return url.includes("glacier-api") ? (o.live ?? (() => json({}, 503)))(url) : (o.explorer ?? (() => json({}, 503)))()
    const c = JSON.parse(i.body) as { id: number; method: string; params: unknown[] } | { id: number; method: string; params: unknown[] }[]
    const one = (x: { id: number; method: string; params: unknown[] }) => { posts.push(x.method); return { id: x.id, result: o.node?.(x.method, x.params) ?? null } }
    return json(Array.isArray(c) ? c.map(one) : one(c))
  })
}
let ticking: ReturnType<typeof setInterval>
beforeEach(() => {
  vi.stubEnv("ETHERSCAN_API_KEY", "")
  vi.useFakeTimers({ toFake: ["setTimeout"] }); ticking = setInterval(() => void vi.runAllTimersAsync(), 0)
})
afterEach(() => { clearInterval(ticking); vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs() })

describe("a wallet's list on Avalanche", () => {
  const live = (n: number, o: object = {}) => ({ txHash: H(n), nonce: String(n), blockNumber: String(100 + n), blockTimestamp: 1797000000 + n, txStatus: "1", value: "0", from: { address: ME }, to: { address: APP }, method: { callType: "CONTRACT_CALL", methodHash: "0x0e752702", methodName: "repayBorrow(uint256)" }, ...o })
  const listed = (n: number, o: object = {}) => ({ hash: H(n), nonce: String(n), blockNumber: String(100 + n), timeStamp: String(1797000000 + n), from: ME, to: APP, isError: "0", txreceipt_status: "1", functionName: "multicall(bytes[] data)", input: "0x219f5d17" + "0".repeat(64), ...o })
  const count = (n: number) => (m: string) => (m === "eth_getTransactionCount" ? "0x" + n.toString(16) : null)
  const read = async () => { const r = await readSentHistory(ME, AVAX); if (r.kind !== "ok") throw new Error(r.kind); return r }

  it("has what was sent seconds ago, without searching the network for it", async () => {
    world({ live: () => json({ transactions: [live(5, { txStatus: "0" }), live(4)] }), explorer: () => json({ status: "1", message: "OK", result: [listed(4), listed(3)] }), node: count(6) })
    const r = await read()
    expect(r.txs.map(t => [t.nonce, t.failed, t.method])).toEqual([[5, true, "repayBorrow"], [4, false, "increaseLiquidity"], [3, false, "increaseLiquidity"]])
    expect(r).not.toHaveProperty("behind")
    expect(posts).toEqual(["eth_getTransactionCount"])
  })
  it("leaves out what other people sent, and knows a plain transfer", async () => {
    world({ live: () => json({ transactions: [live(1, { method: { callType: "NATIVE_TRANSFER", methodHash: "", methodName: "" } }), live(9, { from: { address: OTHER } })] }), node: count(2) })
    expect((await read()).txs).toMatchObject([{ nonce: 1, plainTransfer: true, method: null, to: APP }])
  })
  it("never joins two lists with a hole between them", async () => {
    world({ live: () => json({ transactions: [live(90), live(89)], nextPageToken: "more" }), explorer: () => json({ status: "1", message: "OK", result: [listed(4), listed(3)] }), node: count(91) })
    const r = await read()
    expect(r.txs.map(t => t.nonce)).toEqual([90, 89])
    expect(r.complete).toBe(false)
  })
  it("goes on as before when that service is down", async () => {
    world({ explorer: () => json({ status: "1", message: "OK", result: [listed(1), listed(0)] }), node: count(2) })
    expect((await read()).txs.map(t => t.nonce)).toEqual([1, 0])
  })
  it("doesn't wait for a slow explorer", async () => {
    world({ live: () => json({ transactions: [live(0)] }), explorer: () => new Promise<Response>(() => {}), node: count(1) })
    expect((await read()).txs).toHaveLength(1)
  })
})

describe("coins that moved inside a transaction", () => {
  const inner = (from: string, to: string, value: string, o: object = {}) => ({ from: { address: from }, to: { address: to }, value, internalTxType: "CALL", isReverted: false, ...o })
  const tx = (value: string, internalTransactions?: object[], o: object = {}) => json({ nativeTransaction: { from: { address: ME }, to: { address: APP }, value, txStatus: "1", blockTimestamp: 1000, ...o }, ...(internalTransactions ? { internalTransactions } : {}) })
  const moved = (r: Response) => { world({ live: () => r }); return coinsMoved(H(1), ME) }

  it("is what came back less what was sent", async () => {
    expect(await moved(tx("500", [inner(APP, ME, "120"), inner(APP, OTHER, "380")]))).toBe("-380")
    expect(await moved(tx("0", [inner(APP, ME, "7")]))).toBe("7")
    expect(await moved(tx("500"))).toBe("-500")
  })
  it("only counts calls that carry money", async () => expect(await moved(tx("0", [inner(APP, ME, "7", { internalTxType: "DELEGATECALL" })]))).toBe("0"))
  it.each([
    // A call undone takes everything inside it with it, and only the outer one is marked.
    ["part of it was undone", tx("0", [inner(APP, ME, "7"), inner(APP, ME, "7", { isReverted: true })])],
    ["there are too many to be sure they're all there", tx("0", Array.from({ length: 100 }, () => inner(APP, ME, "1")))],
    ["it's too new to know there were none", tx("5", undefined, { blockTimestamp: Math.floor(Date.now() / 1000) - 5 })],
    ["the service is down", json({}, 503)], ["it makes no sense", json({ nativeTransaction: null })],
  ])("is not said when %s", async (_n, r) => expect(await moved(r)).toBeNull())

  const node = (m: string) => (m === "eth_getTransactionByHash" ? { from: ME, to: APP, value: "0x1f4", input: "0x12345678", blockNumber: "0x10" }
    : m === "eth_getTransactionReceipt" ? { from: ME, to: APP, status: "0x1", gasUsed: "0x1", effectiveGasPrice: "0x1", logs: [] } : m === "eth_getBlockByNumber" ? { timestamp: "0x3e8", transactions: [{ from: ME }] }
    : m === "eth_getBalance" ? "0x64" : null)
  it("is used on Avalanche in place of two old balances, even for the quick answer", async () => {
    world({ live: () => tx("500", [inner(APP, ME, "120")]), node })
    const s = (await readTxStories([H(1)], AVAX, "skip")).get(H(1))!
    expect(s.coin).toBe("-380")
    expect(s).not.toHaveProperty("unsure")
    expect(posts).not.toContain("eth_getBalance")
  })
  it("falls back to the balances, and other networks always use them", async () => {
    world({ node })
    expect((await readTxStories([H(1)], AVAX)).get(H(1))!.coin).toBe("1")
    world({ live: () => { throw new Error("asked") }, node })
    expect((await readTxStories([H(1)], "0x2105")).get(H(1))!.coin).toBe("1")
    expect(posts).toContain("eth_getBalance")
  })
})
