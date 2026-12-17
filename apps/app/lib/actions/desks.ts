"use server"

import { revalidatePath } from "next/cache"
import { assertAdmin } from "@/lib/admin-auth"
import { log } from "@/lib/logger"
import { deskDb, toDesk, type DeskRow } from "@/lib/desk/store"
import { makeLink, readDeskInput, type DeskInput } from "@/lib/desk/setup"
import type { DeskContract } from "@/lib/desk/types"
import type { UsageRow } from "@/lib/desk/usage"

// Managing support desks from /admin/desks. Every action checks the operator
// allowlist itself: a server action is a public endpoint, and the page that
// renders the button guards nothing.

export type DeskStage = "ready" | "contacted" | "using" | "declined"
const STAGES: readonly DeskStage[] = ["ready", "contacted", "using", "declined"]

export interface DeskSummary {
  id: string
  name: string
  link: string
  chains: string[]
  contracts: DeskContract[]
  website: string | null
  example: string | null
  logo: string | null
  monthlyLimit: number
  contractsSource: string | null
  enabled: boolean
  stage: DeskStage
  namingAgreedAt: string | null
  lookups7d: number
  lookups30d: number
  lookupsAll: number
  explainedAll: number
  copiedAll: number
  weeksActive: number
  daysActive: number
  openedAll: number
  /** Times somebody wanted another lookup after the day's were used up. */
  limitedAll: number
  lastUsedAt: string | null
  createdAt: string
}

type Result = { ok: true } | { ok: false; error: string }

interface DbError { code?: string; message?: string }
const note = (event: string, e: DbError) => log.error(event, undefined, { code: e.code, reason: e.message })

function failed(event: string, error: DbError): Result {
  note(event, error)
  if (["PGRST204", "42703"].includes(error.code ?? "")) {
    return { ok: false, error: "The database needs an update first: run the newest support_desk files in supabase/migrations." }
  }
  return { ok: false, error: "That didn't save. Please try again." }
}

async function update(id: string, patch: Record<string, unknown>): Promise<Result> {
  const { error } = await deskDb().from("support_desks").update(patch).eq("id", id)
  if (error) return failed("desk.update_failed", error)
  revalidatePath("/admin/desks")
  return { ok: true }
}

/** The longest period the admin page can show. */
const USAGE_DAYS = 90

/**
 * `statsMissing` keeps "nobody has used it" apart from "we could not count", and
 * a null `usage` keeps "nothing happened" apart from "we could not read it".
 */
export async function listDesks(): Promise<{ ok: true; desks: DeskSummary[]; statsMissing: boolean; usage: UsageRow[] | null; needsUpdate: boolean; today: string } | { ok: false; needsMigration: boolean }> {
  await assertAdmin()
  const db = deskDb()
  const [rows, stats, usage] = await Promise.all([
    db.from("support_desks").select("*").order("name", { ascending: true }),
    db.rpc("support_desk_stats"),
    db.rpc("support_desk_usage", { days: USAGE_DAYS }),
  ])
  if (rows.error) {
    note("desk.list_failed", rows.error)
    return { ok: false, needsMigration: ["42P01", "PGRST205"].includes(rows.error.code) }
  }
  if (stats.error) note("desk.stats_failed", stats.error)
  if (usage.error) note("desk.usage_failed", usage.error)
  const by = new Map(((stats.data ?? []) as Record<string, string | number | null>[]).map(s => [s.desk_id, s]))
  return {
    ok: true,
    statsMissing: !!stats.error,
    usage: !usage.error && Array.isArray(usage.data) ? (usage.data as UsageRow[]) : null,
    needsUpdate: ["42883", "PGRST202"].includes(usage.error?.code ?? ""),
    today: new Date().toISOString().slice(0, 10),
    desks: ((rows.data ?? []) as DeskRow[]).map(r => {
      const s = by.get(r.id)
      const n = (k: string) => Number(s?.[k] ?? 0)
      const d = toDesk(r)
      return {
        ...d, stage: r.stage as DeskStage, namingAgreedAt: r.naming_agreed_at,
        lookups7d: n("lookups_7d"), lookups30d: n("lookups_30d"), lookupsAll: n("lookups_all"),
        explainedAll: n("explained_all"), copiedAll: n("copied_all"), weeksActive: n("weeks_active"),
        daysActive: n("days_active"), openedAll: n("opened_all"), limitedAll: n("limited_all"), createdAt: r.created_at,
        lastUsedAt: (s?.last_used_at as string | null) ?? null,
      }
    }),
  }
}

export async function saveDesk(id: string | null, input: DeskInput): Promise<Result> {
  await assertAdmin()
  const read = readDeskInput(input)
  if (!read.ok) return read
  const { fields } = read
  // The date on the page says when the list was last checked, so it moves only
  // when the list or its source does.
  const list = (contracts: unknown, source: unknown) => JSON.stringify([contracts ?? [], source ?? null])
  const today = new Date().toISOString().slice(0, 10)
  const checked = (was: string | null) => (fields.contracts.length === 0 ? { contracts_checked_on: null } : was === list(fields.contracts, fields.contracts_source) ? {} : { contracts_checked_on: today })
  if (id) {
    const old = await deskDb().from("support_desks").select("*").eq("id", id).maybeSingle()
    if (old.error || !old.data) return failed("desk.update_failed", old.error ?? { message: "not found" })
    const before = toDesk(old.data as DeskRow)
    return update(id, { ...fields, ...checked(list(before.contracts, before.contractsSource)) })
  }
  const { error } = await deskDb().from("support_desks").insert({ ...fields, ...checked(null), link: makeLink(fields.name), enabled: true })
  if (error) return failed("desk.create_failed", error)
  revalidatePath("/admin/desks")
  return { ok: true }
}

export async function setDeskEnabled(id: string, enabled: boolean): Promise<Result> {
  await assertAdmin()
  return update(id, { enabled })
}

export async function setDeskStage(id: string, stage: DeskStage): Promise<Result> {
  await assertAdmin()
  if (!STAGES.includes(stage)) return { ok: false, error: "That isn't a status." }
  return update(id, { stage })
}

/** When they agreed in writing to be named, or null when they have not. */
export async function setNamingAgreed(id: string, agreed: boolean): Promise<Result> {
  await assertAdmin()
  return update(id, { naming_agreed_at: agreed ? new Date().toISOString() : null })
}

/** A new link. The old one stops working at once. */
export async function replaceDeskLink(id: string, name: string): Promise<Result> {
  await assertAdmin()
  return update(id, { link: makeLink(name) })
}

/** Deletes the desk and its usage history. There is no way back. */
export async function deleteDesk(id: string): Promise<Result> {
  await assertAdmin()
  const { error } = await deskDb().from("support_desks").delete().eq("id", id)
  if (error) return failed("desk.delete_failed", error)
  revalidatePath("/admin/desks")
  return { ok: true }
}
