import { readFileSync } from "node:fs"
import { join } from "node:path"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { DESK_MONTHLY } from "@/lib/limits"
import { nextMonth } from "@/components/desk/words"
import type { DeskLookup } from "@/lib/desk/types"

/** The month's lookups: what uses one up, what doesn't, what happens at zero, and what a page can cost us at worst. */
interface Row { [column: string]: unknown; kind: string; outcome: string }
const desk = { id: "d", name: "Example", link: "example-aaaaaaaaaaaaaaaa", chains: ["0x1"], contracts: [], website: null, example: `0x${"e".repeat(64)}`, enabled: true, monthly_limit: 25 }
let events: Row[] = []
let broken = false
let admin = false
const NOW = "2026-12-17T12:00:00Z"

/** As much of the database as these reads and writes use, so counts are real counts. */
function table(name: string) {
  const tests: ((r: Row) => boolean)[] = []
  let run = (rows: Row[]): unknown => ({ data: rows, count: rows.length, error: null })
  const q = {
    select: () => q,
    eq: (c: string, v: unknown) => { tests.push(r => r[c] === v); return q },
    neq: (c: string, v: unknown) => { tests.push(r => r[c] !== v); return q },
    gte: (c: string, v: string) => { tests.push(r => String(r[c]) >= v); return q },
    in: (c: string, v: unknown[]) => { tests.push(r => v.includes(r[c])); return q },
    insert: (r: Row) => { const made = { id: events.length + 1 + Math.random(), created_at: new Date().toISOString().replace(".000", ""), ...r }; run = () => { events.push(made); return { data: { id: made.id }, error: null } }; return q },
    update: (r: Partial<Row>) => { run = rows => { rows.forEach(x => Object.assign(x, r)); return { error: null } }; return q },
    delete: () => { run = rows => { events = events.filter(x => !rows.includes(x)); return { error: null } }; return q },
    single: () => q,
    maybeSingle: () => Promise.resolve({ data: desk, error: null }),
    then: (done: (v: unknown) => unknown) => Promise.resolve().then(() => done(broken && name !== "support_desks" ? { data: null, count: null, error: { code: "500" } } : run(events.filter(r => tests.every(t => t(r)))))),
  }
  return q
}
const lookup = vi.fn<() => Promise<DeskLookup>>()
const explain = vi.fn()
const tellAll = vi.fn()
// React's cache only exists inside Next's own copy.
vi.mock("react", async real => ({ ...(await real<typeof import("react")>()), cache: <T>(f: T) => f }))
vi.mock("@/lib/supabase/server", () => ({ createServiceClient: () => ({ from: table }) }))
vi.mock("@clerk/nextjs/server", () => ({ auth: () => ({ userId: admin ? "us" : null }) }))
vi.mock("@/lib/admin-auth", () => ({ isCurrentUserAdmin: () => Promise.resolve(admin) }))
vi.mock("@/lib/rate-limit", () => ({ clientIp: () => "ip", rateLimit: () => Promise.resolve({ allowed: true }) }))
vi.mock("@/lib/desk/lookup", () => ({ lookup: () => lookup(), explainTransaction: () => explain(), tellAll: (...a: unknown[]) => tellAll(...a), pulse: vi.fn() }))
vi.mock("@/lib/logger", () => ({ log: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }))

const { POST } = await import("@/app/api/desk/[link]/route")
const post = (body: unknown) => POST(new Request("http://x", { method: "POST", body: JSON.stringify(body) }), { params: { link: desk.link } })
const look = async (text: string) => (await post({ look: text })).json() as Promise<{ result?: DeskLookup; left?: number | null; error?: string }>
const contract = { kind: "contract", check: { address: "0x1", known: [] } } as unknown as DeskLookup
const wallet = (status: string, behind = false) => ({ kind: "wallet", address: "0x1", networks: [{ chain: "0x1", failed: 0, checked: 1, status, behind }] }) as unknown as DeskLookup
const had = (n: number, r: Partial<Row> = {}) => { for (let i = 0; i < n; i++) events.push({ id: `old${events.length}`, desk_id: "d", by_operator: false, kind: "wallet", outcome: "explained", created_at: "2026-12-02T00:00:00Z", ...r }) }
const kinds = () => events.map(e => e.kind)

