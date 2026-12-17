"use client"

import { useState, useTransition } from "react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { saveDesk } from "@/lib/actions/desks"
import type { DeskInput } from "@/lib/desk/setup"
import { DeskLogoField } from "./DeskLogoField"

export const FIELD = "w-full rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none placeholder:text-muted-foreground focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/30"

/** Add a protocol, or change one. */
export function DeskForm({ chains, initial, id, onDone }: { chains: { id: string; name: string }[]; initial: DeskInput; id: string | null; onDone: () => void }) {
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
              {c.name}
            </label>
          ))}
        </div>
      </fieldset>
      <label className="block space-y-1.5 text-sm font-medium">Example transaction (optional)
        <input value={v.example} onChange={e => set({ example: e.target.value })} placeholder="A failed one on their app works best" className={FIELD} />
      </label>
      <label className="block space-y-1.5 text-sm font-medium">Their contracts (optional)
        <textarea value={v.contracts} onChange={e => set({ contracts: e.target.value })} rows={6} placeholder="Avalanche, 0x…, Main router" className={`${FIELD} font-mono`} />
        <span className="block font-normal text-muted-foreground">One per line: network, address, name. The page tells support &ldquo;yes, this is theirs&rdquo; for anything here, so only add addresses from the protocol&rsquo;s own docs.</span>
      </label>
      <label className="block space-y-1.5 text-sm font-medium">Where the contracts came from (optional)
        <input value={v.contractsSource} onChange={e => set({ contractsSource: e.target.value })} placeholder="docs.example.com/contracts" className={FIELD} />
      </label>
      <label className="block space-y-1.5 text-sm font-medium">Lookups a month
        <input type="number" min={1} max={100000} value={v.monthlyLimit} onChange={e => set({ monthlyLimit: e.target.value })} className={`${FIELD} block max-w-[8rem]`} />
      </label>
      <DeskLogoField logo={v.logo} onChange={logo => set({ logo })} />
      {error && <p role="alert" className="text-sm text-red-500 dark:text-red-400">{error}</p>}
      <div className="flex gap-2">
        <Button type="submit" size="lg" disabled={saving}>{saving ? "Saving" : id ? "Save changes" : "Create page"}</Button>
        <Button type="button" variant="ghost" size="lg" onClick={onDone}>Cancel</Button>
      </div>
    </form>
  )
}
