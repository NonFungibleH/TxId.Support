import type { Signal, TxStory } from "@txid/blockchain"
import { deskChain } from "./chains"
import type { DeskAmount, DeskFact, DeskStory } from "./types"

/**
 * The words for what a transaction did. Plain arithmetic and wording: nothing
 * here asks the network anything, so every sentence can be tested.
 *
 * The customer's side is worked out from what left and entered their wallet,
 * never from what the contract says it did. The events only choose the verb.
 */
export type Kind =
  | "swap" | "add" | "remove" | "supply" | "withdraw" | "borrow" | "repay" | "claim"
  | "bridge" | "send" | "approve" | "revoke" | "wrap" | "elsewhere" | "ask" | "vote" | "unvote" | "collateral" | "uncollateral" | "none" | "others" | "other"

export interface Telling {
  kind: Kind
  /** "Swap", for the top of the card. Null when there is no honest one-word name. */
  action: string | null
  title: string
  why: string
  reply: string
  story: DeskStory
}

export interface Context {
  /** The called function, when it could be named. */
  method: string | null
  /** Dollars per token at the time. "coin" is the network's own. */
  prices: Map<string, number>
  /** The protocol's own name for an address, when it is on their list. */
  nameOf: (address: string) => string | null
  addressUrl: (address: string) => string | null
  tokenUrl: (address: string) => string | null
  /** The explorer's page for the transaction. */
  url: string | null
}

const COIN = "coin"
const MOVES_SHOWN = 12
/** Some lenders give borrowers a token that stands for the debt. It isn't money they received. */
const DEBT = /^(variable|stable)Debt/

export const shortAddress = (a: string) => (a.length > 14 ? `${a.slice(0, 6)}…${a.slice(-4)}` : a)
const commas = (whole: string) => whole.replace(/\B(?=(\d{3})+$)/g, ",")
const trim = (s: string) => (s.includes(".") ? s.replace(/\.?0*$/, "") : s)

/** A whole-number amount in the token's smallest unit, as people write it. Cut short, never rounded up. */
export function amountText(raw: string, decimals: number, full = false): string {
  const s = raw.padStart(decimals + 1, "0")
  const whole = s.slice(0, s.length - decimals), frac = decimals ? s.slice(-decimals) : ""
  if (full) return trim(`${commas(whole)}.${frac}`)
  if (whole !== "0") return trim(`${commas(whole)}.${frac.slice(0, whole.length > 3 ? 2 : 4)}`)
  const first = frac.search(/[1-9]/)
  if (first < 0) return "0"
  return first > 9 ? "less than 0.0000000001" : trim(`0.${frac.slice(0, first + 4)}`)
}

const number = (n: number) => n.toLocaleString("en-US", { maximumSignificantDigits: 5 })
function dollars(n: number): string {
  if (n < 0.01) return "under $0.01"
  return n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: n >= 10_000 ? 0 : 2 })
}

/** "17 December 2026 at 13:52 UTC": the customer may be anywhere, so the zone is said. */
const inUtc = (iso: string) => {
  const d = new Date(iso)
  return `${d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })} at ${d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "UTC" })} UTC`
}

