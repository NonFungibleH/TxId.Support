"use client"

import { useRef, useState, type CSSProperties } from "react"
import { ArrowRight, EyeOff, Loader2, Lock, Search, ShieldCheck } from "lucide-react"
import type { DeskTheme } from "@/lib/desk/brand"
import type { DeskLookup } from "@/lib/desk/types"
import { ask } from "./ask"
import { AnswerCard } from "./AnswerCard"
import { ContractList, type ListedContract } from "./ContractList"
import { ContractResult } from "./ContractResult"
import { Pulse } from "./Pulse"
import { WalletResult } from "./WalletResult"
import { BUTTON, list, RING } from "./words"

interface Props {
  link: string
  name: string
  logo: string | null
  theme: DeskTheme
  networks: { name: string; wallets: boolean }[]
  contracts: ListedContract[]
  contractsSource: string | null
  contractsCheckedOn: string | null
  example: string | null
  note: string | null
}

export function DeskApp({ link, name, logo, theme, networks, contracts, contractsSource, contractsCheckedOn, example, note }: Props) {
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
  const placeholder = contracts.length ? "Wallet, transaction link or contract" : "Wallet address or transaction link"

  return (
    <div style={{ ...theme.vars, colorScheme: theme.dark ? "dark" : "light" } as CSSProperties} className="flex min-h-screen flex-col bg-background text-foreground">
      {/* The edges a phone shows when it overscrolls. The value is a checked hex colour. */}
      <style>{`html,body{background:${theme.background}}`}</style>

      <p className="border-b border-[var(--desk-tint-border)] bg-[var(--desk-tint)] px-5 py-2 text-center text-sm">
        <Lock aria-hidden className="mr-1.5 inline size-3.5 -translate-y-px" /><strong className="font-semibold">Private page for the {name} team.</strong> It isn&rsquo;t listed anywhere. Only people with this link can open it.
      </p>

      <header className="border-b border-border">
        <div className="mx-auto flex max-w-3xl items-center gap-3 px-5 py-3.5">
          {/* A data address from our own database, so there is nothing for next/image to fetch. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {logo && <img src={logo} alt="" width={36} height={36} className="size-9 rounded-lg object-contain" />}
          <p className="min-w-0 truncate font-semibold">{name}<span className="ml-2 font-normal text-muted-foreground">Support desk</span></p>
        </div>
      </header>

      <main className="mx-auto w-full max-w-3xl flex-1 px-5 pb-16 pt-10 sm:pt-14">
        {note && <p className="mb-6 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm">{note}</p>}

        <h1 className="text-balance text-3xl font-bold tracking-tight sm:text-4xl">Why did their transaction fail?</h1>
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
                placeholder={placeholder}
                aria-label={placeholder}
                aria-invalid={!!error}
                aria-describedby={error ? "desk-error" : undefined}
                autoComplete="off"
                autoCapitalize="off"
                spellCheck={false}
                autoFocus
                className="h-12 w-full rounded-xl border border-input bg-card pl-10 pr-4 text-base outline-none placeholder:text-muted-foreground focus:border-[var(--desk-link)] focus:ring-1 focus:ring-[var(--desk-link)]"
              />
            </div>
            <button type="submit" disabled={busy} className={`inline-flex h-12 items-center justify-center gap-2 rounded-xl px-6 text-base font-semibold disabled:opacity-60 ${BUTTON}`}>
              {busy ? <Loader2 aria-hidden className="size-4 animate-spin" /> : <ArrowRight aria-hidden className="size-4" />}
              {busy ? "Checking" : "Check"}
            </button>
          </div>
          {error && <p id="desk-error" role="alert" className="mt-2.5 text-sm text-[var(--desk-bad)]">{error}</p>}
        </form>

        <div className="mt-3 space-y-1 text-sm text-muted-foreground">
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <Pulse link={link} names={networks.map(n => n.name)} />
            {example && !result && !busy && (
              <button type="button" onClick={() => { setText(example); void look(example) }} className={`rounded font-medium text-[var(--desk-link)] underline-offset-4 hover:underline ${RING}`}>
                Try an example
              </button>
            )}
          </div>
          {hashOnly.length > 0 && <p>On {list(hashOnly)}, paste the transaction rather than the wallet.</p>}
        </div>

        <section aria-live="polite" className={busy || result ? "mt-10" : undefined}>
          {busy && <p className="text-sm text-muted-foreground">Reading the blockchain. This usually takes a few seconds.</p>}
          {result?.kind === "transaction" && <AnswerCard key={run} link={link} name={name} answer={result.answer} />}
          {result?.kind === "wallet" && <WalletResult key={run} link={link} name={name} address={result.address} networks={result.networks} />}
          {result?.kind === "contract" && <ContractResult key={run} link={link} name={name} check={result.check} />}
        </section>

        {contracts.length > 0 && <ContractList name={name} contracts={contracts} source={contractsSource} checkedOn={contractsCheckedOn} many={networks.length > 1} />}
      </main>

      <footer className="border-t border-border">
        <div className="mx-auto max-w-3xl px-5 py-8 text-sm text-muted-foreground">
          <dl className="grid gap-x-8 gap-y-6 sm:grid-cols-3">
            <div>
              <dt className="flex items-center gap-2 font-medium text-foreground"><Lock aria-hidden className="size-4" /> Keep the link private</dt>
              <dd className="mt-1.5">Share it inside your team only. Search engines are told to skip this page. If the link gets out, tell us and we&rsquo;ll swap it for a new one.</dd>
            </div>
            <div>
              <dt className="flex items-center gap-2 font-medium text-foreground"><EyeOff aria-hidden className="size-4" /> What we keep</dt>
              <dd className="mt-1.5">A count of lookups. We don&rsquo;t save the wallets, transactions or messages you paste in. Everything shown is public blockchain data.</dd>
            </div>
            <div>
              <dt className="flex items-center gap-2 font-medium text-foreground"><ShieldCheck aria-hidden className="size-4" /> Stay safe</dt>
              <dd className="mt-1.5">This page never asks you to connect a wallet or sign anything. Never ask a customer for their recovery phrase or private key.</dd>
            </div>
          </dl>
          <p className="mt-8">
            Made for {name} by <a href="https://txid.support" target="_blank" rel="noreferrer noopener" className="font-medium text-foreground underline-offset-4 hover:underline">TxID</a>. This isn&rsquo;t an official {name} website. Something missing or wrong? <a href="mailto:team@txid.support" className="font-medium text-foreground underline-offset-4 hover:underline">team@txid.support</a>
          </p>
        </div>
      </footer>
    </div>
  )
}
