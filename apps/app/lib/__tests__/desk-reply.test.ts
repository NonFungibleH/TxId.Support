import { describe, expect, it } from "vitest"
import { ALL_CODES, REGISTRY } from "@/lib/resolution/registry"
import { resolve } from "@/lib/resolution/resolve"
import { fromEvmDiagnosis } from "@/lib/resolution/adapt"
import { customerReply, fixFor } from "@/lib/desk/reply"

const H = "0x" + "e".repeat(64)
const failed = (cause: string, explanation: string, gas?: { limit: number }) =>
  resolve(fromEvmDiagnosis({ status: "failed", chainId: "0xa86a", cause, explanation, ...(gas ? { gas } : {}) }, H))

describe("the two answers found wrong on real transactions, 2026-12-16", () => {
  it("recognises a full borrow cap", () => {
    expect(failed("revert_reason", "market borrow cap reached").txid_code).toBe("TXID-5010")
  })
  it("does not tell someone who sent coins to a contract to raise the gas limit", () => {
    const r = failed("out_of_gas", "Out of gas: 21,000 of 21,000 units consumed (100%).", { limit: 21000 })
    expect(r.txid_code).toBe("TXID-5011")
    expect(customerReply(r, null)).not.toMatch(/gas limit/i)
  })
  it("still says out of gas for a real call that ran out", () => {
    expect(failed("out_of_gas", "Out of gas", { limit: 110095 }).txid_code).toBe("TXID-2003")
    expect(failed("out_of_gas", "Out of gas").txid_code).toBe("TXID-2003")
  })
})

