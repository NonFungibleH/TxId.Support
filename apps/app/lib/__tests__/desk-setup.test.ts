import { describe, expect, it } from "vitest"
import { makeLink, readDeskInput } from "@/lib/desk/setup"
import { eventFor } from "@/lib/desk/outcome"
import type { DeskNetwork } from "@/lib/desk/types"

const ADDR = "0x" + "a".repeat(40)
const input = { name: "Example", chains: ["0xa86a"], website: "", example: "", contracts: "", contractsSource: "", logo: "", accent: "", background: "" }

describe("makeLink", () => {
  // The database refuses any link that does not match this, so they must agree.
  const DB_CHECK = /^[a-z0-9-]{1,40}-[a-z0-9]{16}$/
  it.each(["Example", "A.B", "Ünï Swåp", "  ", "some.thing", "A very long protocol name that goes on and on and on", "日本"])("makes a valid link for %j", n => expect(makeLink(n)).toMatch(DB_CHECK))
  it("never repeats", () => expect(new Set(Array.from({ length: 500 }, () => makeLink("x"))).size).toBe(500))
})

describe("readDeskInput", () => {
  it("accepts the least it can", () => {
    expect(readDeskInput(input)).toEqual({ ok: true, fields: { name: "Example", chains: ["0xa86a"], website: null, example: null, contracts: [], contracts_source: null, logo: null, accent: null, background: null } })
  })
  it("tidies a website and takes the hash out of an example link", () => {
    const r = readDeskInput({ ...input, website: "example.com/", example: `https://snowtrace.io/tx/0x${"b".repeat(64)}` })
    expect(r.ok && [r.fields.website, r.fields.example]).toEqual(["https://example.com", "0x" + "b".repeat(64)])
  })
  it("takes colours with or without the #", () => {
    const r = readDeskInput({ ...input, accent: "00B2EC", background: " #0E1B2A " })
    expect(r.ok && [r.fields.accent, r.fields.background]).toEqual(["#00b2ec", "#0e1b2a"])
  })
  it("reads contract lines", () => {
    const r = readDeskInput({ ...input, contracts: `Avalanche, ${ADDR}, Main router\n\n` })
    expect(r.ok && r.fields.contracts).toEqual([{ chain: "0xa86a", address: ADDR, name: "Main router" }])
  })
  it.each([
    [{ name: " " }, /name/], [{ chains: ["0xdead"] }, /network/], [{ website: "javascript:alert(1)" }, /website/], [{ example: "0x12" }, /example/],
    [{ contracts: `Narnia, ${ADDR}, x` }, /Narnia/], [{ contracts: "Avalanche, 0x12, x" }, /line 1.*address/], [{ contracts: `Avalanche, ${ADDR}` }, /short name/],
    [{ accent: "red" }, /button colour/], [{ background: "#12345;" }, /page colour/], [{ contractsSource: "nowhere" }, /came from/],
    // A picture that can carry script, one fetched from somewhere else, and one too big.
    [{ logo: "data:image/svg+xml;base64,PHN2Zz4=" }, /logo/], [{ logo: "https://example.com/logo.png" }, /logo/], [{ logo: "data:image/png;base64," + "A".repeat(90_001) }, /logo/],
  ])("explains what is wrong with %j", (patch, want) => {
    const r = readDeskInput({ ...input, ...patch })
    expect(!r.ok && r.error).toMatch(want)
  })
})

describe("eventFor", () => {
  const net = (o: Partial<DeskNetwork>): DeskNetwork => ({ chain: "0x1", name: "Ethereum", status: "read", checked: 3, failed: 0, complete: true, txs: [], ...o })
  const wallet = (...networks: DeskNetwork[]) => eventFor({ kind: "wallet", address: ADDR, networks })
  it("does not count a mistyped paste", () => expect(eventFor({ kind: "invalid", message: "" })).toBeNull())
  it("counts a contract on their list as an answer, and one that isn't as nothing found", () => {
    const check = (known: { chain: string; chainName: string; name: string; url: null }[]) => eventFor({ kind: "contract", check: { address: ADDR, known, foundOn: [], haveList: true, reply: null } })
    expect(check([{ chain: "0x1", chainName: "Ethereum", name: "Router", url: null }])).toEqual({ kind: "contract", outcome: "explained" })
    expect(check([])).toEqual({ kind: "contract", outcome: "nothing_found" })
  })
  it("counts a failure found", () => expect(wallet(net({ failed: 1 }))?.outcome).toBe("explained"))
  it("does not count a silent network as a clean wallet", () => expect(wallet(net({}), net({ status: "unavailable" }))?.outcome).toBe("unanswered"))
  it("does not count a partly read network as a clean wallet", () => expect(wallet(net({ behind: true }))?.outcome).toBe("unanswered"))
  it("counts a clean wallet as nothing found", () => expect(wallet(net({}))?.outcome).toBe("nothing_found"))
})
