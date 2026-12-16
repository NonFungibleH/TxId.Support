/**
 * What a support person pasted. It is rarely a clean address: it is an explorer
 * link, or the customer's whole message, so the value is pulled out of it.
 *
 * On Aptos a wallet and a transaction are both 0x + 64 hex, so the string alone
 * cannot say which it is. That is `either`, never a guess.
 */
export type DeskQuery =
  | { kind: "wallet"; value: string }
  | { kind: "transaction"; value: string }
  | { kind: "either"; value: string }
  | { kind: "invalid"; message: string }

const HEX64 = /0x[0-9a-fA-F]{64}(?![0-9a-fA-F])/
const HEX40 = /0x[0-9a-fA-F]{40}(?![0-9a-fA-F])/

export function parseQuery(input: string, chains: readonly string[]): DeskQuery {
  const text = input.slice(0, 4000).trim()
  if (!text) return { kind: "invalid", message: "Paste a wallet address or a transaction link." }

  const long = HEX64.exec(text)?.[0]
  if (long) {
    if (!chains.includes("aptos")) return { kind: "transaction", value: long }
    if (/\/(account|address)\/0x/i.test(text)) return { kind: "wallet", value: long }
    if (/\/(txn|tx|transaction)\/0x/i.test(text)) return { kind: "transaction", value: long }
    return { kind: "either", value: long }
  }
  const address = HEX40.exec(text)?.[0]
  if (address) return { kind: "wallet", value: address }

  if (/0x[0-9a-fA-F]*(…|\.{2,3})/.test(text)) {
    return { kind: "invalid", message: "That address is shortened. Ask for the full one, or the link to the transaction." }
  }
  if (/\b[\w-]+\.eth\b/i.test(text)) {
    return { kind: "invalid", message: "Names like that don't work here yet. Ask for the full 0x address, or the link to the transaction." }
  }
  return { kind: "invalid", message: "That doesn't look like a wallet address or a transaction. Both start with 0x." }
}
