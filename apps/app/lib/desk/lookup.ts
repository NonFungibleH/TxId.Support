import { addressKind, canRefuseQuietly, getAddressUrl, getTokenUrl, getTxUrl, quietRefusals, readSentHistory, secondsSinceBlock, type QuietCheck } from "@txid/blockchain"
import { errmapFor, getAptosNetworkStatus, getAptosRecentTransactions } from "@txid/aptos"
import { resolveByHash } from "@/lib/resolution/gather"
import type { Resolution } from "@/lib/resolution/types"
import { deskChain } from "./chains"
import { contractSaid, customerReply, detailFor, fixFor, hasWording, methodOf, poolShort, pullFailed, reasonUnread, titleFor, walletWasShort } from "./reply"
import { parseQuery } from "./query"
import { pricesAt } from "./prices"
import { explainInner, explainQuiet } from "./quiet"
import { LAST } from "./recent"
import { readStories, readStory, type Story } from "./read-story"
import { setting, tell } from "./story"
import type { Desk, DeskAnswer, DeskContractCheck, DeskLookup, DeskNetwork, DeskPulse, DeskTx } from "./types"

/** Enough to find the one the customer means, few enough to read. */
const MAX_FAILED = 20
const MAX_OTHER = 15
/** One request, and far more lending calls than a person makes in 100 transactions. */
const MAX_QUIET = 60

export function txUrl(chain: string | null | undefined, hash: string): string | null {
  if (!chain) return null
  return chain === "aptos" ? `https://explorer.aptoslabs.com/txn/${hash}?network=mainnet` : getTxUrl(chain, hash)
}

export function walletUrl(chain: string, address: string): string | null {
  return chain === "aptos" ? `https://explorer.aptoslabs.com/account/${address}?network=mainnet` : getAddressUrl(chain, address)
}

/** The many names contracts give to a few things customers do. */
const COMMON: [RegExp, string][] = [
  [/^(swap($|exact|tokens|eth|avax|native|single|multi|all|for)|exact_?(input|output)|unoswap|uniswapv3swap)/i, "Swap"],
  [/^(add|increase)_?liquidity/i, "Add liquidity"], [/^(remove|decrease)_?liquidity/i, "Remove liquidity"],
  [/^redeemUnderlying$/, "Withdraw"], [/^repayBorrow(Behalf)?$/, "Repay loan"], [/^multicall$/i, "Several steps at once"],
]

/** "claim_rewards" to "Claim rewards". */
export function actionLabel(method: string | null, plainTransfer: boolean, chain: string): string {
  const common = COMMON.find(([name]) => name.test(method ?? ""))
  if (common) return common[1]
  // A run of digits means the name came from a public list by its fingerprint
  // and is somebody's joke, not what the function is called.
  if (method && !/\d{5}/.test(method)) {
    const words = method.replace(/_/g, " ").replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2").replace(/([a-z0-9])([A-Z])/g, "$1 $2").trim().toLowerCase()
    if (words) return words[0]!.toUpperCase() + words.slice(1)
  }
  return plainTransfer ? `Sent ${deskChain(chain)?.coin ?? "coins"}` : "Contract call"
}

/** Codes that mean "this network has never seen that hash", not "it failed". */
const NOT_SEEN = new Set(["TXID-9003", "TXID-3008", "TXID-1005"])

