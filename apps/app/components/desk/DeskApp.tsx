"use client"

import { useRef, useState } from "react"
import { ArrowRight, EyeOff, Globe, Loader2, Lock, Search, ShieldCheck } from "lucide-react"
import type { DeskLookup } from "@/lib/desk/types"
import { ask } from "./ask"
import { AnswerCard } from "./AnswerCard"
import { ContractList, type ListedContract } from "./ContractList"
import { ContractResult } from "./ContractResult"
import { LimitReached } from "./LimitReached"
import { Plans } from "./Plans"
import { Pulse } from "./Pulse"
import { WalletResult } from "./WalletResult"
import { BUTTON, RING } from "./words"

interface Props {
  link: string
  name: string
  logo: string | null
  networks: string[]
  contracts: ListedContract[]
  contractsSource: string | null
  contractsCheckedOn: string | null
  example: string | null
  note: string | null
  daily: number
  /** Lookups left today. Null when there is no limit to show. */
  leftAtFirst: number | null
  plansAtFirst: boolean
}

export function DeskApp({ link, name, logo, networks, contracts, contractsSource, contractsCheckedOn, example, note, daily, leftAtFirst, plansAtFirst }: Props) {
  const [text, setText] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<Exclude<DeskLookup, { kind: "invalid" }> | null>(null)
  const [run, setRun] = useState(0)
  const [left, setLeft] = useState(leftAtFirst)
  const latest = useRef(0)
  const plans = plansAtFirst || left === 0

  async function look(value: string) {
    if (!value.trim()) { setError("Paste a wallet address or a transaction link."); return }
    const mine = ++latest.current
    setBusy(true); setError(null); setResult(null)
    const r = await ask<{ result?: DeskLookup; left: number | null }>(link, { look: value })
    // A slower, older lookup must never replace the customer now being helped.
    if (mine !== latest.current) return
    setBusy(false)
    if (!r.ok) { setError(r.error); return }
    setLeft(r.data.left)
    if (!r.data.result) return
    if (r.data.result.kind === "invalid") setError(r.data.result.message)
    else { setResult(r.data.result); setRun(mine) }
  }

  const placeholder = contracts.length ? "Wallet, transaction link or contract" : "Wallet address or transaction link"

  return (
    <div className="desk-ground flex min-h-screen flex-col bg-background text-foreground">
      <header>
        <div className="mx-auto flex max-w-3xl flex-wrap items-center gap-x-4 gap-y-2 px-5 py-4">
          <a href="https://txid.support" target="_blank" rel="noreferrer noopener" className={`flex items-center gap-2 rounded ${RING}`}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/txid-icon-128.png" alt="" width={32} height={32} className="size-8" />
            <span className="desk-display text-lg font-semibold">TxID</span>
          </a>
          <span aria-hidden className="h-6 w-px bg-border" />
          <p className="flex min-w-0 items-center gap-2.5">
            {/* A data address from our own database, so there is nothing for next/image to fetch. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {logo && <img src={logo} alt="" width={28} height={28} className="size-7 shrink-0 rounded-md object-contain" />}
            <span className="min-w-0 truncate font-medium">{name} <span className="font-normal text-muted-foreground">support desk</span></span>
          </p>
        </div>
        <p className="border-y border-[var(--desk-brand-line)] bg-[var(--desk-brand-tint)] px-5 py-2 text-center text-sm">
          <Lock aria-hidden className="mr-1.5 inline size-3.5 -translate-y-px" /><strong className="font-semibold">Private page for the {name} team.</strong> It isn&rsquo;t listed anywhere. Only people with this link can open it.
        </p>
      </header>

      <main className="mx-auto w-full max-w-3xl flex-1 px-5 pb-16 pt-10 sm:pt-14">
        {note && <p className="mb-6 rounded-lg border border-[var(--desk-warn-line)] bg-[var(--desk-warn-tint)] px-3 py-2 text-sm">{note}</p>}

        <h1 className="desk-display text-balance text-3xl font-bold sm:text-[2.75rem] sm:leading-[1.1]">What happened to <span className="text-[#818cf8]">their transaction?</span></h1>
        <p className="mt-4 max-w-xl text-lg text-muted-foreground">
          Paste a customer&rsquo;s wallet address or the link to their transaction. You&rsquo;ll see what it did, why it failed if it did, and get a reply to send them.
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
                className={`h-12 w-full rounded-xl border border-input bg-card pl-10 pr-4 text-base outline-none placeholder:text-muted-foreground focus:border-[var(--desk-link)] focus:ring-1 focus:ring-[var(--desk-link)] ${text ? "desk-mono" : ""}`}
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
            <Pulse link={link} names={networks} />
            {left !== null && <span className="tabular-nums">{left} of {daily} lookups left today</span>}
            {example && !result && !busy && (
              <button type="button" onClick={() => { setText(example); void look(example) }} className={`rounded font-medium text-[var(--desk-link)] underline-offset-4 hover:underline ${RING}`}>
                Try an example
              </button>
            )}
          </div>
        </div>

        <section aria-live="polite" className={busy || result || left === 0 ? "mt-10" : undefined}>
          {busy && <p className="text-sm text-muted-foreground">Reading the blockchain. This usually takes a few seconds.</p>}
          {result?.kind === "transaction" && <AnswerCard key={run} link={link} name={name} networks={networks} answer={result.answer} />}
          {result?.kind === "wallet" && <WalletResult key={run} link={link} name={name} address={result.address} networks={result.networks} />}
          {result?.kind === "contract" && <ContractResult key={run} link={link} name={name} check={result.check} />}
          {plans && result && result.kind !== "contract" && left !== 0 && (
            <p className="mt-5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
              <Globe aria-hidden className="size-4 shrink-0" /> Want customers to get this answer themselves?
              <a href="#plans" className={`rounded font-medium text-[var(--desk-link)] underline-offset-4 hover:underline ${RING}`}>See the public page</a>
            </p>
          )}
          {left === 0 && !busy && <LimitReached daily={daily} />}
        </section>

        {contracts.length > 0 && <ContractList name={name} contracts={contracts} source={contractsSource} checkedOn={contractsCheckedOn} many={networks.length > 1} />}
        {plans && <Plans name={name} daily={daily} />}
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
              <dd className="mt-1.5">How often the page is used, on which network, and what kind of answer it gave. We don&rsquo;t save the wallets, transactions or messages you paste in. Everything shown is public blockchain data.</dd>
            </div>
            <div>
              <dt className="flex items-center gap-2 font-medium text-foreground"><ShieldCheck aria-hidden className="size-4" /> Stay safe</dt>
              <dd className="mt-1.5">This page never asks you to connect a wallet or sign anything. Never ask a customer for their recovery phrase or private key.</dd>
            </div>
          </dl>
          <div className="mt-10 flex flex-col gap-4 border-t border-border pt-6 sm:flex-row sm:items-center sm:justify-between">
            <a href="https://txid.support" target="_blank" rel="noreferrer noopener" className={`flex shrink-0 items-center gap-2 rounded text-foreground ${RING}`}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/brand/txid-icon-128.png" alt="" width={24} height={24} className="size-6" />
              <span><span className="desk-display font-semibold">TxID</span> <span className="text-muted-foreground">The support layer for on-chain finance</span></span>
            </a>
            <a href="mailto:team@txid.support" className="font-medium text-foreground underline-offset-4 hover:underline">team@txid.support</a>
          </div>
          <p className="mt-3">Made for {name} by TxID. This isn&rsquo;t an official {name} website. If something is missing or wrong, email us.</p>
        </div>
      </footer>
    </div>
  )
}
