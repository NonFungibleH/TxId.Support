import { askNodes, nodesFor } from "./nodes"

/**
 * Whether an address is a contract on one network.
 *
 * `unavailable` is kept apart from `wallet`: an address nobody could look up
 * has not been shown to be somebody's wallet.
 */
export type AddressKind = "contract" | "wallet" | "unavailable"

/** EIP-7702: an ordinary wallet that has switched on smart features. It has code, and it is still a person. */
const DELEGATED = "0xef0100"

export function kindFromCode(code: unknown): AddressKind {
  if (typeof code !== "string") return "unavailable"
  if (code === "0x" || code === "" || code.toLowerCase().startsWith(DELEGATED)) return "wallet"
  return "contract"
}

export async function addressKind(address: string, chainId: string): Promise<AddressKind> {
  const r = await askNodes(nodesFor(chainId, true), "eth_getCode", [address, "latest"])
  return r.answered ? kindFromCode(r.result) : "unavailable"
}

/** Seconds since the newest block, or null when no node would say. */
export async function secondsSinceBlock(chainId: string): Promise<number | null> {
  const r = await askNodes(nodesFor(chainId, true), "eth_getBlockByNumber", ["latest", false])
  const t = r.answered ? Number((r.result as { timestamp?: string } | null)?.timestamp) : NaN
  return Number.isFinite(t) && t > 0 ? Math.max(0, Math.round(Date.now() / 1000 - t)) : null
}
