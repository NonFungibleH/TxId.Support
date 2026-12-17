import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { recentSent } from "./recent-sent"

const ME = "0x" + "1".repeat(40)
const OTHER = "0x" + "2".repeat(40)
const HEAD = 1_000_000
const NOW = 1_797_000_000

interface Sent { block: number; nonce: number; failed?: boolean }

/** A chain with one-second blocks where the wallet had already sent `before` transactions long ago. */
function chain(sent: Sent[], { before = 0, refuse = () => false, nowOnly = () => false }: { before?: number; nowOnly?: (url: string) => boolean; refuse?: (method: string, batch: boolean, url: string) => boolean } = {}) {
  const asked: string[] = []
  const answer = (method: string, params: unknown[], url: string): unknown => {
    if (method === "eth_getBlockByNumber") {
      const n = params[0] === "latest" ? HEAD : Number(params[0])
      const mine = sent.filter(s => s.block === n)
      return {
        number: "0x" + n.toString(16), timestamp: "0x" + (NOW - (HEAD - n)).toString(16),
        transactions: params[1] ? [
          { hash: "0x" + "c".repeat(64), from: OTHER, to: ME, nonce: "0x" + n.toString(16), input: "0x", type: "0x2" },
          ...mine.map(s => ({ hash: "0x" + String(s.nonce).padStart(64, "0"), from: ME.toUpperCase().replace("0X", "0x"), to: OTHER, nonce: "0x" + s.nonce.toString(16), input: "0x0e752702" })),
        ] : [],
      }
    }
    // Somebody who sends one in every block.
    if (method === "eth_getTransactionCount" && params[0] === OTHER) return "0x" + ((nowOnly(url) ? HEAD : Number(params[1])) + 1).toString(16)
    if (method === "eth_getTransactionCount" && nowOnly(url)) return "0x" + (before + sent.length).toString(16)
    if (method === "eth_getTransactionCount") return "0x" + (before + sent.filter(s => s.block <= Number(params[1])).length).toString(16)
    if (method === "eth_getTransactionReceipt") return { status: sent.find(s => Number(String(params[0])) === s.nonce)?.failed ? "0x0" : "0x1" }
    throw new Error(method)
  }
  vi.stubGlobal("fetch", async (url: string | URL, init: { body: string }) => {
    const body = JSON.parse(init.body) as { id: number; method: string; params: unknown[] } | { id: number; method: string; params: unknown[] }[]
    const list = Array.isArray(body) ? body : [body]
    asked.push(String(url))
    if (refuse(list[0]!.method, Array.isArray(body), String(url))) return new Response("{}", { status: 429 })
    const out = list.map(c => ({ jsonrpc: "2.0", id: c.id, result: answer(c.method, c.params, String(url)) }))
    return new Response(JSON.stringify(Array.isArray(body) ? out : out[0]))
  })
  return asked
}

let ticking: ReturnType<typeof setInterval>
beforeEach(() => { vi.useFakeTimers({ toFake: ["setTimeout"] }); ticking = setInterval(() => void vi.runAllTimersAsync(), 0) })
afterEach(() => { clearInterval(ticking); vi.useRealTimers(); vi.unstubAllGlobals() })

