"use client"

import { useState, useTransition } from "react"
import { toast } from "sonner"
import { Copy, ExternalLink, Plus } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Switch } from "@/components/ui/switch"
import { deleteDesk, replaceDeskLink, setDeskEnabled, setDeskStage, setNamingAgreed, type DeskStage, type DeskSummary } from "@/lib/actions/desks"
import type { DeskInput } from "@/lib/desk/setup"
import { DESK_MONTHLY } from "@/lib/limits"
import { NOT_READY, onNetwork, pick, statusOf, summarise, wasOpened, type Filters, type Names, type Sort, type UsageRow, type UsedFilter } from "@/lib/desk/usage"
import { DeskForm, FIELD } from "./DeskForm"
import { DeskUsage } from "./DeskUsage"

type Chain = { id: string; name: string }

const STAGE: Record<DeskStage, string> = { ready: "Not contacted", contacted: "Contacted", using: "Agreed to use it", declined: "Not interested" }
const HOLD = "Can\u2019t contact yet"
const BLANK: DeskInput = { name: "", chains: [], website: "", example: "", contracts: "", contractsSource: "", logo: "", monthlyLimit: String(DESK_MONTHLY) }
const USED: Record<UsedFilter, string> = { all: "Used or not", used: "Have used it", week: "Used in the last 7 days", limited: "Wanted more than their limit", opened: "Opened, not used", unopened: "Not opened yet" }
const SORT: Record<Sort, string> = { name: "A to Z", used: "Most used", recent: "Used most recently", newest: "Newest" }
const PERIODS = [7, 30, 90] as const
const START: Filters = { text: "", chain: null, used: "all", stage: null, sort: "name" }
const SELECT = "rounded-lg border border-input bg-background px-2.5 py-2 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/30"

const urlOf = (link: string) => `${window.location.origin}/desk/${link}`
// One fixed format: the server and the browser must print the same words, or
// React throws the page away and draws it again.
const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })

interface Props {
  desks: DeskSummary[]
  statsMissing: boolean
  /** Null when it couldn't be read. That is not the same as nobody using it. */
  usage: UsageRow[] | null
  needsUpdate: boolean
  today: string
  chains: Chain[]
  names: Names
}

