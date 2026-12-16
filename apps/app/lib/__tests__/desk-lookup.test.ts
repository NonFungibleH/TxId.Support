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
vi.mock("@txid/blockchain", async orig => ({ ...(await orig<object>()), readSentHistory: (...a: unknown[]) => readSentHistory(...a) }))

const { lookup, explainTransaction, actionLabel } = await import("@/lib/desk/lookup")

const desk = {
  id: "d", name: "Example", link: "x", website: null, example: null, enabled: true,
  chains: ["0xa86a", "0x2105"], contracts: [{ address: ROUTER, chain: "0xa86a", name: "Router" }],
}
const reverted = (chain: string): ResolveInput => ({ hash: H, chain, onchain: "failure", revert: { cause: "revert_reason", reason: "ERC20: transfer amount exceeds balance" } })
const silent: ResolveInput = { hash: H, pending: { cause: "lookup_failed" } }

beforeEach(() => { onChain = {}; resolveByHash.mockClear(); readSentHistory.mockReset() })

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

describe("actionLabel", () => {
  it.each([
    ["repayBorrow", false, "Repay borrow"], ["claim_rewards", false, "Claim rewards"], ["addLiquidityNATIVE", false, "Add liquidity native"], ["swapExactNATIVEForTokens", false, "Swap exact native for tokens"],
    [null, true, "Sent AVAX"], [null, false, "Contract call"],
  ])("%s reads as %s", (m, plain, want) => expect(actionLabel(m, plain as boolean, "0xa86a")).toBe(want))
})
