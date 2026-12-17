import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { functionSelector } from "./keccak"
import { describeCall, readSentHistory } from "./sent-history"

/**
 * The reader behind "this wallet has no failed transactions". That sentence is
 * only true when a source answered, so every test here is about keeping
 * "nothing there" apart from "nobody answered".
 */
const WALLET = "0x1111111111111111111111111111111111111111"
const OTHER = "0x2222222222222222222222222222222222222222"
const CONTRACT = "0x3333333333333333333333333333333333333333"
const AVAX = "0xa86a"
const BASE = "0x2105"

const row = (o: Record<string, string> = {}) => ({
  hash: "0x" + "a".repeat(64), blockNumber: "100", timeStamp: "1797000000", from: WALLET, to: CONTRACT,
  value: "0", gas: "200000", gasUsed: "90000", isError: "0", txreceipt_status: "1",
  functionName: "repayBorrow(uint256 amount)", methodId: "0x0e752702", input: "0x0e752702", ...o,
})
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

let calls: string[]
function answer(fn: (url: string) => Response | Promise<Response>) {
  calls = []
  vi.stubGlobal("fetch", vi.fn(async (u: string | URL) => { calls.push(String(u)); return fn(String(u)) }))
}

let ticking: ReturnType<typeof setInterval>
beforeEach(() => {
  vi.stubEnv("ETHERSCAN_API_KEY", ""); vi.stubEnv("MORALIS_API_KEY", "k")
  vi.useFakeTimers({ toFake: ["setTimeout"] }); ticking = setInterval(() => void vi.runAllTimersAsync(), 0)
})
afterEach(() => { clearInterval(ticking); vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs() })

/** A network where the wallet's only transaction, number `nonce`, has just failed. */
const node = (body: string, nonce = -1) => {
  const one = (c: { id: number; method: string; params: unknown[] }) => {
    const n = c.params[0] === "latest" ? 1000 : Number(c.params[0])
    if (c.method === "eth_getTransactionReceipt") return { id: c.id, result: { status: "0x0" } }
    if (c.method === "eth_getTransactionCount") return { id: c.id, result: "0x" + (c.params[0] === OTHER ? 0 : c.params[1] === "latest" || Number(c.params[1]) === 1000 ? nonce + 1 : Math.max(nonce, 0)).toString(16) }
    return { id: c.id, result: { number: "0x" + n.toString(16), timestamp: "0x" + (1797000000 - (1000 - n) * 600).toString(16), transactions: [
      { hash: "0x" + "e".repeat(64), from: OTHER, to: CONTRACT, nonce: "0x0", input: "0x", type: "0x2" },
      ...(n === 1000 && nonce >= 0 ? [{ hash: "0x" + "d".repeat(64), from: WALLET, to: CONTRACT, nonce: "0x" + nonce.toString(16), input: "0x0e752702", type: "0x2" }] : []),
    ] } }
  }
  const c = JSON.parse(body) as Parameters<typeof one>[0] | Parameters<typeof one>[0][]
  return reply(Array.isArray(c) ? c.map(one) : one(c))
}
const explorer = (list: () => Response, nonce = -1) => vi.stubGlobal("fetch", async (_u: string, i?: { body?: string }) => (i?.body ? node(i.body, nonce) : list()))

