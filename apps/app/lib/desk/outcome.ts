import type { DeskEvent } from "./store"
import type { DeskLookup } from "./types"

/** What a lookup counts as. Null for a mistyped paste, which is not a use. */
export function eventFor(r: DeskLookup): DeskEvent | null {
  if (r.kind === "invalid") return null
  if (r.kind === "transaction") {
    const o = r.answer.outcome
    return { kind: "transaction", outcome: o === "unknown" ? "unanswered" : o === "not_found" ? "nothing_found" : "explained" }
  }
  if (r.kind === "contract") return { kind: "contract", outcome: r.check.known.length > 0 ? "explained" : "nothing_found" }
  if (r.networks.some(n => n.failed > 0)) return { kind: "wallet", outcome: "explained" }
  // Any silent or partly read network leaves the question open, even if others came back clean.
  return { kind: "wallet", outcome: r.networks.every(n => n.status === "read" && !n.behind) ? "nothing_found" : "unanswered" }
}