describe("reading a wallet's last few days from the network itself", () => {
  it("finds every transaction, newest first, and marks the failed one", async () => {
    chain([{ block: 900_001, nonce: 7 }, { block: 999_998, nonce: 8, failed: true }, { block: HEAD, nonce: 9 }], { before: 7 })
    const r = await recentSent(ME, "0x2105")
    expect(r.txs.map(t => [Number(t.hash), t.failed])).toEqual([[9, false], [8, true], [7, false]])
    expect(r.txs[1]).toMatchObject({ to: OTHER, selector: "0x0e752702", method: "repayBorrow", timestamp: new Date((NOW - 2) * 1000).toISOString() })
    expect(r.complete).toBe(false)
  })

  it("finds two in the same block", async () => {
    chain([{ block: 950_000, nonce: 0 }, { block: 950_000, nonce: 1 }])
    const r = await recentSent(ME, "0x2105")
    expect(r.txs.map(t => Number(t.hash))).toEqual([1, 0])
    expect(r.complete).toBe(true)
  })

  it("says nothing recent, which is not the same as never used", async () => {
    chain([], { before: 40 })
    const r = await recentSent(ME, "0x2105")
    expect(r).toMatchObject({ txs: [], complete: false })
    expect(NOW * 1000 - Date.parse(r.since)).toBeGreaterThanOrEqual(3 * 86_400_000)
    chain([])
    expect(await recentSent(ME, "0x2105")).toMatchObject({ txs: [], complete: true })
  })

  it("keeps the newest when there are too many, and says there are more", async () => {
    chain(Array.from({ length: 30 }, (_, i) => ({ block: 900_000 + i * 1000, nonce: i })))
    const r = await recentSent(ME, "0x2105")
    expect(r.txs[0]!.hash.endsWith("29")).toBe(true)
    expect(r.txs.length).toBeGreaterThanOrEqual(10)
    expect(r.txs.length).toBeLessThan(30)
    expect(r.complete).toBe(false)
    // Nothing is missing after the oldest one listed, and that is all it can promise.
    expect(r.since).toBe(r.txs.at(-1)!.timestamp)
  })

  // An explorer minutes behind is the usual reason to be here, and the search
  // used to cover three days to find something sent in the last minute.
  it("only searches since the newest one already known", async () => {
    const sent = [{ block: 999_700, nonce: 7 }, { block: 999_900, nonce: 8, failed: true }]
    const slow = chain(sent, { before: 7 })
    await recentSent(ME, "0x2105")
    const quick = chain(sent, { before: 7 })
    const r = await recentSent(ME, "0x2105", 999_700)
    expect(r.txs.map(t => [t.nonce, t.failed])).toEqual([[8, true]])
    expect(r.complete).toBe(false)
    expect(r.since).toBe(new Date((NOW - 300) * 1000).toISOString())
    expect(quick.length).toBeLessThan(slow.length * 0.75)
  })
  it("goes back its usual three days when that one is older", async () => {
    chain([{ block: 990_000, nonce: 8 }], { before: 8 })
    const r = await recentSent(ME, "0x2105", 5_000)
    expect(r.txs.map(t => t.nonce)).toEqual([8])
    expect(NOW * 1000 - Date.parse(r.since)).toBeLessThan(4 * 86_400_000)
  })

  it("carries on with another node, and one call at a time, when refused", async () => {
    let first = ""
    chain([{ block: 999_000, nonce: 0, failed: true }], { refuse: (_m, isBatch, url) => { first ||= url; return url === first || isBatch } })
    expect((await recentSent(ME, "0x38")).txs.map(t => t.failed)).toEqual([true])
  })

  it("waits and asks again when every node says slow down", async () => {
    let asked = 0
    chain([{ block: 999_000, nonce: 0, failed: true }], { refuse: m => m === "eth_getTransactionCount" && ++asked % 40 < 30 })
    expect((await recentSent(ME, "0x2105")).txs.map(t => t.failed)).toEqual([true])
  })

  it("never believes a node that answers for right now, whatever it was asked", async () => {
    chain([{ block: 999_000, nonce: 5, failed: true }], { before: 5, nowOnly: () => true })
    await expect(recentSent(ME, "0x2105")).rejects.toThrow()
    let first = ""
    chain([{ block: 999_000, nonce: 5, failed: true }], { before: 5, nowOnly: url => { first ||= url; return url === first } })
    expect((await recentSent(ME, "0x2105")).txs.map(t => t.failed)).toEqual([true])
  })

  it.each(["eth_getTransactionCount", "eth_getTransactionReceipt"])("never reports a short list as the answer when %s goes unanswered", async method => {
    chain([{ block: 999_000, nonce: 0 }], { refuse: m => m === method })
    await expect(recentSent(ME, "0x2105")).rejects.toThrow()
  })
})
