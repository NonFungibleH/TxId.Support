import { beforeEach, describe, expect, it, vi } from "vitest"
import { askFor, PAY, PLANS_AFTER, plansFor } from "@/lib/desk/plans"
import { DESK_DAILY } from "@/lib/limits"
import type { Desk } from "@/lib/desk/types"

let used = 0
let broken = false
const asked: unknown[][] = []
const answer = () => Promise.resolve(broken ? { count: null, error: { code: "500" } } : { count: used, error: null })
const query = { select: () => query, eq: (...a: unknown[]) => { asked.push(a); return query }, in: (...a: unknown[]) => { asked.push(a); return answer() } }
vi.mock("@/lib/supabase/server", () => ({ createServiceClient: () => ({ from: () => query }) }))
vi.mock("@clerk/nextjs/server", () => ({ auth: () => ({ userId: null }) }))
vi.mock("@/lib/admin-auth", () => ({ isCurrentUserAdmin: () => Promise.resolve(false) }))
vi.mock("@/lib/logger", () => ({ log: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }))

const { plansDue } = await import("@/lib/desk/store")
const desk = { id: "d", dailyLimit: 10 } as Desk
beforeEach(() => { used = 0; broken = false; asked.length = 0 })

describe("when a team sees the plans", () => {
  it("not on a first visit, only once the page has been some use to them", async () => {
    expect(await plansDue(desk, false)).toBe(false)
    used = PLANS_AFTER - 1
    expect(await plansDue(desk, false)).toBe(false)
    used = PLANS_AFTER
    expect(await plansDue(desk, false)).toBe(true)
  })
  it("counts the team's own lookups, not ours and not the example", async () => {
    await plansDue(desk, false)
    expect(asked).toContainEqual(["by_operator", false])
    expect(asked).toContainEqual(["kind", ["wallet", "transaction", "contract"]])
  })
  it("says nothing about buying when we can't tell", async () => {
    broken = true
    expect(await plansDue(desk, false)).toBe(false)
  })
  it("always shows us, so it can be checked", async () => expect(await plansDue(desk, true)).toBe(true))
})

describe("what the plans say", () => {
  const plans = plansFor(DESK_DAILY)
  const words = JSON.stringify([plans, PAY])
  it("gives the page's own number of lookups, and more for paying", () => {
    expect(plans[0]!.points).toContain("10 lookups a day")
    expect(plans[1]!.points).toContain("100 lookups a day")
  })
  it("makes paying in their own token plain, and keeps the price in dollars", () => {
    expect(PAY.title).toBe("You can pay in your own token")
    expect(PAY.detail).toContain("Prices are in dollars")
    expect(decodeURIComponent(askFor("Team", "Example"))).toContain("our own token / USDC / something else")
  })
  it("keeps to how we write", () => expect(words).not.toMatch(/[—–]|compliant|chatbot|widget|plain English/i))
  it("puts a team's name in the email safely", () => {
    expect(askFor("Team", "A&B ?x=1")).toBe(askFor("Team", "A&B ?x=1").replace(/[ \n]/g, ""))
    expect(new URL(askFor("Team", "A&B ?x=1")).searchParams.get("subject")).toBe("Team for A&B ?x=1")
  })
})
