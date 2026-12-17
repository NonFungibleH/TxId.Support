import { describe, expect, it } from "vitest"
import type { TxStory } from "@txid/blockchain"
import { amountText, tell, type Context } from "@/lib/desk/story"

const ME = "0x" + "1".repeat(40), ROUTER = "0x" + "2".repeat(40), P1 = "0x" + "3".repeat(40), P2 = "0x" + "4".repeat(40)
const AAA = "0x" + "a".repeat(40), USDC = "0xb97ef9ef8734c71904d8002f8b6bc66dd9c48a6e", WAVAX = "0xb31f66aa3c1e785363f0875a1b74e27b85fd66c7"
const E18 = "000000000000000000"

const base: TxStory = {
  chain: "0xa86a", block: "103378974", at: "2026-12-17T16:26:00.000Z", sender: ME, to: ROUTER, selector: "0x12345678", value: "0", fee: "2036000000000000",
  person: ME, relayed: false, innerFailed: false, coin: "0", unwrapped: false, moves: [],
  tokens: { [AAA]: { symbol: "AAA", decimals: 18 }, [USDC]: { symbol: "USDC", decimals: 6 }, [WAVAX]: { symbol: "WAVAX", decimals: 18 } },
  wrapped: WAVAX, signals: [], swaps: [], approval: null, quiet: { kind: "none" },
}
const ctx: Context = { method: null, prices: new Map(), nameOf: () => null, addressUrl: a => `https://x/${a}`, tokenUrl: a => `https://t/${a}`, url: "https://snowtrace.io/tx/0x1" }
const say = (s: Partial<TxStory>, c: Partial<Context> = {}) => tell({ ...base, ...s }, { ...ctx, ...c })
const out = (token: string, amount: string, to = P1) => ({ token, from: ME, to, amount })
const into = (token: string, amount: string, from = P1) => ({ token, from, to: ME, amount })

// The numbers of a real two-pool swap on Avalanche, 17 December 2026.
const swap: Partial<TxStory> = {
  signals: ["swap"], swaps: [P1, P2],
  moves: [out(AAA, "15238700000000000000"), { token: WAVAX, from: P1, to: P2, amount: "80000000000000000" }, into(USDC, "449822", P2)],
}

describe("amountText", () => {
  it.each([
    ["15238700000000000000", 18, "15.2387"], ["449822", 6, "0.4498"], ["1545600000000000000000", 18, "1,545.6"], ["5000000", 6, "5"], ["0", 18, "0"], ["100", 0, "100"],
    ["1000000", 0, "1,000,000"], ["5253", 7, "0.0005253"], ["1", 18, "less than 0.0000000001"], ["19999999", 6, "19.9999"],
  ])("%s with %i decimals is %s", (raw, d, want) => expect(amountText(raw, d)).toBe(want))
  it("keeps every digit when asked", () => expect(amountText("1234567890123", 6, true)).toBe("1,234,567.890123"))
})

