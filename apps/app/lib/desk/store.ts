import { auth } from "@clerk/nextjs/server"
import { createServiceClient } from "@/lib/supabase/server"
import { isCurrentUserAdmin } from "@/lib/admin-auth"
import { log } from "@/lib/logger"
import { DESK_MONTHLY } from "@/lib/limits"
import { DESK_CHAINS, isDeskChain } from "./chains"
import type { DeskResult } from "./outcome"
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
  monthly_limit?: number | null
}

export function toDesk(r: DeskRow): Desk {
  const contracts = (Array.isArray(r.contracts) ? r.contracts : []) as Partial<DeskContract>[]
  return {
    id: r.id, name: r.name, link: r.link, website: r.website, example: r.example, enabled: r.enabled,
    chains: (r.chains ?? []).filter(isDeskChain),
    contracts: contracts.filter((c): c is DeskContract => !!c.address && !!c.chain && !!c.name),
    logo: r.logo && LOGO.test(r.logo) ? r.logo : null,
    contractsSource: r.contracts_source ?? null, contractsCheckedOn: r.contracts_checked_on ?? null,
    monthlyLimit: r.monthly_limit ?? DESK_MONTHLY,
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
  logo: null, contractsSource: null, contractsCheckedOn: null, monthlyLimit: DESK_MONTHLY,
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

/** Each is one of the month's lookups. Opening a transaction from a wallet already looked up isn't. */
const LOOKUPS: DeskEvent["kind"][] = ["wallet", "transaction", "contract"]
/** Everything that asks a network something, charged for or not. */
const ASKS: DeskEvent["kind"][] = [...LOOKUPS, "detail", "example"]
/** Several of those go with one lookup, so a page may make this many for each one it has. */
const ASKS_PER_LOOKUP = 10

/** The 1st of this month, in UTC. */
const monthStart = () => `${new Date().toISOString().slice(0, 7)}-01T00:00:00Z`

/**
 * How many lookups a page has left this month, or null for no limit: our own visits,
 * and a count we couldn't read. A fault on our side never turns a team away.
 * A network that didn't answer isn't charged for.
 */
export async function leftThisMonth(desk: Desk, operator: boolean): Promise<number | null> {
  if (operator || desk.id === "demo") return null
  try {
    const { count, error } = await deskDb().from("support_desk_events").select("id", { count: "exact", head: true })
      .eq("desk_id", desk.id).eq("by_operator", false).neq("outcome", "unanswered").gte("created_at", monthStart()).in("kind", LOOKUPS)
    if (error || typeof count !== "number") { log.error("desk.count_failed", undefined, { code: error?.code, reason: error?.message }); return null }
    return Math.max(0, desk.monthlyLimit - count)
  } catch (err) {
    log.error("desk.count_failed", err)
    return null
  }
}

/** `left` is as for `leftThisMonth`. */
export interface Ask { id: number | null; over: boolean; left: number | null }

/**
 * Write down that a network is about to be asked, then see whether the page is
 * past the most it can ever ask for. In that order, so hundreds arriving at once
 * can't all be let in before any of them is counted. An incomplete answer is
 * never charged to the team, and without this it would have had no limit at all.
 */
export async function startAsk(desk: Desk, operator: boolean, kind: "transaction" | "detail" | "example"): Promise<Ask> {
  if (desk.id === "demo") return { id: null, over: false, left: null }
  try {
    const { data, error } = await deskDb().from("support_desk_events").insert({ desk_id: desk.id, by_operator: operator, kind, outcome: "unanswered" }).select("id").single()
    if (error) { log.error("desk.record_failed", undefined, { code: error.code, reason: error.message }); return { id: null, over: false, left: await leftThisMonth(desk, operator) } }
    const id = data.id as number
    if (operator) return { id, over: false, left: null }
    // The row just written is "unanswered", so it isn't counted as a lookup yet.
    const [left, { count }] = await Promise.all([leftThisMonth(desk, operator), deskDb().from("support_desk_events").select("id", { count: "exact", head: true })
      .eq("desk_id", desk.id).eq("by_operator", false).gte("created_at", monthStart()).in("kind", ASKS)])
    if (typeof count !== "number" || count <= desk.monthlyLimit * ASKS_PER_LOOKUP) return { id, over: false, left }
    log.warn("desk.ceiling_reached", { desk: desk.name })
    await finishAsk({ id }, desk, operator, LIMITED)
    return { id, over: true, left }
  } catch (err) {
    log.error("desk.record_failed", err)
    return { id: null, over: false, left: null }
  }
}

/** Say what came of it. Null for a mistyped paste, which asked nothing and is forgotten. */
export async function finishAsk(ask: Pick<Ask, "id">, desk: Desk, operator: boolean, e: DeskEvent | null, tookMs?: number): Promise<void> {
  if (ask.id === null) return e ? recordDeskEvent(desk, operator, e, tookMs) : undefined
  try {
    const events = deskDb().from("support_desk_events")
    const { error } = await (e ? events.update({ ...e, took_ms: tookMs === undefined ? null : Math.round(tookMs) }) : events.delete()).eq("id", ask.id)
    if (error) log.error("desk.record_failed", undefined, { code: error.code, reason: error.message })
  } catch (err) {
    log.error("desk.record_failed", err)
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
