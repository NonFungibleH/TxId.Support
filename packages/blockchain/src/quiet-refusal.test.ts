import { afterEach, describe, expect, it, vi } from "vitest"
import { canRefuseQuietly, quietRefusals, readReceipt } from "./quiet-refusal"

const MARKET = "0x190D94613A09ad7931FcD17CD6A8F9B6B47ad414"
const USER = "0x8b0c74ee1529aac61fcea67d102e6328774a70ba"
const FAILURE = "0x45b96fe442630264581b197e84bbada861235052c5a1aadfff9ea4e40a969aa0"
const TRANSFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef"
const words = (...n: number[]) => "0x" + n.map(x => x.toString(16).padStart(64, "0")).join("")
const topic = (a: string) => "0x" + a.slice(2).padStart(64, "0")
const refusal = { address: MARKET.toLowerCase(), topics: [FAILURE], data: words(3, 40, 4) }
const receipt = (logs: object[], o = {}) => ({ to: MARKET, from: USER, status: "0x1", logs: logs as never, ...o })

afterEach(() => vi.unstubAllGlobals())

describe("a success that did nothing", () => {
  // The shape of 0x5d392dd6…, a withdrawal the explorer shows as Success.
  it("is read from the market's own answer", () => {
    expect(readReceipt(receipt([refusal]))).toEqual({ kind: "refused", codes: [3, 40, 4], moved: false })
  })

  it("is not claimed when a contract the user did not call was refused", () => {
    expect(readReceipt(receipt([refusal], { to: "0x" + "9".repeat(40) })).kind).toBe("none")
  })

  it("is not claimed for an ordinary success, or for one already marked failed", () => {
    expect(readReceipt(receipt([])).kind).toBe("none")
    expect(readReceipt(receipt([refusal], { status: "0x0" })).kind).toBe("none")
  })

  it("notices when tokens left the wallet anyway", () => {
    const r = readReceipt(receipt([{ address: MARKET, topics: [TRANSFER, topic(USER), topic(MARKET)], data: words(1) }, refusal]))
    expect(r).toMatchObject({ kind: "refused", moved: true })
  })

  it("keeps the ones nobody answered for apart from the ones that were fine", async () => {
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify([{ id: 0, result: receipt([]) }])))
    const r = await quietRefusals(["0xa", "0xb"], "0xa86a")
    expect([r.get("0xa")!.kind, r.get("0xb")!.kind]).toEqual(["none", "unavailable"])
  })

  it("only bothers with lending calls", () => {
    expect(canRefuseQuietly("0x852a12e3")).toBe(true) // redeemUnderlying(uint256)
    expect(canRefuseQuietly("0xa9059cbb")).toBe(false) // transfer(address,uint256)
    expect(canRefuseQuietly(null)).toBe(false)
  })
})