function toAnswer(r: Resolution, hash: string): DeskAnswer {
  const chain = r.chain ?? null
  const url = txUrl(chain, hash)
  const base = {
    hash, chain, chainName: deskChain(chain ?? "")?.name ?? null,
    action: methodOf(r) ? actionLabel(methodOf(r), false, chain ?? "") : null,
    code: r.txid_code, technical: r.raw ?? null, url, fix: fixFor(r), reply: customerReply(r, url),
  }
  if (r.status === "succeeded") return { ...base, outcome: "succeeded", title: "This transaction went through", why: "It completed without an error.", technical: null }
  if (r.status === "pending") return { ...base, outcome: "pending", title: "Still waiting to be processed", why: `${r.summary} ${r.detail}` }
  if (r.status === "failed") {
    if (r.txid_code === "TXID-2005" && !walletWasShort(r)) {
      return {
        ...base, outcome: "failed", title: "There wasn't enough of a token to complete this",
        why: "The contract reports a balance that was too small. That can be the customer's wallet or the pool paying out, so check both before replying.",
      }
    }
    if (pullFailed(r)) {
      return {
        ...base, outcome: "failed", title: "The app couldn't take the token from the wallet",
        why: "The contract doesn't say which of two things it was: the wallet didn't hold enough of the token, or the app wasn't approved to use that much. Check both.",
      }
    }
    if (poolShort(r)) return { ...base, outcome: "failed", title: "The pool didn't have enough available", why: "Most of that asset was lent out at the time, so there wasn't enough left to pay this out. Nothing moved." }
    if (reasonUnread(r)) {
      return { ...base, outcome: "failed", title: "It failed, but we couldn't read the reason", why: "The network was too slow to replay it for us. Try again in a minute.", technical: null }
    }
    const said = hasWording(r) ? null : contractSaid(r)
    if (said) {
      return { ...base, outcome: "failed", title: "The contract refused it", why: `The contract's own message was: "${said}" We don't have an explanation for that one yet, so check with your developers before you reply.` }
    }
    return hasWording(r)
      ? { ...base, outcome: "failed", title: titleFor(r), why: detailFor(r) }
      : { ...base, outcome: "failed", title: "It failed, and we can't name the reason yet", why: "Either the contract gave an error we don't know, or it gave none. What we have is under Technical detail, for your developers." }
  }
  if (r.status === "not_submitted") return { ...base, outcome: "failed", title: r.summary, why: r.detail }
  return { ...base, outcome: "unknown", title: "We couldn't check this one", why: "The network didn't answer, so we can't say what happened. Try again in a minute.", reply: null }
}

/**
 * Say what it did, not only that it worked. The same read catches the two
 * kinds of "success" that weren't: a contract that refused without failing,
 * and a smart wallet whose action failed inside someone else's transaction.
 */
async function withStory(answer: DeskAnswer, r: Resolution, desk: Pick<Desk, "contracts">, reading?: Promise<Story | null> | null): Promise<DeskAnswer> {
  const chain = answer.chain
  if (!chain || (answer.outcome !== "succeeded" && answer.outcome !== "failed")) return answer
  const s = (await reading) ?? (await readStory(answer.hash, chain).catch(() => null))
  if (!s) {
    return answer.outcome === "succeeded" ? { ...answer, why: "It completed without an error. We couldn't load the details of what moved, so try again in a minute." } : answer
  }
  return withFacts(answer, s, methodOf(r), chain, desk)
}

async function withFacts(answer: DeskAnswer, s: Story, called: string | null, chain: string, desk: Pick<Desk, "contracts">): Promise<DeskAnswer> {
  const method = s.method ?? called
  const mine = s.moves.filter(m => m.from === s.person || m.to === s.person).map(m => m.token)
  const prices = await pricesAt(chain, [...new Set(["coin", ...mine])], s.at)
  const told = tell(s, {
    method, prices, url: answer.url,
    nameOf: a => labelled(desk, chain, a), addressUrl: a => walletUrl(chain, a),
    tokenUrl: a => (chain === "aptos" ? aptosTokenUrl(a) : getTokenUrl(chain, a)),
  })
  const { story } = told
  if (answer.outcome === "failed") return { ...answer, ...(s.method ? { action: actionLabel(s.method, false, chain) } : {}), story }
  if (s.quiet.kind === "refused") return { ...answer, ...explainQuiet(s.quiet, method, answer.url), outcome: "failed", quiet: true, story }
  if (s.innerFailed) return { ...answer, ...explainInner(answer.url), outcome: "failed", quiet: true, story }
  return { ...answer, action: told.action ?? answer.action, title: told.title, why: told.why, reply: told.reply, story }
}