function join(parts: string[]): string {
  if (parts.length > 3) return `${parts.slice(0, 2).join(", ")} and ${parts.length - 2} more tokens`
  return parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`
}

/** What the function's name says, for contracts whose events we don't know. */
function fromMethod(method: string | null): Signal | "claim" | null {
  const m = (method ?? "").replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase()
  if (/(^|_)(add|increase)_liquidity/.test(m)) return "add"
  if (/(^|_)(remove|decrease)_liquidity/.test(m)) return "remove"
  if (/(^|_)(claim|harvest|get_reward|collect_fees)/.test(m)) return "claim"
  if (/swap|(^|_)exact_(input|output)|(^|_)trade(_|$)/.test(m)) return "swap"
  if (/^borrow/.test(m)) return "borrow"
  if (/^repay/.test(m)) return "repay"
  if (/^(withdraw|redeem|unstake|unlock)/.test(m)) return "withdraw"
  if (/^(supply|deposit|lend|stake|lock)/.test(m)) return "supply"
  return null
}

interface Held { token: string; raw: bigint; id?: string }

/** What one address gained and lost, token by token. */
function changes(s: TxStory, who: string): Held[] {
  const by = new Map<string, Held>()
  const add = (token: string, raw: bigint, id?: string) => {
    const key = token + (id ?? "")
    by.set(key, { token, raw: (by.get(key)?.raw ?? 0n) + raw, ...(id ? { id } : {}) })
  }
  for (const m of s.moves) {
    if (m.from === who) add(m.token, -BigInt(m.amount), m.id)
    if (m.to === who) add(m.token, BigInt(m.amount), m.id)
  }
  return [...by.values()].filter(h => h.raw !== 0n)
}

const LENDING: readonly Signal[] = ["supply", "withdraw", "borrow", "repay"]

/** Replies that name only what arrived, or only what left. The rest name both. */
const NAMES_IN: readonly Kind[] = ["withdraw", "remove", "borrow", "claim"]
const NAMES_OUT: readonly Kind[] = ["add", "repay", "ask"]

/** Contracts many apps share, at the same address on nearly every network. Names from their verified source. */
const WELL_KNOWN: Record<string, string> = {
  "0x000000000022d473030f116ddee9f6b43ac78ba3": "Permit2",
  "0x0000000000001ff3684f28c67538d4d072c22734": "0x AllowanceHolder",
}

/** The ones that move nothing, and were never meant to. `on` is the contract's name on the protocol's own list. */
export function setting(s: TxStory, method: string | null, on: string | null): Kind | null {
  if (s.signals.includes("collateral_on")) return "collateral"
  if (s.signals.includes("collateral_off")) return "uncollateral"
  if (/^(vote|submitVotes|castVote)/.test(method ?? "")) return "vote"
  // "reset" could be anything, so only where the contract is known to be for voting.
  return /^reset(Votes)?$/.test(method ?? "") && /\bvot/i.test(on ?? "") ? "unvote" : null
}

function kindOf(s: TxStory, method: string | null, out: Held[], into: Held[], on: string | null): Kind {
  const has = (x: Signal) => s.signals.includes(x)
  const lending = LENDING.filter(has)
  if (!out.length && !into.length) {
    if (s.approval) return s.approval.amount === "0" ? "revoke" : "approve"
    // Tokens moved, and none were the sender's: usually an app sending for its customer.
    return s.moves.length ? "others" : setting(s, method, on) ?? "none"
  }
  // Paid out of a pool share on the way, or not, a claim is what they did.
  if (fromMethod(method) === "claim" && into.length && !out.length) return "claim"
  // A numbered receipt for the request isn't the money.
  if (/^(request|queue|initiate)_?(unlock|unstake|withdraw|redeem|redemption)/i.test(method ?? "") && out.length && into.every(h => h.id)) return "ask"
  if (has("bridge") && out.length && !into.length) return "bridge"
  // Moving between pools does both, and neither word is the whole of it.
  if (has("add") !== has("remove")) {
    if (has("add") && out.length) return "add"
    if (has("remove") && into.length) return "remove"
  }
  if (has("swap") && !lending.length && !has("add") && !has("remove")) {
    if (out.length && into.length) return "swap"
    if (out.length && s.coin !== null) return "elsewhere"
  }
  if (lending.length === 1 && !has("swap")) {
    const l = lending[0]!
    if (l === "supply" || l === "repay" ? out.length : into.length) return l as Kind
  }
  if (!s.signals.length) {
    const wrapping = out.length === 1 && into.length === 1 && [out[0]!.token, into[0]!.token].sort().join() === [COIN, s.wrapped].sort().join()
    if (wrapping) return "wrap"
    if (out.length === 1 && !into.length && (s.selector === null || s.selector === "0xa9059cbb" || /^transfer/.test(method ?? ""))) return "send"
    const said = fromMethod(method)
    if (said === "swap" && out.length && into.length) return "swap"
    if ((said === "add" || said === "supply" || said === "repay") && out.length) return said
    if ((said === "remove" || said === "withdraw" || said === "borrow") && into.length) return said
  }
  return "other"
}

const ACTION: Partial<Record<Kind, string>> = {
  swap: "Swap", elsewhere: "Swap", add: "Added liquidity", remove: "Removed liquidity", supply: "Deposit", withdraw: "Withdrawal", borrow: "Borrow",
  repay: "Repayment", claim: "Claim", ask: "Withdrawal request", vote: "Vote", unvote: "Votes cleared", collateral: "Collateral on", uncollateral: "Collateral off", bridge: "Bridge", send: "Transfer", approve: "Approval", revoke: "Approval removed",
}

export function tell(s: TxStory, ctx: Context): Telling {
  const coin = deskChain(s.chain)?.coin ?? "coins"
  const chainName = deskChain(s.chain)?.name ?? "the network"
  const token = (t: string) => (t === COIN ? { symbol: coin, decimals: s.chain === "aptos" ? 8 : 18 } : s.tokens[t] ?? { symbol: null, decimals: null })
  const label = (t: string) => token(t).symbol ?? shortAddress(t)

  const worth = (h: Held): number | null => {
    const price = ctx.prices.get(h.token), d = token(h.token).decimals
    return price === undefined || d === null || h.id ? null : (Number(h.raw < 0n ? -h.raw : h.raw) / 10 ** d) * price
  }
  const amount = (h: Held, priced = true): DeskAmount => {
    const raw = String(h.raw < 0n ? -h.raw : h.raw), d = token(h.token).decimals, usd = priced ? worth(h) : null
    const nft = h.id !== undefined ? `${raw === "1" ? "" : `${raw} `}${label(h.token)}${h.id.length <= 10 ? ` #${h.id}` : ""}` : null
    return {
      text: nft ?? (d === null ? `${label(h.token)} (amount not readable)` : `${amountText(raw, d)} ${label(h.token)}`),
      exact: nft ?? (d === null ? raw : `${amountText(raw, d, true)} ${label(h.token)}`),
      usd: usd === null ? null : dollars(usd),
      url: h.token === COIN ? null : ctx.tokenUrl(h.token),
    }
  }

  // Aptos lists its coin among the moves. Elsewhere it is read from the balance.
  const held = s.person ? changes(s, s.person) : []
  const spent = s.coin !== null ? BigInt(s.coin) : s.relayed ? 0n : -BigInt(s.value)
  if (spent !== 0n && !held.some(h => h.token === COIN)) held.unshift({ token: COIN, raw: spent })
  const real = held.filter(h => !DEBT.test(token(h.token).symbol ?? ""))
  const out = real.filter(h => h.raw < 0n), into = real.filter(h => h.raw > 0n)
  const kind = kindOf(s, ctx.method, out, into, s.to ? ctx.nameOf(s.to) : null)

  // Two estimates that disagree about the same trade are not both right, and
  // showing them would tell somebody they had been robbed by a thin price.
  const total = (hs: Held[]) => hs.reduce<number | null>((sum, h) => { const w = worth(h); return sum === null || w === null ? null : sum + w }, 0)
  const [a, b] = [total(out), total(into)]
  const agree = kind !== "swap" || a === null || b === null || Math.abs(a - b) <= 0.2 * Math.max(a, b)
  const sent = out.map(h => amount(h, agree)), received = into.map(h => amount(h, agree))

  const A = join(sent.map(x => x.text)), B = join(received.map(x => x.text))
  const spender = s.approval ? ctx.nameOf(s.approval.spender) ?? WELL_KNOWN[s.approval.spender.toLowerCase()] ?? shortAddress(s.approval.spender) : ""
  const approved = s.approval ? `${s.approval.unlimited ? "any amount of" : "up to"} ${s.approval.unlimited ? label(s.approval.token) : amount({ token: s.approval.token, raw: BigInt(s.approval.amount) }, false).text}` : ""
  const last = s.moves.find(m => m.from === s.person && m.token === out[0]?.token)?.to ?? (out[0]?.token === COIN ? s.to : null)

  const TITLES: Record<Kind, [string, string]> = {
    swap: [`Swapped ${A} for ${B}`, "The swap went through, and what it bought arrived in the same wallet."],
    elsewhere: [`${A} was swapped, but nothing came back to this wallet`, "The swap itself worked. What it bought went to a different address, which is under Every token movement."],
    add: [`Added ${A} to a pool`, "The deposit into the pool went through."],
    remove: [`Took ${B} out of a pool`, "The withdrawal from the pool went through, and it arrived in the same wallet."],
    supply: [`Deposited ${A}`, "The deposit went through."],
    withdraw: [`Withdrew ${B}`, "The withdrawal went through, and it arrived in the same wallet."],
    borrow: [`Borrowed ${B}`, "The loan went through, and it arrived in the same wallet."],
    repay: [`Repaid ${A}`, "The repayment went through."],
    claim: [`Claimed ${B}`, "The claim went through, and it arrived in the same wallet."],
    bridge: [`Sent ${A} to another network`, `It left ${chainName}. Arriving on the other network is a separate transaction, usually a few minutes later, and this page can't follow it there yet.`],
    send: [`Sent ${A}${last ? ` to ${ctx.nameOf(last) ?? shortAddress(last)}` : ""}`, "The transfer went through."],
    wrap: [`Turned ${A} into ${B}`, "These are two forms of the same coin, so the value is the same."],
    approve: [`Let ${spender} use ${approved}`, "This is only permission. No tokens moved, and the swap or deposit itself needs a second transaction."],
    revoke: [`Took away ${spender}'s permission to use ${s.approval ? label(s.approval.token) : "a token"}`, "No tokens moved."],
    ask: [`Asked to withdraw ${A}`, "This is only the request. The money comes later: some apps send it once the waiting period is over, others need the customer to collect it."],
    vote: ["The vote went through", "Voting doesn't move any tokens."],
    unvote: ["The votes were cleared", "Clearing votes doesn't move any tokens."],
    collateral: ["Collateral was turned on", "What they had deposited now backs their borrowing. No tokens move when this is switched on."],
    uncollateral: ["Collateral was turned off", "Something they had deposited no longer backs their borrowing. No tokens move when this is switched off."],
    none: s.coin === null ? ["It went through", `The contract ran without an error. We couldn't check whether any ${coin} moved in or out of the wallet.`] : ["It went through, but no tokens moved in or out of the wallet", "The contract ran without an error. If the customer was expecting tokens, this isn't the transaction that moved them."],
    others: ["It went through, but the tokens moved between other wallets", "The account that sent this didn't gain or lose any tokens. Some apps send transactions for their customers, so look for your customer's wallet under Every token movement."],
    other: [A && B ? `Sent ${A} and received ${B}` : A ? `Sent ${A}` : `Received ${B}`, "It completed without an error."],
  }
  const unknown = s.person === null
  const [title, why] = unknown ? ["This transaction went through", "It carries actions for several people at once, so we can't tell which part is your customer's. Look for their wallet under Every token movement."] : TITLES[kind]

  return {
    kind, action: unknown ? null : kind === "wrap" ? (out[0]!.token === COIN ? "Wrap" : "Unwrap") : ACTION[kind] ?? null,
    title, why, reply: reply(), story: story(),
  }

  function reply(): string {
    const link = ctx.url ? `\n\n${ctx.url}` : ""
    const when = s.at ? ` on ${inUtc(s.at)}` : ""
    const plain = `Good news: that transaction went through.${link}`
    if (unknown || kind === "others" || (kind === "none" && s.coin === null)) return plain
    const done: Partial<Record<Kind, string>> = {
      vote: "your vote went through. Voting doesn't move any tokens, so your balance stays the same.",
      unvote: "your votes were cleared. That doesn't move any tokens, so your balance stays the same.",
      collateral: "what you deposited now counts as collateral. No tokens move when you turn that on.",
      uncollateral: "what you deposited no longer counts as collateral. No tokens move when you turn that off.",
    }
    if (done[kind]) return `Good news: ${done[kind]}${link}`
    if (kind === "none") return `Your transaction went through${when}, but no tokens moved in or out of your wallet. If you were expecting some, tell us what you were trying to do and we'll look into it.${link}`

    // A token can be named anything, so a name is only repeated in the team's
    // own voice when it looks like a name and not like a message.
    const named = NAMES_IN.includes(kind) ? into : NAMES_OUT.includes(kind) ? out : [...out, ...into]
    const sayable = named.every(h => h.token === COIN || /^[A-Za-z0-9$₮+_-]{1,20}(\.[a-z])?$/.test(token(h.token).symbol ?? ""))
    if (s.approval && (kind === "approve" || kind === "revoke")) {
      if (!/^[A-Za-z0-9$₮+_-]{1,20}(\.[a-z])?$/.test(token(s.approval.token).symbol ?? "")) return plain
      return kind === "revoke"
        ? `Done: the app no longer has permission to use your ${label(s.approval.token)}.${link}`
        : `Your approval went through. It gives the app permission to use your ${label(s.approval.token)}, but it doesn't move anything by itself. If you were swapping or depositing, there's one more transaction to confirm in the app.${link}`
    }
    if (!sayable) return plain

    const said: Partial<Record<Kind, [string, string]>> = {
      swap: ["your swap went through", `You swapped ${A} for ${B}`],
      add: ["your deposit into the pool went through", `You added ${A}`],
      remove: ["your withdrawal from the pool went through", `You received ${B}`],
      supply: ["your deposit went through", `You deposited ${A}${B ? ` and received ${B}, which stands for your deposit,` : ""}`],
      withdraw: ["your withdrawal went through", `You received ${B}`],
      borrow: ["your loan went through", `You borrowed ${B}`],
      repay: ["your repayment went through", `You repaid ${A}`],
      claim: ["your claim went through", `You received ${B}`],
      wrap: ["that went through", `You turned ${A} into ${B}, which is another form of the same coin`],
      send: ["your transfer went through", `You sent ${A}${last ? ` to ${last}` : ""}`],
      other: ["that transaction went through", A && B ? `You sent ${A} and received ${B}` : A ? `You sent ${A}` : `You received ${B}`],
    }
    if (kind === "bridge") return `Your transfer has left ${chainName}. You sent ${A}${when}. It arrives on the other network as a separate transaction, usually within a few minutes. Please don't send it again while you wait.${link}`
    if (kind === "ask") return `Your request went through${when}: you asked to withdraw ${A}. The money doesn't arrive straight away. After the waiting period it's either sent to you or ready to collect in the app.${link}`
    if (kind === "elsewhere") return `Your swap went through${when}, but what you bought went to a different address, not the wallet you sent from. Did you ask for it to be sent somewhere else?${link}`
    const [what, did] = said[kind] ?? said.other!

    const bought = into.filter(h => h.token !== COIN && !h.id)
    // After a deposit, what comes back is a receipt. "It went to your wallet" would sound like the money did.
    const arrived = into.length > 0 && s.person && !["add", "supply", "repay", "wrap"].includes(kind) ? `\n\nIt went to your wallet, ${s.person}.` : ""
    // Only for a token the market knows or the protocol lists. Telling somebody
    // to add an unknown token is how people end up trusting a fake.
    const one = bought.length === 1 && (ctx.prices.has(bought[0]!.token) || ctx.nameOf(bought[0]!.token)) ? bought[0]! : null
    const add = one && arrived ? ` If you can't see it there, your wallet may need the token added: ${one.token}` : ""
    return `Good news: ${what}. ${did}${when}.${arrived}${add}${link}`
  }

  function story(): DeskStory {
    const party = (x: string | null): DeskFact => {
      if (x === null) return { label: "", text: "" }
      if (x === s.person) return { label: "", text: "Customer's wallet", url: ctx.addressUrl(x) }
      if (/^0x0+$/.test(x)) return { label: "", text: "Created or destroyed" }
      const ours = ctx.nameOf(x)
      return { label: "", text: ours ?? (s.swaps.includes(x) ? `Pool ${shortAddress(x)}` : shortAddress(x)), url: ctx.addressUrl(x), ...(ours ? { ours: true as const } : {}) }
    }
    const facts: DeskFact[] = []
    const rate = kind === "swap" && out.length === 1 && into.length === 1 ? perOne(out[0]!, into[0]!) : null
    if (rate) facts.push({ label: "Rate", text: rate })
    const path = kind === "swap" || kind === "elsewhere" ? route() : null
    if (path) facts.push({ label: "Route", ...path })

    const fee: Held = { token: COIN, raw: BigInt(s.fee) }, cost = amount(fee)
    facts.push({ label: "Network fee", text: cost.text, ...(s.relayed ? { sub: "Paid by someone else, not the customer" } : cost.usd ? { sub: cost.usd } : {}) })
    if (s.person) facts.push({ label: "Wallet", text: shortAddress(s.person), url: ctx.addressUrl(s.person) })
    if (s.to && s.to !== s.person) {
      const ours = ctx.nameOf(s.to)
      facts.push({ label: kind === "send" && s.to === last ? "Sent to" : "Contract used", text: ours ?? shortAddress(s.to), url: ctx.addressUrl(s.to), ...(ours ? { ours: true as const } : {}) })
    }

    const mine = s.moves.filter(m => m.from === s.person || m.to === s.person)
    const shown = s.moves.length <= MOVES_SHOWN ? s.moves : [...mine, ...s.moves.filter(m => !mine.includes(m))].slice(0, MOVES_SHOWN)
    const unsure = !unknown && s.coin === null && (!!s.unsure || s.unwrapped || s.value !== "0") && !setting(s, ctx.method, s.to ? ctx.nameOf(s.to) : null)
    return {
      at: s.at, block: `${s.chain === "aptos" ? "Version" : "Block"} ${commas(s.block)}`, sent, received, worth: worthOf(), facts,
      moves: shown.map(m => ({ amount: amount({ token: m.token, raw: BigInt(m.amount), ...(m.id ? { id: m.id } : {}) }, false), from: party(m.from), to: party(m.to) })),
      more: s.moves.length - shown.length,
      note: unsure ? `We couldn't check whether any ${coin} came back to the wallet, so look at the transaction before you reply about amounts.` : null,
    }
  }

  /** One side only: adding what left to what arrived would count the same money twice. */
  function worthOf(): string | null {
    const side = !agree ? null : out.length ? a : into.length ? b : null
    return side ? dollars(side) : null
  }

  function perOne(x: Held, y: Held): string | null {
    const dx = token(x.token).decimals, dy = token(y.token).decimals
    if (dx === null || dy === null || x.id || y.id) return null
    const r = Number(y.raw) / 10 ** dy / (Number(-x.raw) / 10 ** dx)
    if (!Number.isFinite(r) || r <= 0) return null
    return r >= 0.001 ? `1 ${label(x.token)} = ${number(r)} ${label(y.token)}` : `1 ${label(y.token)} = ${number(1 / r)} ${label(x.token)}`
  }

  /** The tokens a trade passed through, when the pools tell it as one line. */
  function route(): { text: string; sub?: string } | null {
    if (s.swaps.length === 0) return null
    const pools = `${s.swaps.length} ${s.swaps.length === 1 ? "pool" : "pools"}`
    const hops = [...new Set(s.swaps)].map(p => {
      const c = changes(s, p)
      return c.length === 2 && c[0]!.raw > 0n !== c[1]!.raw > 0n ? { in: c.find(h => h.raw > 0n)!.token, out: c.find(h => h.raw < 0n)!.token } : null
    })
    if (hops.length < 2 || hops.length !== s.swaps.length || hops.some(h => h === null)) return { text: pools }
    const left = hops as { in: string; out: string }[]
    // Each pool hands on what the next one takes. If no order does that, it was split.
    const first = left.find(h => !left.some(o => o.out === h.in))
    const path = first ? [first.in] : []
    for (let at = first; at; at = left.find(h => h.in === at!.out && !path.includes(h.out))) path.push(at.out)
    return path.length === left.length + 1 ? { text: path.map(label).join(" → "), sub: pools } : { text: pools }
  }
}
