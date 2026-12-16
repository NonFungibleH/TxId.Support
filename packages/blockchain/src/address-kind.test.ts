import { afterEach, describe, expect, it, vi } from "vitest"
import { addressKind, kindFromCode, secondsSinceBlock } from "./address-kind"

afterEach(() => vi.unstubAllGlobals())
const answer = (result: unknown) => vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result })))

describe("contract or wallet", () => {
  it("goes by the code at the address", () => {
    expect(kindFromCode("0x6080604052")).toBe("contract")
    expect(kindFromCode("0x")).toBe("wallet")
  })
  it("still calls a wallet with smart features a wallet", () => {
    expect(kindFromCode("0xef0100" + "63c0c19a282a1b52b07dd5a65b58948a07dae32b")).toBe("wallet")
  })
  it("says it could not check, rather than 'wallet', when no node answers", async () => {
    vi.stubGlobal("fetch", async () => { throw new Error("down") })
    expect(await addressKind("0x" + "1".repeat(40), "0xa86a")).toBe("unavailable")
    expect(await secondsSinceBlock("0xa86a")).toBeNull()
  })
  it("reads how old the newest block is", async () => {
    answer({ timestamp: "0x" + (Math.floor(Date.now() / 1000) - 7).toString(16) })
    expect(await secondsSinceBlock("0xa86a")).toBeGreaterThanOrEqual(6)
  })
})
