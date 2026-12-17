"use client"

import { Fragment } from "react"
import { ArrowDown, ArrowRight, BadgeCheck, ExternalLink } from "lucide-react"
import type { DeskAmount, DeskFact, DeskStory } from "@/lib/desk/types"
import { RING } from "./words"

const LINK = `rounded underline-offset-4 hover:underline ${RING}`

function Out({ href, children }: { href: string | null | undefined; children: React.ReactNode }) {
  if (!href) return <>{children}</>
  return <a href={href} target="_blank" rel="noreferrer noopener" className={LINK}>{children}</a>
}

function Side({ title, amounts }: { title: string; amounts: DeskAmount[] }) {
  return (
    <div className="min-w-0 flex-1 rounded-xl border border-border bg-[var(--desk-raised)] px-4 py-3.5">
      <p className="text-sm text-muted-foreground">{title}</p>
      <ul className="mt-1 space-y-1">
        {amounts.map(a => (
          <li key={a.exact} className="flex flex-wrap items-baseline gap-x-2.5">
            <span title={a.exact} className="desk-display min-w-0 break-words text-lg font-semibold sm:text-xl"><Out href={a.url}>{a.text}</Out></span>
            {a.usd && <span className="text-sm text-muted-foreground">{a.usd}</span>}
          </li>
        ))}
      </ul>
    </div>
  )
}

function Fact({ fact }: { fact: DeskFact }) {
  return (
    <div className="min-w-0">
      <dt className="text-sm text-muted-foreground">{fact.label}</dt>
      <dd className="desk-mono mt-0.5 break-words text-sm">
        <Out href={fact.url}>{fact.text}{fact.ours && <BadgeCheck aria-label="On your contract list" className="ml-1 inline size-3.5 -translate-y-px text-[var(--desk-good)]" />}{fact.url && <ExternalLink aria-hidden className="ml-1 inline size-3 -translate-y-px text-muted-foreground" />}</Out>
        {fact.sub && <span className="block text-[0.8rem] text-muted-foreground [font-family:inherit]">{fact.sub}</span>}
      </dd>
    </div>
  )
}

/** What left, what arrived, and the facts around it. */
export function Story({ story, when }: { story: DeskStory; when: string }) {
  const both = story.sent.length > 0 && story.received.length > 0
  return (
    <>
      {story.sent.length + story.received.length > 0 && (
        <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-stretch">
          {story.sent.length > 0 && <Side title="Left the wallet" amounts={story.sent} />}
          {both && <span aria-hidden className="self-center text-[var(--desk-link)]"><ArrowRight className="hidden size-5 sm:block" /><ArrowDown className="size-5 sm:hidden" /></span>}
          {story.received.length > 0 && <Side title="Arrived in the wallet" amounts={story.received} />}
        </div>
      )}
      {story.note && <p className="mt-3 rounded-lg border border-[var(--desk-warn-line)] bg-[var(--desk-warn-tint)] px-3 py-2 text-sm">{story.note}</p>}
      <dl className="mt-5 grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3">
        <Fact fact={{ label: "When", text: when, sub: story.block }} />
        {story.facts.map(f => <Fact key={f.label} fact={f} />)}
      </dl>
    </>
  )
}

/** The whole transaction, not only the customer's part of it. */
export function Movements({ story }: { story: DeskStory }) {
  if (story.moves.length === 0) return null
  const total = story.moves.length + story.more
  return (
    <details className="text-sm">
      <summary className={`w-fit cursor-pointer rounded text-muted-foreground hover:text-foreground ${RING}`}>Every token movement ({total})</summary>
      <ol className="mt-3 divide-y divide-border rounded-xl border border-border">
        {story.moves.map((m, i) => (
          <li key={i} className="flex flex-col gap-x-4 gap-y-0.5 px-4 py-2.5 sm:flex-row sm:items-baseline">
            <span title={m.amount.exact} className="desk-mono shrink-0 sm:w-56"><Out href={m.amount.url}>{m.amount.text}</Out></span>
            <span className="min-w-0 text-muted-foreground">
              {([["from", m.from], ["to", m.to]] as const).filter(([, p]) => p.text).map(([word, p]) => <Fragment key={word}>{word} <span className="text-foreground"><Out href={p.url}>{p.text}</Out></span>{p.ours && <BadgeCheck aria-label="On your contract list" className="ml-1 inline size-3.5 -translate-y-px text-[var(--desk-good)]" />} </Fragment>)}
            </span>
          </li>
        ))}
      </ol>
      {story.more > 0 && <p className="mt-2 text-muted-foreground">And {story.more} more, which you can see on the explorer.</p>}
    </details>
  )
}