beforeEach(() => {
  events = []; broken = false; admin = false
  vi.useFakeTimers({ now: new Date(NOW), toFake: ["Date"] })
  lookup.mockReset(); lookup.mockResolvedValue(contract)
  tellAll.mockReset(); tellAll.mockResolvedValue([{ outcome: "succeeded", chain: "0x1" }])
  explain.mockReset(); explain.mockResolvedValue({ outcome: "failed", chain: "0x1", code: "TXID-5001" })
})

describe("a page's lookups for the month", () => {
  it("counts down, and reaches zero on the last one rather than refusing it", async () => {
    expect((await look("0xabc")).left).toBe(24)
    had(23)
    const last = await look("0xabc")
    expect(last.left).toBe(0)
    expect(last.result).toBeDefined()
  })
  it("stops at the limit without asking any network, and notes that they wanted more", async () => {
    had(25)
    expect(await look("0xabc")).toEqual({ left: 0 })
    expect(lookup).not.toHaveBeenCalled()
    expect(kinds().slice(25)).toEqual(["limited"])
  })
  it("doesn't use one up for a network that didn't answer, or a mistyped paste", async () => {
    lookup.mockResolvedValue(wallet("unavailable"))
    expect((await look("0xabc")).left).toBe(25)
    lookup.mockResolvedValue({ kind: "invalid", message: "" })
    expect((await look("hello")).left).toBe(25)
    expect(events).toHaveLength(1)
  })
  it("lets the example be tried whatever is left, and doesn't call it a lookup", async () => {
    had(25)
    expect((await look(desk.example)).result).toBeDefined()
    expect(kinds().slice(25)).toEqual(["example"])
  })
  it("never turns a team away because we couldn't count", async () => {
    broken = true
    const r = await look("0xabc")
    expect(r.left).toBeNull()
    expect(r.result).toBeDefined()
  })
  it("starts again on the 1st, in UTC", async () => {
    had(25, { created_at: "2026-11-30T23:59:59Z" })
    expect((await look("0xabc")).left).toBe(24)
  })
  it("doesn't limit us", async () => {
    admin = true; had(999)
    expect((await look("0xabc")).left).toBeNull()
  })
  it("keeps one row for each lookup, with what it found", async () => {
    await look("0xabc")
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({ kind: "contract", outcome: "nothing_found", result: "unlisted", by_operator: false })
  })
})

// Lookups that don't use one up are still lookups we pay for. A busy wallet is
// never read to the end, so it is never charged for, and it is the dearest kind.
describe("the most a page can ever ask for", () => {
  const CEILING = 25 * 10
  const free = async (n: number) => { for (let i = 0; i < n; i++) await look("0xabc") }

  it("stops lookups that are never charged for", async () => {
    lookup.mockResolvedValue(wallet("read", true))
    await free(CEILING + 20)
    expect(lookup).toHaveBeenCalledTimes(CEILING)
    const r = await look("0xabc")
    expect(r.result).toBeUndefined()
    expect(r.error).toMatch(/team@txid\.support/)
  })
  it("stops the example, and opening transactions from a list, at the same place", async () => {
    had(CEILING, { outcome: "unanswered" })
    await look(desk.example)
    const r = await post({ explain: `0x${"a".repeat(64)}`, chain: "0x1" })
    expect(r.status).toBe(429)
    expect(lookup).not.toHaveBeenCalled()
    expect((await post({ tell: [{ hash: `0x${"a".repeat(64)}` }], chain: "0x1" })).status).toBe(429)
    expect(explain).not.toHaveBeenCalled()
    expect(tellAll).not.toHaveBeenCalled()
  })
  it("holds when hundreds arrive at once", async () => {
    let free = () => {}
    const gate = new Promise<void>(r => { free = r })
    lookup.mockImplementation(async () => { await gate; return wallet("read", true) })
    const all = Array.from({ length: CEILING + 150 }, () => look("0xabc"))
    await new Promise(r => setTimeout(r, 50))
    free()
    await Promise.all(all)
    expect(lookup.mock.calls.length).toBeLessThanOrEqual(CEILING)
  })
  it("counts one that went wrong part way, because it was still asked", async () => {
    lookup.mockRejectedValue(new Error("no"))
    await look("0xabc")
    expect(events).toHaveLength(1)
    expect(events[0]!.outcome).toBe("unanswered")
  })
  it("doesn't stop us", async () => {
    admin = true; had(CEILING + 5, { outcome: "unanswered", by_operator: true })
    expect((await look("0xabc")).result).toBeDefined()
  })
})

