import { beforeEach, describe, expect, it, vi } from "vitest"
import { resolve } from "@/lib/resolution/resolve"
import type { ResolveInput } from "@/lib/resolution/types"

const H = "0x" + "f".repeat(64)
const WALLET = "0x" + "1".repeat(40)
const ROUTER = "0x" + "2".repeat(40)

let onChain: Record<string, ResolveInput>
const resolveByHash = vi.fn(async (hash: string, o: { chain?: string }) => resolve(onChain[o.chain ?? "*"] ?? { hash, onchain: "not_found" }))
vi.mock("@/lib/resolution/gather", () => ({ resolveByHash: (h: string, o: { chain?: string }) => resolveByHash(h, o) }))

const readSentHistory = vi.fn()
const addressKind = vi.fn<(address: string, chain: string) => Promise<string>>()
vi.mock("@txid/blockchain", async orig => ({ ...(await orig<object>()), readSentHistory: (...a: unknown[]) => readSentHistory(...a), addressKind: (a: string, c: string) => addressKind(a, c) }))

const readStory = vi.fn()
const readStories = vi.fn()
vi.mock("@/lib/desk/read-story", () => ({ readStory: (...a: unknown[]) => readStory(...a), readStories: (...a: unknown[]) => readStories(...a) }))
const pricesAt = vi.fn<(...a: unknown[]) => Promise<Map<string, number>>>(async () => new Map())
vi.mock("@/lib/desk/prices", () => ({ pricesAt: (...a: unknown[]) => pricesAt(...a) }))

const { lookup, explainTransaction, tellAll, actionLabel } = await import("@/lib/desk/lookup")

const desk = {
  id: "d", name: "Example", link: "x", website: null, example: null, enabled: true,
  chains: ["0xa86a", "0x2105"], contracts: [{ address: ROUTER, chain: "0xa86a", name: "Router" }],
  logo: null, contractsSource: null, contractsCheckedOn: null, monthlyLimit: 25,
}
const reverted = (chain: string): ResolveInput => ({ hash: H, chain, onchain: "failure", revert: { cause: "revert_reason", reason: "ERC20: transfer amount exceeds balance" } })
const silent: ResolveInput = { hash: H, pending: { cause: "lookup_failed" } }

beforeEach(() => { onChain = {}; resolveByHash.mockClear(); readSentHistory.mockReset(); addressKind.mockReset(); addressKind.mockResolvedValue("wallet"); readStory.mockReset(); readStory.mockResolvedValue(null); pricesAt.mockClear() })

