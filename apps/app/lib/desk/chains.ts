import { CHAIN_CONFIGS, historyCoverage } from "@txid/blockchain"

/** The networks a desk can be set up for: the ones the resolution engine reads. */
export interface DeskChain {
  id: string
  name: string
  coin: string
}

const TESTNETS = new Set(["0xaa36a7"])
// CHAIN_CONFIGS still says MATIC. The coin was renamed, and a customer told to
// "add MATIC" will not find it in their wallet.
const COIN: Record<string, string> = { "0x89": "POL" }

export const DESK_CHAINS: DeskChain[] = [
  ...Array.from(new Map(Object.values(CHAIN_CONFIGS).map(c => [c.id, c])).values())
    .filter(c => !TESTNETS.has(c.id))
    .map(c => ({ id: c.id, name: c.name, coin: COIN[c.id] ?? c.nativeCurrency })),
  { id: "aptos", name: "Aptos", coin: "APT" },
]

const BY_ID = new Map(DESK_CHAINS.map(c => [c.id, c]))

export const deskChain = (id: string): DeskChain | undefined => BY_ID.get(id)
export const isDeskChain = (id: string): boolean => BY_ID.has(id)

/** Whether a wallet's past transactions can be listed, not only a single one. */
export const canListWallet = (id: string): boolean => id === "aptos" || historyCoverage(id)
