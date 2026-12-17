import type { Resolution } from "@/lib/resolution/types"
import { deskChain } from "./chains"

/**
 * The message a support person sends to their customer.
 *
 * The Resolution's own wording is written for integrators and auditors
 * ("replaying it against the block's prior state succeeds"). This is the same
 * finding for someone who just wants their money to move, keyed by the same
 * code so the two cannot describe different failures.
 *
 * NOTHING FROM THE CHAIN GOES IN. `raw` is text a contract chose, so anyone can
 * deploy one whose error reads "send your recovery phrase to...". Pasting that
 * into a reply would put it in the support team's own voice.
 */
/** `why` and `next` are said to the customer. `fix` is the same advice, said to the support person. */
interface Wording { why: string; next: string; fix: string; title?: string; detail?: string }

const WORDING: Record<string, Wording> = {
  "TXID-2003": {
    title: "It ran out of gas before it could finish",
    detail: "The gas limit set in the customer's wallet was too low for what the contract had to do, so it stopped part-way and everything was undone.",
    why: "Your transaction ran out of gas before it could finish.",
    next: "Please try again and let your wallet choose the gas limit, or set it a little higher.",
    fix: "Ask them to try again and let the wallet choose the gas limit, or set it a little higher.",
  },
  "TXID-2005": {
    why: "Your transaction failed because your wallet didn't hold enough of the token it needed at that moment.",
    next: "Please top up, or try a slightly smaller amount.",
    fix: "Ask them to top up the token, or try a slightly smaller amount.",
  },
  "TXID-4001": {
    why: "Your transaction failed because the app didn't have your approval to use that amount of the token.",
    next: "Please approve the token in the app first, then try again.",
    fix: "Ask them to approve the token in the app first, then try again.",
  },
  "TXID-4002": {
    why: "Your transaction failed because the token itself refused the transfer.",
    next: "Please don't keep retrying. We'll look into why that token is blocking it.",
    fix: "Don't have them retry. Check whether that token blocks this wallet or limits transfers.",
  },
  "TXID-4003": {
    why: "Your transaction failed because the wallet you used isn't allowed to do that action.",
    next: "Please check you're connected with the wallet that holds the position.",
    fix: "Ask them to connect the wallet that holds the position.",
  },
  "TXID-5001": {
    title: "The price moved further than their slippage setting allowed",
    detail: "Going ahead would have meant a worse price than the customer had agreed to, so the contract stopped. Nothing was moved.",
    why: "Your transaction failed because the price moved further than your slippage setting allows.",
    next: "Please try again. If it keeps happening, raise the slippage a little.",
    fix: "Ask them to try again. If it keeps happening, they can raise the slippage a little.",
  },
  "TXID-5002": {
    why: "Your transaction failed because the amount was below the minimum.",
    next: "Please try again with a larger amount.",
    fix: "Ask them to try again with a larger amount.",
  },
  "TXID-5003": {
    why: "Your transaction failed because there wasn't enough liquidity for that size.",
    next: "Please try a smaller amount.",
    fix: "Ask them to try a smaller amount.",
  },
  "TXID-5004": {
    why: "Your transaction took too long to go through, so it expired.",
    next: "Please try again.",
    fix: "Ask them to try again.",
  },
  "TXID-5005": {
    why: "Your transaction failed because that action is paused at the moment. It isn't a problem with your wallet.",
    next: "Please wait until it reopens before trying again.",
    fix: "There's nothing for them to fix. They can try again once that action reopens.",
  },
  "TXID-5009": {
    title: "Something changed just before it ran",
    detail: "It would have worked a moment earlier. Another transaction in the same block got there first and changed a price, a balance or a position it relied on.",
    why: "Your transaction failed because something changed at the moment it was processed, most often the price.",
    next: "Please try again. If you're swapping and it keeps happening, raise the slippage a little.",
    fix: "Ask them to try again. If they're swapping and it keeps happening, they can raise the slippage a little.",
  },
  "TXID-5010": {
    why: "Your transaction failed because the limit for that action has been reached. It isn't a problem with your wallet.",
    next: "Please try a smaller amount, or wait until there is room again.",
    fix: "Ask them to try a smaller amount, or wait until there is room again.",
  },
  "TXID-5012": {
    why: "Your transaction failed because it would have left your loan without enough collateral.",
    next: "Please add collateral or repay some of the loan, or try a smaller amount.",
    fix: "They need to add collateral or repay some of the loan, or try a smaller amount.",
  },
  "TXID-5011": {
    why: "Your transaction sent coins straight to a contract address instead of going through the app, so the contract turned it away.",
    next: "Please don't send it again. Start from the app instead.",
    fix: "Don't have them send it again. They should start from the app instead.",
  },
}

/** The called function, when the engine could name it. */
export function methodOf(r: Pick<Resolution, "evidence">): string | null {
  const m = r.evidence.find(e => e.kind === "parameter" && e.name === "method")
  const name = m && m.kind === "parameter" ? m.value.split("(")[0]!.trim() : ""
  return /^[A-Za-z_$][A-Za-z0-9_$]{0,63}$/.test(name) ? name : null
}

/** The node would not replay it, so the contract's error was never seen. */
export const reasonUnread = (r: Pick<Resolution, "evidence">): boolean =>
  r.evidence.some(e => e.kind === "parameter" && e.name === "revert_reason" && e.value === "not_read")

/**
 * Whose balance was short? Paying IN, it is the wallet's. Taking OUT, a
 * contract says the same words when the POOL cannot cover it, and telling that
 * customer to top up would be wrong. Unknown counts as "can't tell".
 */
