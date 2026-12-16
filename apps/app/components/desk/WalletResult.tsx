"use client"

import { useEffect, useState } from "react"
import { ExternalLink, Loader2, XCircle } from "lucide-react"
import type { DeskAnswer, DeskNetwork, DeskTx } from "@/lib/desk/types"
import { AnswerBody, when } from "./AnswerCard"
import { ask } from "./DeskApp"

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

function FailedTx({ link, tx, auto, network }: { link: string; tx: DeskTx; auto: boolean; network: string | null }) {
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

  useEffect(() => {
    if (auto) void explain()
    // Once per transaction: the parent remounts this for every new lookup.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <li className="rounded-2xl border border-border bg-card p-5">
      <div className="flex items-start gap-3">
        <XCircle aria-hidden className="mt-0.5 size-4 shrink-0 text-red-500 dark:text-red-400" />
        <div className="min-w-0 flex-1">
          <p className="font-medium">{tx.action}{tx.contractName && <span className="font-normal text-muted-foreground"> on {tx.contractName}</span>}</p>
          <p className="text-sm text-muted-foreground">{when(tx.at)}{network && <> &middot; {network}</>}{tx.quiet && <> &middot; shows as successful</>}</p>
        </div>
        <TxLink tx={tx} />
      </div>
      <div className="mt-4">
        {busy && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 aria-hidden className="size-3.5 animate-spin" /> Finding out why</p>}
        {error && <p role="alert" className="text-sm text-red-500 dark:text-red-400">{error}</p>}
        {answer && <AnswerBody link={link} answer={answer} />}
        {!busy && !answer && (
          <button type="button" onClick={() => void explain()} className="rounded-lg border border-border px-3 py-1.5 text-sm font-medium outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-indigo-500/50">
            {error ? "Try again" : "Why did this fail?"}
          </button>
        )}
      </div>
    </li>
  )
}

const list = (names: string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`)
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`

export function WalletResult({ link, name, address, networks }: { link: string; name: string; address: string; networks: DeskNetwork[] }) {
  const [onlyOurs, setOnlyOurs] = useState(false)
  const many = networks.length > 1
  const read = networks.filter(n => n.status === "read")
  const silent = networks.filter(n => n.status === "unavailable").map(n => n.name)
  const hashOnly = networks.filter(n => n.status === "unsupported").map(n => n.name)
  const checked = read.reduce((s, n) => s + n.checked, 0)
  const failedCount = read.reduce((s, n) => s + n.failed, 0)
  const quiet = read.flatMap(n => n.txs).filter(t => t.quiet).length
  const unchecked = read.filter(n => n.quietUnchecked).map(n => n.name)
  const older = read.some(n => !n.complete && n.checked > 0)

  const all = read.flatMap(n => n.txs).sort((a, b) => (b.at ?? "").localeCompare(a.at ?? ""))
  const hasOurs = all.some(t => t.contractName) && all.some(t => !t.contractName)
  const shown = onlyOurs ? all.filter(t => t.contractName) : all
  const failed = shown.filter(t => t.failed)
  const worked = shown.filter(t => !t.failed)
  const networkName = (t: DeskTx) => (many ? networks.find(n => n.chain === t.chain)?.name ?? null : null)

  return (
    <div>
      <p className="break-all font-mono text-sm text-muted-foreground">{address}</p>
      <h2 className="mt-1 text-balance text-xl font-semibold">
        {read.length === 0 ? "We couldn't read this wallet"
          : checked === 0 ? `This wallet hasn't sent anything on ${list(read.map(n => n.name))}`
          : failedCount === 0 ? `No failed transactions in the last ${plural(checked, "transaction")}`
          : `${failedCount} of the last ${plural(checked, "transaction")} failed`}
      </h2>
      {quiet > 0 && <p className="mt-1 text-sm">{quiet === 1 ? "One of them shows" : `${quiet} of them show`} as successful on the explorer, but the contract refused {quiet === 1 ? "it" : "them"}.</p>}
      {unchecked.length > 0 && <p className="mt-1 text-sm text-muted-foreground">On {list(unchecked)}, some may have been refused without being marked as failed. We couldn&rsquo;t check just now.</p>}
      {older && <p className="mt-1 text-sm text-muted-foreground">This wallet has older transactions we haven&rsquo;t listed. For one of those, paste its link.</p>}
      {read.length > 0 && checked === 0 && <p className="mt-1 text-sm text-muted-foreground">Ask the customer which wallet and network they used, or for the link to the transaction.</p>}
      {silent.length > 0 && (
        <p role="status" className="mt-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm">
          {list(silent)} didn&rsquo;t answer, so this doesn&rsquo;t include {silent.length === 1 ? "it" : "them"}. Try again in a minute.
        </p>
      )}
      {hashOnly.length > 0 && <p className="mt-3 text-sm text-muted-foreground">We can&rsquo;t list a wallet&rsquo;s history on {list(hashOnly)} yet. Paste the transaction link instead.</p>}

      {hasOurs && (
        <label className="mt-4 inline-flex cursor-pointer items-center gap-2 text-sm">
          <input type="checkbox" checked={onlyOurs} onChange={e => setOnlyOurs(e.target.checked)} className="size-4 accent-indigo-600" />
          Only show {name} transactions
        </label>
      )}

      {failed.length > 0 && (
        <ul className="mt-5 space-y-3">
          {failed.map((t, i) => <FailedTx key={t.hash} link={link} tx={t} auto={i < AUTO} network={networkName(t)} />)}
        </ul>
      )}
      {onlyOurs && failed.length === 0 && <p className="mt-5 text-sm text-muted-foreground">None of the failed ones were on {name}&rsquo;s own contracts.</p>}

      {worked.length > 0 && (
        <details className="mt-6 rounded-2xl border border-border" open={failedCount === 0}>
          <summary className="cursor-pointer px-5 py-3.5 text-sm font-medium">Most recent that went through</summary>
          <ul className="divide-y divide-border border-t border-border">
            {worked.map(t => (
              <li key={t.hash} className="flex items-center gap-3 px-5 py-2.5 text-sm">
                <div className="min-w-0 flex-1">
                  <span className="font-medium">{t.action}</span>
                  {t.contractName && <span className="text-muted-foreground"> on {t.contractName}</span>}
                  <span className="block text-muted-foreground sm:ml-3 sm:inline">{when(t.at)}{networkName(t) && <> &middot; {networkName(t)}</>}</span>
                </div>
                <TxLink tx={t} />
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}
