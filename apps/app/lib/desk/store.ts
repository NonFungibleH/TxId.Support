import { auth } from "@clerk/nextjs/server"
import { createServiceClient } from "@/lib/supabase/server"
import { isCurrentUserAdmin } from "@/lib/admin-auth"
import { log } from "@/lib/logger"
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
}

export function toDesk(r: DeskRow): Desk {
  const contracts = (Array.isArray(r.contracts) ? r.contracts : []) as Partial<DeskContract>[]
  return {
    id: r.id, name: r.name, link: r.link, website: r.website, example: r.example, enabled: r.enabled,
    chains: (r.chains ?? []).filter(isDeskChain),
    contracts: contracts.filter((c): c is DeskContract => !!c.address && !!c.chain && !!c.name),
    logo: r.logo && LOGO.test(r.logo) ? r.logo : null,
    contractsSource: r.contracts_source ?? null, contractsCheckedOn: r.contracts_checked_on ?? null,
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
  logo: null, contractsSource: null, contractsCheckedOn: null,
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
  kind: "opened" | "wallet" | "transaction" | "contract" | "detail" | "reply_copied"
  outcome: "explained" | "nothing_found" | "unanswered" | "copied" | "opened"
  result: DeskResult | null
  chain: string | null
  /** One of our own codes. Never anything read from the chain. */
  code: string | null
}

export const OPENED: DeskEvent = { kind: "opened", outcome: "opened", result: null, chain: null, code: null }
export const COPIED: DeskEvent = { kind: "reply_copied", outcome: "copied", result: null, chain: null, code: null }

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
