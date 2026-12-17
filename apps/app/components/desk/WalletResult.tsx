"use client"

import { Fragment, useEffect, useRef, useState } from "react"
import { CheckCircle2, ExternalLink, Loader2, XCircle } from "lucide-react"
import type { DeskAnswer, DeskNetwork, DeskTx } from "@/lib/desk/types"
import { LAST, lastTen, withTold, type Told } from "@/lib/desk/recent"
import { AnswerBody, CopyReply, Fix, when } from "./AnswerCard"
import { ask, inTurns } from "./ask"
import { OurContract } from "./OurContract"
import { MONO, RING, list } from "./words"

/** With nothing of the protocol's to show, the newest few failures elsewhere are explained instead. */
const AUTO_ELSEWHERE = 3
const SLOW_TOGETHER = 4

type Turn = ReturnType<typeof inTurns>
interface RowProps { link: string; tx: DeskTx; network: string | null; auto: boolean; told: DeskAnswer | undefined; turn: Turn }

const SMALL = `rounded-lg border border-border px-3 py-1.5 text-sm font-medium hover:bg-muted ${RING}`
const WARN = "mt-3 rounded-lg border border-[var(--desk-warn-line)] bg-[var(--desk-warn-tint)] px-3 py-2 text-sm"

/** What each one did, ten to a request, so the list says it without a click for every row. */
function useTold(link: string, atFirst: DeskTx[]): [Told, (txs: DeskTx[]) => void] {
  const [told, setTold] = useState<Told>({})
  const asked = useRef(new Set<string>())
  const here = useRef(true)
  /** Shows what came back, and returns what didn't. Nothing is said about those: the row keeps its name, and Details asks again. */
  async function get(these: { hash: string }[], chain: string, patient: boolean) {
    const r = await ask<{ answers: DeskAnswer[] }>(link, { tell: these, chain, ...(patient ? { patient } : {}) })
    if (!r.ok) return []
    const got = Object.fromEntries(r.data.answers.map(a => [a.hash, a]))
    if (here.current) setTold(was => ({ ...was, ...got }))
    return these.filter(t => !got[t.hash])
  }
  function tell(txs: DeskTx[]) {
    const fresh = txs.filter(t => !t.failed && !asked.current.has(t.hash))
    fresh.forEach(t => asked.current.add(t.hash))
    for (const chain of new Set(fresh.map(t => t.chain))) {
      const these = fresh.filter(t => t.chain === chain).map(t => ({ hash: t.hash, ...(t.method ? { method: t.method } : {}) }))
      for (let i = 0; i < these.length; i += LAST) {
        void get(these.slice(i, i + LAST), chain, false).then(async left => {
          // The slow ones, a few at a time so each few show as soon as they're ready.
          for (let j = 0; here.current && j < left.length; j += SLOW_TOGETHER) await get(left.slice(j, j + SLOW_TOGETHER), chain, true)
        })
      }
    }
  }
  useEffect(() => {
    here.current = true
    tell(atFirst)
    return () => { here.current = false }
    // Once per lookup: the parent remounts this for every new one.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return [told, tell]
}

function useExplain({ link, tx, auto, turn }: RowProps) {
  const [answer, setAnswer] = useState<DeskAnswer | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const here = useRef(true)
  async function explain() {
    setBusy(true); setError(null)
    await turn(async () => {
      // Somebody has looked up the next customer since: don't ask about this one.
      if (!here.current) return
      const r = await ask<{ answer: DeskAnswer }>(link, { explain: tx.hash, chain: tx.chain })
      if (r.ok) setAnswer(r.data.answer)
      else setError(r.error)
    })
    setBusy(false)
  }
  useEffect(() => {
    here.current = true
    if (auto) void explain()
    return () => { here.current = false }
    // Once per transaction: the parent remounts this for every new lookup.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return { answer, error, busy, explain }
}

/** One transaction: what it did, and for a failure, why and how to fix it. */
function Row(props: RowProps) {
  const { link, tx, network, told } = props
  const { answer, error, busy, explain } = useExplain(props)
  const [open, setOpen] = useState(false)
  const found = answer ?? told ?? null
  const Icon = tx.failed ? XCircle : CheckCircle2
  // A title that doesn't name what they were doing goes under the name, not in place of it.
  const did = !tx.failed && told ? told : null
  const facts = [
    tx.contractName && <OurContract key="on" name={tx.contractName} />, when(tx.at), network, did?.story?.worth,
    tx.quiet && "shows as successful on the explorer",
  ].filter(Boolean)
  return (
    <li className={tx.failed ? "bg-[var(--desk-bad-tint)] px-5 py-4" : "px-5 py-3.5"}>
      <div className="flex flex-wrap items-start gap-x-3 gap-y-2 sm:flex-nowrap">
        <Icon aria-hidden className={`mt-0.5 size-4 shrink-0 ${tx.failed ? "text-[var(--desk-bad)]" : "text-[var(--desk-good)]"}`} />
        <div className="min-w-0 flex-1 text-sm">
          <p className="break-words">
            <span className={`font-semibold ${tx.failed ? "text-[var(--desk-bad)]" : "text-[var(--desk-good)]"}`}>{tx.failed ? "Failed" : "Worked"}</span>{" "}
            <span className="ml-1 font-medium">{did?.action && !open ? did.title : tx.action}</span>
          </p>
          {did && !did.action && !open && <p className="mt-0.5 break-words">{did.title}</p>}
          <p className="mt-0.5 text-muted-foreground">{facts.map((f, i) => <Fragment key={i}>{i > 0 && <> &middot; </>}{f}</Fragment>)}</p>
          {did?.story?.note && !open && <p className="mt-1 text-[var(--desk-warn)]">{did.story.note}</p>}
        </div>
        {/* Under the words on a phone, where beside them left no room to read. */}
        <div className="flex basis-full items-start gap-3 pl-7 sm:basis-auto sm:pl-0">
          {!tx.failed && !open && <button type="button" disabled={busy} onClick={() => { setOpen(true); if (!found) void explain() }} className={SMALL}>Details</button>}
          {tx.url && (
            <a href={tx.url} target="_blank" rel="noreferrer noopener" className={`inline-flex shrink-0 items-center gap-1 rounded py-1.5 text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline ${RING}`}>
              View <span className="sr-only">transaction from {when(tx.at)}</span><ExternalLink aria-hidden className="size-3.5" />
            </a>
          )}
        </div>
      </div>

      {(tx.failed || open) && (
        <div className="mt-3 sm:pl-7">
          {busy && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 aria-hidden className="size-3.5 animate-spin" /> {tx.failed ? "Finding out why" : "Reading it"}</p>}
          {error && <p role="alert" className="text-sm text-[var(--desk-bad)]">{error}</p>}
          {!busy && !found && <button type="button" onClick={() => void explain()} className={`${SMALL} ${error ? "mt-2" : ""}`}>{error ? "Try again" : "Why did this fail?"}</button>}
          {found && !open && (
            <>
              <p className="font-medium">{found.title}</p>
              <div className="mt-1 text-sm">{found.fix ? <Fix text={found.fix} /> : <p className="text-muted-foreground">{found.why}</p>}</div>
              <div className="mt-3 flex flex-wrap gap-2">
                {found.reply !== null && <CopyReply link={link} text={found.reply} label="Copy reply" onBlocked={() => setOpen(true)} />}
                <button type="button" aria-expanded={false} onClick={() => setOpen(true)} className={SMALL}>See the reply and details</button>
              </div>
            </>
          )}
          {found && open && (
            <>
              <AnswerBody link={link} answer={found} />
              <button type="button" aria-expanded onClick={() => setOpen(false)} className={`mt-4 ${SMALL}`}>Show less</button>
            </>
          )}
        </div>
      )}
    </li>
  )
}

function outcome(total: number, failed: number): string {
  if (total === 1) return failed ? "It failed." : "It went through."
  const all = total === 2 ? "Both" : `All ${total}`
  return failed === 0 ? `${all} went through.` : failed === total ? `${all} failed.` : `${total - failed} went through and ${failed} failed.`
}

export function WalletResult({ link, name, address, networks, haveList }: { link: string; name: string; address: string; networks: DeskNetwork[]; haveList: boolean }) {
  const [turn] = useState(() => inTurns(2))
  const [told, tell] = useTold(link, (() => {
    const first = lastTen(networks, haveList)
    return first.ours.length ? first.ours : first.others.filter(t => !t.failed).slice(0, LAST)
  })())
  const read = withTold(networks.filter(n => n.status === "read"), told)
  const silent = networks.filter(n => n.status === "unavailable").map(n => n.name)
  const behind = read.filter(n => n.behind).map(n => n.name)
  const unchecked = read.filter(n => n.quietUnchecked).map(n => n.name)
  const checked = read.reduce((s, n) => s + n.checked, 0)
  const { ours, others } = lastTen(read, haveList)
  const failed = ours.filter(t => t.failed).length
  const quiet = ours.filter(t => t.quiet).length
  const failedElsewhere = others.filter(t => t.failed).length

  // Where the reading stopped, on the network it stopped soonest.
  const cut = read.filter(n => !n.complete)
  const since = cut.map(n => n.since ?? "").sort().at(-1)
  const days = cut.find(n => n.days)?.days
  const reach = ours.length === LAST || !cut.length ? "" : since ? `Goes back to ${when(since)}. ` : days ? `Goes back ${days} days. ` : ""

  const kind = haveList ? `${name} transaction` : ours.length === LAST ? "transaction" : "recent transaction"
  const title = read.length === 0 ? "We couldn’t read this wallet"
    : checked === 0 ? `${days ? `Nothing sent in the last ${days} days` : cut.length ? "Nothing sent recently" : "This wallet hasn’t sent anything"} on ${list(read.map(n => n.name))}`
    : ours.length === 0 ? `No ${name} transactions found`
    : ours.length === LAST ? `Last ${LAST} ${kind}s`
    : `${ours.length} ${kind}${ours.length === 1 ? "" : "s"}`

  const networkName = (t: DeskTx) => (networks.length > 1 ? networks.find(n => n.chain === t.chain)?.name ?? null : null)
  const row = (t: DeskTx, auto: boolean) => <Row key={t.hash} link={link} tx={t} auto={auto} told={told[t.hash]} network={networkName(t)} turn={turn} />
  const explained = new Set(ours.length ? [] : others.filter(t => t.failed).slice(0, AUTO_ELSEWHERE))

  return (
    <div>
      <p className={`break-all ${MONO} text-sm text-muted-foreground`}>{address}</p>
      <h2 className="desk-display mt-1 text-balance text-xl font-semibold sm:text-2xl">{title}</h2>
      {ours.length > 0 && <p className="mt-1">{outcome(ours.length, failed)}{quiet > 0 && ` ${quiet === 1 ? "One failure shows" : `${quiet} failures show`} as successful on the explorer, but the contract refused ${quiet === 1 ? "it" : "them"}.`}</p>}
      {cut.length > 0 && checked > 0 && <p className="mt-1 text-sm text-muted-foreground">{reach}For anything older, paste the transaction link.</p>}
      {read.length > 0 && checked === 0 && <p className="mt-1 text-sm text-muted-foreground">Ask the customer which wallet and network they used, or for the link to the transaction.</p>}
      {unchecked.length > 0 && <p className="mt-1 text-sm text-muted-foreground">On {list(unchecked)}, some may have been refused without being marked as failed. We couldn&rsquo;t check just now.</p>}
      {silent.length > 0 && <p role="status" className={WARN}>{list(silent)} didn&rsquo;t answer, so this doesn&rsquo;t include {silent.length === 1 ? "it" : "them"}. Try again in a minute.</p>}
      {behind.length > 0 && <p role="status" className={WARN}>Some recent transactions on {list(behind)} may be missing. Try again in a minute, or paste the transaction link.</p>}

      {ours.length > 0 && <ul className="mt-5 divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">{ours.map(t => row(t, t.failed))}</ul>}

      {others.length > 0 && (
        <details className="mt-6 overflow-hidden rounded-2xl border border-border bg-card" open={ours.length === 0} onToggle={e => { if (e.currentTarget.open) tell(others) }}>
          <summary className={`cursor-pointer px-5 py-3.5 text-sm font-medium ${RING}`}>
            Other recent transactions ({others.length}){failedElsewhere > 0 && <span className="font-normal text-[var(--desk-bad)]">, {failedElsewhere} failed</span>}
          </summary>
          {haveList && <p className="border-t border-border px-5 py-3 text-sm text-muted-foreground">Older ones, other apps, and contracts that aren&rsquo;t on your list.</p>}
          <ul className="divide-y divide-border border-t border-border">{others.map(t => row(t, explained.has(t)))}</ul>
        </details>
      )}
    </div>
  )
}
