import { describe, expect, it } from "vitest"
import { dayBefore, NOT_READY, onNetwork, pick, statusOf, summarise, wasOpened, type Filters, type UsageRow } from "@/lib/desk/usage"

const T = "2026-12-17"
const row = (o: Partial<UsageRow> = {}): UsageRow => ({ desk: "a", day: T, kind: "transaction", outcome: "explained", result: "failed", chain: "0x1", code: "TXID-5001", slow: false, n: 1, ...o })
const names = { chains: { "0x1": "Ethereum", aptos: "Aptos" }, reasons: { "TXID-5001": "Slippage" } }
const sum = (rows: UsageRow[], period = 7) => summarise(rows, period, T, names)

describe("summarise", () => {
  it("counts lookups, and not the page opens, details or copies beside them", () => {
    const u = sum([row({ n: 3 }), row({ kind: "opened", outcome: "opened" }), row({ kind: "detail" }), row({ kind: "reply_copied", outcome: "copied" }), row({ kind: "example" }), row({ kind: "limited", outcome: "limited" })])
    expect([u.lookups, u.opened, u.copied, u.examples, u.limited]).toEqual([3, 1, 1, 1, 1])
  })
  it("fills the quiet days in, ending today", () => {
    const u = sum([row(), row({ day: "2026-12-12", n: 4 })])
    expect(u.days.map(d => d.n)).toEqual([0, 4, 0, 0, 0, 0, 1])
    expect(u.days.at(-1)!.day).toBe(T)
  })
  it("leaves out anything before the period", () => {
    expect(sum([row({ day: "2026-12-10" })]).lookups).toBe(0)
    expect(sum([row({ day: "2026-12-11" })]).lookups).toBe(1)
  })
  it("does not count a silent network as an answer, or a clean wallet as a miss", () => {
    expect(sum([row({ outcome: "unanswered" }), row({ outcome: "nothing_found" }), row()]).answered).toBe(2)
  })
  it("counts the reason a wallet's failure had, once it was opened", () => {
    const u = sum([row({ kind: "wallet", code: null }), row({ kind: "detail" })])
    expect(u.reasons).toEqual([{ key: "TXID-5001", label: "Slippage", n: 1 }])
    expect(u.looked).toEqual([{ key: "wallet", label: "A customer's wallet", n: 1 }])
  })
  it("times only what was timed", () => expect(sum([row({ slow: null }), row({ slow: true }), row({ n: 2 })])).toMatchObject({ timed: 3, quick: 2 }))
  it("crosses a month without losing a day", () => expect(dayBefore("2027-03-01", 1)).toBe("2027-02-28"))
})

describe("onNetwork", () => {
  const chains: Record<string, string[]> = { one: ["aptos"], many: ["aptos", "0x1"] }
  const keep = (r: Partial<UsageRow>) => onNetwork([row(r)], "aptos", d => chains[d]!).length
  it("keeps lookups on that network", () => expect([keep({ chain: "aptos", desk: "many" }), keep({ chain: "0x1", desk: "many" })]).toEqual([1, 0]))
  it("keeps an older, unlabelled one only where it can't have been anything else", () => expect([keep({ chain: null, desk: "one" }), keep({ chain: null, desk: "many" })]).toEqual([1, 0]))
})

describe("pick", () => {
  const d = (name: string, o = {}) => ({ id: name, name, chains: ["0x1"], stage: "ready", contracts: [{}] as unknown[], lookupsAll: 0, lookups7d: 0, openedAll: 0, limitedAll: 0, lastUsedAt: null as string | null, createdAt: "2026-12-01", ...o })
  const all = [d("beta", { lookupsAll: 5, lookups7d: 1, openedAll: 2, lastUsedAt: "2026-12-16" }), d("Alpha", { chains: ["aptos"], openedAll: 1 }), d("gamma", { stage: "contacted" }), d("delta", { lookupsAll: 9, limitedAll: 2, lastUsedAt: "2026-12-02" })]
  const f = (o: Partial<Filters>) => pick(all, { text: "", chain: null, used: "all", stage: null, sort: "name", ...o }, c => names.chains[c as "0x1"] ?? c).map(x => x.name)
  it("finds only the ones in use", () => {
    expect(f({ used: "used" })).toEqual(["beta", "delta"])
    expect(f({ used: "week" })).toEqual(["beta"])
    expect(f({ used: "limited" })).toEqual(["delta"])
    expect(f({ used: "opened" })).toEqual(["Alpha"])
    expect(f({ used: "unopened" })).toEqual(["gamma"])
  })
  it("filters by network, status and name together", () => {
    expect(f({ chain: "aptos" })).toEqual(["Alpha"])
    expect(f({ stage: "contacted", text: "GAM" })).toEqual(["gamma"])
    expect(f({ chain: "aptos", stage: "contacted" })).toEqual([])
    expect(f({ text: "aptos" })).toEqual(["Alpha"])
  })
  it("sorts without minding capitals", () => {
    expect(f({})).toEqual(["Alpha", "beta", "delta", "gamma"])
    expect(f({ sort: "used" })[0]).toBe("delta")
    expect(f({ sort: "recent" })[0]).toBe("beta")
  })
  // Uses from before opens were counted have no open beside them.
  it("treats any use as having been opened", () => expect(wasOpened({ openedAll: 0, lookupsAll: 1 })).toBe(true))
})

describe("who can't be contacted yet", () => {
  const page = (stage: string, n: number) => ({ stage, contracts: Array.from({ length: n }) })
  it("is a page with no contract list, until it gets one", () => {
    expect(statusOf(page("ready", 0))).toBe(NOT_READY)
    expect(statusOf(page("ready", 1))).toBe("ready")
  })
  it("never hides what has really happened with a team", () => {
    for (const stage of ["contacted", "using", "declined"]) expect(statusOf(page(stage, 0))).toBe(stage)
  })
  it("can be listed on its own, and isn't mixed in with the ones to contact", () => {
    const d = (name: string, stage: string, n: number) => ({ id: name, name, chains: ["0x1"], ...page(stage, n), lookupsAll: 0, lookups7d: 0, openedAll: 0, limitedAll: 0, lastUsedAt: null, createdAt: "2026-12-01" })
    const all = [d("bare", "ready", 0), d("full", "ready", 3), d("sent", "contacted", 0)]
    const by = (stage: string | null) => pick(all, { text: "", chain: null, used: "all", stage, sort: "name" }, c => c).map(x => x.name)
    expect(by(NOT_READY)).toEqual(["bare"])
    expect(by("ready")).toEqual(["full"])
    expect(by(null)).toEqual(["bare", "full", "sent"])
  })
})
