import { canRefuseQuietly, getAddressUrl, getTxUrl, quietRefusals, readSentHistory, type QuietCheck } from "@txid/blockchain"
import { errmapFor, getAptosRecentTransactions } from "@txid/aptos"
import { resolveByHash } from "@/lib/resolution/gather"
import type { Resolution } from "@/lib/resolution/types"
import { deskChain } from "./chains"
import { customerReply, hasWording, methodOf, poolShort, pullFailed, reasonUnread, walletWasShort } from "./reply"
import { parseQuery } from "./query"
import { explainQuiet } from "./quiet"
import type { Desk, DeskAnswer, DeskLookup, DeskNetwork, DeskTx } from "./types"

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

/** "repayBorrow" to "Repay borrow", "claim_rewards" to "Claim rewards". */
export function actionLabel(method: string | null, plainTransfer: boolean, chain: string): string {
  if (method) {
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
    code: r.txid_code, technical: r.raw ?? null, url, reply: customerReply(r, url),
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
    return hasWording(r)
      ? { ...base, outcome: "failed", title: r.summary, why: r.detail }
      : { ...base, outcome: "failed", title: "It failed, and we can't name the reason yet", why: "Either the contract gave an error we don't know, or it gave none. What we have is under Technical detail, for your developers." }
  }
  if (r.status === "not_submitted") return { ...base, outcome: "failed", title: r.summary, why: r.detail }
  return { ...base, outcome: "unknown", title: "We couldn't check this one", why: "The network didn't answer, so we can't say what happened. Try again in a minute.", reply: null }
}

/**
 * A "success" is checked once more before anyone is told good news: some
 * lending contracts refuse an action without failing the transaction.
 */
async function withQuietCheck(answer: DeskAnswer, r: Resolution): Promise<DeskAnswer> {
  if (answer.outcome !== "succeeded" || !answer.chain || answer.chain === "aptos") return answer
  const check = (await quietRefusals([answer.hash], answer.chain)).get(answer.hash)
  if (check?.kind !== "refused") return answer
  return { ...answer, ...explainQuiet(check, methodOf(r), answer.url), outcome: "failed", quiet: true }
}

const names = (chains: readonly string[]) => {
  const n = chains.map(c => deskChain(c)?.name ?? c)
  return n.length < 2 ? n.join("") : `${n.slice(0, -1).join(", ")} or ${n[n.length - 1]}`
}

export async function explainTransaction(hash: string, desk: Pick<Desk, "chains" | "contracts">): Promise<DeskAnswer> {
  const opts = { watchedContracts: desk.contracts.map(c => ({ address: c.address, chain: c.chain })) }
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
    return withQuietCheck(toAnswer(best, hash), best)
  }

  // NOT_SEEN is also "indeterminate" to the resolver, but it IS an answer.
  const silent = tried.filter(t => !NOT_SEEN.has(t.r.txid_code)).map(t => t.chain)

  // Not on their networks. Being on somebody else's is a common and very
  // answerable support question, so it is worth one wider look.
  const wide = await resolveByHash(hash, opts).catch(() => null)
  if (wide?.chain && !desk.chains.includes(wide.chain) && (wide.status === "succeeded" || wide.status === "failed") && !NOT_SEEN.has(wide.txid_code)) {
    return { ...toAnswer(wide, hash), otherNetwork: true }
  }

  const none = { hash, chain: null, chainName: null, action: null, code: null, technical: null, url: null, reply: null }
  if (silent.length) {
    return { ...none, outcome: "unknown", title: "We couldn't check this one", why: `${names(silent)} didn't answer, so we can't say whether the transaction exists. Try again in a minute.` }
  }
  return {
    ...none, outcome: "not_found", title: "We couldn't find this transaction",
    why: `It isn't on ${names(desk.chains)}. Ask the customer for the link from their wallet, and which network they were on.`,
  }
}

function labelled(desk: Pick<Desk, "contracts">, chain: string, to: string | null): string | null {
  if (!to) return null
  return desk.contracts.find(c => c.chain === chain && c.address.toLowerCase() === to.toLowerCase())?.name ?? null
}

async function readNetwork(address: string, chain: string, desk: Pick<Desk, "contracts">): Promise<DeskNetwork> {
  const base: Omit<DeskNetwork, "status"> = { chain, name: deskChain(chain)?.name ?? chain, checked: 0, failed: 0, complete: false, txs: [] }
  let all: DeskTx[]
  let complete: boolean

  if (chain === "aptos") {
    const errmap = errmapFor(desk.contracts.filter(c => c.chain === "aptos"))
    const h = await getAptosRecentTransactions(address, undefined, 25, errmap).catch(() => null)
    if (!h || (h.transactions.length === 0 && h.unread > 0)) return { ...base, status: "unavailable" }
    complete = h.unread === 0 && h.transactions.length < 25
    all = h.transactions
      .filter(t => t.sender.toLowerCase().replace(/^0x0*/, "") === address.toLowerCase().replace(/^0x0*/, ""))
      .map(t => {
        const [module, , fn] = (t.functionId ?? "").split("::")
        const when = Date.parse(t.timestamp)
        return {
          hash: t.hash, chain, at: Number.isFinite(when) ? new Date(when).toISOString() : null,
          action: actionLabel(fn ?? null, false, chain), contractName: labelled(desk, chain, module ?? null),
          failed: !t.success, url: txUrl(chain, t.hash),
        }
      })
  } else {
    const h = await readSentHistory(address, chain)
    if (h.kind !== "ok") return { ...base, status: h.kind }
    complete = h.complete
    const suspects = h.txs.filter(t => !t.failed && canRefuseQuietly(t.selector)).slice(0, MAX_QUIET).map(t => t.hash)
    const quiet: Map<string, QuietCheck> = suspects.length ? await quietRefusals(suspects, chain) : new Map()
    if ([...quiet.values()].some(q => q.kind === "unavailable")) base.quietUnchecked = true
    all = h.txs.map(t => {
      const refused = quiet.get(t.hash)?.kind === "refused"
      return {
        hash: t.hash, chain, at: t.timestamp, action: actionLabel(t.method, t.plainTransfer, chain),
        contractName: labelled(desk, chain, t.to), failed: t.failed || refused, ...(refused ? { quiet: true as const } : {}), url: txUrl(chain, t.hash),
      }
    })
  }

  return {
    ...base, status: "read", complete, checked: all.length, failed: all.filter(t => t.failed).length,
    txs: [...all.filter(t => t.failed).slice(0, MAX_FAILED), ...all.filter(t => !t.failed).slice(0, MAX_OTHER)],
  }
}

async function readWallet(address: string, desk: Desk): Promise<DeskLookup> {
  const onAptos = address.length > 42
  const chains = desk.chains.filter(c => (c === "aptos") === onAptos)
  if (chains.length === 0) return { kind: "invalid", message: `That wallet address isn't the kind used on ${names(desk.chains)}.` }
  return { kind: "wallet", address, networks: await Promise.all(chains.map(c => readNetwork(address, c, desk))) }
}

/** Whatever was pasted in, answered. Never throws for a chain that is down. */
export async function lookup(input: string, desk: Desk): Promise<DeskLookup> {
  const q = parseQuery(input, desk.chains)
  if (q.kind === "invalid") return q
  if (q.kind === "wallet") return readWallet(q.value, desk)
  const answer = await explainTransaction(q.value, desk)
  if (q.kind === "either" && answer.outcome === "not_found") return readWallet(q.value, desk)
  return { kind: "transaction", answer }
}