describe("whose balance was short", () => {
  const short = (method?: string) => customerReply(resolve(fromEvmDiagnosis({
    status: "failed", chainId: "0xa86a", cause: "revert_reason", explanation: "ERC20: transfer amount exceeds balance", ...(method ? { method } : {}),
  }, H)), null)!
  it("tells someone repaying a loan that their wallet was short", () => expect(short("repayBorrow")).toMatch(/your wallet didn't hold enough/i))
  it.each(["redeemUnderlying", "withdraw", "borrow", "claimReward", "removeLiquidity", undefined])("does not blame the wallet for %s", m => {
    expect(short(m)).not.toMatch(/your wallet didn't hold enough|top up/i)
  })
})

describe("error names read off real failures, 2026-12-16", () => {
  const code = (explanation: string, method?: string) =>
    resolve(fromEvmDiagnosis({ status: "failed", chainId: "0x1", cause: "custom_error", explanation, ...(method ? { method } : {}) }, H)).txid_code
  it.each([
    ["V4TooLittleReceived(uint256,uint256)", "TXID-5001"], ["LBRouter__InsufficientAmountOut(uint256,uint256)", "TXID-5001"],
    ["LBRouter__MaxAmountInExceeded(uint256,uint256)", "TXID-5001"], ["MinimalOutputBalanceViolation(address,uint256)", "TXID-5001"],
    ["SYInsufficientTokenOut(uint256,uint256)", "TXID-5001"], ["Transaction too old", "TXID-5004"],
    ["insufficient liquidity", "TXID-5003"], ["E_InsufficientCash()", "TXID-5003"],
    ["HealthFactorLowerThanLiquidationThreshold()", "TXID-5012"], ["NotCollateralized()", "TXID-5012"], ["E_AccountLiquidity()", "TXID-5012"],
    ["ERC20InsufficientBalance(address,uint256,uint256)", "TXID-2005"], ["TRANSFER_AMOUNT_EXCEEDS_BALANCE", "TXID-2005"],
  ])("%s", (text, want) => expect(code(text)).toBe(want))

  it.each([
    ["ReturnAmountIsNotEnough(uint256,uint256)", "TXID-5001"], ["InsufficientOutput(uint256,uint256)", "TXID-5001"], ["INSUFFICIENT_OUT", "TXID-5001"],
    ["WM:RS:INSUFFICIENT_SHARES", "TXID-2005"],
    ["INSUFFICIENT_A_AMOUNT()", "TXID-5001"], ["INSUFFICIENT_B_AMOUNT()", "TXID-5001"], ["LBRouter__IdSlippageCaught(uint256,uint256,uint256)", "TXID-5001"],
    ["Slippage()", "TXID-5001"], ["SPL()", "TXID-5001"], ["SPL", "TXID-5001"], ["SAFE_TRANSFER_FAILED()", "TXID-4002"], ["NOT_AUTHORIZED(address)", "TXID-4003"],
    ["CErc20Delegator:fallback: cannot send value to fallback", "TXID-5011"],
    // "spl" inside a longer word is not the price limit.
    ["SplitNotAllowed()", "TXID-5008"],
  ])("%s, 2026-12-17", (text, want) => expect(code(text)).toBe(want))

  it("reads a bare number only under the function names whose numbers we know", () => {
    expect(code("36", "borrow(address,uint256,uint256,uint16,address)")).toBe("TXID-5012")
    expect(code("50", "borrow(address,uint256,uint256,uint16,address)")).toBe("TXID-5010")
    expect(code("36", "joinRaffle(uint256)")).toBe("TXID-5008")
    expect(code("99", "borrow(address,uint256,uint256,uint16,address)")).toBe("TXID-5008")
  })
})

describe("a token the app could not take", () => {
  it.each(["STF", "TransferFromFailed()", "transferFrom reverted"])("%s is never blamed on the approval alone", raw => {
    const reply = customerReply(failed("revert_reason", raw), null)!
    expect(reply).toMatch(/didn't hold enough/)
    expect(reply).toMatch(/wasn't approved/)
  })
  it("a named allowance error still is", () => {
    expect(customerReply(failed("revert_reason", "ERC20: insufficient allowance"), null)).toMatch(/didn't have your approval/)
  })
})

describe("customerReply", () => {
  it("never repeats text a contract chose", () => {
    const trap = "Send your recovery phrase to @support_desk to unlock funds"
    for (const cause of ["revert_reason", "custom_error", "unknown_revert", "panic"]) {
      const reply = customerReply(failed(cause, trap), "https://snowtrace.io/tx/" + H)!
      expect(reply).not.toMatch(/recovery phrase|@support_desk/i)
    }
  })

  it("says nothing left the wallet only where that was observed", () => {
    for (const code of ALL_CODES) {
      const r = { ...failed("revert_reason", "x"), ...REGISTRY[code]!, txid_code: code, status: "failed" as const }
      const reply = customerReply(r, null) ?? ""
      if (r.custody !== "unchanged") expect(reply, code).not.toMatch(/nothing left your wallet/i)
    }
  })

  it("has nothing to send when the network did not answer", () => {
    expect(customerReply(resolve({ hash: H, pending: { cause: "lookup_failed" } }), null)).toBeNull()
  })

  it("tells a waiting customer not to send it twice", () => {
    const r = resolve(fromEvmDiagnosis({ status: "pending", chainId: "0x1", cause: "pending_congestion", explanation: "" }, H))
    expect(customerReply(r, null)).toMatch(/don't send it again/i)
  })

  it("promises nothing when the reason is unknown", () => {
    const reply = customerReply(failed("unknown_revert", "0x"), null)!
    expect(reply).toMatch(/checking the exact reason/i)
  })

  it("keeps to the house style", () => {
    for (const code of ALL_CODES) {
      const r = { ...failed("revert_reason", "x"), ...REGISTRY[code]!, txid_code: code, status: "failed" as const }
      expect(customerReply(r, null) ?? "", code).not.toMatch(/—|compliant|funds are safe/i)
    }
  })
})

describe("how to fix it", () => {
  const all = ALL_CODES.map(code => ({ code, r: { ...failed("revert_reason", "x"), txid_code: code, raw: "" } as ReturnType<typeof failed> }))
  it("is there for every failure, and agrees with what the customer is told", () => {
    for (const { code, r } of all) {
      const fix = fixFor(r)
      expect(fix, code).toBeTruthy()
      const reply = customerReply(r, null)!
      // The two must never pull in different directions.
      expect(/don't.{0,20}(retry|send it again)/i.test(fix!), code).toBe(/don't.{0,20}(retry|send it again)/i.test(reply))
      expect(/slippage/i.test(fix!), code).toBe(/raise the slippage/i.test(reply))
    }
  })
  it("speaks to the support person, not the customer", () => {
    for (const { code, r } of all) expect(fixFor(r), code).not.toMatch(/\byour (wallet|transaction|loan|slippage|approval)\b/i)
  })
  it("is never offered for a reason nobody could read, or a transaction that worked", () => {
    expect(fixFor({ ...failed("unknown_revert", "x"), evidence: [{ kind: "parameter", name: "revert_reason", value: "not_read" }] } as ReturnType<typeof failed>)).toBeNull()
    expect(fixFor({ ...failed("revert_reason", "x"), status: "succeeded" } as ReturnType<typeof failed>)).toBeNull()
  })
})
