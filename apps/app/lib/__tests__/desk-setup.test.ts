import { describe, expect, it } from "vitest"
import { makeLink, readDeskInput } from "@/lib/desk/setup"
import { eventFor } from "@/lib/desk/outcome"
import type { DeskNetwork } from "@/lib/desk/types"

const ADDR = "0x" + "a".repeat(40)
const input = { name: "Example", chains: ["0xa86a"], website: "", example: "", contracts: "", contractsSource: "", logo: "", monthlyLimit: "25" }

describe("makeLink", () => {
  // The database refuses any link that does not match this, so they must agree.
  const DB_CHECK = /^[a-z0-9-]{1,40}-[a-z0-9]{16}$/
  it.each(["Example", "A.B", "Ünï Swåp", "  ", "some.thing", "A very long protocol name that goes on and on and on", "日本"])("makes a valid link for %j", n => expect(makeLink(n)).toMatch(DB_CHECK))
  it("never repeats", () => expect(new Set(Array.from({ length: 500 }, () => makeLink("x"))).size).toBe(500))
})

describe("readDeskInput", () => {
  it("accepts the least it can", () => {
    expect(readDeskInput(input)).toEqual({ ok: true, fields: { name: "Example", chains: ["0xa86a"], website: null, example: null, contracts: [], contracts_source: null, logo: null, monthly_limit: 25 } })
  })
  it("tidies a website and takes the hash out of an example link", () => {
    const r = readDeskInput({ ...input, website: "example.com/", example: `https://snowtrace.io/tx/0x${"b".repeat(64)}` })
    expect(r.ok && [r.fields.website, r.fields.example]).toEqual(["https://example.com", "0x" + "b".repeat(64)])
  })
  it("reads contract lines", () => {
    const r = readDeskInput({ ...input, contracts: `Avalanche, ${ADDR}, Main router\n\n` })
    expect(r.ok && r.fields.contracts).toEqual([{ chain: "0xa86a", address: ADDR, name: "Main router" }])
  })
  it.each([
    [{ name: " " }, /name/], [{ chains: ["0xdead"] }, /network/], [{ website: "javascript:alert(1)" }, /website/], [{ example: "0x12" }, /example/],
    [{ contracts: `Narnia, ${ADDR}, x` }, /Narnia/], [{ contracts: "Avalanche, 0x12, x" }, /line 1.*address/], [{ contracts: `Avalanche, ${ADDR}` }, /short name/],
    [{ contractsSource: "nowhere" }, /came from/],
    // A picture that can carry script, one fetched from somewhere else, and one too big.
    [{ monthlyLimit: "0" }, /whole number/], [{ monthlyLimit: "2.5" }, /whole number/], [{ monthlyLimit: "lots" }, /whole number/],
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
    expect(check([{ chain: "0x1", chainName: "Ethereum", name: "Router", url: null }])).toMatchObject({ kind: "contract", outcome: "explained" })
    expect(check([])).toMatchObject({ kind: "contract", outcome: "nothing_found" })
  })
  it("counts a failure found", () => expect(wallet(net({ failed: 1 }))?.outcome).toBe("explained"))
  it("does not count a silent network as a clean wallet", () => expect(wallet(net({}), net({ status: "unavailable" }))?.outcome).toBe("unanswered"))
  it("does not count a partly read network as a clean wallet", () => expect(wallet(net({ behind: true }))?.outcome).toBe("unanswered"))
  it("counts a clean wallet as nothing found", () => expect(wallet(net({}))?.outcome).toBe("nothing_found"))
  it("says which network only when it can have been just one", () => {
    expect(wallet(net({ chain: "0x1" }), net({ chain: "0x89", failed: 2 }))?.chain).toBe("0x89")
    expect(wallet(net({ chain: "0x1", checked: 0 }), net({ chain: "0x89" }))?.chain).toBe("0x89")
    expect(wallet(net({ chain: "0x1" }), net({ chain: "0x89" }))?.chain).toBeNull()
  })
  it("keeps our own code for a failure and nothing the chain wrote", () => {
    const answer = { hash: "0x1", outcome: "failed" as const, chain: "0x1", chainName: "Ethereum", action: "Claim at evil.com", title: "", why: "", fix: null, reply: null, code: "TXID-5001", technical: "secret", url: null }
    expect(eventFor({ kind: "transaction", answer })).toEqual({ kind: "transaction", outcome: "explained", result: "failed", chain: "0x1", code: "TXID-5001" })
    expect(eventFor({ kind: "transaction", answer: { ...answer, outcome: "succeeded", code: "TXID-0001" } })).toMatchObject({ result: "worked", code: null })
    expect(eventFor({ kind: "transaction", answer: { ...answer, otherNetwork: true } })?.result).toBe("other_network")
  })
})