describe("explainTransaction", () => {
  it("explains a failure on one of the protocol's networks", async () => {
    onChain["0x2105"] = reverted("0x2105")
    const a = await explainTransaction(H, desk)
    expect(a).toMatchObject({ outcome: "failed", chainName: "Base", code: "TXID-2005" })
    expect(a.reply).toContain("basescan.org/tx/")
  })

  it("never says a transaction does not exist while a network is silent", async () => {
    onChain["0x2105"] = silent
    const a = await explainTransaction(H, desk)
    expect(a.outcome).toBe("unknown")
    expect(a.why).toContain("Base didn't answer")
    expect(a.reply).toBeNull()
  })

  const unread: ResolveInput = {
    hash: H, chain: "0xa86a", onchain: "failure", revert: { cause: "unknown_revert", reason: "could not be READ" },
    evidence: [{ kind: "parameter", name: "revert_reason", value: "not_read" }],
  }

  it("tries again when the node was too slow to say why it failed", async () => {
    resolveByHash.mockImplementationOnce(async () => resolve(unread))
    onChain["0xa86a"] = reverted("0xa86a")
    expect(await explainTransaction(H, { ...desk, chains: ["0xa86a"] })).toMatchObject({ outcome: "failed", code: "TXID-2005" })
    expect(resolveByHash).toHaveBeenCalledTimes(2)
  })

  it("shows the contract's own words when it gave some, and never sends them to the customer", async () => {
    onChain["0xa86a"] = { hash: H, chain: "0xa86a", onchain: "failure", revert: { cause: "revert_reason", reason: "Token: transfer failed" } }
    const a = await explainTransaction(H, { ...desk, chains: ["0xa86a"] })
    expect(a.why).toContain('"Token: transfer failed"')
    expect(a.reply).not.toContain("Token: transfer failed")
  })

  it.each([
    "The smart contract reverted but did not return a specific error message.",
    "The contract reverted with an unrecognized error.",
    "The contract reverted with an error we could not name: the contract's ABI could not be read, so its own definitions were never checked.",
  ])("never quotes our own note as if the contract had said it: %s", async reason => {
    onChain["0xa86a"] = { hash: H, chain: "0xa86a", onchain: "failure", revert: { cause: "unknown_revert", reason } }
    const a = await explainTransaction(H, { ...desk, chains: ["0xa86a"] })
    expect(a.title).toContain("can't name the reason")
    expect(a.why).not.toContain(reason)
  })

  it("never blames the contract for an error nobody read", async () => {
    onChain["0xa86a"] = unread
    const a = await explainTransaction(H, { ...desk, chains: ["0xa86a"] })
    expect(a.title).toContain("couldn't read the reason")
    expect(a.why).not.toMatch(/contract/i)
    expect(a.reply).toContain("We're checking the exact reason")
  })

  it("says not found only when every network answered", async () => {
    const a = await explainTransaction(H, desk)
    expect(a.outcome).toBe("not_found")
    expect(a.why).toContain("Avalanche or Base")
  })

  it("points out a transaction on a network the protocol is not on", async () => {
    onChain["*"] = reverted("0xa4b1")
    const a = await explainTransaction(H, desk)
    expect(a).toMatchObject({ otherNetwork: true, chainName: "Arbitrum" })
    expect(a.reply).toContain("is on Arbitrum, and we were expecting one on Avalanche or Base")
  })
})

