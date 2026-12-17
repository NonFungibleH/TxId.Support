"use client"

import { useEffect, useState } from "react"
import { CheckCircle2, ExternalLink, Loader2, XCircle } from "lucide-react"
import type { DeskAnswer, DeskNetwork, DeskTx } from "@/lib/desk/types"
import { splitByDay, tooBusy } from "@/lib/desk/recent"
import { AnswerBody, when } from "./AnswerCard"
import { ask } from "./ask"
import { OurContract } from "./OurContract"
import { MONO, RING, list } from "./words"

/** The newest few are explained straight away. The rest wait to be asked. */
const AUTO = 3

function TxLink({ tx }: { tx: DeskTx }) {
  if (!tx.url) return null
  return (
    <a href={tx.url} target="_blank" rel="noreferrer noopener" className="inline-flex shrink-0 items-center gap-1 text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
      View <span className="sr-only">transaction from {when(tx.at)}</span><ExternalLink aria-hidden className="size-3.5" />
    </a>
  )
}

function useExplain(link: string, tx: DeskTx) {
  const [answer, setAnswer] = useState<DeskAnswer | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  async function explain() {
    setBusy(true); setError(null)
    const r = await ask<{ answer: DeskAnswer }>(link, { explain: tx.hash, chain: tx.chain })
    setBusy(false)
    if (r.ok) setAnswer(r.data.answer)
    else setError(r.error)
  }
  return { answer, error, busy, explain }
}

const ASK = `rounded-lg border border-border px-3 py-1.5 text-sm font-medium hover:bg-muted ${RING}`

