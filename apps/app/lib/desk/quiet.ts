import type { QuietCheck } from "@txid/blockchain"
import { ASK_DEVELOPERS } from "./reply"

/**
 * Words for a transaction the explorer calls a success and the contract
 * refused. The event gives (error, info, detail). `info` is numbered
 * differently by each protocol, so only the two that Compound v2 and its forks
 * share are read, together with what the person was trying to do.
 *
 * Both lists were checked against a live fork's verified source on 2026-12-16.
 */
type Refused = Extract<QuietCheck, { kind: "refused" }>
interface Words { code: string; title: string; why: string; because: string; next: string; fix: string }

type Doing = "withdraw" | "borrow" | "collateral" | "repay" | "liquidate" | "supply" | "send" | null

function doing(method: string | null): Doing {
  const m = (method ?? "").toLowerCase()
  if (/^(redeem|withdraw)/.test(m)) return "withdraw"
  if (/^borrow/.test(m)) return "borrow"
  if (m === "exitmarket") return "collateral"
  if (/^repay/.test(m)) return "repay"
  if (/^liquidate/.test(m)) return "liquidate"
  if (/^mint/.test(m)) return "supply"
  if (/^transfer/.test(m)) return "send"
  return null
}

const NAME: Record<Exclude<Doing, null>, string> = {
  withdraw: "withdrawal", borrow: "loan", collateral: "change", repay: "repayment", liquidate: "liquidation", supply: "deposit", send: "transfer",
}

function wordsFor([error, , detail]: Refused["codes"], d: Doing): Words {
  const title = d ? `It shows as successful, but the ${NAME[d]} was refused` : "It shows as successful, but the contract refused it"

  // exitMarket is the only call answered by the controller itself, whose error
  // numbers are a different list: its 14 is "rejected", a market's 14 is "no cash".
  const shortOfCollateral = d === "collateral" ? error === 14 && detail === 4 : error === 3 && detail === 4
  if (shortOfCollateral) {
    if (d === "borrow") return {
      code: "TXID-5012", title, why: "The wallet's collateral doesn't cover a loan of that size.",
      because: "your collateral doesn't cover a loan of that size", next: "Please add collateral or borrow a smaller amount.",
      fix: "They need to add collateral, or borrow a smaller amount.",
    }
    if (d === "collateral") return {
      code: "TXID-5012", title, why: "The asset is still needed as collateral. Switching it off would leave the wallet's loan without enough behind it.",
      because: "that asset is still backing your loan", next: "Please repay some of the loan first, then try again.",
      fix: "They need to repay some of the loan first, then try again.",
    }
    return {
      code: "TXID-5012", title, why: "The assets are backing a loan. Taking them out would leave that loan without enough collateral.",
      because: "those funds are backing your loan, and taking them out would leave it without enough collateral", next: "Please repay some of the loan first, or try a smaller amount.",
      fix: "They need to repay some of the loan first, or try a smaller amount.",
    }
  }
  if (d === "collateral" && error === 12) return {
    code: "TXID-5012", title, why: "The wallet still owes some of that same asset.",
    because: "you still have a loan in that asset", next: "Please repay that loan first, then try again.",
    fix: "They need to repay that loan first, then try again.",
  }
  if (d === "withdraw" && error === 9) return {
    code: "TXID-2005", title, why: "The amount asked for was more than the wallet has deposited.",
    because: "the amount was more than you have deposited", next: "Please check your balance and try a smaller amount.",
    fix: "Ask them to check their balance and try a smaller amount.",
  }
  if (d !== "collateral" && error === 14) return {
    code: "TXID-5003", title, why: "The market didn't have enough of that asset available at the time.",
    because: "there wasn't enough of that asset available in the market", next: "Please try a smaller amount, or wait a while and try again.",
    fix: "Ask them to try a smaller amount, or wait a while and try again.",
  }
  if (d === "liquidate" && error === 3 && detail === 3) return {
    code: "TXID-5008", title, why: "The loan wasn't eligible to be liquidated when this ran.",
    because: "that loan couldn't be liquidated at that moment", next: "There is nothing to retry unless the loan becomes eligible.",
    fix: "There is nothing to retry unless the loan becomes eligible.",
  }
  return {
    code: "TXID-5008", title, why: "The contract returned an error instead of carrying out the action. The numbers are under Technical detail, for your developers.",
    because: "the app's contract turned it down", next: "We're checking the exact reason and will come back to you. Please don't retry until then.",
    fix: ASK_DEVELOPERS,
  }
}

const DID_NOT: Record<Exclude<Doing, null>, string> = {
  withdraw: "the withdrawal didn't happen", borrow: "the loan didn't go through", collateral: "the change wasn't made", repay: "the repayment didn't happen",
  liquidate: "the liquidation didn't happen", supply: "the deposit didn't happen", send: "the transfer didn't happen",
}

export function explainQuiet(r: Refused, method: string | null, url: string | null) {
  const d = doing(method)
  const w = wordsFor(r.codes, d)
  // Said only when the record shows it: a token transfer out of the wallet
  // means something did move, whatever the contract returned.
  const money = r.moved ? "" : " Nothing left your wallet apart from the network fee."
  return {
    code: w.code,
    title: w.title,
    why: `${w.why} Block explorers still mark it as a success.`,
    fix: w.fix,
    reply: `The explorer shows your transaction as successful, but ${d ? DID_NOT[d] : "nothing happened"}, because ${w.because}.${money} ${w.next}${url ? `\n\n${url}` : ""}`,
    technical: `Failure(${r.codes.join(", ")}): the contract returned an error without reverting.`,
  }
}

/**
 * A smart wallet's action that failed inside a transaction somebody else sent.
 * The explorer shows the outer one, which worked.
 */
export function explainInner(url: string | null) {
  return {
    code: "TXID-5008",
    title: "It shows as successful, but the customer's action inside it failed",
    why: "The customer uses a smart wallet, so another account sent this for them. That part worked, and what they asked for was refused.",
    fix: ASK_DEVELOPERS,
    reply: `The explorer shows that transaction as successful, but the action inside it didn't go through. We're checking the exact reason and will come back to you. Please don't retry until then.${url ? `\n\n${url}` : ""}`,
    technical: "The smart wallet reported that its own call failed.",
  }
}
