"use client"

import { useState, useTransition } from "react"
import { toast } from "sonner"
import { Copy, ExternalLink, Plus } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Switch } from "@/components/ui/switch"
import { deleteDesk, replaceDeskLink, saveDesk, setDeskEnabled, setDeskStage, setNamingAgreed, type DeskStage, type DeskSummary } from "@/lib/actions/desks"
import type { DeskInput } from "@/lib/desk/setup"
import { DeskBrandFields } from "./DeskBrandFields"

type Chain = { id: string; name: string; wallets: boolean }

const STAGE: Record<DeskStage, string> = { ready: "Not contacted", contacted: "Contacted", using: "Agreed to use it", declined: "Not interested" }
const BLANK: DeskInput = { name: "", chains: [], website: "", example: "", contracts: "", contractsSource: "", logo: "", accent: "", background: "" }
const FIELD = "w-full rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none placeholder:text-muted-foreground focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/30"

const urlOf = (link: string) => `${window.location.origin}/desk/${link}`
// One fixed format: the server and the browser must print the same words, or
// React throws the page away and draws it again.
const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })

export function DesksManager({ desks, statsMissing, chains }: { desks: DeskSummary[]; statsMissing: boolean; chains: Chain[] }) {
  const [editing, setEditing] = useState<string | "new" | null>(null)
  const [filter, setFilter] = useState("")
  const [pending, start] = useTransition()
  const chainName = (id: string) => chains.find(c => c.id === id)?.name ?? id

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

  const q = filter.trim().toLowerCase()
  const shown = q ? desks.filter(d => d.name.toLowerCase().includes(q) || d.chains.some(c => chainName(c).toLowerCase().includes(q))) : desks
  const sum = (f: (d: DeskSummary) => number) => desks.reduce((s, d) => s + f(d), 0)
  const totals: [string, number][] = [
    ["Support pages", desks.length],
    ["Teams that used it this week", sum(d => (d.lookups7d > 0 ? 1 : 0))],
    ["Lookups in 30 days", sum(d => d.lookups30d)],
    ["Replies copied", sum(d => d.copiedAll)],
    ["Agreed to be named", sum(d => (d.namingAgreedAt ? 1 : 0))],
  ]

  return (
    <>
      {statsMissing ? (
        <p role="alert" className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm">The usage figures couldn&rsquo;t be loaded, so they&rsquo;re hidden. The pages themselves are fine.</p>
      ) : (
        <dl className="grid grid-cols-2 gap-3 md:grid-cols-5">
          {totals.map(([label, value]) => (
            <div key={label} className="rounded-xl border border-border bg-card p-4">
              <dt className="text-sm text-muted-foreground">{label}</dt>
              <dd className="mt-0.5 text-2xl font-bold tabular-nums">{value.toLocaleString()}</dd>
            </div>
          ))}
        </dl>
      )}

      <section>
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <input value={filter} onChange={e => setFilter(e.target.value)} placeholder="Find a protocol or network" aria-label="Find a protocol or network" className={`${FIELD} max-w-xs`} />
          <Button size="lg" className="ml-auto" onClick={() => setEditing(editing === "new" ? null : "new")}><Plus /> Add a protocol</Button>
        </div>
        {editing === "new" && <DeskForm chains={chains} initial={BLANK} id={null} onDone={() => setEditing(null)} />}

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
                  </div>
                  {!statsMissing && (
                    <p className="min-w-[12rem] text-sm text-muted-foreground">
                      {d.lookupsAll === 0 ? "Not used yet" : (
                        <><span className="font-medium tabular-nums text-foreground">{d.lookups7d}</span> lookups this week, <span className="tabular-nums">{d.lookupsAll}</span> in total<br />
                          Active in {d.weeksActive} week{d.weeksActive === 1 ? "" : "s"}{d.lastUsedAt && <>, last used {day(d.lastUsedAt)}</>}</>
                      )}
                    </p>
                  )}
                  <select aria-label={`Status for ${d.name}`} value={d.stage} disabled={pending} onChange={e => { const s = e.target.value as DeskStage; act(() => setDeskStage(d.id, s)) }} className="rounded-lg border border-input bg-background px-2.5 py-1.5 text-sm">
                    {(Object.keys(STAGE) as DeskStage[]).map(s => <option key={s} value={s}>{STAGE[s]}</option>)}
                  </select>
                  <label className="flex items-center gap-2 text-sm"><Switch checked={d.enabled} disabled={pending} onCheckedChange={(v: boolean) => act(() => setDeskEnabled(d.id, v), v ? `${d.name}'s page is on` : `${d.name}'s page is off`)} /> {d.enabled ? "On" : "Off"}</label>
                  <div className="flex gap-1.5">
                    <Button variant="outline" size="sm" onClick={() => void copy(d.link)}><Copy /> Copy link</Button>
                    <a href={`/desk/${d.link}`} target="_blank" rel="noreferrer" className="inline-flex h-7 items-center gap-1 rounded-lg border border-border px-2.5 text-[0.8rem] font-medium hover:bg-muted"><ExternalLink className="size-3.5" aria-hidden /> Open</a>
                    <Button variant="ghost" size="sm" aria-expanded={editing === d.id} onClick={() => setEditing(editing === d.id ? null : d.id)}>Edit</Button>
                  </div>
                </div>

                {editing === d.id && (
                  <div className="mt-4 space-y-4">
                    <DeskForm
                      chains={chains} id={d.id} onDone={() => setEditing(null)}
                      initial={{ name: d.name, chains: d.chains, website: d.website ?? "", example: d.example ?? "", contracts: d.contracts.map(c => `${chainName(c.chain)}, ${c.address}, ${c.name}`).join("\n"), contractsSource: d.contractsSource ?? "", logo: d.logo ?? "", accent: d.accent ?? "", background: d.background ?? "" }}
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

function DeskForm({ chains, initial, id, onDone }: { chains: Chain[]; initial: DeskInput; id: string | null; onDone: () => void }) {
  const [v, setV] = useState(initial)
  const [error, setError] = useState<string | null>(null)
  const [saving, start] = useTransition()
  const set = (patch: Partial<DeskInput>) => { setV(o => ({ ...o, ...patch })); setError(null) }

  return (
    <form
      className="mb-4 space-y-4 rounded-xl border border-border bg-background p-4"
      onSubmit={e => {
        e.preventDefault()
        start(async () => {
          const r = await saveDesk(id, v).catch(() => ({ ok: false as const, error: "That didn't save. Please try again." }))
          if (!r.ok) { setError(r.error); return }
          toast.success(id ? "Saved" : `${v.name.trim()}'s page is ready`)
          onDone()
        })
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="space-y-1.5 text-sm font-medium">Protocol name<input value={v.name} onChange={e => set({ name: e.target.value })} maxLength={60} className={FIELD} /></label>
        <label className="space-y-1.5 text-sm font-medium">Website (optional)<input value={v.website} onChange={e => set({ website: e.target.value })} className={FIELD} /></label>
      </div>
      <fieldset>
        <legend className="text-sm font-medium">Networks</legend>
        <div className="mt-2 flex flex-wrap gap-x-5 gap-y-2">
          {chains.map(c => (
            <label key={c.id} className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={v.chains.includes(c.id)} onChange={e => set({ chains: e.target.checked ? [...v.chains, c.id] : v.chains.filter(x => x !== c.id) })} className="size-4 accent-indigo-600" />
              {c.name}{!c.wallets && <span className="text-muted-foreground">(transactions only)</span>}
            </label>
          ))}
        </div>
      </fieldset>
      <label className="block space-y-1.5 text-sm font-medium">Example transaction (optional)
        <input value={v.example} onChange={e => set({ example: e.target.value })} placeholder="A failed one on their app works best" className={FIELD} />
      </label>
      <label className="block space-y-1.5 text-sm font-medium">Their contracts (optional)
        <textarea value={v.contracts} onChange={e => set({ contracts: e.target.value })} rows={3} placeholder="Avalanche, 0x…, Main router" className={`${FIELD} font-mono`} />
        <span className="block font-normal text-muted-foreground">One per line: network, address, name. The page tells support &ldquo;yes, this is theirs&rdquo; for anything here, so only add addresses from the protocol&rsquo;s own docs.</span>
      </label>
      <label className="block space-y-1.5 text-sm font-medium">Where the contracts came from (optional)
        <input value={v.contractsSource} onChange={e => set({ contractsSource: e.target.value })} placeholder="docs.example.com/contracts" className={FIELD} />
      </label>
      <DeskBrandFields name={v.name} value={v} field={FIELD} onChange={set} />
      {error && <p role="alert" className="text-sm text-red-500 dark:text-red-400">{error}</p>}
      <div className="flex gap-2">
        <Button type="submit" size="lg" disabled={saving}>{saving ? "Saving" : id ? "Save changes" : "Create page"}</Button>
        <Button type="button" variant="ghost" size="lg" onClick={onDone}>Cancel</Button>
      </div>
    </form>
  )
}
