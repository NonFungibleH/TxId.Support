import type { DeskEvent } from "./store"
import type { DeskAnswer, DeskLookup } from "./types"

/** What came back, for our own counts. The labels are in usage.ts. */
export type DeskResult = "failed" | "refused" | "worked" | "waiting" | "missing" | "silent" | "other_network" | "clean" | "ours" | "unlisted"

const RESULT: Record<DeskAnswer["outcome"], DeskResult> = { failed: "failed", succeeded: "worked", pending: "waiting", not_found: "missing", unknown: "silent" }

export function answerEvent(kind: "transaction" | "detail", a: DeskAnswer): DeskEvent {
  return {
    kind, outcome: a.outcome === "unknown" ? "unanswered" : a.outcome === "not_found" ? "nothing_found" : "explained",
    result: a.otherNetwork ? "other_network" : a.quiet ? "refused" : RESULT[a.outcome], chain: a.chain,
    code: a.outcome === "failed" ? a.code : null,
  }
}

/** A list of them, told together: one row, since it is one request and the team asked one thing. */
export const toldEvent = (answers: DeskAnswer[], chain: string): DeskEvent => ({
  kind: "detail", outcome: answers.length ? "explained" : "unanswered", result: answers.length ? "worked" : "silent", chain, code: null,
})

/** What a lookup counts as. Null for a mistyped paste, which is not a use. */
export function eventFor(r: DeskLookup): DeskEvent | null {
  if (r.kind === "invalid") return null
  if (r.kind === "transaction") return answerEvent("transaction", r.answer)
  if (r.kind === "contract") {
    const ours = r.check.known.length > 0
    return { kind: "contract", outcome: ours ? "explained" : "nothing_found", result: ours ? "ours" : "unlisted", chain: null, code: null }
  }
  // The network is only said when there is one it can have been about.
  const only = (ns: typeof r.networks) => (ns.length === 1 ? ns[0]!.chain : null)
  const bad = r.networks.filter(n => n.failed > 0)
  if (bad.length) return { kind: "wallet", outcome: "explained", result: "failed", chain: only(bad), code: null }
  const chain = only(r.networks) ?? only(r.networks.filter(n => n.checked > 0))
  // Any silent or partly read network leaves the question open, even if others came back clean.
  const whole = r.networks.every(n => n.status === "read" && !n.behind)
  return { kind: "wallet", outcome: whole ? "nothing_found" : "unanswered", result: whole ? "clean" : "silent", chain, code: null }
}