describe("saying what a list of them did", () => {
  const hash = (n: number) => `0x${n.toString(16).padStart(64, "0")}`
  it("is one row, and not one of the month's lookups", async () => {
    const r = await post({ tell: [{ hash: hash(1), method: "vote" }, { hash: hash(2) }], chain: "0x1" })
    expect(await r.json()).toEqual({ answers: [{ outcome: "succeeded", chain: "0x1" }] })
    expect(tellAll.mock.calls[0]!.slice(0, 2)).toEqual([[{ hash: hash(1), method: "vote" }, { hash: hash(2) }], "0x1"])
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({ kind: "detail", outcome: "explained", result: "worked", chain: "0x1", code: null })
    expect((await look("0xabc")).left).toBe(24)
  })
  it.each([
    ["more than ten", { tell: Array.from({ length: 11 }, (_, i) => ({ hash: hash(i) })), chain: "0x1" }], ["none", { tell: [], chain: "0x1" }],
    ["something that isn't one", { tell: [{ hash: "0x1" }], chain: "0x1" }], ["another network", { tell: [{ hash: hash(1) }], chain: "0x38" }],
  ])("refuses %s", async (_n, body) => {
    expect((await post(body)).status).toBe(400)
    expect(events).toHaveLength(0)
  })
  it("passes on that the page is willing to wait", async () => {
    await post({ tell: [{ hash: hash(1) }], chain: "0x1", patient: true })
    expect(tellAll.mock.calls[0]![3]).toBe(true)
  })
  it("drops a name that isn't a function's", async () => {
    await post({ tell: [{ hash: hash(1), method: "vote <b>" }], chain: "0x1" })
    expect(tellAll.mock.calls[0]![0]).toEqual([{ hash: hash(1) }])
  })
})

// Seven trips to the database and the counter, one after another, were over a
// second of every answer. Measured on the live site, 17 December 2026.
it("has the answer ready without waiting for the usage row to be finished", async () => {
  const late: Promise<unknown>[] = []
  const key = Symbol.for("@vercel/request-context"), g = globalThis as unknown as Record<symbol, unknown>
  g[key] = { get: () => ({ waitUntil: (p: Promise<unknown>) => void late.push(p) }) }
  try {
    expect((await look("0xabc")).left).toBe(24)
    expect(late).toHaveLength(1)
    await Promise.all(late)
    expect(events).toMatchObject([{ kind: "contract", outcome: "nothing_found" }])
  } finally { delete g[key] }
})

// Without it Next kept the first answer from the database, so a page that was
// switched off, or whose link was replaced, went on opening.
it("reads the page's own settings afresh every time", async () => {
  expect((await import("@/app/desk/[link]/page")).fetchCache).toBe("force-no-store")
})

it("says when the next ones arrive, across a year end too", () => {
  expect(nextMonth(new Date("2026-12-17T12:00:00Z"))).toBe("1 January")
  expect(nextMonth(new Date("2027-01-31T23:59:00Z"))).toBe("1 February")
})

it("gives a page 100 a month, and the database agrees", () => {
  expect(DESK_MONTHLY).toBe(100)
  const sql = readFileSync(join(__dirname, "../../../../supabase/migrations/20261218000001_support_desk_usage.sql"), "utf8")
  expect(sql).toContain(`monthly_limit integer not null default ${DESK_MONTHLY} `)
})
