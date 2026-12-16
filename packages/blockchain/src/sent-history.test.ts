import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { historyCoverage, readSentHistory } from "./sent-history"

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
const PLASMA = "0x2611"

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

beforeEach(() => { vi.stubEnv("ETHERSCAN_API_KEY", ""); vi.stubEnv("MORALIS_API_KEY", "") })
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

describe("readSentHistory", () => {
  it("reads sent transactions, marks the failed one and names the action", async () => {
    answer(() => reply({ status: "1", message: "OK", result: [row({ isError: "1", txreceipt_status: "0" }), row({ hash: "0x" + "b".repeat(64) })] }))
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
    answer(() => reply({ status: "1", message: "OK", result: Array.from({ length: 100 }, () => row()) }))
    const r = await readSentHistory(WALLET, AVAX)
    expect(r.kind === "ok" && r.complete).toBe(false)
  })

  it("reports a wallet with no transactions as an answer", async () => {
    answer(() => reply({ status: "0", message: "No transactions found", result: [] }))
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

  it("uses Moralis where no free explorer covers the chain", async () => {
    vi.stubEnv("MORALIS_API_KEY", "k")
    answer(() => reply({ result: [{ hash: "0x" + "c".repeat(64), block_number: "5", block_timestamp: "2026-12-01T00:00:00.000Z", from_address: WALLET, to_address: CONTRACT, value: "0", gas: "21000", receipt_gas_used: "21000", receipt_status: "0" }] }))
    const r = await readSentHistory(WALLET, BASE)
    expect(calls[0]).toContain("moralis")
    expect(r.kind === "ok" && r.txs[0]).toMatchObject({ failed: true, method: null })
  })

  it("falls through to the next source when the first one fails", async () => {
    vi.stubEnv("MORALIS_API_KEY", "k")
    answer(u => (u.includes("moralis") ? reply({ result: [] }) : reply({}, 500)))
    expect(await readSentHistory(WALLET, AVAX)).toEqual({ kind: "ok", txs: [], complete: true })
  })

  it("says so when a chain has no history source at all", async () => {
    answer(() => reply({}))
    expect((await readSentHistory(WALLET, PLASMA)).kind).toBe("unsupported")
    expect(calls).toEqual([])
    expect(historyCoverage(PLASMA)).toBe(false)
    expect(historyCoverage(AVAX)).toBe(true)
  })
})
