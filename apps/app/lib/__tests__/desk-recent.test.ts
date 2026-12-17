import { describe, expect, it } from "vitest"
import { lastTen, withTold } from "@/lib/desk/recent"
import type { DeskNetwork, DeskTx } from "@/lib/desk/types"

const at = (minute: number) => new Date(Date.parse("2026-12-17T10:00:00Z") + minute * 60_000).toISOString()
const tx = (hash: string, minute: number | null, o: Partial<DeskTx> = {}): DeskTx => ({ hash, chain: "0x1", at: minute === null ? null : at(minute), action: "Swap", contractName: "Router", failed: false, url: null, ...o })
const net = (txs: DeskTx[], o: Partial<DeskNetwork> = {}): DeskNetwork => ({ chain: "0x1", name: "Ethereum", status: "read", checked: txs.length, failed: 0, complete: true, txs, ...o })
const many = (n: number, o: Partial<DeskTx> = {}, from = 0) => Array.from({ length: n }, (_, i) => tx(`t${from + i}`, 100 - from - i, o))
const hashes = (txs: DeskTx[]) => txs.map(t => t.hash)

describe("the last ten with the protocol", () => {
  it("is ten, newest first, worked and failed together", () => {
    const { ours } = lastTen([net([...many(6), ...many(8, { failed: true }, 6)])], true)
    expect(hashes(ours)).toEqual(["t0", "t1", "t2", "t3", "t4", "t5", "t6", "t7", "t8", "t9"])
    expect(ours.filter(t => t.failed)).toHaveLength(4)
  })
  it("leaves out other apps, and keeps every one of those to hand", () => {
    const { ours, others } = lastTen([net([tx("a", 3), tx("b", 2, { contractName: null, failed: true }), tx("c", 1)])], true)
    expect(hashes(ours)).toEqual(["a", "c"])
    expect(hashes(others)).toEqual(["b"])
  })
  it("loses nothing past the tenth", () => {
    const { ours, others } = lastTen([net(many(13))], true)
    expect(ours.length + others.length).toBe(13)
    expect(hashes(others)).toEqual(["t10", "t11", "t12"])
  })
  it("runs across every network the protocol is on", () => {
    const { ours } = lastTen([net([tx("old", 1), tx("older", 0)]), net([tx("new", 5)], { name: "Base" })], true)
    expect(hashes(ours)).toEqual(["new", "old", "older"])
  })
  it("never passes off one with no date as the newest", () => expect(hashes(lastTen([net([tx("undated", null), tx("a", 1)])], true).ours)).toEqual(["a", "undated"]))
  it("is simply their last ten when we hold no contract list to go by", () => expect(lastTen([net(many(12, { contractName: null }))], false).ours).toHaveLength(10))
})

// A closer look can find that a "success" was refused. The heading counts those too.
it("counts a refusal found on a closer look", () => {
  const t = { hash: "0x1", chain: "0xa86a", at: null, action: "Repay loan", contractName: "Pool", failed: false, url: null }
  const n = [{ chain: "0xa86a", name: "Avalanche", status: "read" as const, checked: 2, failed: 0, complete: true, txs: [t, { ...t, hash: "0x2" }] }]
  const told = { "0x1": { outcome: "failed", quiet: true }, "0x2": { outcome: "succeeded" } } as never
  expect(withTold(n, told)[0]!.txs.map(x => [x.failed, x.quiet])).toEqual([[true, true], [false, undefined]])
})
