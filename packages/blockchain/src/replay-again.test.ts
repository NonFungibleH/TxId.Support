import { afterEach, describe, expect, it, vi } from "vitest"
import { decodeTxRevert } from "./decoder"

/**
 * A replay that succeeds was always read as "something changed in the block",
 * and the advice was to raise the slippage. The replay runs with no gas limit,
 * so a transaction that ran out of gas INSIDE a call succeeds on replay too.
 * Measured 2026-12-17 on one exchange: three of the four failures told "the
 * price moved" had used 97% or 98% of their gas and failed again when replayed
 * with the limit the wallet had set.
 *
 * Support pages only (`thorough`). The live assistant's path is unchanged.
 */
const tx = {
  from: "0x044696f82fdcba0996ed696dff0a318e9c81e633", to: "0x10ED43C718714eb63d5aA57B78B54704E256024E",
  value: "0", input: "0x38ed1739", blockNumber: "1000", chainId: "0xa86a", gasUsed: "970000", gasLimit: "1000000",
}
type Call = { gas?: string }
type Answer = { result: string } | { data: string } | { silent: true }

/** Answers by what was asked: the block, and whether the gas limit was sent. */
function node(answers: { before: Answer; withGas?: Answer; after?: Answer; names?: Record<string, string> }) {
  const asked: { block: string; gas: boolean }[] = []
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const json = (b: unknown) => ({ ok: true, status: 200, json: async () => b }) as unknown as Response
    if (!init?.body) {
      const name = Object.entries(answers.names ?? {}).find(([sel]) => String(url).includes(sel))
      if (String(url).includes("sourcify")) return json({ ok: true, result: { function: name ? { [name[0]]: [{ name: name[1] }] } : {} } })
      return json({ results: [] })
    }
    const { params } = JSON.parse(String(init.body)) as { params: [Call, string] }
    const gas = params[0].gas !== undefined, block = params[1]
    asked.push({ block, gas })
    const a = gas ? answers.withGas : block === "0x3e8" ? answers.after : answers.before
    if (!a) return json({ error: { message: "rate limit exceeded" } })
    if ("result" in a) return json({ result: a.result })
    if ("silent" in a) return json({ error: { code: 3, message: "execution reverted" } })
    return json({ error: { code: 3, message: "execution reverted", data: a.data } })
  }))
  return asked
}
afterEach(() => vi.unstubAllGlobals())

describe("a replay that succeeds is asked why, on a support page", () => {
  it("says out of gas when it only fails with the wallet's own limit", async () => {
    node({ before: { result: "0x" }, withGas: { data: "0x" } })
    const d = await decodeTxRevert({ ...tx, thorough: true })
    expect(d.cause).toBe("out_of_gas")
    expect(d.reason).toContain("97%")
  })

  it("names what changed when the same call fails just after the block", async () => {
    node({ before: { result: "0x" }, withGas: { result: "0x" }, after: { data: "0x7dd37f70" }, names: { "0x7dd37f70": "Slippage()" } })
    const d = await decodeTxRevert({ ...tx, thorough: true })
    expect(d.cause).toBe("custom_error")
    expect(d.reason).toBe("Slippage()")
  })

  it("does not believe a balance error seen only afterwards: the customer may have moved the tokens since", async () => {
    node({ before: { result: "0x" }, withGas: { result: "0x" }, after: { data: "0xe450d38c" }, names: { "0xe450d38c": "ERC20InsufficientBalance(address,uint256,uint256)" } })
    expect((await decodeTxRevert({ ...tx, thorough: true })).cause).toBe("state_dependent")
  })

  it.each([
    ["it works after the block as well", { result: "0x" }],
    ["it fails afterwards without a reason", { silent: true }],
    ["nobody answered", undefined],
  ])("stays at 'something changed' when %s", async (_n, after) => {
    node({ before: { result: "0x" }, withGas: { result: "0x" }, ...(after ? { after: after as Answer } : {}) })
    expect((await decodeTxRevert({ ...tx, thorough: true })).cause).toBe("state_dependent")
  })

  it("does not blame the gas when the node would not replay it with the limit", async () => {
    node({ before: { result: "0x" }, after: { result: "0x" } })
    expect((await decodeTxRevert({ ...tx, thorough: true })).cause).toBe("state_dependent")
  })

  it("asks nothing more on the live assistant's path", async () => {
    const asked = node({ before: { result: "0x" }, withGas: { data: "0x" } })
    const d = await decodeTxRevert(tx)
    expect(d.cause).toBe("state_dependent")
    expect(asked).toEqual([{ block: "0x3e7", gas: false }])
  })
})

describe("an error the first dictionary does not know", () => {
  it("is looked up in the second, on a support page", async () => {
    node({ before: { data: "0x55ee504b" }, names: { "0x55ee504b": "SAFE_TRANSFER_FAILED()" } })
    const d = await decodeTxRevert({ ...tx, thorough: true })
    expect(d.cause).toBe("custom_error")
    expect(d.errorName).toBe("SAFE_TRANSFER_FAILED")
  })

  it("and not on the live assistant's", async () => {
    node({ before: { data: "0x55ee504b" }, names: { "0x55ee504b": "SAFE_TRANSFER_FAILED()" } })
    expect((await decodeTxRevert(tx)).cause).toBe("unknown_revert")
  })
})
