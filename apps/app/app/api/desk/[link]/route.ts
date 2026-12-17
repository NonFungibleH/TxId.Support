import { createHash } from "node:crypto"
import { COPIED, finishAsk, LIMITED, OPENED, openDesk, recordDeskEvent, startAsk } from "@/lib/desk/store"
import { explainTransaction, lookup, pulse, tellAll } from "@/lib/desk/lookup"
import { answerEvent, eventFor, toldEvent } from "@/lib/desk/outcome"
import { LAST } from "@/lib/desk/recent"
import { clientIp, rateLimit } from "@/lib/rate-limit"
import { DESK_LIMITS } from "@/lib/limits"
import { log } from "@/lib/logger"

export const dynamic = "force-dynamic"
export const maxDuration = 60

/**
 * POST /api/desk/{link}: everything a support desk page asks for.
 *   { "look": "<pasted text>" }                  a wallet's history, or one transaction
 *   { "explain": "0x…", "chain": "0xa86a" }      why one failed, from the history list
 *   { "tell": [{ "hash": "0x…" }], "chain": … }  what up to ten that worked did, read together.
 *                                                "patient": true for the ones it left out the first time
 *   { "copied": true }                           a reply was copied, counted only
 *   { "pulse": true, "opened": true }            are its networks making blocks, and the page was opened
 *
 * The link is the credential, so an unknown one gets the same 404 as a disabled
 * one. No AI is called anywhere on this path: it costs chain reads and nothing
 * else, and those are what the limits protect. Each page also has a number of
 * lookups a month. Our own example doesn't use one up.
 */
const HASH_RE = /^0x[0-9a-fA-F]{64}$/

/** A function's own name, and nothing else a page might be sent. */
const METHOD_RE = /^[A-Za-z0-9_]{1,80}$/

function toTell(v: unknown): { hash: string; method?: string }[] | null {
  if (!Array.isArray(v) || v.length === 0 || v.length > LAST) return null
  const out = (v as { hash?: unknown; method?: unknown }[]).map(t => ({
    hash: String(t?.hash), ...(typeof t?.method === "string" && METHOD_RE.test(t.method) ? { method: t.method } : {}),
  }))
  return out.every(t => HASH_RE.test(t.hash)) ? out : null
}

/**
 * Finish the usage row after the answer has gone. Vercel keeps the function
 * alive for it. Anywhere else there is nobody to ask, so it is waited for.
 */
async function afterwards(work: Promise<void>): Promise<void> {
  const vercel = (globalThis as unknown as Record<symbol, { get?: () => { waitUntil?: (p: Promise<unknown>) => void } | undefined } | undefined>)[Symbol.for("@vercel/request-context")]?.get?.()
  if (vercel?.waitUntil) vercel.waitUntil(work)
  else await work
}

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
    // Counted by a fingerprint: the link itself is the key to the page, and belongs in one place.
    const page = createHash("sha256").update(params.link).digest("hex").slice(0, 16)
    const [perIp, perDesk] = await Promise.all([
      rateLimit(`desk:ip:${ip}`, DESK_LIMITS.perIp, DESK_LIMITS.windowMs, { degradedLimit: DESK_LIMITS.perIp / 2 }),
      rateLimit(`desk:page:${page}`, DESK_LIMITS.perDesk, DESK_LIMITS.windowMs),
    ])
    if (!perIp.allowed || !perDesk.allowed) return json({ error: "That's a lot of lookups in a short time. Please wait a minute." }, 429)

    const opened = await openDesk(params.link)
    if (!opened) return json({ error: "This page isn't available any more. Ask TxID for a new link." }, 404)
    const { desk, operator } = opened

    const all = await rateLimit("desk:all", DESK_LIMITS.all, DESK_LIMITS.windowMs)
    if (!all.allowed) return json({ error: "That's a lot of lookups in a short time. Please wait a minute." }, 429)

    const body = (await request.json().catch(() => null)) as { look?: unknown; explain?: unknown; tell?: unknown; patient?: unknown; chain?: unknown; copied?: unknown; pulse?: unknown; opened?: unknown } | null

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
      await afterwards(finishAsk(asked, desk, operator, answerEvent("detail", answer), Date.now() - began))
      return json({ answer })
    }

    if (body?.tell !== undefined) {
      const txs = toTell(body.tell)
      if (!txs || typeof body.chain !== "string" || !desk.chains.includes(body.chain)) return json({ error: "Those transactions can't be looked up here." }, 400)
      const asked = await startAsk(desk, operator, "detail")
      if (asked.over) return json({ error: PAUSED }, 429)
      const answers = await tellAll(txs, body.chain, desk, body.patient === true)
      await afterwards(finishAsk(asked, desk, operator, toldEvent(answers, body.chain), Date.now() - began))
      return json({ answers })
    }

    if (typeof body?.look !== "string") return json({ error: "Nothing was pasted in." }, 400)
    const example = desk.example !== null && body.look.trim() === desk.example
    const asked = await startAsk(desk, operator, example ? "example" : "transaction")
    const { left } = asked
    if (left === 0 && !example) {
      await finishAsk(asked, desk, operator, LIMITED)
      return json({ left })
    }
    if (asked.over) return json({ error: PAUSED }, 429)
    const result = await lookup(body.look, desk)
    const event = eventFor(result)
    await afterwards(finishAsk(asked, desk, operator, event && example ? { ...event, kind: "example" } : event, Date.now() - began))
    const charged = event !== null && !example && event.outcome !== "unanswered"
    return json({ result, left: left === null ? null : left - (charged ? 1 : 0) })
  } catch (err) {
    log.error("desk.failed", err)
    return json({ error: "Something went wrong on our side. Please try again in a minute." }, 500)
  }
}