function FailedTx({ link, tx, auto, network }: { link: string; tx: DeskTx; auto: boolean; network: string | null }) {
  const { answer, error, busy, explain } = useExplain(link, tx)

  useEffect(() => {
    if (auto) void explain()
    // Once per transaction: the parent remounts this for every new lookup.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <li className="overflow-hidden rounded-2xl border border-border bg-card">
      <div className="flex items-start gap-3 border-b border-[var(--desk-bad-line)] bg-[var(--desk-bad-tint)] px-5 py-3.5">
        <XCircle aria-hidden className="mt-0.5 size-4 shrink-0 text-[var(--desk-bad)]" />
        <div className="min-w-0 flex-1">
          <p className="font-medium">{tx.action}{tx.contractName && <OurContract name={tx.contractName} />}</p>
          <p className="text-sm text-muted-foreground">{when(tx.at)}{network && <> &middot; {network}</>}{tx.quiet && <> &middot; shows as successful</>}</p>
        </div>
        <TxLink tx={tx} />
      </div>
      <div className="p-5">
        {busy && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 aria-hidden className="size-3.5 animate-spin" /> Finding out why</p>}
        {error && <p role="alert" className="mb-3 text-sm text-[var(--desk-bad)]">{error}</p>}
        {answer && <AnswerBody link={link} answer={answer} />}
        {!busy && !answer && <button type="button" onClick={() => void explain()} className={ASK}>{error ? "Try again" : "Why did this fail?"}</button>}
      </div>
    </li>
  )
}

/** One that worked. "I can't see my tokens" is asked about these, so they open too. */
function WorkedTx({ link, tx, network }: { link: string; tx: DeskTx; network: string | null }) {
  const { answer, error, busy, explain } = useExplain(link, tx)
  return (
    <li className="px-5 py-3 text-sm">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <CheckCircle2 aria-hidden className="size-4 shrink-0 text-[var(--desk-good)]" />
        <div className="min-w-0 flex-1">
          <span className="font-medium">{tx.action}</span>
          {tx.contractName && <OurContract name={tx.contractName} />}
          <span className="block text-muted-foreground sm:ml-3 sm:inline">{when(tx.at)}{network && <> &middot; {network}</>}</span>
        </div>
        {!answer && <button type="button" disabled={busy} onClick={() => void explain()} className={ASK}>{busy ? "Reading" : error ? "Try again" : "What happened?"}</button>}
        <TxLink tx={tx} />
      </div>
      {error && <p role="alert" className="mt-2 text-[var(--desk-bad)]">{error}</p>}
      {answer && <div className="pb-2 pt-4 text-base"><AnswerBody link={link} answer={answer} /></div>}
    </li>
  )
}

export function WalletResult({ link, name, address, networks }: { link: string; name: string; address: string; networks: DeskNetwork[] }) {
  const [onlyOurs, setOnlyOurs] = useState(false)
  const [now] = useState(() => Date.now())
  const many = networks.length > 1
  const read = networks.filter(n => n.status === "read")
  const silent = networks.filter(n => n.status === "unavailable").map(n => n.name)
  const checked = read.reduce((s, n) => s + n.checked, 0)
  const failedCount = read.reduce((s, n) => s + n.failed, 0)
  const behind = read.filter(n => n.behind).map(n => n.name)
  const busy = tooBusy(read, now)
  const unchecked = read.filter(n => n.quietUnchecked).map(n => n.name)
  const older = read.some(n => !n.complete)
  const lookback = read.filter(n => n.days)
  const days = lookback[0]?.days ?? 0

  const all = read.flatMap(n => n.txs).sort((a, b) => (b.at ?? "").localeCompare(a.at ?? ""))
  const failedToday = splitByDay(all.filter(t => t.failed), now).today
  const quiet = failedToday.filter(t => t.quiet).length
  const hasOurs = all.some(t => t.contractName) && all.some(t => !t.contractName)
  const shown = onlyOurs ? all.filter(t => t.contractName) : all
  const { today, earlier } = splitByDay(shown.filter(t => t.failed), now)
  const worked = shown.filter(t => !t.failed)
  const networkName = (t: DeskTx) => (many ? networks.find(n => n.chain === t.chain)?.name ?? null : null)

  return (
    <div>
      <p className={`break-all ${MONO} text-sm text-muted-foreground`}>{address}</p>
      <h2 className="desk-display mt-1 text-balance text-xl font-semibold sm:text-2xl">
        {read.length === 0 ? "We couldn’t read this wallet"
          : checked === 0 ? `${days ? `Nothing sent in the last ${days} days` : older ? "Nothing sent recently" : "This wallet hasn’t sent anything"} on ${list(read.map(n => n.name))}`
          : failedToday.length > 0 ? `${busy.length ? "At least " : ""}${failedToday.length} failed transaction${failedToday.length === 1 ? "" : "s"} in the last 24 hours`
          : silent.length + behind.length + busy.length > 0 ? "No failed transactions found in the last 24 hours, but we couldn’t check everything"
          : "No failed transactions in the last 24 hours"}
      </h2>
      {quiet > 0 && <p className="mt-1 text-sm">{quiet === 1 ? "One of them shows" : `${quiet} of them show`} as successful on the explorer, but the contract refused {quiet === 1 ? "it" : "them"}.</p>}
      {unchecked.length > 0 && <p className="mt-1 text-sm text-muted-foreground">On {list(unchecked)}, some may have been refused without being marked as failed. We couldn&rsquo;t check just now.</p>}
      {older && (
        <p className="mt-1 text-sm text-muted-foreground">
          {lookback.length > 0 && `${lookback.length === read.length ? "We" : lookback.length > 3 ? "On most networks, we" : `On ${list(lookback.map(n => n.name))}, we`} look back ${days} days. `}For anything older, paste the transaction link.
        </p>
      )}
      {read.length > 0 && checked === 0 && <p className="mt-1 text-sm text-muted-foreground">Ask the customer which wallet and network they used, or for the link to the transaction.</p>}
      {silent.length > 0 && (
        <p role="status" className="mt-3 rounded-lg border border-[var(--desk-warn-line)] bg-[var(--desk-warn-tint)] px-3 py-2 text-sm">
          {list(silent)} didn&rsquo;t answer, so this doesn&rsquo;t include {silent.length === 1 ? "it" : "them"}. Try again in a minute.
        </p>
      )}

      {busy.length > 0 && (
        <p role="status" className="mt-3 rounded-lg border border-[var(--desk-warn-line)] bg-[var(--desk-warn-tint)] px-3 py-2 text-sm">
          This wallet has sent a lot today on {list(busy)}, and we only list the newest. If the customer means another one, paste its link.
        </p>
      )}

      {behind.length > 0 && (
        <p role="status" className="mt-3 rounded-lg border border-[var(--desk-warn-line)] bg-[var(--desk-warn-tint)] px-3 py-2 text-sm">
          Some recent transactions on {list(behind)} may be missing. Try again in a minute, or paste the transaction link.
        </p>
      )}

      {hasOurs && (
        <label className="mt-4 inline-flex cursor-pointer items-center gap-2 text-sm">
          <input type="checkbox" checked={onlyOurs} onChange={e => setOnlyOurs(e.target.checked)} className="size-4 accent-[var(--desk-accent)]" />
          Only show {name} transactions
        </label>
      )}

      {today.length > 0 && (
        <ul className="mt-5 space-y-3">
          {today.map((t, i) => <FailedTx key={t.hash} link={link} tx={t} auto={i < AUTO} network={networkName(t)} />)}
        </ul>
      )}
      {earlier.length > 0 && (
        <details className="mt-6" open={failedToday.length === 0}>
          <summary className={`cursor-pointer rounded-lg py-1 text-sm font-medium ${RING}`}>Earlier failures ({earlier.length})</summary>
          <ul className="mt-3 space-y-3">
            {earlier.map((t, i) => <FailedTx key={t.hash} link={link} tx={t} auto={failedToday.length === 0 && i < AUTO} network={networkName(t)} />)}
          </ul>
        </details>
      )}
      {onlyOurs && today.length + earlier.length === 0 && <p className="mt-5 text-sm text-muted-foreground">None of the failed ones used a {name} contract on our list.</p>}

      {worked.length > 0 && (
        <details className="mt-6 overflow-hidden rounded-2xl border border-border bg-card" open={failedCount === 0}>
          <summary className="cursor-pointer px-5 py-3.5 text-sm font-medium">Most recent that went through</summary>
          <ul className="divide-y divide-border border-t border-border">
            {worked.map(t => <WorkedTx key={t.hash} link={link} tx={t} network={networkName(t)} />)}
          </ul>
        </details>
      )}
    </div>
  )
}