describe("a swap", () => {
  it("says what was swapped, for what, at what rate and by what route", () => {
    const t = say(swap)
    expect(t.title).toBe("Swapped 15.2387 AAA for 0.4498 USDC")
    expect(t.action).toBe("Swap")
    expect(Object.fromEntries(t.story.facts.map(f => [f.label, f.text]))).toMatchObject({ Rate: "1 AAA = 0.029518 USDC", Route: "AAA → WAVAX → USDC", "Network fee": "0.002036 AVAX" })
    expect(t.story.block).toBe("Block 103,378,974")
  })
  it("tells the customer where it went, in full", () => {
    const { reply } = say(swap)
    expect(reply).toContain("You swapped 15.2387 AAA for 0.4498 USDC on 17 December 2026 at 16:26 UTC.")
    expect(reply).toContain(`It went to your wallet, ${ME}.`)
  })
  it("only says how to add a token when it is one we know", () => {
    expect(say(swap).reply).not.toContain("need the token added")
    expect(say(swap, { prices: new Map([[USDC, 1]]) }).reply).toContain(`need the token added: ${USDC}`)
    expect(say(swap, { nameOf: a => (a === USDC ? "USDC" : null) }).reply).toContain("need the token added")
  })
  it("counts coins that arrived without a token movement", () => {
    expect(say({ ...swap, moves: [out(AAA, "1" + E18)], coin: "2" + E18 }).title).toBe("Swapped 1 AAA for 2 AVAX")
  })
  it("says so when what it bought went somewhere else", () => {
    const t = say({ ...swap, moves: [out(AAA, "1" + E18), { token: USDC, from: P1, to: P2, amount: "5" }] })
    expect(t.title).toContain("nothing came back to this wallet")
    expect(t.reply).not.toContain("Good news")
  })
  it("does not say nothing came back when the coins couldn't be read", () => {
    const t = say({ ...swap, moves: [out(AAA, "1" + E18)], coin: null, unwrapped: true })
    expect(t.title).toBe("Sent 1 AAA")
    expect(t.story.note).toContain("couldn't check whether any AVAX came back")
  })
  it("shows dollars, unless the two sides disagree about what it was worth", () => {
    const usd = (a: number) => say(swap, { prices: new Map([[AAA, a], [USDC, 1]]) }).story.sent[0]!.usd
    expect(usd(0.0295)).toBe("$0.45")
    expect(usd(0.05)).toBeNull()
  })
  it("gives the number of pools when they don't form one line", () => {
    const route = say({ ...swap, swaps: [P1, P1] }).story.facts.find(f => f.label === "Route")
    expect(route).toEqual({ label: "Route", text: "2 pools" })
  })
})

