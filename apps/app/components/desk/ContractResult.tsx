"use client"

import { BadgeCheck, FileQuestion } from "lucide-react"
import type { DeskContractCheck } from "@/lib/desk/types"
import { ReplyBox } from "./AnswerCard"
import { MONO, list } from "./words"

/** "Is this address really theirs?" A yes is certain. Anything else is never called a fake. */
export function ContractResult({ link, name, check }: { link: string; name: string; check: DeskContractCheck }) {
  const yes = check.known.length > 0
  const what = [...new Set(check.known.map(k => k.name))].join(" and ")
  return (
    <article className="rounded-2xl border border-border bg-card p-5 sm:p-6">
      <div className="flex items-start gap-3">
        {yes ? <BadgeCheck aria-hidden className="mt-0.5 size-5 shrink-0 text-[var(--desk-good)]" /> : <FileQuestion aria-hidden className="mt-0.5 size-5 shrink-0 text-[var(--desk-warn)]" />}
        <div className="min-w-0 flex-1">
          <h2 className="desk-display text-balance text-xl font-semibold">
            {yes ? `Yes, this is ${name}'s ${what}` : check.haveList ? `This contract isn't on the ${name} list we hold` : "This is a contract, not a customer's wallet"}
          </h2>
          <p className={`mt-1 break-all ${MONO} text-sm text-muted-foreground`}>{check.address}</p>
          {yes ? (
            <p className="mt-2 text-sm text-muted-foreground">On {list(check.known.map(k => k.chainName))}. It matches the contract list below, character for character.</p>
          ) : (
            <>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                {check.haveList
                  ? <>Please don&rsquo;t tell a customer it&rsquo;s safe until your team has checked. It may be another app&rsquo;s contract, or one of yours we don&rsquo;t have yet. Found on {list(check.foundOn)}.</>
                  : <>Found on {list(check.foundOn)}. Ask the customer for their own wallet address, or the link to the transaction.</>}
              </p>
              <p className="mt-2 text-sm text-muted-foreground">If the customer uses a shared or smart wallet, such as Safe, paste the transaction link instead.</p>
            </>
          )}
        </div>
      </div>
      {check.reply && <div className="mt-4"><ReplyBox id={check.address} link={link} text={check.reply} /></div>}
    </article>
  )
}
