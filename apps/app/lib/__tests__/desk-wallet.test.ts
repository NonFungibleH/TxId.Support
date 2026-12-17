import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { DeskApp } from "@/components/desk/DeskApp"
import { WalletResult } from "@/components/desk/WalletResult"
import { inTurns } from "@/components/desk/ask"
import type { DeskNetwork, DeskTx } from "@/lib/desk/types"

const tx = (hash: string, o: Partial<DeskTx> = {}): DeskTx => ({ hash, chain: "0xa86a", at: "2026-12-17T10:00:00.000Z", action: "Swap", contractName: "Router", failed: false, url: null, ...o })
const net = (txs: DeskTx[], o: Partial<DeskNetwork> = {}): DeskNetwork => ({ chain: "0xa86a", name: "Avalanche", status: "read", checked: txs.length, failed: txs.filter(t => t.failed).length, complete: true, txs, ...o })
const words = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#x27;|’/g, "'").replace(/\s+/g, " ")
const show = (networks: DeskNetwork[], haveList = true) => words(renderToStaticMarkup(createElement(WalletResult, { link: "x", name: "Example", address: "0xabc", networks, haveList })))

describe("a customer's wallet", () => {
  it("leads with the last ten and how many worked", () => {
    const t = show([net([...Array.from({ length: 8 }, (_, i) => tx(`w${i}`)), tx("f1", { failed: true }), tx("f2", { failed: true }), tx("w9")])])
    expect(t).toContain("Last 10 Example transactions")
    expect(t).toContain("8 went through and 2 failed")
  })
  it("says how many there are when there are fewer", () => {
    expect(show([net([tx("a"), tx("b")])])).toMatch(/2 Example transactions.*Both went through/)
    expect(show([net([tx("a", { failed: true })])])).toMatch(/1 Example transaction .*It failed/)
  })
  it("doesn't hide a failure in another app behind a clean list", () => {
    const t = show([net([tx("a"), tx("b", { contractName: null, failed: true })])])
    expect(t).toMatch(/Other recent transactions \( ?1 ?\).*1 failed/)
  })
  it("says so when none were theirs, and shows what there is", () => {
    const t = show([net([tx("b", { contractName: null, action: "Bridge it" })])])
    expect(t).toContain("No Example transactions found")
    expect(t).toContain("Bridge it")
  })
  it("doesn't call them the protocol's when we hold no contract list", () => {
    const t = show([net([tx("b", { contractName: null })])], false)
    expect(t).toContain("1 recent transaction")
    expect(t).not.toContain("Example transaction")
  })
  it("never reads a silent network as no transactions", () => {
    const t = show([net([], { status: "unavailable" }), net([], { name: "Base" })])
    expect(t).toContain("Avalanche didn't answer")
    expect(t).toContain("hasn't sent anything on Base")
    expect(show([net([], { status: "unavailable" })])).toContain("couldn't read this wallet")
  })
  it("says where the list stops, unless it is everything", () => {
    expect(show([net([tx("a")], { complete: false, since: "2026-12-14T09:00:00.000Z" })])).toMatch(/Goes back to [^.]*14[^.]*2026/)
    expect(show([net([tx("a")], { complete: false, days: 3 })])).toContain("Goes back 3 days")
    expect(show([net([tx("a")])])).not.toContain("Goes back")
  })
})

it("asks for a wallet or a transaction, and never for a contract", () => {
  const t = renderToStaticMarkup(createElement(DeskApp, { link: "x", name: "Example", logo: null, networks: ["Avalanche"], contracts: [{ name: "Router", address: "0x1", network: "Avalanche", url: null }], contractsSource: null, contractsCheckedOn: null, example: null, note: null, monthly: 100, leftAtFirst: 100 }))
  expect(t).toContain('placeholder="Wallet address or transaction link"')
  expect(words(t)).toContain("last 10 Example transactions")
  expect(words(t)).not.toMatch(/paste it in the box/i)
})

describe("asking in turns", () => {
  it("never has more than two on the go, and answers them all", async () => {
    let now = 0, most = 0
    const turn = inTurns(2)
    const out = await Promise.all([1, 2, 3, 4, 5].map(n => turn(async () => { most = Math.max(most, ++now); await new Promise(r => setTimeout(r, 5)); now--; if (n === 2) throw new Error("no"); return n }).catch(() => "broke")))
    expect(most).toBe(2)
    expect(out).toEqual([1, "broke", 3, 4, 5])
  })
})