describe("readSentHistory", () => {
  it("reads sent transactions, marks the failed one and names the action", async () => {
    explorer(() => reply({ status: "1", message: "OK", result: [row({ isError: "1", txreceipt_status: "0", nonce: "1" }), row({ hash: "0x" + "b".repeat(64), nonce: "0" })] }), 1)
    const r = await readSentHistory(WALLET, AVAX)
    if (r.kind !== "ok") throw new Error(r.kind)
    expect(r.txs.map(t => t.failed)).toEqual([true, false])
    expect(r.txs[0]).toMatchObject({ method: "repayBorrow", to: CONTRACT, timestamp: new Date(1797000000 * 1000).toISOString() })
    expect(r.complete).toBe(true)
  })

  it("treats a failed receipt as failed even when isError says otherwise", async () => {
    answer(() => reply({ status: "1", message: "OK", result: [row({ isError: "0", txreceipt_status: "0" })] }))
    const r = await readSentHistory(WALLET, AVAX)
    expect(r.kind === "ok" && r.txs[0]!.failed).toBe(true)
  })

  it("leaves out transactions other people sent to the wallet", async () => {
    answer(() => reply({ status: "1", message: "OK", result: [row({ from: OTHER, to: WALLET }), row()] }))
    const r = await readSentHistory(WALLET, AVAX)
    expect(r.kind === "ok" && r.txs.length).toBe(1)
  })

  it("says the list is not the whole history when the page came back full", async () => {
    explorer(() => reply({ status: "1", message: "OK", result: Array.from({ length: 100 }, (_, i) => row({ nonce: String(140 - i) })) }), 140)
    const r = await readSentHistory(WALLET, AVAX)
    expect(r.kind === "ok" && r.complete).toBe(false)
    expect(r.kind === "ok" && r.since).toBe(new Date(1797000000 * 1000).toISOString())
  })

  it("reports a wallet with no transactions as an answer", async () => {
    explorer(() => reply({ status: "0", message: "No transactions found", result: [] }))
    expect(await readSentHistory(WALLET, AVAX)).toEqual({ kind: "ok", txs: [], complete: true })
  })

  it.each([
    ["an HTTP error", () => reply({}, 503)],
    ["a rate limit dressed as a 200", () => reply({ status: "0", message: "NOTOK", result: "Max rate limit reached" })],
    ["a network failure", () => { throw new Error("socket") }],
    ["something that is not JSON", () => new Response("<html>", { status: 200 })],
  ])("never reports %s as an empty wallet", async (_n, fn) => {
    answer(fn as () => Response)
    expect((await readSentHistory(WALLET, AVAX)).kind).toBe("unavailable")
  })

  it("reads the network itself where no explorer covers it, and says how far back it looked", async () => {
    explorer(() => reply({}, 404))
    expect(await readSentHistory(WALLET, BASE)).toEqual({ kind: "ok", txs: [], complete: true, days: 3 })
  })

  it("reads the network itself when the explorer is down", async () => {
    explorer(() => reply({}, 500), 4)
    expect(await readSentHistory(WALLET, AVAX)).toMatchObject({ kind: "ok", days: 3, txs: [{ failed: true, nonce: 4 }] })
  })

  it("adds the newest failure when the explorer has not caught up with it", async () => {
    explorer(() => reply({ status: "1", message: "OK", result: [row({ nonce: "3" }), row({ hash: "0x" + "b".repeat(64), nonce: "2" })] }), 4)
    const r = await readSentHistory(WALLET, AVAX)
    expect(r.kind === "ok" && r.txs.map(t => [t.nonce, t.failed])).toEqual([[4, true], [3, false], [2, false]])
    expect(r).not.toHaveProperty("behind")
  })

  it("does not believe an explorer that says a used wallet is empty", async () => {
    explorer(() => reply({ status: "0", message: "No transactions found", result: [] }), 0)
    expect(await readSentHistory(WALLET, AVAX)).toMatchObject({ kind: "ok", complete: true, txs: [{ failed: true }] })
  })

  it("admits a gap between what the explorer knows and what the network was asked", async () => {
    explorer(() => reply({ status: "1", message: "OK", result: [row({ nonce: "3" })] }), 40)
    expect(await readSentHistory(WALLET, AVAX)).toMatchObject({ kind: "ok", behind: true, txs: [{ nonce: 40, failed: true }, { nonce: 3 }] })
  })

  it("admits the newest may be missing when nobody can say", async () => {
    vi.stubGlobal("fetch", async (_u: string, i?: { body?: string }) => (i?.body ? reply({}, 429) : reply({ status: "1", message: "OK", result: [row({ nonce: "3" })] })))
    expect(await readSentHistory(WALLET, AVAX)).toMatchObject({ kind: "ok", behind: true, txs: [{ nonce: 3 }] })
  })

  it.each([AVAX, BASE, "0x38", "0x89"])("never spends the live widget's Moralis quota, whatever fails (%s)", async chain => {
    answer(() => reply({}, 500))
    expect((await readSentHistory(WALLET, chain)).kind).toBe("unavailable")
    expect(calls.length).toBeGreaterThan(0)
    expect(calls.filter(c => c.includes("moralis"))).toEqual([])
  })
})

