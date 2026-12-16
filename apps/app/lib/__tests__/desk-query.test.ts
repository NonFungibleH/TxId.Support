import { describe, expect, it } from "vitest"
import { parseQuery } from "@/lib/desk/query"

const TX = "0x" + "ab".repeat(32)
const WALLET = "0x" + "cd".repeat(20)
const AVAX = ["0xa86a"]
const APTOS = ["aptos"]

describe("parseQuery", () => {
  it.each([
    ["a bare address", WALLET, { kind: "wallet", value: WALLET }],
    ["an address with spaces round it", `  ${WALLET}\n`, { kind: "wallet", value: WALLET }],
    ["a wallet link", `https://snowtrace.io/address/${WALLET}?chainid=43114`, { kind: "wallet", value: WALLET }],
    ["a bare hash", TX, { kind: "transaction", value: TX }],
    ["a transaction link", `https://snowtrace.io/tx/${TX}`, { kind: "transaction", value: TX }],
    ["a customer's whole message", `hi my repay failed pls help ${TX} thanks`, { kind: "transaction", value: TX }],
  ])("reads %s", (_n, input, want) => expect(parseQuery(input, AVAX)).toEqual(want))

  it("takes the transaction when a message holds both", () => {
    expect(parseQuery(`${WALLET} sent ${TX}`, AVAX)).toEqual({ kind: "transaction", value: TX })
  })

  it("does not guess on Aptos, where both look the same", () => {
    expect(parseQuery(TX, APTOS)).toEqual({ kind: "either", value: TX })
    expect(parseQuery(`https://explorer.aptoslabs.com/account/${TX}`, APTOS).kind).toBe("wallet")
    expect(parseQuery(`https://explorer.aptoslabs.com/txn/${TX}`, APTOS).kind).toBe("transaction")
  })

  it("does not read an address out of the front of something longer", () => {
    expect(parseQuery("0x" + "a".repeat(50), AVAX).kind).toBe("invalid")
  })

  it.each([
    ["", /paste/i], ["hello", /doesn't look like/i], ["0x1234…abcd", /shortened/i], ["0x1234...abcd", /shortened/i], ["someone.eth", /0x address/i],
  ])("explains what is wrong with %j", (input, want) => {
    const r = parseQuery(input, AVAX)
    expect(r.kind === "invalid" && r.message).toMatch(want)
  })
})
