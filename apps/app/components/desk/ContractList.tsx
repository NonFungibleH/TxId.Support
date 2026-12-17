"use client"

import { useState } from "react"
import { BadgeCheck, Check, Copy, ExternalLink } from "lucide-react"
import { MONO, RING } from "./words"

export interface ListedContract { name: string; address: string; network: string; url: string | null }

const FIRST = 5

/** On a site anyone can publish to, whose account it is matters more than the site. */
function shortSource(source: string): string {
  const { host, pathname } = new URL(source)
  return host === "github.com" ? `${host}/${pathname.split("/")[1]}` : host.replace(/^www\./, "")
}

/** Their contracts, in full. Never shortened: a lookalike address matches at both ends. */
export function ContractList({ name, contracts, source, checkedOn, many }: { name: string; contracts: ListedContract[]; source: string | null; checkedOn: string | null; many: boolean }) {
  const [all, setAll] = useState(false)
  const [copied, setCopied] = useState<string | null>(null)
  const shown = all ? contracts : contracts.slice(0, FIRST)

  async function copy(c: ListedContract) {
    const key = c.network + c.address
    try { await navigator.clipboard.writeText(c.address); setCopied(key); setTimeout(() => setCopied(k => (k === key ? null : k)), 2000) } catch { /* The address is on screen in full to select by hand. */ }
  }

  return (
    <section aria-labelledby="contracts" className="mt-14">
      <h2 id="contracts" className="desk-display text-xl font-semibold">{name} contracts</h2>
      <p className="mt-1 text-sm text-muted-foreground">Customer asking if an address is real? Paste it in the box above, or check it here.</p>
      <ul className="mt-4 divide-y divide-border rounded-2xl border border-border bg-card">
        {shown.map(c => (
          <li key={c.network + c.address} className="flex items-center gap-3 px-4 py-3 sm:px-5">
            <BadgeCheck aria-hidden className="size-4 shrink-0 text-[var(--desk-good)]" />
            <div className="min-w-0 flex-1 sm:flex sm:items-center sm:gap-4">
              <p className="shrink-0 text-sm font-medium sm:w-44">{c.name}{many && <span className="block text-xs font-normal text-muted-foreground">{c.network}</span>}</p>
              <p className={`min-w-0 break-all ${MONO} text-[0.8rem] text-muted-foreground`}>{c.address}</p>
            </div>
            <button type="button" onClick={() => void copy(c)} aria-label={`Copy the ${c.name} address`} className={`rounded-md p-1.5 text-muted-foreground hover:text-foreground ${RING}`}>
              {copied === c.network + c.address ? <Check aria-hidden className="size-4 text-[var(--desk-good)]" /> : <Copy aria-hidden className="size-4" />}
            </button>
            {c.url && <a href={c.url} target="_blank" rel="noreferrer noopener" aria-label={`See ${c.name} on the explorer`} className={`rounded-md p-1.5 text-muted-foreground hover:text-foreground ${RING}`}><ExternalLink aria-hidden className="size-4" /></a>}
          </li>
        ))}
      </ul>
      <div className="mt-3 flex flex-wrap items-baseline gap-x-4 gap-y-1 text-sm text-muted-foreground">
        {contracts.length > FIRST && <button type="button" onClick={() => setAll(!all)} className={`rounded font-medium text-[var(--desk-link)] underline-offset-4 hover:underline ${RING}`}>{all ? "Show fewer" : `Show all ${contracts.length}`}</button>}
        <span>
          {source && <>Taken from <a href={source} target="_blank" rel="noreferrer noopener" className="text-foreground underline underline-offset-4">{shortSource(source)}</a></>}
          {checkedOn && <>{source ? ", last checked" : "Last checked"} {new Date(checkedOn).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}</>}
          {(source || checkedOn) && ". "}It may not be every contract you have. Tell us if one&rsquo;s missing.
        </span>
      </div>
    </section>
  )
}