/**
 * What each transaction in a list did, for the ones the network marked as a
 * success. The reason for a failure takes a replay, so those are left for
 * `explainTransaction`, and so is anything that couldn't be read.
 *
 * The first time round is quick, and leaves out any where the wallet's own coins
 * might have moved as well. `patient` reads those too. Half an answer is never
 * shown in between: a wrong amount that corrects itself is still a wrong amount.
 */
export async function tellAll(txs: { hash: string; method?: string }[], chain: string, desk: Pick<Desk, "contracts">, patient = false): Promise<DeskAnswer[]> {
  const stories = await readStories(txs.map(t => t.hash), chain, patient ? "read" : "skip")
  const told = await Promise.all(txs.map(async ({ hash, method }) => {
    const s = stories.get(hash)
    if (!s || s.failed) return null
    const still = s.moves.length === 0 && s.value === "0" && setting(s, s.method ?? method ?? null, labelled(desk, chain, s.to)) !== null
    if (s.unsure && !patient && !still) return null
    const base: DeskAnswer = { hash, chain, chainName: deskChain(chain)?.name ?? null, action: null, outcome: "succeeded", title: "", why: "", code: null, technical: null, url: txUrl(chain, hash), fix: null, reply: null }
    return withFacts(base, s, method ?? null, chain, desk)
  }))
  return told.filter((a): a is DeskAnswer => a !== null)
}

const aptosTokenUrl = (a: string) => `https://explorer.aptoslabs.com/${a.includes("::") ? "coin" : "fungible_asset"}/${a}?network=mainnet`

const join = (n: readonly string[], last: string) => (n.length < 2 ? n.join("") : `${n.slice(0, -1).join(", ")} ${last} ${n[n.length - 1]}`)
const list = (n: readonly string[]) => join([...new Set(n)], "and")
const names = (chains: readonly string[]) => join(chains.map(c => deskChain(c)?.name ?? c), "or")

export async function explainTransaction(hash: string, desk: Pick<Desk, "chains" | "contracts">): Promise<DeskAnswer> {
  const opts = { watchedContracts: desk.contracts.map(c => ({ address: c.address, chain: c.chain })) }
  // With one network there is no doubt where it is, so both reads start at once.
  const reading = desk.chains.length === 1 ? readStory(hash, desk.chains[0]!).catch(() => null) : null
  // One network at a time rather than one search across all of them: the search
  // answers "not found" even when a network did not reply, and here that would
  // tell a support person a customer's transaction does not exist.
  const tried = await Promise.all(desk.chains.map(async chain => ({ chain, r: await resolveByHash(hash, { ...opts, chain, thorough: true }) })))
  const found = tried.find(t => !NOT_SEEN.has(t.r.txid_code) && t.r.status !== "indeterminate")
  if (found) {
    // Replaying an old transaction often times out the first time and answers at
    // once the second, because the node has loaded that block by then.
    const r = reasonUnread(found.r) ? await resolveByHash(hash, { ...opts, chain: found.chain, thorough: true }) : found.r
    const best = { ...(r.status === "failed" ? r : found.r), chain: found.r.chain ?? found.chain }
    return withStory(toAnswer(best, hash), best, desk, best.chain === desk.chains[0] ? reading : null)
  }

  // NOT_SEEN is also "indeterminate" to the resolver, but it IS an answer.
  const silent = tried.filter(t => !NOT_SEEN.has(t.r.txid_code)).map(t => t.chain)

  // Not on their networks. Being on somebody else's is a common and very
  // answerable support question, so it is worth one wider look.
  const wide = await resolveByHash(hash, { ...opts, thorough: true }).catch(() => null)
  if (wide?.chain && !desk.chains.includes(wide.chain) && (wide.status === "succeeded" || wide.status === "failed") && !NOT_SEEN.has(wide.txid_code)) {
    const a = await withStory(toAnswer(wide, hash), wide, desk)
    // Whatever it did, the first thing to ask is whether it's the right one.
    const expected = desk.chains.length > 4 ? "a different network" : names(desk.chains)
    return { ...a, otherNetwork: true, reply: `The transaction you sent is on ${a.chainName}, and we were expecting one on ${expected}. Could you check it's the right one, and send us the link again?${a.url ? `\n\n${a.url}` : ""}` }
  }

  const none = { hash, chain: null, chainName: null, action: null, code: null, technical: null, url: null, fix: null, reply: null }
  if (silent.length) {
    return { ...none, outcome: "unknown", title: "We couldn't check this one", why: `${names(silent)} didn't answer, so we can't say whether the transaction exists. Try again in a minute.` }
  }
  return {
    ...none, outcome: "not_found", title: "We couldn't find this transaction",
    why: `It isn't on ${names(desk.chains)}. Ask the customer for the link from their wallet, and which network they were on.`,
  }
}

