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

const { lookup, explainTransaction, actionLabel } = await import("@/lib/desk/lookup")

const desk = {
  id: "d", name: "Example", link: "x", website: null, example: null, enabled: true,
  chains: ["0xa86a", "0x2105"], contracts: [{ address: ROUTER, chain: "0xa86a", name: "Router" }],
  logo: null, accent: null, background: null, contractsSource: null, contractsCheckedOn: null,
}
const reverted = (chain: string): ResolveInput => ({ hash: H, chain, onchain: "failure", revert: { cause: "revert_reason", reason: "ERC20: transfer amount exceeds balance" } })
const silent: ResolveInput = { hash: H, pending: { cause: "lookup_failed" } }

beforeEach(() => { onChain = {}; resolveByHash.mockClear(); readSentHistory.mockReset(); addressKind.mockReset(); addressKind.mockResolvedValue("wallet") })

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
    expect(await explainTransaction(H, desk)).toMatchObject({ otherNetwork: true, chainName: "Arbitrum" })
  })
})

describe("lookup of a wallet", () => {
  const tx = (o = {}) => ({ hash: H, blockNumber: "1", timestamp: "2026-12-01T00:00:00.000Z", to: ROUTER, failed: false, method: "repayBorrow", plainTransfer: false, ...o })

  it("puts failures first and names the protocol's own contract", async () => {
    readSentHistory.mockResolvedValue({ kind: "ok", complete: false, txs: [tx(), tx({ failed: true, to: "0x" + "9".repeat(40), method: null })] })
    const r = await lookup(WALLET, { ...desk, chains: ["0xa86a"] })
    if (r.kind !== "wallet") throw new Error(r.kind)
    expect(r.networks[0]).toMatchObject({ status: "read", checked: 2, failed: 1, complete: false })
    expect(r.networks[0]!.txs.map(t => [t.failed, t.action, t.contractName])).toEqual([[true, "Contract call", null], [false, "Repay borrow", "Router"]])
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
    ["repayBorrow", false, "Repay borrow"], ["claim_rewards", false, "Claim rewards"], ["addLiquidityNATIVE", false, "Add liquidity native"], ["swapExactNATIVEForTokens", false, "Swap exact native for tokens"],
    [null, true, "Sent AVAX"], [null, false, "Contract call"],
  ])("%s reads as %s", (m, plain, want) => expect(actionLabel(m, plain as boolean, "0xa86a")).toBe(want))
})