describe("what a transaction did", () => {
  const one = { ...desk, chains: ["0xa86a"] }
  const USDC = "0x" + "5".repeat(40), POOL = "0x" + "6".repeat(40)
  const story = (o = {}) => ({
    chain: "0xa86a", block: "5", at: "2026-12-17T10:00:00.000Z", sender: WALLET, to: ROUTER, selector: "0x12345678", value: "0", fee: "1", person: WALLET, relayed: false, innerFailed: false,
    coin: "0", unwrapped: false, moves: [{ token: USDC, from: WALLET, to: POOL, amount: "5000000" }], tokens: { [USDC]: { symbol: "USDC", decimals: 6 } }, wrapped: null,
    signals: ["supply"], swaps: [], approval: null, quiet: { kind: "none" }, ...o,
  })
  beforeEach(() => { onChain["0xa86a"] = { hash: H, chain: "0xa86a", onchain: "success" } })

  it("is told in place of only saying it went through", async () => {
    readStory.mockResolvedValue(story())
    const a = await explainTransaction(H, one)
    expect(a).toMatchObject({ outcome: "succeeded", action: "Deposit", title: "Deposited 5 USDC" })
    expect(a.story?.facts.find(f => f.label === "Contract used")).toMatchObject({ text: "Router", ours: true })
  })
  it("is never guessed at when it couldn't be read", async () => {
    const a = await explainTransaction(H, one)
    expect(a).toMatchObject({ outcome: "succeeded", title: "This transaction went through" })
    expect(a.why).toContain("couldn't load the details")
    expect(a.story).toBeUndefined()
  })
  it.each([["the contract refused it", { quiet: { kind: "refused", codes: [3, 40, 4], moved: false } }], ["a smart wallet's own action failed", { innerFailed: true }]])("is a failure when %s inside a success", async (_, o) => {
    readStory.mockResolvedValue(story(o))
    const a = await explainTransaction(H, one)
    expect(a).toMatchObject({ outcome: "failed", quiet: true })
    expect(a.reply).not.toContain("Good news")
  })
  it("adds the facts to a failure and leaves its reason alone", async () => {
    onChain["0xa86a"] = reverted("0xa86a")
    readStory.mockResolvedValue(story({ moves: [], signals: [] }))
    const a = await explainTransaction(H, one)
    expect(a).toMatchObject({ outcome: "failed", code: "TXID-2005" })
    expect(a.title).not.toContain("no tokens moved")
    expect(a.story?.facts.length).toBeGreaterThan(2)
  })
  it("names a failed bundle by what it was for", async () => {
    onChain["0xa86a"] = { ...reverted("0xa86a"), method: "multicall" } as ResolveInput
    readStory.mockResolvedValue(story({ moves: [], signals: [], method: "increaseLiquidity" }))
    expect((await explainTransaction(H, one)).action).toBe("Add liquidity")
  })

  const H2 = "0x" + "a".repeat(64), H3 = "0x" + "b".repeat(64)
  it("is told for a whole list, leaving out what couldn't be read", async () => {
    readStories.mockResolvedValue(new Map([[H, story()], [H2, story({ signals: [], moves: [], method: undefined })]]))
    const r = await tellAll([{ hash: H }, { hash: H2, method: "vote" }, { hash: H3 }], "0xa86a", one)
    expect(r.map(a => [a.hash, a.outcome, a.title])).toEqual([[H, "succeeded", "Deposited 5 USDC"], [H2, "succeeded", "The vote went through"]])
    expect(r[0]!.reply).toContain("You deposited 5 USDC")
    expect(resolveByHash).not.toHaveBeenCalled()
  })
  it("never calls a refusal a success in a list either, and leaves an ordinary failure to be explained properly", async () => {
    readStories.mockResolvedValue(new Map([[H, story({ innerFailed: true })], [H2, story({ failed: true, moves: [] })]]))
    expect(await tellAll([{ hash: H }, { hash: H2 }], "0xa86a", one)).toMatchObject([{ hash: H, outcome: "failed", quiet: true }])
  })

  it("waits for the customer's own coins rather than leave them out, except for a vote", async () => {
    const unsure = { coin: null, unsure: true, moves: [], signals: [] }
    readStories.mockResolvedValue(new Map([[H, story(unsure)], [H2, story(unsure)]]))
    expect((await tellAll([{ hash: H }, { hash: H2, method: "vote" }], "0xa86a", one)).map(a => a.hash)).toEqual([H2])
    expect(readStories).toHaveBeenLastCalledWith([H, H2], "0xa86a", "skip")
    const all = await tellAll([{ hash: H }], "0xa86a", one, true)
    expect(readStories).toHaveBeenLastCalledWith([H], "0xa86a", "read")
    expect(all[0]!.story!.note).toContain("couldn't check")
  })

  // The price service is another company's. It may know the token and the time, and nothing else.
  it("never tells the price service whose transaction it is", async () => {
    readStory.mockResolvedValue(story())
    await explainTransaction(H, one)
    expect(pricesAt.mock.calls).toEqual([["0xa86a", ["coin", USDC], "2026-12-17T10:00:00.000Z"]])
  })
})

describe("lookup of a wallet", () => {
  const tx = (o = {}) => ({ hash: H, blockNumber: "1", timestamp: "2026-12-01T00:00:00.000Z", to: ROUTER, failed: false, method: "repayBorrow", plainTransfer: false, ...o })

  it("keeps them in order and names the protocol's own contract", async () => {
    readSentHistory.mockResolvedValue({ kind: "ok", complete: false, txs: [tx(), tx({ failed: true, to: "0x" + "9".repeat(40), method: null })] })
    const r = await lookup(WALLET, { ...desk, chains: ["0xa86a"] })
    if (r.kind !== "wallet") throw new Error(r.kind)
    expect(r.networks[0]).toMatchObject({ status: "read", checked: 2, failed: 1, complete: false })
    expect(r.networks[0]!.txs.map(t => [t.failed, t.action, t.contractName])).toEqual([[false, "Repay loan", "Router"], [true, "Contract call", null]])
  })

  // Found 17 Dec 2026 on 5 of 13 real wallets: newer activity in other apps
  // pushed the protocol's own transactions off the list. One had 40, and 5 showed.
  it("never lets other apps push out the protocol's last ten", async () => {
    const elsewhere = Array.from({ length: 40 }, (_, i) => tx({ hash: `o${i}`, to: "0x" + "9".repeat(40) }))
    const theirs = Array.from({ length: 12 }, (_, i) => tx({ hash: `p${i}`, failed: i === 3 }))
    readSentHistory.mockResolvedValue({ kind: "ok", complete: true, txs: [...elsewhere, ...theirs] })
    const r = await lookup(WALLET, { ...desk, chains: ["0xa86a"] })
    if (r.kind !== "wallet") throw new Error(r.kind)
    expect(r.networks[0]!.txs.filter(t => t.contractName).map(t => t.hash)).toEqual(Array.from({ length: 10 }, (_, i) => `p${i}`))
  })

  it("keeps a network that did not answer apart from an empty one", async () => {
    readSentHistory.mockImplementation(async (_a: string, c: string) => (c === "0xa86a" ? { kind: "unavailable", reason: "503" } : { kind: "ok", txs: [], complete: true }))
    const r = await lookup(WALLET, desk)
    expect(r.kind === "wallet" && r.networks.map(n => n.status)).toEqual(["unavailable", "read"])
  })
})