/** Aptos writes the same address with and without its leading zeros. */
const same = (a: string, b: string) => a.toLowerCase().replace(/^0x0*/, "") === b.toLowerCase().replace(/^0x0*/, "")

function labelled(desk: Pick<Desk, "contracts">, chain: string, to: string | null): string | null {
  if (!to) return null
  return desk.contracts.find(c => c.chain === chain && same(c.address, to))?.name ?? null
}

/**
 * "Is this really theirs?" Being on the list is something we can say yes to.
 * Not being on it is NOT a no: the list is only as complete as its source, so
 * nothing here ever calls an address fake.
 */
export function checkContract(address: string, foundOn: string[], desk: Pick<Desk, "name" | "contracts">): DeskContractCheck {
  const known = desk.contracts.filter(c => same(c.address, address)).map(c => ({ chain: c.chain, chainName: deskChain(c.chain)?.name ?? c.chain, name: c.name, url: walletUrl(c.chain, c.address) }))
  const first = known[0]
  return {
    address, known, foundOn: foundOn.map(c => deskChain(c)?.name ?? c), haveList: desk.contracts.length > 0,
    reply: first ? `Yes, that address is ${desk.name}'s ${first.name} on ${list(known.map(k => k.chainName))}.${first.url ? `\n\n${first.url}` : ""}` : null,
  }
}

async function readNetwork(address: string, chain: string, desk: Pick<Desk, "contracts">): Promise<DeskNetwork> {
  const base: Omit<DeskNetwork, "status"> = { chain, name: deskChain(chain)?.name ?? chain, checked: 0, failed: 0, complete: false, txs: [] }
  let all: DeskTx[]
  let complete: boolean
  let days: number | undefined

  if (chain === "aptos") {
    const errmap = errmapFor(desk.contracts.filter(c => c.chain === "aptos"))
    const h = await getAptosRecentTransactions(address, undefined, 25, errmap).catch(() => null)
    if (!h || (h.transactions.length === 0 && h.unread > 0)) return { ...base, status: "unavailable" }
    complete = h.unread === 0 && h.transactions.length < 25
    const oldest = Date.parse(h.transactions.at(-1)?.timestamp ?? "")
    if (!complete && Number.isFinite(oldest)) base.since = new Date(oldest).toISOString()
    if (h.unread > 0) base.behind = true
    all = h.transactions
      .filter(t => t.sender.toLowerCase().replace(/^0x0*/, "") === address.toLowerCase().replace(/^0x0*/, ""))
      .map(t => {
        const [module, , fn] = (t.functionId ?? "").split("::")
        const when = Date.parse(t.timestamp)
        return {
          hash: t.hash, chain, at: Number.isFinite(when) ? new Date(when).toISOString() : null, ...(fn ? { method: fn } : {}),
          action: actionLabel(fn ?? null, false, chain), contractName: labelled(desk, chain, module ?? null),
          failed: !t.success, url: txUrl(chain, t.hash),
        }
      })
  } else {
    const h = await readSentHistory(address, chain)
    if (h.kind !== "ok") return { ...base, status: "unavailable" }
    complete = h.complete
    days = h.days
    if (h.since) base.since = h.since
    if (h.behind) base.behind = true
    const suspects = h.txs.filter(t => !t.failed && canRefuseQuietly(t.selector)).slice(0, MAX_QUIET).map(t => t.hash)
    const quiet: Map<string, QuietCheck> = suspects.length ? await quietRefusals(suspects, chain) : new Map()
    if ([...quiet.values()].some(q => q.kind === "unavailable")) base.quietUnchecked = true
    all = h.txs.map(t => {
      const refused = quiet.get(t.hash)?.kind === "refused"
      return {
        hash: t.hash, chain, at: t.timestamp, ...(t.method ? { method: t.method } : {}), action: actionLabel(t.method, t.plainTransfer, chain),
        contractName: labelled(desk, chain, t.to), failed: t.failed || refused, ...(refused ? { quiet: true as const } : {}), url: txUrl(chain, t.hash),
      }
    })
  }

  // The protocol's own come first when there isn't room for everything. Picking
  // the newest of everything let a busy day in other apps push them all out.
  const failed = all.filter(t => t.failed)
  const keep = new Set([...all.filter(t => t.contractName).slice(0, LAST), ...failed.slice(0, MAX_FAILED), ...all.filter(t => !t.failed).slice(0, MAX_OTHER)])
  return {
    ...base, status: "read", complete, ...(days ? { days } : {}), checked: all.length, failed: failed.length, txs: all.filter(t => keep.has(t)),
  }
}