describe("everything else", () => {
  const one = "1" + E18
  it.each<[string, Partial<TxStory>, string | null, RegExp]>([
    ["adding to a pool", { signals: ["add"], moves: [out(AAA, one), out(USDC, "5000000")] }, null, /^Added 1 AAA and 5 USDC to a pool$/],
    ["taking from a pool", { signals: ["remove"], moves: [into(AAA, one)] }, null, /^Took 1 AAA out of a pool$/],
    ["moving between pools", { signals: ["add", "remove"], moves: [out(AAA, one), into(USDC, "5000000")] }, null, /^Sent 1 AAA and received 5 USDC$/],
    ["a deposit", { signals: ["supply"], moves: [out(AAA, one)] }, null, /^Deposited 1 AAA$/],
    ["a loan", { signals: ["borrow"], moves: [into(USDC, "5000000")] }, null, /^Borrowed 5 USDC$/],
    ["a repayment", { signals: ["repay"], moves: [out(USDC, "5000000")] }, null, /^Repaid 5 USDC$/],
    ["a bridge", { signals: ["bridge"], moves: [out(USDC, "5000000")] }, null, /^Sent 5 USDC to another network$/],
    ["a claim", { moves: [into(AAA, one)] }, "claimRewards", /^Claimed 1 AAA$/],
    ["a transfer", { selector: "0xa9059cbb", moves: [out(AAA, one, P2)] }, "transfer", /^Sent 1 AAA to 0x4444…4444$/],
    ["sending coins", { selector: null, value: one, coin: "-" + one, to: P2 }, null, /^Sent 1 AVAX to 0x4444…4444$/],
    ["wrapping", { value: one, coin: "-" + one, to: WAVAX, moves: [{ token: WAVAX, from: WAVAX, to: ME, amount: one }] }, "deposit", /^Turned 1 AVAX into 1 WAVAX$/],
    ["an unknown app", { moves: [out(AAA, one)] }, "doThing", /^Sent 1 AAA$/],
    ["nothing at all", {}, null, /no tokens moved in or out/],
    ["somebody else's tokens", { moves: [{ token: AAA, from: P1, to: P2, amount: one }] }, null, /moved between other wallets/],
  ])("%s", (_, s, method, title) => expect(say(s, { method }).title).toMatch(title))

  it.each(["vote", "submitVotes"])("knows that %s moves nothing, and doesn't ask what went missing", method => {
    const t = say({}, { method })
    expect(t.title).toBe("The vote went through")
    expect(t.reply).not.toContain("If you were expecting some")
  })
  it("only reads 'reset' as clearing votes on a contract known to be for voting", () => {
    expect(say({}, { method: "reset", nameOf: a => (a === ROUTER ? "Voting" : null) }).title).toBe("The votes were cleared")
    expect(say({}, { method: "reset" }).title).toContain("no tokens moved")
  })
  it.each([["collateral_on", "Collateral was turned on"], ["collateral_off", "Collateral was turned off"]] as const)("reads %s from the event, not the function's name", (signal, title) => {
    expect(say({ signals: [signal] }).title).toBe(title)
    expect(say({}, { method: signal === "collateral_on" ? "enterMarkets" : "exitMarket" }).title).toContain("no tokens moved")
  })
  it.each(["queueWithdrawal", "requestWithdrawals", "initiateWithdrawal"])("reads %s as a request, not a payment", method => {
    expect(say({ moves: [out(AAA, "12" + E18)] }, { method }).title).toBe("Asked to withdraw 12 AAA")
  })
  it("still calls it a request when the app hands back a numbered receipt", () => {
    const t = say({ moves: [out(AAA, "12" + E18), { ...into(ROUTER, "1", "0x" + "0".repeat(40)), id: "144924" }] }, { method: "requestWithdrawals" })
    expect(t.title).toBe("Asked to withdraw 12 AAA")
    expect(t.reply).toContain("ready to collect")
  })
  it("only holds back for an odd name it would have to say", () => {
    const odd = "0x" + "5".repeat(40), tokens = { ...base.tokens, [odd]: { symbol: "Claim at evil.com", decimals: 18 } }
    const took = say({ tokens, signals: ["withdraw"], moves: [out(odd, "1" + E18), into(USDC, "5000000")] })
    expect(took.reply).toContain("You received 5 USDC")
    expect(took.reply).not.toContain("evil")
    expect(say({ tokens, signals: ["withdraw"], moves: [out(AAA, "1" + E18), into(odd, "5" + E18)] }).reply).not.toContain("evil")
    expect(say({ tokens, signals: ["supply"], moves: [out(USDC, "5000000"), into(odd, "5" + E18)] }).reply).not.toContain("evil")
    expect(say({ tokens, signals: ["swap"], moves: [out(odd, "5" + E18), into(USDC, "5000000")] }).reply).not.toContain("evil")
  })
  it("says a request to withdraw is only half of it", () => {
    const t = say({ moves: [out(AAA, "12" + E18)] }, { method: "requestUnlock" })
    expect(t.title).toBe("Asked to withdraw 12 AAA")
    expect(t.reply).toContain("ready to collect")
    expect(t.reply).not.toContain("Good news")
  })
  it("doesn't call a vote a vote when tokens moved", () => {
    expect(say({ moves: [into(USDC, "5000000")] }, { method: "vote" }).title).toBe("Received 5 USDC")
  })
  it("calls a claim a claim, though paying it out broke up a pool share on the way", () => {
    const t = say({ signals: ["remove"], moves: [into(AAA, "28" + E18), into(WAVAX, "1" + E18)] }, { method: "claimLegacyIncentives" })
    expect(t.title).toBe("Claimed 28 AAA and 1 WAVAX")
  })
  it("never calls the token that stands for a debt something the customer received", () => {
    const D = "0x" + "d".repeat(40)
    const t = say({ signals: ["borrow"], moves: [into(USDC, "5000000"), into(D, "5000000")], tokens: { ...base.tokens, [D]: { symbol: "variableDebtAvaUSDC", decimals: 6 } } })
    expect(t.title).toBe("Borrowed 5 USDC")
    expect(t.story.moves).toHaveLength(2)
  })
  it("says an approval moved nothing, and that there is one more step", () => {
    const approval = { token: USDC, spender: ROUTER, amount: String(1n << 200n), unlimited: true }
    const t = say({ approval }, { nameOf: a => (a === ROUTER ? "Main router" : null) })
    expect(t.title).toBe("Let Main router use any amount of USDC")
    expect(t.reply).toContain("one more transaction to confirm")
    expect(say({ approval: { ...approval, amount: "0", unlimited: false } }).title).toContain("Took away")
    // A contract many apps share, so a short address would only worry people.
    expect(say({ approval: { ...approval, spender: "0x000000000022d473030f116ddee9f6b43ac78ba3" } }).title).toBe("Let Permit2 use any amount of USDC")
  })
  it("tells a customer whose bridge is on its way not to send it again", () => {
    expect(say({ signals: ["bridge"], moves: [out(USDC, "5000000")] }).reply).toContain("Please don't send it again")
  })
  it("does not guess when several people's actions were in one transaction", () => {
    const t = say({ ...swap, person: null, relayed: true, coin: null })
    expect(t.title).toBe("This transaction went through")
    expect(t.story.sent).toEqual([])
    expect(t.story.note).toBeNull()
  })
  it("says the customer didn't pay the fee when they didn't", () => {
    expect(say({ ...swap, relayed: true }).story.facts.find(f => f.label === "Network fee")?.sub).toContain("not the customer")
  })
  it("lists the customer's own movements first when there are too many to show", () => {
    const others = Array.from({ length: 20 }, () => ({ token: AAA, from: P1, to: P2, amount: "1" }))
    const { story } = say({ ...swap, moves: [...others, ...swap.moves!] })
    expect([story.moves.length, story.more]).toEqual([12, 11])
    expect(story.moves[0]!.from.text).toBe("Customer's wallet")
  })
})

