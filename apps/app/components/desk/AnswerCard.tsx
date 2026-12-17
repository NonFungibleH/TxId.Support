"use client"

import { useState } from "react"
import { AlertTriangle, Check, CheckCircle2, Clock, Copy, ExternalLink, HelpCircle, XCircle } from "lucide-react"
import type { DeskAnswer } from "@/lib/desk/types"
import { ask } from "./ask"
import { BUTTON, MONO } from "./words"

const LOOK = {
  failed: { icon: XCircle, tone: "text-[var(--desk-bad)]", label: "Failed" },
  succeeded: { icon: CheckCircle2, tone: "text-[var(--desk-good)]", label: "Went through" },
  pending: { icon: Clock, tone: "text-[var(--desk-warn)]", label: "Waiting" },
  not_found: { icon: HelpCircle, tone: "text-muted-foreground", label: "Not found" },
  unknown: { icon: AlertTriangle, tone: "text-[var(--desk-warn)]", label: "Not checked" },
} as const

export function when(iso: string | null): string {
  if (!iso) return "Date not available"
  return new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })
}

/** Words ready to send, which the support person can change first. */
export function ReplyBox({ id, link, text }: { id: string; link: string; text: string }) {
  const [reply, setReply] = useState(text)
  const [copied, setCopied] = useState<"idle" | "done" | "blocked">("idle")

  async function copy() {
    try {
      await navigator.clipboard.writeText(reply)
    } catch {
      setCopied("blocked")
      return
    }
    setCopied("done")
    setTimeout(() => setCopied("idle"), 2000)
    void ask(link, { copied: true })
  }

  return (
    <div className="rounded-xl border border-[var(--desk-tint-border)] bg-[var(--desk-tint)] p-4">
      <div className="mb-2 flex items-center justify-between gap-3">
        <label htmlFor={`reply-${id}`} className="text-sm font-medium">Reply to your customer</label>
        <button type="button" onClick={() => void copy()} className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold ${BUTTON}`}>
          {copied === "done" ? <><Check aria-hidden className="size-3.5" /> Copied</> : <><Copy aria-hidden className="size-3.5" /> Copy</>}
        </button>
      </div>
      <textarea
        id={`reply-${id}`}
        value={reply}
        onChange={e => setReply(e.target.value)}
        rows={Math.min(10, Math.max(4, Math.ceil(reply.length / 68) + 1))}
        className="max-h-[70vh] w-full resize-y rounded-lg border-0 bg-transparent [field-sizing:content] p-0 text-sm leading-relaxed outline-none focus:ring-0"
      />
      {copied === "blocked" && <p role="alert" className="mt-1 text-sm text-[var(--desk-bad)]">Your browser blocked copying. Select the text and copy it yourself.</p>}
    </div>
  )
}

/** The reason and the reply: the body of every answer on the page. */
export function AnswerBody({ link, answer }: { link: string; answer: DeskAnswer }) {
  return (
    <div>
      <p className="text-balance font-semibold">{answer.title}</p>
      <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{answer.why}</p>
      {answer.reply !== null && <div className="mt-4"><ReplyBox id={answer.hash} link={link} text={answer.reply} /></div>}

      {answer.code && answer.outcome === "failed" && (
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer text-muted-foreground hover:text-foreground">Technical detail</summary>
          <dl className="mt-2 grid grid-cols-[auto,1fr] gap-x-4 gap-y-1 text-muted-foreground">
            <dt>Code</dt><dd className={`${MONO} text-foreground`}>{answer.code}</dd>
            {answer.technical && <><dt>Returned</dt><dd className={`break-words ${MONO} text-foreground`}>{answer.technical}</dd></>}
            <dt>Transaction</dt><dd className={`break-all ${MONO} text-foreground`}>{answer.hash}</dd>
          </dl>
        </details>
      )}
    </div>
  )
}

/** A single transaction, when that is what was pasted in. */
export function AnswerCard({ link, name, answer }: { link: string; name: string; answer: DeskAnswer }) {
  const look = LOOK[answer.outcome]
  const Icon = look.icon
  return (
    <article className="rounded-2xl border border-border bg-card p-5 sm:p-6">
      <header className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        <span className={`inline-flex items-center gap-1.5 font-semibold ${look.tone}`}><Icon aria-hidden className="size-4" />{answer.quiet ? "Refused, but shown as successful" : look.label}</span>
        {answer.action && <span className="font-medium">{answer.action}</span>}
        {answer.chainName && <span className="text-muted-foreground">{answer.chainName}</span>}
        {answer.url && (
          <a href={answer.url} target="_blank" rel="noreferrer noopener" className="ml-auto inline-flex items-center gap-1 text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
            View transaction <ExternalLink aria-hidden className="size-3.5" />
          </a>
        )}
      </header>
      {answer.otherNetwork && (
        <p className="mb-4 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm">
          This one is on {answer.chainName}, which isn&rsquo;t a network we have down for {name}. The customer may have been on the wrong network.
        </p>
      )}
      <AnswerBody link={link} answer={answer} />
    </article>
  )
}