async function readWallet(address: string, desk: Desk): Promise<DeskLookup> {
  const onAptos = address.length > 42
  const chains = desk.chains.filter(c => (c === "aptos") === onAptos)
  if (chains.length === 0) return { kind: "invalid", message: `That wallet address isn't the kind used on ${names(desk.chains)}.` }
  if (desk.contracts.some(c => same(c.address, address))) return { kind: "contract", check: checkContract(address, [], desk) }

  const [networks, kinds] = await Promise.all([
    Promise.all(chains.map(c => readNetwork(address, c, desk))),
    Promise.all(chains.map(async c => ({ c, kind: c === "aptos" ? "unavailable" : await addressKind(address, c) }))),
  ])
  // Anything that has sent a transaction is somebody's wallet, code or no code.
  const foundOn = kinds.filter(k => k.kind === "contract").map(k => k.c)
  if (foundOn.length && networks.every(n => n.checked === 0)) return { kind: "contract", check: checkContract(address, foundOn, desk) }
  return { kind: "wallet", address, networks }
}

/** The last answer from each network, so opening a page over and over doesn't ask again each time. */
const PULSE_MS = 20_000
const pulses = new Map<string, { at: number; seconds: Promise<number | null> }>()

/** Is it the network, or just this customer? One line per network. */
export async function pulse(desk: Pick<Desk, "chains">): Promise<DeskPulse[]> {
  const age = async (c: string) => (c === "aptos" ? (await getAptosNetworkStatus().catch(() => null))?.secondsBehind ?? null : secondsSinceBlock(c))
  return Promise.all(desk.chains.map(async c => {
    const now = Date.now()
    let last = pulses.get(c)
    if (!last || now - last.at > PULSE_MS) {
      // Free nodes drop the odd request, so one silence is asked about twice.
      last = { at: now, seconds: (async () => (await age(c)) ?? (await age(c)))() }
      pulses.set(c, last)
    }
    const seconds = await last.seconds
    // Silence is never kept: the next person gets a fresh try.
    if (seconds === null) pulses.delete(c)
    return { name: deskChain(c)?.name ?? c, seconds }
  }))
}

/** Whatever was pasted in, answered. Never throws for a chain that is down. */
export async function lookup(input: string, desk: Desk): Promise<DeskLookup> {
  const q = parseQuery(input, desk.chains)
  if (q.kind === "invalid") return q
  if (q.kind === "wallet") return readWallet(q.value, desk)
  const answer = await explainTransaction(q.value, desk)
  if (q.kind === "either" && (answer.outcome === "not_found" || desk.contracts.some(c => same(c.address, q.value)))) return readWallet(q.value, desk)
  return { kind: "transaction", answer }
}
