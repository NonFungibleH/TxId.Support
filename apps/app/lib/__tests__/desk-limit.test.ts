import { readFileSync } from "node:fs"
import { join } from "node:path"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { DESK_MONTHLY } from "@/lib/limits"
import { nextMonth } from "@/components/desk/words"
import type { DeskLookup } from "@/lib/desk/types"

/** The month's lookups: what uses one up, what doesn't, and what happens at zero. */
let used = 0
let broken = false
let since = ""
const recorded: { kind: string }[] = []
const lookup = vi.fn<() => Promise<DeskLookup>>()

const query = { select: () => query, eq: () => query, neq: () => query, gte: (_: string, at: string) => { since = at; return query }, in: () => Promise.resolve(broken ? { count: null, error: { code: "500" } } : { count: used, error: null }), insert: (r: { kind: string }) => { recorded.push(r); return Promise.resolve({ error: null }) }, maybeSingle: () => Promise.resolve({ data: row, error: null }) }
const row = { id: "d", name: "Example", link: "example-aaaaaaaaaaaaaaaa", chains: ["0x1"], contracts: [], website: null, example: `0x${"e".repeat(64)}`, enabled: true, monthly_limit: 25 }
let admin = false
// React's cache only exists inside Next's own copy.
vi.mock("react", async real => ({ ...(await real<typeof import("react")>()), cache: <T>(f: T) => f }))
vi.mock("@/lib/supabase/server", () => ({ createServiceClient: () => ({ from: () => query }) }))
vi.mock("@clerk/nextjs/server", () => ({ auth: () => ({ userId: admin ? "us" : null }) }))
vi.mock("@/lib/admin-auth", () => ({ isCurrentUserAdmin: () => Promise.resolve(admin) }))
vi.mock("@/lib/rate-limit", () => ({ clientIp: () => "ip", rateLimit: () => Promise.resolve({ allowed: true }) }))
vi.mock("@/lib/desk/lookup", () => ({ lookup: () => lookup(), explainTransaction: vi.fn(), pulse: vi.fn() }))
vi.mock("@/lib/logger", () => ({ log: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }))

const { POST } = await import("@/app/api/desk/[link]/route")
const look = async (text: string) => (await POST(new Request("http://x", { method: "POST", body: JSON.stringify({ look: text }) }), { params: { link: row.link } })).json() as Promise<{ result?: DeskLookup; left: number | null }>
const contract: DeskLookup = { kind: "contract", check: { address: "0x1", known: [] } } as unknown as DeskLookup
const wallet = (status: string) => ({ kind: "wallet", address: "0x1", networks: [{ chain: "0x1", failed: 0, checked: 1, status, behind: false }] }) as unknown as DeskLookup

beforeEach(() => { used = 0; broken = false; admin = false; recorded.length = 0; lookup.mockReset(); lookup.mockResolvedValue(contract) })

describe("a page's lookups for the month", () => {
  it("counts down, and reaches zero on the last one rather than refusing it", async () => {
    expect((await look("0xabc")).left).toBe(24)
    used = 24
    const last = await look("0xabc")
    expect(last.left).toBe(0)
    expect(last.result).toBeDefined()
  })
  it("stops at the limit without asking any network, and notes that they wanted more", async () => {
    used = 25
    expect(await look("0xabc")).toEqual({ left: 0 })
    expect(lookup).not.toHaveBeenCalled()
    expect(recorded.map(r => r.kind)).toEqual(["limited"])
  })
  it("doesn't use one up for a network that didn't answer, or a mistyped paste", async () => {
    lookup.mockResolvedValue(wallet("unavailable"))
    expect((await look("0xabc")).left).toBe(25)
    lookup.mockResolvedValue({ kind: "invalid", message: "" })
    expect((await look("hello")).left).toBe(25)
  })
  it("lets the example be tried whatever is left, and doesn't call it a lookup", async () => {
    used = 25
    expect((await look(row.example)).result).toBeDefined()
    expect(recorded.map(r => r.kind)).toEqual(["example"])
  })
  it("never turns a team away because we couldn't count", async () => {
    broken = true
    const r = await look("0xabc")
    expect(r.left).toBeNull()
    expect(r.result).toBeDefined()
  })
  it("counts from the first of the month, in UTC", async () => {
    vi.useFakeTimers({ now: new Date("2027-01-31T23:59:00Z") })
    await look("0xabc")
    vi.useRealTimers()
    expect(since).toBe("2027-01-01T00:00:00Z")
  })
  it("doesn't limit us", async () => {
    admin = true; used = 999
    expect((await look("0xabc")).left).toBeNull()
  })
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
