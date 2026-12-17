import { auth } from "@clerk/nextjs/server"
import { createServiceClient } from "@/lib/supabase/server"
import { isCurrentUserAdmin } from "@/lib/admin-auth"
import { log } from "@/lib/logger"
import { DESK_DAILY } from "@/lib/limits"
import { DESK_CHAINS, isDeskChain } from "./chains"
import type { DeskResult } from "./outcome"
import { PLANS_AFTER } from "./plans"
import { LOGO } from "./setup"
import type { Desk, DeskContract } from "./types"

/** Same shape as the database check. Anything else is not a desk link. */
const LINK_RE = /^[a-z0-9-]{1,40}-[a-z0-9]{16}$/

export interface DeskRow {
  id: string
  created_at: string
  name: string
  link: string
  chains: string[] | null
  contracts: unknown
  website: string | null
  example: string | null
  enabled: boolean
  stage: string
  naming_agreed_at: string | null
  // Absent until the branding migration has been run, so never assumed.
  logo?: string | null
  contracts_source?: string | null
  contracts_checked_on?: string | null
  daily_limit?: number | null
}

export function toDesk(r: DeskRow): Desk {
  const contracts = (Array.isArray(r.contracts) ? r.contracts : []) as Partial<DeskContract>[]
  return {
    id: r.id, name: r.name, link: r.link, website: r.website, example: r.example, enabled: r.enabled,
    chains: (r.chains ?? []).filter(isDeskChain),
    contracts: contracts.filter((c): c is DeskContract => !!c.address && !!c.chain && !!c.name),
    logo: r.logo && LOGO.test(r.logo) ? r.logo : null,
    contractsSource: r.contracts_source ?? null, contractsCheckedOn: r.contracts_checked_on ?? null,
    dailyLimit: r.daily_limit ?? DESK_DAILY,
  }
}

/**
 * A desk on every network with an invented name, for checking the page on a
 * branch preview, where Clerk cannot start and the tables may not exist yet.
 * It is not there in production, and nothing it does is recorded.
 */
const DEMO_LINK = "demo"
const demoDesk = (): Desk => ({
  id: "demo", name: "Example Protocol", link: DEMO_LINK, website: null, enabled: true,
  chains: DESK_CHAINS.map(c => c.id), contracts: [],
  example: process.env.DESK_DEMO_EXAMPLE ?? null,
  logo: null, contractsSource: null, contractsCheckedOn: null, dailyLimit: DESK_DAILY,
})

// The generated Supabase types do not carry these tables until the migration is
// applied. Same cast and same reason as audit_logs.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const deskDb = () => createServiceClient() as any

/** True when the person looking is us. Never throws: a failed check means "not us". */
export async function isOperator(): Promise<boolean> {
  try {
    return !!auth().userId && (await isCurrentUserAdmin())
  } catch {
    return false
  }
}

/**
 * The desk behind a link, or null. A desk that is switched off is visible only
 * to us, so a page can be checked before anyone is sent it.
 */
export async function openDesk(link: string): Promise<{ desk: Desk; operator: boolean } | null> {
  if (link === DEMO_LINK) return process.env.VERCEL_ENV === "production" ? null : { desk: demoDesk(), operator: true }
  if (!LINK_RE.test(link)) return null
  const { data, error } = await deskDb().from("support_desks").select("*").eq("link", link).maybeSingle()
  if (error) {
    // Distinct from "no such desk", so a database outage is not served as a 404.
    log.error("desk.read_failed", undefined, { code: error.code, reason: error.message })
    throw new Error("The support desk could not be read")
  }
  if (!data) return null
  const desk = toDesk(data as DeskRow)
  const operator = await isOperator()
  return desk.enabled || operator ? { desk, operator } : null
}

export interface DeskEvent {
  kind: "opened" | "wallet" | "transaction" | "contract" | "detail" | "example" | "limited" | "reply_copied"
  outcome: "explained" | "nothing_found" | "unanswered" | "copied" | "opened" | "limited"
  result: DeskResult | null
  chain: string | null
  /** One of our own codes. Never anything read from the chain. */
  code: string | null
}

export const OPENED: DeskEvent = { kind: "opened", outcome: "opened", result: null, chain: null, code: null }
export const COPIED: DeskEvent = { kind: "reply_copied", outcome: "copied", result: null, chain: null, code: null }

export const LIMITED: DeskEvent = { kind: "limited", outcome: "limited", result: null, chain: null, code: null }

/** Each is one of the day's lookups. Opening a transaction from a wallet already looked up isn't. */
const LOOKUPS: DeskEvent["kind"][] = ["wallet", "transaction", "contract"]
/** Opening those has its own ceiling, or it would be a way round the limit. */
const DETAILS_PER_LOOKUP = 10

/**
 * How many lookups a page has left today, or null for no limit: our own visits,
 * and a count we couldn't read. A fault on our side never turns a team away.
 * A network that didn't answer isn't charged for.
 */
export async function leftToday(desk: Desk, operator: boolean, what: "lookups" | "details" = "lookups"): Promise<number | null> {
  if (operator || desk.id === "demo") return null
  const midnight = `${new Date().toISOString().slice(0, 10)}T00:00:00Z`
  try {
    const { count, error } = await deskDb().from("support_desk_events").select("id", { count: "exact", head: true })
      .eq("desk_id", desk.id).eq("by_operator", false).neq("outcome", "unanswered").gte("created_at", midnight)
      .in("kind", what === "lookups" ? LOOKUPS : ["detail"])
    if (error || typeof count !== "number") { log.error("desk.count_failed", undefined, { code: error?.code, reason: error?.message }); return null }
    return Math.max(0, desk.dailyLimit * (what === "lookups" ? 1 : DETAILS_PER_LOOKUP) - count)
  } catch (err) {
    log.error("desk.count_failed", err)
    return null
  }
}

/** Has this team had enough from its page to be shown what else it can have? Not being able to tell is a no. */
export async function plansDue(desk: Desk, operator: boolean): Promise<boolean> {
  if (operator || desk.id === "demo") return true
  try {
    const { count, error } = await deskDb().from("support_desk_events").select("id", { count: "exact", head: true })
      .eq("desk_id", desk.id).eq("by_operator", false).in("kind", LOOKUPS)
    return !error && typeof count === "number" && count >= PLANS_AFTER
  } catch {
    return false
  }
}

/** Count a use. Never fails the answer it accompanies. */
export async function recordDeskEvent(desk: Desk, operator: boolean, e: DeskEvent, tookMs?: number): Promise<void> {
  if (desk.id === "demo") return
  try {
    const events = deskDb().from("support_desk_events")
    const base = { desk_id: desk.id, by_operator: operator, kind: e.kind, outcome: e.outcome }
    let { error } = await events.insert({ ...base, result: e.result, chain: e.chain, code: e.code, took_ms: tookMs === undefined ? null : Math.round(tookMs) })
    // Published before the database was updated: count it the old way rather than not at all.
    if (error && ["PGRST204", "42703"].includes(error.code)) ({ error } = await deskDb().from("support_desk_events").insert(base))
    if (error) log.error("desk.record_failed", undefined, { code: error.code, reason: error.message })
  } catch (err) {
    log.error("desk.record_failed", err)
  }
}
