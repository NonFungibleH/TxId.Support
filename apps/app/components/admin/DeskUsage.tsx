"use client"

import { useState } from "react"
import type { Ranked, Usage } from "@/lib/desk/usage"

// One measure, one colour: the brand's indigo on every bar. 4.5:1 on a light
// card and on a dark one.
const BAR = "bg-[#6366f1]"
const short = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })
const times = (n: number, word: string) => `${n.toLocaleString("en-GB")} ${word}${n === 1 ? "" : "s"}`

/** The next round number up, so the axis says 5, 10 or 20 and never 7. */
function ceiling(n: number): number {
  const step = 10 ** Math.floor(Math.log10(Math.max(n, 1)))
  return [1, 2, 5, 10].map(m => m * step).find(c => c >= n && c >= 5) ?? Math.max(5, 10 * step)
}

/** Lookups per day. Hover or tap a day for its number; the table has every one. */
export function DaysChart({ days }: { days: Usage["days"] }) {
  const [at, setAt] = useState<number | null>(null)
  const top = ceiling(Math.max(...days.map(d => d.n)))
  const total = days.reduce((s, d) => s + d.n, 0)
  const marks = [0, Math.floor((days.length - 1) / 2), days.length - 1]
  const on = at === null ? null : days[at]
  return (
    <figure className="min-w-0">
      <figcaption className="text-sm font-medium">Lookups per day</figcaption>
      <div className="mt-3 flex gap-2">
        <div aria-hidden className="flex h-36 w-6 shrink-0 flex-col justify-between text-right text-xs leading-none text-muted-foreground"><span className="-translate-y-1">{top}</span><span className="translate-y-1">0</span></div>
        <div className="min-w-0 flex-1">
          <div
            role="img" aria-label={`${times(total, "lookup")} in ${days.length} days. The busiest day had ${Math.max(...days.map(d => d.n))}.`}
            className="relative flex h-36 items-end border-b border-border" onMouseLeave={() => setAt(null)}
          >
            <span aria-hidden className="absolute inset-x-0 top-0 border-t border-border" />
            {days.map((d, i) => (
              <div key={d.day} onMouseEnter={() => setAt(i)} onClick={() => setAt(i)} className={`flex h-full flex-1 items-end justify-center px-px ${at === i ? "bg-muted" : ""}`}>
                {d.n > 0 && <span className={`w-full max-w-6 rounded-t ${BAR}`} style={{ height: `${Math.max(2, (d.n / top) * 100)}%` }} />}
              </div>
            ))}
            {on && (
              <p className="pointer-events-none absolute -top-2 z-10 -translate-y-full whitespace-nowrap rounded-lg border border-border bg-card px-2.5 py-1.5 text-sm shadow-md" style={{ left: `${((at! + 0.5) / days.length) * 100}%`, transform: `translate(${at! < days.length / 4 ? "0" : at! > (days.length * 3) / 4 ? "-100%" : "-50%"}, -100%)` }}>
                <span className="font-semibold tabular-nums">{times(on.n, "lookup")}</span> <span className="text-muted-foreground">{short(on.day)}</span>
              </p>
            )}
          </div>
          <div aria-hidden className="mt-1.5 flex justify-between text-xs text-muted-foreground">{marks.map(i => <span key={i}>{i === days.length - 1 ? "Today" : short(days[i]!.day)}</span>)}</div>
        </div>
      </div>
      {total > 0 && (
        <details className="mt-2 text-sm text-muted-foreground">
          <summary className="w-fit cursor-pointer hover:text-foreground">Show as a table</summary>
          <table className="mt-2 tabular-nums">
            <thead className="sr-only"><tr><th>Day</th><th>Lookups</th></tr></thead>
            <tbody>{days.filter(d => d.n > 0).reverse().map(d => <tr key={d.day}><td className="pr-6">{short(d.day)}</td><td className="text-right text-foreground">{d.n}</td></tr>)}</tbody>
          </table>
        </details>
      )}
    </figure>
  )
}

function Bars({ title, rows, none }: { title: string; rows: Ranked[]; none: string }) {
  const top = rows[0]?.n ?? 0, shown = rows.slice(0, 6)
  return (
    <section className="min-w-0">
      <h3 className="text-sm font-medium">{title}</h3>
      {shown.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">{none}</p> : (
        <ol className="mt-2.5 space-y-2.5">
          {shown.map(r => (
            <li key={r.key} title={r.label === r.key ? undefined : r.key.startsWith("TXID") ? r.key : undefined}>
              <p className="flex items-baseline justify-between gap-3 text-sm"><span className="min-w-0 truncate">{r.label}</span><span className="tabular-nums text-muted-foreground">{r.n.toLocaleString("en-GB")}</span></p>
              <span aria-hidden className={`mt-1 block h-1.5 rounded-r ${BAR}`} style={{ width: `${Math.max(1, (r.n / top) * 100)}%` }} />
            </li>
          ))}
        </ol>
      )}
      {rows.length > shown.length && <p className="mt-2 text-sm text-muted-foreground">And {rows.length - shown.length} more</p>}
    </section>
  )
}

/** The same breakdown for every page together, or for one. */
export function DeskUsage({ usage, period }: { usage: Usage; period: number }) {
  const u = usage
  if (u.lookups === 0) {
    return <p className="text-sm text-muted-foreground">No lookups in the last {period} days{u.opened > 0 ? `, but the page was opened ${times(u.opened, "time")}${u.examples > 0 ? ` and the example tried ${times(u.examples, "time")}` : ""}` : ""}.</p>
  }
  const figures: [string, string, string?][] = [
    ["Lookups", u.lookups.toLocaleString("en-GB")],
    ["Answered", `${u.answered} of ${u.lookups}`, "The rest were a network that didn't reply"],
    ["Replies copied", u.copied.toLocaleString("en-GB"), "To send to a customer"],
    ...(u.limited > 0 ? [["Over the monthly limit", u.limited.toLocaleString("en-GB"), "Lookups they wanted and didn't get"] as [string, string, string]] : []),
    ["Within 5 seconds", u.timed ? `${u.quick} of ${u.timed}` : "Not timed yet", u.timed ? "Answers we timed" : "Starts with the next lookup"],
  ]
  return (
    <div className="space-y-7">
      <div className="grid gap-x-10 gap-y-6 lg:grid-cols-[1fr,16rem]">
        <DaysChart days={u.days} />
        <dl className="grid grid-cols-2 gap-x-6 gap-y-4 lg:grid-cols-1">
          {figures.map(([label, value, hint]) => (
            <div key={label}>
              <dt className="text-sm text-muted-foreground">{label}</dt>
              <dd className="text-lg font-semibold tabular-nums">{value}</dd>
              {hint && <dd className="text-xs text-muted-foreground">{hint}</dd>}
            </div>
          ))}
        </dl>
      </div>
      <div className="grid gap-x-10 gap-y-7 sm:grid-cols-2 xl:grid-cols-4">
        <Bars title="What they looked up" rows={u.looked} none="Nothing yet." />
        <Bars title="What they found out" rows={u.found} none="Starts with the next lookup." />
        <Bars title="Why transactions failed" rows={u.reasons} none="No failures looked at yet." />
        <Bars title="Networks" rows={u.networks} none="Starts with the next lookup." />
      </div>
    </div>
  )
}
