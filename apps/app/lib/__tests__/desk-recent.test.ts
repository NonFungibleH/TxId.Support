import { describe, expect, it } from "vitest"
import { splitByDay, tooBusy } from "@/lib/desk/recent"
import type { DeskNetwork, DeskTx } from "@/lib/desk/types"

const NOW = Date.parse("2026-12-16T12:00:00Z")
const tx = (hash: string, at: string | null): DeskTx => ({ hash, chain: "0x1", at, action: "Swap", contractName: null, failed: true, url: null })

describe("splitByDay", () => {
  it("leads with the last 24 hours and keeps everything else", () => {
    const r = splitByDay([tx("now", "2026-12-16T11:59:00Z"), tx("edge", "2026-12-15T12:00:01Z"), tx("old", "2026-12-15T11:59:59Z"), tx("undated", null)], NOW)
    expect(r.today.map(t => t.hash)).toEqual(["now", "edge"])
    expect(r.earlier.map(t => t.hash)).toEqual(["old", "undated"])
  })

  it("counts one mined a moment ahead of this clock as recent", () => {
    expect(splitByDay([tx("ahead", "2026-12-16T12:00:20Z")], NOW).today).toHaveLength(1)
  })
})

describe("tooBusy", () => {
  const net = (o: Partial<DeskNetwork>): DeskNetwork => ({ chain: "0x1", name: "Ethereum", status: "read", checked: 10, failed: 0, complete: false, txs: [], ...o })
  it("names the networks where today was not read to the end", () => {
    expect(tooBusy([net({ since: "2026-12-16T09:00:00Z" }), net({ name: "Base", since: "2026-12-13T12:00:00Z" }), net({ name: "Monad", complete: true })], NOW)).toEqual(["Ethereum"])
  })
  it("does not count one that never answered or has known gaps, which is said elsewhere", () => expect(tooBusy([net({ status: "unavailable" }), net({ behind: true })], NOW)).toEqual([]))
  it("does not trust a partly read list with no date on it", () => expect(tooBusy([net({})], NOW)).toEqual(["Ethereum"]))
})
