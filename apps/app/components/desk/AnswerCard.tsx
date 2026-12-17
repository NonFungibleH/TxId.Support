"use client"

import { useState } from "react"
import { AlertTriangle, Check, CheckCircle2, Clock, Copy, ExternalLink, HelpCircle, XCircle } from "lucide-react"
import type { DeskAnswer } from "@/lib/desk/types"
import { ask } from "./ask"
import { Movements, Story } from "./Story"
import { BUTTON, MONO, RING, list } from "./words"

const LOOK = {
  failed: { icon: XCircle, tone: "text-[var(--desk-bad)]", band: "border-[var(--desk-bad-line)] bg-[var(--desk-bad-tint)]", label: "Failed" },
  succeeded: { icon: CheckCircle2, tone: "text-[var(--desk-good)]", band: "border-[var(--desk-good-line)] bg-[var(--desk-good-tint)]", label: "Went through" },
  pending: { icon: Clock, tone: "text-[var(--desk-warn)]", band: "border-[var(--desk-warn-line)] bg-[var(--desk-warn-tint)]", label: "Waiting" },
  not_found: { icon: HelpCircle, tone: "text-muted-foreground", band: "border-border", label: "Not found" },
  unknown: { icon: AlertTriangle, tone: "text-[var(--desk-warn)]", band: "border-[var(--desk-warn-line)] bg-[var(--desk-warn-tint)]", label: "Not checked" },
} as const

export function when(iso: string | null): string {
  if (!iso) return "Date not available"
  return new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })
}

/** `onBlocked`: the browser refused, so the words have to be on screen to select by hand. */
export function CopyReply({ link, text, label = "Copy", onBlocked }: { link: string; text: string; label?: string; onBlocked: () => void }) {
  const [copied, setCopied] = useState(false)

  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      onBlocked()
      return
    }
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
    void ask(link, { copied: true })
  }

  return (
    <button type="button" onClick={() => void copy()} className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold ${BUTTON}`}>
      {copied ? <><Check aria-hidden className="size-3.5" /> Copied</> : <><Copy aria-hidden className="size-3.5" /> {label}</>}
    </button>
  )
}

/** Words ready to send, which the support person can change first. */
export function ReplyBox({ id, link, text, good = false }: { id: string; link: string; text: string; good?: boolean }) {
  const [reply, setReply] = useState(text)
  const [blocked, setBlocked] = useState(false)

  return (
    <div className={`rounded-xl border p-4 ${good ? "border-[var(--desk-good-line)] bg-[var(--desk-good-tint)]" : "border-[var(--desk-brand-line)] bg-[var(--desk-brand-tint)]"}`}>
      <div className="mb-2 flex items-center justify-between gap-3">
        <label htmlFor={`reply-${id}`} className="text-sm font-medium">Reply to your customer</label>
        <CopyReply link={link} text={reply} onBlocked={() => setBlocked(true)} />
      </div>
      <textarea
        id={`reply-${id}`}
        value={reply}
        onChange={e => setReply(e.target.value)}
        rows={Math.min(10, Math.max(4, Math.ceil(reply.length / 68) + 1))}
        className="max-h-[70vh] w-full resize-y rounded-lg border-0 bg-transparent [field-sizing:content] p-0 text-sm leading-relaxed outline-none focus:ring-0"
      />
      {blocked && <p role="alert" className="mt-1 text-sm text-[var(--desk-bad)]">Your browser blocked copying. Select the text and copy it yourself.</p>}
    </div>
  )
}

export function Fix({ text }: { text: string }) {
  return <p className="max-w-prose leading-relaxed"><span className="font-semibold">How to fix it:</span> {text}</p>
}

/** What happened and the reply: the body of every answer on the page. */
export function AnswerBody({ link, answer, big = false }: { link: string; answer: DeskAnswer; big?: boolean }) {
  const { story } = answer
  const code = answer.code && answer.outcome === "failed"
  return (
    <div>
      <p className={`desk-display text-balance font-semibold ${big ? "text-xl sm:text-2xl" : "text-lg"}`}>{answer.title}</p>
      <p className="mt-1.5 max-w-prose leading-relaxed text-muted-foreground">{answer.why}</p>
      {answer.fix && <div className="mt-3"><Fix text={answer.fix} /></div>}
      {story && <Story story={story} when={when(story.at)} />}
      {answer.reply !== null && <div className="mt-5"><ReplyBox id={answer.hash} link={link} text={answer.reply} good={answer.outcome === "succeeded" && !answer.otherNetwork} /></div>}

      {(code || (story && story.moves.length > 0)) && (
        <div className="mt-4 space-y-3">
          {story && <Movements story={story} />}
          {code && (
            <details className="text-sm">
              <summary className={`w-fit cursor-pointer rounded text-muted-foreground hover:text-foreground ${RING}`}>Technical detail</summary>
              <dl className="mt-2 grid grid-cols-[auto,1fr] gap-x-4 gap-y-1 text-muted-foreground">
                <dt>Code</dt><dd className={`${MONO} text-foreground`}>{answer.code}</dd>
                {answer.technical && <><dt>Returned</dt><dd className={`break-words ${MONO} text-foreground`}>{answer.technical}</dd></>}
                <dt>Transaction</dt><dd className={`break-all ${MONO} text-foreground`}>{answer.hash}</dd>
              </dl>
            </details>
          )}
        </div>
      )}
    </div>
  )
}

/** A single transaction, when that is what was pasted in. */
export function AnswerCard({ link, name, networks, answer }: { link: string; name: string; networks: string[]; answer: DeskAnswer }) {
  const look = LOOK[answer.outcome]
  const Icon = look.icon
  const looked = networks.length > 4 ? `any of the ${networks.length} networks we have for ${name}` : networks.length > 1 ? `${list(networks).replace(/ and (?=[^ ]+$)/, " or ")}` : networks[0]
  return (
    <article className="overflow-hidden rounded-2xl border border-border bg-card">
      <header className={`flex flex-wrap items-center gap-x-3 gap-y-1 border-b px-5 py-3.5 text-sm sm:px-6 ${look.band}`}>
        <span className={`inline-flex items-center gap-1.5 font-semibold ${look.tone}`}><Icon aria-hidden className="size-4" />{answer.quiet ? "Refused, but shown as successful" : look.label}</span>
        {answer.action && <span className="font-medium">{answer.action}</span>}
        {answer.chainName && <span className="text-muted-foreground">{answer.chainName}</span>}
        {answer.url && (
          <a href={answer.url} target="_blank" rel="noreferrer noopener" className={`ml-auto inline-flex items-center gap-1 rounded text-muted-foreground underline-offset-4 hover:text-foreground hover:underline ${RING}`}>
            View transaction <ExternalLink aria-hidden className="size-3.5" />
          </a>
        )}
      </header>
      <div className="p-5 sm:p-6">
        {answer.otherNetwork && (
          <p className="mb-5 rounded-lg border border-[var(--desk-warn-line)] bg-[var(--desk-warn-tint)] px-3 py-2 text-sm">
            <strong className="font-semibold">We found this on {answer.chainName}.</strong> It isn&rsquo;t on {looked}. The customer may have used the wrong network, or sent you a different transaction by mistake.
          </p>
        )}
        <AnswerBody link={link} answer={answer} big />
      </div>
    </article>
  )
}