describe("lookup of a contract address", () => {
  const nothingSent = { kind: "ok", complete: true, txs: [] }
  const other = "0x" + "9".repeat(40)

  it("confirms one on the protocol's list, with a reply to send", async () => {
    const r = await lookup(`is this yours? ${ROUTER.toUpperCase().replace("0X", "0x")}`, desk)
    if (r.kind !== "contract") throw new Error(r.kind)
    expect(r.check.known).toMatchObject([{ name: "Router", chainName: "Avalanche" }])
    expect(r.check.reply).toMatch(/^Yes, that address is Example's Router on Avalanche\.\n\nhttps:\/\/snowtrace\.io\/address\//)
  })

  it("has nothing to send a customer about one that is not on it", async () => {
    readSentHistory.mockResolvedValue(nothingSent); addressKind.mockImplementation(async (_a, c) => (c === "0x2105" ? "contract" : "wallet"))
    const r = await lookup(other, desk)
    expect(r).toMatchObject({ kind: "contract", check: { known: [], foundOn: ["Base"], haveList: true, reply: null } })
  })

  it("does not say 'not on the list' when there is no list", async () => {
    readSentHistory.mockResolvedValue(nothingSent); addressKind.mockResolvedValue("contract")
    expect(await lookup(other, { ...desk, contracts: [] })).toMatchObject({ kind: "contract", check: { haveList: false } })
  })

  it("treats anything that has sent a transaction as a customer's wallet", async () => {
    readSentHistory.mockResolvedValue({ ...nothingSent, txs: [{ hash: H, blockNumber: "1", timestamp: null, to: other, failed: false, method: null, plainTransfer: true, selector: null }] })
    addressKind.mockResolvedValue("contract")
    expect((await lookup(other, desk)).kind).toBe("wallet")
  })

  it("makes no claim when nobody could say what it is", async () => {
    readSentHistory.mockResolvedValue(nothingSent); addressKind.mockResolvedValue("unavailable")
    expect((await lookup(other, desk)).kind).toBe("wallet")
  })
})

describe("actionLabel", () => {
  it.each([
    ["repayBorrow", false, "Repay loan"], ["redeemUnderlying", false, "Withdraw"], ["claim_rewards", false, "Claim rewards"], ["addLiquidityNATIVE", false, "Add liquidity"], ["swapExactNATIVEForTokens", false, "Swap"], ["exactInputSingle", false, "Swap"], ["decreaseLiquidity", false, "Remove liquidity"], ["collectFees", false, "Collect fees"], ["multicall", false, "Several steps at once"],
    // A lender's word, not an exchange's.
    ["swapBorrowRateMode", false, "Swap borrow rate mode"], ["registerWithAVAXFee", false, "Register with avax fee"],
    [null, true, "Sent AVAX"], [null, false, "Contract call"],
  ])("%s reads as %s", (m, plain, want) => expect(actionLabel(m, plain as boolean, "0xa86a")).toBe(want))
  it("does not show a joke name found by its fingerprint", () => expect(actionLabel("get_block_hash_257335279069929", false, "0x1")).toBe("Contract call"))
})
