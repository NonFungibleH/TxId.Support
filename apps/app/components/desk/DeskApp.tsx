"use client"

import { useRef, useState } from "react"
import { ArrowRight, Loader2, Search } from "lucide-react"
import type { DeskLookup } from "@/lib/desk/types"
import { WalletResult } from "./WalletResult"
import { AnswerCard } from "./AnswerCard"

interface Props {
  link: string
  name: string
  networks: { name: string; wallets: boolean }[]
  example: string | null
  note: string | null
}

const list = (names: string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`)

/** One request to the desk's own route. Every failure comes back as words. */
export async function ask<T>(link: string, body: unknown): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  try {
    const res = await fetch(`/api/desk/${link}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
    const data = (await res.json().catch(() => null)) as (T & { error?: string }) | null
    if (!res.ok || !data) return { ok: false, error: data?.error ?? "That didn't work. Please try again." }
    return { ok: true, data }
  } catch {
    return { ok: false, error: "We couldn't reach TxID. Check your connection and try again." }
  }
}

export function DeskApp({ link, name, networks, example, note }: Props) {
  const [text, setText] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<Exclude<DeskLookup, { kind: "invalid" }> | null>(null)
  const [run, setRun] = useState(0)
  const latest = useRef(0)

  async function look(value: string) {
    if (!value.trim()) { setError("Paste a wallet address or a transaction link."); return }
    const mine = ++latest.current
    setBusy(true); setError(null); setResult(null)
    const r = await ask<{ result: DeskLookup }>(link, { look: value })
    // A slower, older lookup must never replace the customer now being helped.
    if (mine !== latest.current) return
    setBusy(false)
    if (!r.ok) setError(r.error)
    else if (r.data.result.kind === "invalid") setError(r.data.result.message)
    else { setResult(r.data.result); setRun(mine) }
  }

  const hashOnly = networks.filter(n => !n.wallets).map(n => n.name)

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <main className="mx-auto w-full max-w-3xl flex-1 px-5 pb-16 pt-10 sm:pt-16">
        {note && <p className="mb-6 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm">{note}</p>}

        <p className="text-sm text-muted-foreground">Prepared for <span className="font-medium text-foreground">{name}</span> by TxID</p>
        <h1 className="mt-2 text-balance text-3xl font-bold tracking-tight sm:text-4xl">Why did their transaction fail?</h1>
        <p className="mt-3 max-w-xl text-muted-foreground">
          Paste a customer&rsquo;s wallet address or the link to their transaction. You&rsquo;ll get the reason and a reply to send them.
        </p>

        <form onSubmit={e => { e.preventDefault(); void look(text) }} className="mt-7">
          <div className="flex flex-col gap-2 sm:flex-row">
            <div className="relative flex-1">
              <Search aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <input
                value={text}
                onChange={e => { setText(e.target.value); setError(null) }}
                placeholder="Wallet address or transaction link"
                aria-label="Wallet address or transaction link"
                aria-invalid={!!error}
                aria-describedby={error ? "desk-error" : undefined}
                autoComplete="off"
                autoCapitalize="off"
                spellCheck={false}
                autoFocus
                className="h-12 w-full rounded-xl border border-input bg-card pl-10 pr-4 text-base outline-none placeholder:text-muted-foreground focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/30"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-6 text-base font-semibold text-white outline-none transition-colors hover:bg-indigo-500 focus-visible:ring-2 focus-visible:ring-indigo-500/50 disabled:opacity-60"
            >
              {busy ? <Loader2 aria-hidden className="size-4 animate-spin" /> : <ArrowRight aria-hidden className="size-4" />}
              {busy ? "Checking" : "Check"}
            </button>
          </div>
          {error && <p id="desk-error" role="alert" className="mt-2.5 text-sm text-red-500 dark:text-red-400">{error}</p>}
        </form>

        <div className="mt-3 flex flex-wrap items-baseline gap-x-4 gap-y-1 text-sm text-muted-foreground">
          <span>Checks {networks.length > 5 ? `${networks.length} networks` : list(networks.map(n => n.name))}.</span>
          {hashOnly.length > 0 && <span>On {list(hashOnly)}, paste the transaction rather than the wallet.</span>}
          {example && !result && !busy && (
            <button type="button" onClick={() => { setText(example); void look(example) }} className="font-medium text-indigo-600 underline-offset-4 hover:underline dark:text-indigo-400">
              Try an example
            </button>
          )}
        </div>

        <section aria-live="polite" className="mt-10">
          {busy && <p className="text-sm text-muted-foreground">Reading the blockchain. This usually takes a few seconds.</p>}
          {result?.kind === "transaction" && <AnswerCard key={run} link={link} name={name} answer={result.answer} />}
          {result?.kind === "wallet" && <WalletResult key={run} link={link} name={name} address={result.address} networks={result.networks} />}
        </section>
      </main>

      <footer className="border-t border-border">
        <div className="mx-auto max-w-3xl space-y-1 px-5 py-6 text-sm text-muted-foreground">
          <p>Reads public blockchain data only. We count lookups, but we don&rsquo;t save the wallets or messages you paste in.</p>
          <p>Never ask a customer for their recovery phrase or private key. Questions? <a href="mailto:team@txid.support" className="font-medium text-foreground underline-offset-4 hover:underline">team@txid.support</a></p>
        </div>
      </footer>
    </div>
  )
}
