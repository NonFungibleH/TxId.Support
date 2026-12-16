import { openDesk, recordDeskEvent } from "@/lib/desk/store"
import { explainTransaction, lookup, pulse } from "@/lib/desk/lookup"
import { eventFor } from "@/lib/desk/outcome"
import { clientIp, rateLimit } from "@/lib/rate-limit"
import { DESK_LIMITS } from "@/lib/limits"
import { log } from "@/lib/logger"

export const dynamic = "force-dynamic"
export const maxDuration = 60

/**
 * POST /api/desk/{link}: everything a support desk page asks for.
 *   { "look": "<pasted text>" }                  a wallet's history, or one transaction
 *   { "explain": "0x…", "chain": "0xa86a" }      why one failed, from the history list
 *   { "copied": true }                           a reply was copied, counted only
 *   { "pulse": true }                            are its networks making blocks, not counted
 *
 * The link is the credential, so an unknown one gets the same 404 as a disabled
 * one. No AI is called anywhere on this path: it costs chain reads and nothing
 * else, and those are what the limits protect.
 */
const HASH_RE = /^0x[0-9a-fA-F]{64}$/

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" },
  })

export async function POST(request: Request, { params }: { params: { link: string } }) {
  try {
    // Before the link is checked, so guessing at links is limited too.
    const ip = clientIp(request)
    const perIp = await rateLimit(`desk:ip:${ip}`, DESK_LIMITS.perIp, DESK_LIMITS.windowMs, { degradedLimit: DESK_LIMITS.perIp / 2 })
    if (!perIp.allowed) return json({ error: "That's a lot of lookups in a short time. Please wait a minute." }, 429)

    const opened = await openDesk(params.link)
    if (!opened) return json({ error: "This page isn't available any more. Ask TxID for a new link." }, 404)
    const { desk, operator } = opened

    const [perDesk, all] = await Promise.all([
      rateLimit(`desk:${desk.id}`, DESK_LIMITS.perDesk, DESK_LIMITS.windowMs),
      rateLimit("desk:all", DESK_LIMITS.all, DESK_LIMITS.windowMs),
    ])
    if (!perDesk.allowed || !all.allowed) return json({ error: "That's a lot of lookups in a short time. Please wait a minute." }, 429)

    const body = (await request.json().catch(() => null)) as { look?: unknown; explain?: unknown; chain?: unknown; copied?: unknown; pulse?: unknown } | null

    if (body?.copied === true) {
      await recordDeskEvent(desk, operator, { kind: "reply_copied", outcome: "copied" })
      return json({ ok: true })
    }

    if (body?.pulse === true) return json({ pulse: await pulse(desk) })

    if (typeof body?.explain === "string") {
      if (!HASH_RE.test(body.explain) || typeof body.chain !== "string" || !desk.chains.includes(body.chain)) return json({ error: "That transaction can't be looked up here." }, 400)
      // Not recorded: it is the second half of the wallet lookup already counted.
      return json({ answer: await explainTransaction(body.explain, { chains: [body.chain], contracts: desk.contracts }) })
    }

    if (typeof body?.look !== "string") return json({ error: "Nothing was pasted in." }, 400)
    const result = await lookup(body.look, desk)
    const event = eventFor(result)
    if (event) await recordDeskEvent(desk, operator, event)
    return json({ result })
  } catch (err) {
    log.error("desk.failed", err)
    return json({ error: "Something went wrong on our side. Please try again in a minute." }, 500)
  }
}
