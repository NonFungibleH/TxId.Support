"use client"

import { useEffect, useRef, useState } from "react"
import { CheckCircle2, ExternalLink, Loader2, XCircle } from "lucide-react"
import type { DeskAnswer, DeskNetwork, DeskTx } from "@/lib/desk/types"
import { LAST, lastTen } from "@/lib/desk/recent"
import { AnswerBody, CopyReply, Fix, when } from "./AnswerCard"
import { ask, inTurns } from "./ask"
import { OurContract } from "./OurContract"
import { MONO, RING, list } from "./words"

/** With nothing of the protocol's to show, the newest few failures elsewhere are explained instead. */
const AUTO_ELSEWHERE = 3

type Turn = ReturnType<typeof inTurns>
interface RowProps { link: string; tx: DeskTx; network: string | null; auto: boolean; turn: Turn }

const SMALL = `rounded-lg border border-border px-3 py-1.5 text-sm font-medium hover:bg-muted ${RING}`
const WARN = "mt-3 rounded-lg border border-[var(--desk-warn-line)] bg-[var(--desk-warn-tint)] px-3 py-2 text-sm"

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

/** One transaction: what it was, whether it worked, and for a failure, why and how to fix it. */
function Row(props: RowProps) {
  const { link, tx, network } = props
  const { answer, error, busy, explain } = useExplain(props)
  const [open, setOpen] = useState(false)
  const Icon = tx.failed ? XCircle : CheckCircle2
  return (
    <li className={tx.failed ? "bg-[var(--desk-bad-tint)] px-5 py-4" : "px-5 py-3.5"}>
      <div className="flex items-start gap-3">
        <Icon aria-hidden className={`mt-0.5 size-4 shrink-0 ${tx.failed ? "text-[var(--desk-bad)]" : "text-[var(--desk-good)]"}`} />
        <div className="min-w-0 flex-1">
          <p className="text-sm">
            <span className={`font-semibold ${tx.failed ? "text-[var(--desk-bad)]" : "text-[var(--desk-good)]"}`}>{tx.failed ? "Failed" : "Worked"}</span>
            <span className="ml-2 font-medium">{tx.action}</span>
            {tx.contractName && <OurContract name={tx.contractName} />}
          </p>
          <p className="mt-0.5 text-sm text-muted-foreground">{when(tx.at)}{network && <> &middot; {network}</>}{tx.quiet && <> &middot; shows as successful on the explorer</>}</p>
        </div>
        {!tx.failed && !answer && <button type="button" disabled={busy} onClick={() => { setOpen(true); void explain() }} className={SMALL}>{busy ? "Reading" : error ? "Try again" : "Details"}</button>}
        {tx.url && (
          <a href={tx.url} target="_blank" rel="noreferrer noopener" className={`inline-flex shrink-0 items-center gap-1 rounded py-1.5 text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline ${RING}`}>
            View <span className="sr-only">transaction from {when(tx.at)}</span><ExternalLink aria-hidden className="size-3.5" />
          </a>
        )}
      </div>

      {(tx.failed || error || answer) && (
        <div className="mt-3 sm:pl-7">
          {busy && tx.failed && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 aria-hidden className="size-3.5 animate-spin" /> Finding out why</p>}
          {error && <p role="alert" className="text-sm text-[var(--desk-bad)]">{error}</p>}
          {tx.failed && !busy && !answer && <button type="button" onClick={() => void explain()} className={`${SMALL} ${error ? "mt-2" : ""}`}>{error ? "Try again" : "Why did this fail?"}</button>}
          {answer && !open && (
            <>
              <p className="font-medium">{answer.title}</p>
              <div className="mt-1 text-sm">{answer.fix ? <Fix text={answer.fix} /> : <p className="text-muted-foreground">{answer.why}</p>}</div>
              <div className="mt-3 flex flex-wrap gap-2">
                {answer.reply !== null && <CopyReply link={link} text={answer.reply} label="Copy reply" onBlocked={() => setOpen(true)} />}
                <button type="button" aria-expanded={false} onClick={() => setOpen(true)} className={SMALL}>See the reply and details</button>
              </div>
            </>
          )}
          {answer && open && (
            <>
              <AnswerBody link={link} answer={answer} />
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
  const read = networks.filter(n => n.status === "read")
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
  const row = (t: DeskTx, auto: boolean) => <Row key={t.hash} link={link} tx={t} auto={auto} network={networkName(t)} turn={turn} />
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
        <details className="mt-6 overflow-hidden rounded-2xl border border-border bg-card" open={ours.length === 0}>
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