/**
 * "Multicall" and "Execute" name the envelope. On one exchange 4 rows in 10 read
 * like that or as "Contract call", measured on 14 real wallets on 17 Dec 2026.
 */
describe("what a bundle of calls was for", () => {
  const w = (n: number) => n.toString(16).padStart(64, "0")
  const bytes = (hex: string) => w(hex.length / 2) + hex.padEnd(Math.ceil(hex.length / 64) * 64, "0")
  const INCREASE = "increaseLiquidity((uint256,uint256,uint256,uint256,uint256,uint256))", DECREASE = "decreaseLiquidity((uint256,uint128,uint256,uint256,uint256))"
  const COLLECT = "collect((uint256,address,uint128,uint128))", SWAP = "exactInputSingle((address,address,int24,address,uint256,uint256,uint256,uint160))"
  const MINT = "mint((address,address,int24,int24,int24,uint256,uint256,uint256,uint256,address,uint256))"
  const many = (sigs: string[], head = "", at = 0x20) => {
    const items = sigs.map(s => bytes(functionSelector(s).slice(2) + w(1)))
    let pos = sigs.length * 32
    const offsets = items.map(i => { const here = w(pos); pos += i.length / 2; return here })
    return functionSelector(head ? "multicall(uint256,bytes[])" : "multicall(bytes[])") + head + w(at) + w(sigs.length) + offsets.join("") + items.join("")
  }
  const router = (commands: string) => functionSelector("execute(bytes,bytes[],uint256)") + w(0x60) + w(0xa0) + w(9) + bytes(commands) + w(0)
  const called = (input: string) => describeCall(input).method

  it.each([
    ["taking money out of a position", [DECREASE, COLLECT, "unwrapWETH9(uint256,address)"], "decreaseLiquidity"],
    ["adding to one", [INCREASE, "refundETH()"], "increaseLiquidity"], ["opening one", [MINT, "refundETH()"], "increaseLiquidity"],
    ["only collecting what it earned", [COLLECT, COLLECT], "collectFees"], ["a swap", [SWAP, "unwrapWETH9(uint256,address)"], "swap"],
    // Both at once is neither, and picking one would be wrong half the time.
    ["moving from one to another", [DECREASE, COLLECT, MINT], "multicall"], ["something we don't know", ["nobodyKnows()"], "multicall"],
  ])("is %s", (_n, sigs, want) => expect(called(many(sigs))).toBe(want))
  it("reads the kind with a deadline in front", () => expect(called(many([SWAP], w(99), 0x40))).toBe("swap"))
  it("knows a swap from a router that also does other things", () => {
    expect(called(router("080c04"))).toBe("swap")
    expect(called(router("0b04"))).toBe("execute")
  })
  it("never trips over a call that has been cut short or made up", () => {
    const whole = many([DECREASE, COLLECT])
    for (const bad of [whole.slice(0, 90), whole.slice(0, 200), whole.replace(w(0x20), "f".repeat(64)), whole.replace(w(2), "f".repeat(64))]) expect(called(bad)).toBe("multicall")
  })
  it("wins over the envelope's name from an explorer", async () => {
    explorer(() => reply({ status: "1", message: "OK", result: [row({ functionName: "multicall(bytes[] data)", input: many([DECREASE, COLLECT]), nonce: "1" }), row({ hash: "0x" + "b".repeat(64), functionName: "mint(tuple params)", input: functionSelector(MINT) + w(1), nonce: "0" })] }), 1)
    const r = await readSentHistory(WALLET, AVAX)
    expect(r.kind === "ok" && r.txs.map(t => t.method).sort()).toEqual(["decreaseLiquidity", "increaseLiquidity"])
  })
})
