import { COPIED, finishAsk, LIMITED, leftThisMonth, OPENED, openDesk, recordDeskEvent, startAsk } from "@/lib/desk/store"
import { explainTransaction, lookup, pulse } from "@/lib/desk/lookup"
import { answerEvent, eventFor } from "@/lib/desk/outcome"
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
 *   { "pulse": true, "opened": true }            are its networks making blocks, and the page was opened
 *
 * The link is the credential, so an unknown one gets the same 404 as a disabled
 * one. No AI is called anywhere on this path: it costs chain reads and nothing
 * else, and those are what the limits protect. Each page also has a number of
 * lookups a month. Our own example doesn't use one up.
 */
const HASH_RE = /^0x[0-9a-fA-F]{64}$/

const PAUSED = "This page has been used far more than usual this month, so it's paused. Email team@txid.support and we'll switch it back on."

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

    const body = (await request.json().catch(() => null)) as { look?: unknown; explain?: unknown; chain?: unknown; copied?: unknown; pulse?: unknown; opened?: unknown } | null

    if (body?.copied === true) {
      await recordDeskEvent(desk, operator, COPIED)
      return json({ ok: true })
    }

    if (body?.pulse === true) {
      const [now] = await Promise.all([pulse(desk), body.opened === true ? recordDeskEvent(desk, operator, OPENED) : null])
      return json({ pulse: now })
    }

    const began = Date.now()
    if (typeof body?.explain === "string") {
      if (!HASH_RE.test(body.explain) || typeof body.chain !== "string" || !desk.chains.includes(body.chain)) return json({ error: "That transaction can't be looked up here." }, 400)
      const asked = await startAsk(desk, operator, "detail")
      if (asked.over) return json({ error: PAUSED }, 429)
      const answer = await explainTransaction(body.explain, { chains: [body.chain], contracts: desk.contracts })
      // Not a lookup of its own: it is the second half of the wallet already counted.
      await finishAsk(asked, desk, operator, answerEvent("detail", answer), Date.now() - began)
      return json({ answer })
    }

    if (typeof body?.look !== "string") return json({ error: "Nothing was pasted in." }, 400)
    const example = desk.example !== null && body.look.trim() === desk.example
    const left = await leftThisMonth(desk, operator)
    if (left === 0 && !example) {
      await recordDeskEvent(desk, operator, LIMITED)
      return json({ left })
    }
    const asked = await startAsk(desk, operator, example ? "example" : "transaction")
    if (asked.over) return json({ error: PAUSED }, 429)
    const result = await lookup(body.look, desk)
    const event = eventFor(result)
    await finishAsk(asked, desk, operator, event && example ? { ...event, kind: "example" } : event, Date.now() - began)
    const charged = event !== null && !example && event.outcome !== "unanswered"
    return json({ result, left: left === null ? null : left - (charged ? 1 : 0) })
  } catch (err) {
    log.error("desk.failed", err)
    return json({ error: "Something went wrong on our side. Please try again in a minute." }, 500)
  }
}
