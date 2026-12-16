import { describe, expect, it } from "vitest"
import { explainQuiet } from "@/lib/desk/quiet"

/** Numbers from real mainnet transactions, except the empty-market case, which is from verified source. */
const q = (codes: [number, number, number], method: string | null, moved = false) => explainQuiet({ kind: "refused", codes, moved }, method, "https://snowtrace.io/tx/0x1")

describe("explainQuiet", () => {
  it.each([
    [[3, 40, 4], "redeemUnderlying", "withdrawal", /backing your loan/, "TXID-5012"],
    [[3, 14, 4], "borrow", "loan", /collateral doesn't cover/, "TXID-5012"],
    [[14, 3, 4], "exitMarket", "change", /still backing your loan/, "TXID-5012"],
    [[3, 74, 4], "transfer", "transfer", /backing your loan/, "TXID-5012"],
    [[9, 45, 3], "redeem", "withdrawal", /more than you have deposited/, "TXID-2005"],
    [[14, 9, 0], "borrow", "loan", /wasn't enough of that asset/, "TXID-5003"],
  ] as const)("%j on %s", (codes, method, noun, reason, code) => {
    const a = q([...codes], method)
    expect(a.title).toContain(`the ${noun} was refused`)
    expect(a.reply).toMatch(reason)
    expect(a.reply).toContain("shows your transaction as successful")
    expect(a.code).toBe(code)
  })

  it("does not read the controller's 14 as an empty market, or the reverse", () => {
    expect(q([14, 9, 0], "exitMarket").code).toBe("TXID-5008")
    expect(q([14, 3, 4], "borrow").code).toBe("TXID-5003")
  })

  it("admits it does not know numbers it has not seen", () => {
    const a = q([1, 63, 0], null)
    expect(a.title).toBe("It shows as successful, but the contract refused it")
    expect(a.reply).toContain("We're checking the exact reason")
  })

  it("does not promise nothing left the wallet when something did", () => {
    expect(q([3, 40, 4], "redeem").reply).toContain("Nothing left your wallet")
    expect(q([3, 40, 4], "redeem", true).reply).not.toContain("Nothing left your wallet")
  })

  it("has no em dashes or jargon in the reply", () => {
    for (const m of ["redeem", "borrow", "exitMarket", "repayBorrow", "mint", "liquidateBorrow", null]) {
      expect(q([3, 1, 4], m).reply).not.toMatch(/[—–]|revert|Failure\(/)
    }
  })
})