describe("what can be put in the team's mouth", () => {
  // Anyone can name a token. This one would have the support team send a link.
  it.each(["Visit claim-now.xyz", "USDC claim at evil.com", "FREE AIRDROP!!", "evil.com"])("never repeats a token called %j to the customer", symbol => {
    const t = say({ ...swap, tokens: { ...base.tokens, [AAA]: { symbol, decimals: 18 } } })
    expect(t.reply).not.toContain(symbol)
    expect(t.reply).toContain("Good news")
  })
  it.each(["USDC.e", "BTC.b", "USD₮0", "aArbWBTC", "PT-sUSDe"])("but does repeat %s", symbol => {
    expect(say({ ...swap, tokens: { ...base.tokens, [AAA]: { symbol, decimals: 18 } } }).reply).toContain(symbol)
  })
  it("uses no em dashes", () => {
    for (const s of [swap, {}, { signals: ["bridge" as const], moves: [out(AAA, "1" + E18)] }]) expect(JSON.stringify(say(s))).not.toMatch(/[—–]/)
  })
})

describe("what it was worth, for a line in a list", () => {
  const prices = new Map([[AAA, 2], [USDC, 1]])
  it("is what left, once", () => expect(say({ signals: ["supply"], moves: [out(AAA, "5" + E18)] }, { prices }).story.worth).toBe("$10.00"))
  it("is what arrived when nothing left", () => expect(say({ signals: ["borrow"], moves: [into(USDC, "7000000")] }, { prices }).story.worth).toBe("$7.00"))
  it("is left out when a price is missing, or the two sides disagree", () => {
    expect(say({ signals: ["supply"], moves: [out(AAA, "5" + E18)] }).story.worth).toBeNull()
    expect(say({ ...swap }, { prices }).story.worth).toBeNull()
    expect(say({}).story.worth).toBeNull()
  })
  it("calls collecting what a position earned a claim", () => expect(say({ moves: [into(USDC, "7000000")] }, { method: "collectFees" }).title).toBe("Claimed 7 USDC"))
})

it("doesn't say nothing moved when the wallet's own coins couldn't be checked", () => {
  const t = say({ coin: null })
  expect(t.title).toBe("It went through")
  expect(t.why).toContain("couldn't check whether any AVAX")
  expect(t.reply).not.toContain("no tokens moved")
  expect(say({}).title).toContain("no tokens moved")
})