const PAYS_IN = /^(repay|supply|deposit|stake|mint|add|swap|buy|transfer|send|lend|provide|lock|bridge|create|increase)/i
export function walletWasShort(r: Pick<Resolution, "evidence">): boolean {
  const m = methodOf(r)
  return !!m && PAYS_IN.test(m)
}

/**
 * "The transfer out of your wallet failed" is all these say. It is an approval
 * problem or a balance problem, and the contract does not tell us which, so
 * neither may the reply. Uniswap's "STF" is the commonest of them.
 */
export const pullFailed = (r: Pick<Resolution, "raw">): boolean =>
  /^(STF|TransferFromFailed\(\)|transferFrom reverted|TRANSFER_FROM_FAILED|TransferHelper: ?:? ?(TRANSFER_FROM_FAILED|transferFrom.*))$/i.test((r.raw ?? "").trim())

const PULL_FAILED: Wording = {
  why: "Your transaction failed because the app couldn't take the token from your wallet. Either the wallet didn't hold enough of it, or the app wasn't approved to use that much.",
  next: "Please check your balance, approve the token in the app again, then retry.",
  fix: "Ask them to check their balance, approve the token in the app again, then retry.",
}

/** A lender with nothing left to lend out, as opposed to a thin trading pair. */
export const poolShort = (r: Pick<Resolution, "txid_code" | "evidence" | "raw">): boolean =>
  r.txid_code === "TXID-5003" && (/^(borrow|withdraw|redeem)/i.test(methodOf(r) ?? "") || /cash/i.test(r.raw ?? ""))

const POOL_SHORT: Wording = {
  why: "Your transaction failed because there wasn't enough of that asset available in the pool at that moment.",
  next: "Please try a smaller amount, or wait a while and try again.",
  fix: "Ask them to try a smaller amount, or wait a while and try again.",
}

const SHORT_OF_TOKEN: Wording = {
  why: "Your transaction failed because there wasn't enough of a token to complete it.",
  next: "Please check your wallet holds enough of the token involved. If it does, let us know and we'll check our side.",
  fix: "Check the wallet holds enough of the token. If it does, the app's own pool may have run short.",
}

const ONLY_THE_FEE = "Nothing left your wallet apart from the network fee."

function wordingFor(r: Pick<Resolution, "txid_code" | "evidence" | "raw">): Wording | undefined {
  if (pullFailed(r)) return PULL_FAILED
  if (poolShort(r)) return POOL_SHORT
  if (r.txid_code === "TXID-2005" && !walletWasShort(r)) return SHORT_OF_TOKEN
  return WORDING[r.txid_code]
}

/**
 * The contract's own message, for the support person's eyes only: never for the
 * reply. `raw` carries OUR note instead when there was no message, and quoting
 * that back would put words in the contract's mouth.
 */
export function contractSaid(r: Pick<Resolution, "raw">): string | null {
  const raw = (r.raw ?? "").trim()
  return raw && raw.length <= 120 && !/^(the (smart )?contract|the revert|this transaction|reverted without)\b/i.test(raw) ? raw : null
}

/** A plainer heading than the integrator's, where theirs is stiff. */
export const titleFor = (r: Pick<Resolution, "txid_code" | "summary">): string => WORDING[r.txid_code]?.title ?? r.summary

export const detailFor = (r: Pick<Resolution, "txid_code" | "detail">): string => WORDING[r.txid_code]?.detail ?? r.detail

/** Whether we have our own words for this failure, or only know that it failed. */
export const hasWording = (r: Pick<Resolution, "txid_code">): boolean => !!WORDING[r.txid_code]

/** For a reason we can't name. Nobody should be told to retry something we don't understand. */
export const ASK_DEVELOPERS = "Don't ask them to retry yet. Show your developers what's under Technical detail."

/** What gets the customer moving again. Null when it worked, or the reason was never read. */
export function fixFor(r: Resolution): string | null {
  if ((r.status !== "failed" && r.status !== "not_submitted") || reasonUnread(r)) return null
  if (r.txid_code === "TXID-2001") return `Ask them to add a little ${deskChain(r.chain ?? "")?.coin ?? "of the network's own coin"} to the wallet for the network fee, then try again.`
  return wordingFor(r)?.fix ?? ASK_DEVELOPERS
}

/**
 * Null when there is nothing true and useful to send yet, so a person never
 * pastes "we could not determine this" to a worried customer by accident.
 */
export function customerReply(r: Resolution, url: string | null): string | null {
  const link = url ? `\n\n${url}` : ""
  const coin = deskChain(r.chain ?? "")?.coin

  if (r.status === "succeeded") return `Good news: that transaction went through.${link}`

  if (r.txid_code === "TXID-2001") {
    return `Your wallet doesn't have enough ${coin ?? "of the network's own coin"} to pay the network fee, so the transaction couldn't start. Please add a little${coin ? ` ${coin}` : ""} and try again.${link}`
  }
  if (r.status === "pending") {
    return `Your transaction has been sent and is still waiting to be processed. Please don't send it again yet, or it could go through twice.${link}`
  }
  if (r.status !== "failed") return null

  // The fee line is an observation, so it is only said where it was observed.
  const money = r.custody === "unchanged" && r.gas_spent ? ` ${ONLY_THE_FEE}` : ""
  const w = wordingFor(r)
  if (w) return `${w.why}${money} ${w.next}${link}`
  return `We can see that your transaction failed.${money} We're checking the exact reason and will come back to you. Please don't retry until then.${link}`
}
