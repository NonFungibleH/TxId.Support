import { afterEach, describe, expect, it, vi } from "vitest"
import { getTransactionByHash } from "./wallet"
import { askNodes, nodesFor } from "./nodes"
import { LookupUnavailableError } from "./errors"

/**
 * Every case here was seen on mainnet on 2026-12-16: the default Ethereum node
 * cannot replay anything older than a few minutes, loses receipts at random,
 * and denies knowing transactions it returned a second earlier.
 */
const H = "0x" + "a".repeat(64)
const FULL = "https://mainnet.gateway.tenderly.co"
const REVERT = "0x08c379a0" + "20".padStart(64, "0") + "26".padStart(64, "0") + Buffer.from("ERC20: transfer amount exceeds balance").toString("hex").padEnd(128, "0")

type Reply = { result?: unknown; error?: unknown } | "down"
const tx = { hash: H, blockNumber: "0x100", from: "0x" + "1".repeat(40), to: "0x" + "2".repeat(40), value: "0x0", gas: "0x30d40", input: "0x0e752702" }
const receipt = (status: string) => ({ result: { status, gasUsed: "0xc350" } })

function nodes(answer: (full: boolean, method: string) => Reply) {
  const asked: string[] = []
  vi.stubGlobal("fetch", async (url: string | URL, init?: { body?: string }) => {
    const u = String(url)
    if (!init?.body) return new Response("{}", { status: 404 })
    const { method } = JSON.parse(init.body) as { method: string }
    asked.push(`${u === FULL ? "full" : "default"}:${method}`)
    const r = answer(u === FULL, method)
    return r === "down" ? new Response("", { status: 403 }) : new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, ...r }))
  })
  return asked
}
const mined = (method: string, status: string): Reply =>
  method === "eth_getTransactionByHash" ? { result: tx }
    : method === "eth_getTransactionReceipt" ? receipt(status)
      : method === "eth_getBlockByNumber" ? { result: { timestamp: "0x6a86ddab" } }
        : { error: { code: 3, message: "execution reverted", data: REVERT } }

afterEach(() => vi.unstubAllGlobals())

describe("asking a node with full history", () => {
  it("reads the reason the default node cannot", async () => {
    nodes((full, m) => (!full && m === "eth_call" ? "down" : mined(m, "0x0")))
    expect((await getTransactionByHash(H, "0x1"))?.decodedRevert?.replayUnavailable).toBe(true)
    expect((await getTransactionByHash(H, "0x1", {}, { thorough: true }))?.decodedRevert?.reason).toContain("exceeds balance")
  })

  it.each(["0x1", "0x89", "0x38", "0xa4b1"])("has a second full-history node where the network's own keeps none (%s)", async chain => {
    const first = nodesFor(chain, true)[0]
    const own = nodesFor(chain)[0]
    vi.stubGlobal("fetch", async (url: string | URL, init?: { body?: string }) => {
      const method = init?.body ? (JSON.parse(init.body) as { method: string }).method : ""
      const r = String(url) === first || (String(url) === own && method === "eth_call") ? "down" : mined(method, "0x0")
      return r === "down" ? new Response("", { status: 429 }) : new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, ...r }))
    })
    expect((await getTransactionByHash(H, chain, {}, { thorough: true }))?.decodedRevert?.reason).toContain("exceeds balance")
  })

  it("falls back to the default node when the full one is down", async () => {
    nodes((full, m) => (full ? "down" : mined(m, "0x0")))
    expect((await getTransactionByHash(H, "0x1", {}, { thorough: true }))?.status).toBe("failed")
  })

  it("never turns one lesser node's blank into 'it does not exist'", async () => {
    nodes(full => (full ? "down" : { result: null }))
    await expect(getTransactionByHash(H, "0x1", {}, { thorough: true })).rejects.toBeInstanceOf(LookupUnavailableError)
  })

  it("says not found when the full node has never seen it", async () => {
    nodes(full => (full ? { result: null } : "down"))
    expect(await getTransactionByHash(H, "0x1", {}, { thorough: true })).toBeNull()
  })

  it("never spends the live widget's Moralis quota on a thorough read, and leaves the widget's own read alone", async () => {
    vi.stubEnv("MORALIS_API_KEY", "k")
    const urls: string[] = []
    vi.stubGlobal("fetch", async (url: string | URL) => { urls.push(String(url)); return new Response("", { status: 500 }) })
    await getTransactionByHash(H, "0x38", {}, { thorough: true }).catch(() => null)
    expect(urls.filter(u => u.includes("moralis"))).toEqual([])
    await getTransactionByHash(H, "0x38").catch(() => null)
    expect(urls.filter(u => u.includes("moralis"))).toHaveLength(1)
    vi.unstubAllEnvs()
  })

  it("is asked only when the caller wants it", async () => {
    const asked = nodes((_f, m) => mined(m, "0x1"))
    await getTransactionByHash(H, "0x1")
    expect(asked.filter(a => a.startsWith("full:"))).toEqual([])
    expect(nodesFor("0x1")).toHaveLength(1)
    expect(nodesFor("1", true)[0]).toBe(FULL)
  })
})

describe("a mined transaction whose receipt is missing", () => {
  it.each(["0x1", "0x82"])("is never reported as failed (%s)", async chain => {
    nodes((_f, m) => (m === "eth_getTransactionReceipt" ? { result: null } : mined(m, "0x1")))
    await expect(getTransactionByHash(H, chain)).rejects.toBeInstanceOf(LookupUnavailableError)
  })

  it("is not the same as one still waiting", async () => {
    nodes((_f, m) => (m === "eth_getTransactionByHash" ? { result: { ...tx, blockNumber: null } } : { result: null }))
    expect(await getTransactionByHash(H, "0x82")).toBeNull()
  })
})

describe("when every node is busy", () => {
  it("waits a moment and goes round once more, on a support page", async () => {
    let n = 0
    const urls = nodesFor("0xa86a", true)
    vi.stubGlobal("fetch", async () => (++n <= urls.length ? new Response("", { status: 429 }) : new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: "0x1" }))))
    expect(await askNodes(urls, "eth_chainId", [])).toEqual({ answered: true, result: "0x1" })
  })

  it("does not wait for nodes that are down rather than busy", async () => {
    let n = 0
    const urls = nodesFor("0xa86a", true)
    vi.stubGlobal("fetch", async () => { n++; return new Response("", { status: 503 }) })
    expect(await askNodes(urls, "eth_chainId", [])).toEqual({ answered: false })
    expect(n).toBe(urls.length)
  })

  it("asks a single node once, as it always has", async () => {
    let n = 0
    vi.stubGlobal("fetch", async () => { n++; return new Response("", { status: 429 }) })
    expect(await askNodes(nodesFor("0xa86a"), "eth_chainId", [])).toEqual({ answered: false })
    expect(n).toBe(1)
  })
})