export function DesksManager({ desks, statsMissing, usage, needsUpdate, today, chains, names }: Props) {
  const [open, setOpen] = useState<{ id: string; what: "edit" | "usage" } | null>(null)
  const [filters, setFilters] = useState<Filters>(START)
  const [period, setPeriod] = useState<number>(30)
  const [pending, start] = useTransition()
  const chainName = (id: string) => names.chains[id] ?? id
  const set = (patch: Partial<Filters>) => setFilters(f => ({ ...f, ...patch }))
  const toggle = (id: string, what: "edit" | "usage") => setOpen(o => (o?.id === id && o.what === what ? null : { id, what }))

  function act(fn: () => Promise<{ ok: true } | { ok: false; error: string }>, done?: string) {
    start(async () => {
      const r = await fn().catch(() => ({ ok: false as const, error: "That didn't save. Please try again." }))
      if (!r.ok) toast.error(r.error)
      else if (done) toast.success(done)
    })
  }

  async function copy(link: string) {
    try {
      await navigator.clipboard.writeText(urlOf(link))
      toast.success("Link copied")
    } catch {
      toast.error("Your browser blocked copying. Open the page and copy its address.")
    }
  }

  const shown = pick(desks, filters, chainName)
  const filtered = filters.text.trim() !== "" || filters.chain !== null || filters.used !== "all" || filters.stage !== null
  const ids = new Set(shown.map(d => d.id))
  const chainsOf = new Map(desks.map(d => [d.id, d.chains]))
  const rows = onNetwork((usage ?? []).filter(r => ids.has(r.desk)), filters.chain, id => chainsOf.get(id) ?? [])
  const count = (f: (d: DeskSummary) => boolean) => shown.filter(f).length
  const onChain = chains.map(c => ({ ...c, n: desks.filter(d => d.chains.includes(c.id)).length })).filter(c => c.n > 0).sort((a, b) => a.name.localeCompare(b.name))
  const held = count(d => statusOf(d) === NOT_READY)
  // How far each protocol has got, in order.
  const steps: [string, number, string][] = [
    ["Pages", shown.length, held ? `${held} can\u2019t be contacted yet` : "Ready to send"],
    ["Contacted", count(d => d.stage !== "ready"), "Marked by you"],
    ["Opened", count(wasOpened), "By the team, not you"],
    ["Used", count(d => d.lookupsAll > 0), "Looked something up"],
    ["Came back", count(d => d.daysActive > 1), "Used on two days or more"],
    ["Can be named", count(d => !!d.namingAgreedAt), "Agreed in writing"],
  ]

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <input value={filters.text} onChange={e => set({ text: e.target.value })} placeholder="Find a protocol" aria-label="Find a protocol" className={`${FIELD} max-w-[14rem]`} />
        <select aria-label="Use" value={filters.used} onChange={e => set({ used: e.target.value as UsedFilter })} className={SELECT}>
          {(Object.keys(USED) as UsedFilter[]).filter(u => !needsUpdate || !["opened", "unopened", "limited"].includes(u)).map(u => <option key={u} value={u}>{USED[u]}</option>)}
        </select>
        <select aria-label="Network" value={filters.chain ?? ""} onChange={e => set({ chain: e.target.value || null })} className={SELECT}>
          <option value="">Every network</option>
          {onChain.map(c => <option key={c.id} value={c.id}>{c.name} ({c.n})</option>)}
        </select>
        <select aria-label="Status" value={filters.stage ?? ""} onChange={e => set({ stage: e.target.value || null })} className={SELECT}>
          <option value="">Any status</option>
          <option value={NOT_READY}>{HOLD} ({desks.filter(d => statusOf(d) === NOT_READY).length})</option>
          {(Object.keys(STAGE) as DeskStage[]).map(x => <option key={x} value={x}>{STAGE[x]}</option>)}
        </select>
        {filtered && <Button variant="ghost" size="sm" onClick={() => setFilters(f => ({ ...START, sort: f.sort }))}>Clear</Button>}
        <div role="group" aria-label="Period" className="ml-auto flex rounded-lg border border-border p-0.5 text-sm">
          {PERIODS.map(p => <button key={p} type="button" aria-pressed={period === p} onClick={() => setPeriod(p)} className={`rounded-md px-3 py-1.5 font-medium ${period === p ? "bg-muted" : "text-muted-foreground hover:text-foreground"}`}>{p} days</button>)}
        </div>
      </div>

      {statsMissing || needsUpdate || !usage ? (
        <p role="alert" className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm">
          {needsUpdate ? "The new usage figures need a database update: run supabase/migrations/20261218000001_support_desk_usage.sql in the Supabase SQL editor, then reload. The pages themselves are fine." : "The usage figures couldn\u2019t be loaded, so they\u2019re hidden. The pages themselves are fine."}
        </p>
      ) : (
        <>
          <ol className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
            {steps.map(([label, n, hint]) => (
              <li key={label} className="rounded-xl border border-border bg-card p-4">
                <p className="text-sm text-muted-foreground">{label}</p>
                <p className="mt-0.5 text-2xl font-bold tabular-nums">{n}</p>
                <p className="text-xs text-muted-foreground">{hint}</p>
              </li>
            ))}
          </ol>
          <section className="rounded-xl border border-border bg-card p-5">
            <h2 className="mb-4 text-lg font-semibold">How {filtered ? (shown.length === 1 ? `${shown[0]!.name} uses it` : `these ${shown.length} use it`) : "they use it"}{filters.chain ? ` on ${chainName(filters.chain)}` : ""}</h2>
            <DeskUsage usage={summarise(rows, period, today, names)} period={period} />
          </section>
        </>
      )}

      <section>
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <h2 className="text-lg font-semibold">{filtered ? `${shown.length} of ${desks.length} pages` : `${desks.length} pages`}</h2>
          <select aria-label="Order" value={filters.sort} onChange={e => set({ sort: e.target.value as Sort })} className={SELECT}>
            {(Object.keys(SORT) as Sort[]).map(x => <option key={x} value={x}>{SORT[x]}</option>)}
          </select>
          <Button size="lg" className="ml-auto" onClick={() => toggle("new", "edit")}><Plus /> Add a protocol</Button>
        </div>
        {open?.id === "new" && <DeskForm chains={chains} initial={BLANK} id={null} onDone={() => setOpen(null)} />}

        {shown.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border px-4 py-10 text-center text-sm text-muted-foreground">
            {desks.length === 0 ? "No support pages yet. Add a protocol to make the first one." : "Nothing matches that."}
          </p>
        ) : (
          <ul className="divide-y divide-border rounded-xl border border-border bg-card">
            {shown.map(d => (
              <li key={d.id} className="p-4">
                <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {d.logo && <img src={d.logo} alt="" className="-mr-1 size-8 rounded-md object-contain" />}
                  <div className="min-w-[11rem] flex-1">
                    <p className="font-semibold">{d.name}</p>
                    <p className="text-sm text-muted-foreground">{d.chains.length > 3 ? `${d.chains.slice(0, 2).map(chainName).join(", ")} and ${d.chains.length - 2} more` : d.chains.map(chainName).join(", ")}</p>
                    {d.contracts.length === 0 && <p className="mt-0.5 text-sm font-medium text-amber-700 dark:text-amber-400">No contract list yet</p>}
                  </div>
                  {!statsMissing && (
                    <p className="min-w-[12rem] text-sm text-muted-foreground">
                      {d.lookupsAll > 0 ? (
                        <><span className="font-medium tabular-nums text-foreground">{d.lookups7d}</span> lookups this week, <span className="tabular-nums">{d.lookupsAll}</span> in total<br />
                          {d.daysActive > 0 && <>Used on {d.daysActive} day{d.daysActive === 1 ? "" : "s"}, </>}last on {day(d.lastUsedAt!)}
                          {d.limitedAll > 0 && <><br /><span className="font-medium text-foreground">Wanted more than {d.monthlyLimit} a month</span></>}</>
                      ) : needsUpdate ? "Not used yet" : d.openedAll > 0 ? `Opened ${d.openedAll} time${d.openedAll === 1 ? "" : "s"}, not used yet` : "Not opened yet"}
                    </p>
                  )}
                  <select aria-label={`Status for ${d.name}`} value={d.stage} disabled={pending} onChange={e => { const s = e.target.value as DeskStage; act(() => setDeskStage(d.id, s)) }} className={`rounded-lg border px-2.5 py-1.5 text-sm ${statusOf(d) === NOT_READY ? "border-amber-500/50 bg-amber-500/10 font-medium" : "border-input bg-background"}`}>
                    {(Object.keys(STAGE) as DeskStage[]).map(s => <option key={s} value={s}>{s === "ready" && statusOf(d) === NOT_READY ? HOLD : STAGE[s]}</option>)}
                  </select>
                  <label className="flex items-center gap-2 text-sm"><Switch checked={d.enabled} disabled={pending} onCheckedChange={(v: boolean) => act(() => setDeskEnabled(d.id, v), v ? `${d.name}'s page is on` : `${d.name}'s page is off`)} /> {d.enabled ? "On" : "Off"}</label>
                  <div className="flex gap-1.5">
                    <Button variant="outline" size="sm" onClick={() => void copy(d.link)}><Copy /> Copy link</Button>
                    <a href={`/desk/${d.link}`} target="_blank" rel="noreferrer" className="inline-flex h-7 items-center gap-1 rounded-lg border border-border px-2.5 text-[0.8rem] font-medium hover:bg-muted"><ExternalLink className="size-3.5" aria-hidden /> Open</a>
                    {usage && <Button variant="ghost" size="sm" disabled={!wasOpened(d)} aria-expanded={open?.id === d.id && open.what === "usage"} onClick={() => toggle(d.id, "usage")}>Usage</Button>}
                    <Button variant="ghost" size="sm" aria-expanded={open?.id === d.id && open.what === "edit"} onClick={() => toggle(d.id, "edit")}>Edit</Button>
                  </div>
                </div>

                {open?.id === d.id && open.what === "usage" && usage && (
                  <div className="mt-4 rounded-lg border border-border bg-background p-4"><DeskUsage usage={summarise(usage.filter(r => r.desk === d.id), period, today, names)} period={period} /></div>
                )}
                {open?.id === d.id && open.what === "edit" && (
                  <div className="mt-4 space-y-4">
                    <DeskForm
                      chains={chains} id={d.id} onDone={() => setOpen(null)}
                      initial={{ name: d.name, chains: d.chains, website: d.website ?? "", example: d.example ?? "", contracts: d.contracts.map(c => `${chainName(c.chain)}, ${c.address}, ${c.name}`).join("\n"), contractsSource: d.contractsSource ?? "", logo: d.logo ?? "", monthlyLimit: String(d.monthlyLimit) }}
                    />
                    <div className="flex flex-wrap items-center gap-x-5 gap-y-3 border-t border-border pt-4 text-sm">
                      <label className="flex items-center gap-2">
                        <input type="checkbox" checked={!!d.namingAgreedAt} disabled={pending} onChange={e => { const v = e.target.checked; act(() => setNamingAgreed(d.id, v)) }} className="size-4 accent-indigo-600" />
                        They agreed in writing to be named{d.namingAgreedAt && <span className="text-muted-foreground">({day(d.namingAgreedAt)})</span>}
                      </label>
                      <div className="ml-auto flex gap-2">
                        <Button variant="outline" size="sm" disabled={pending} onClick={() => { if (confirm(`Make a new link for ${d.name}? The old one stops working straight away, so you'll need to send them the new one.`)) act(() => replaceDeskLink(d.id, d.name), "New link ready") }}>New link</Button>
                        <Button variant="destructive" size="sm" disabled={pending} onClick={() => { if (confirm(`Delete ${d.name}'s page and its ${d.lookupsAll} recorded lookups? This can't be undone. To pause it instead, switch it off.`)) act(() => deleteDesk(d.id), "Deleted") }}>Delete</Button>
                      </div>
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  )
}
