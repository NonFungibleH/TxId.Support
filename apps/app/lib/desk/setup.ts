import { randomBytes } from "crypto"
import { HEX } from "./brand"
import { DESK_CHAINS, isDeskChain } from "./chains"
import type { DeskContract } from "./types"

/** 32 symbols, so every random byte maps evenly. No 0, 1, i or l to misread. */
const ALPHABET = "abcdefghjkmnopqrstuvwxyz23456789"

/** "Example Protocol" to "example-protocol-" plus 16 unguessable characters. */
export function makeLink(name: string): string {
  const slug = name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/, "") || "desk"
  return `${slug}-${Array.from(randomBytes(16), b => ALPHABET[b % 32]).join("")}`
}

/** A small picture as a data address. No SVG: it can carry script, and this is shown on a page with their name on it. */
export const LOGO = /^data:image\/(png|webp|jpeg);base64,[A-Za-z0-9+/=]+$/
const LOGO_MAX = 90_000

export interface DeskInput {
  name: string
  chains: string[]
  website: string
  example: string
  /** One per line: network, address, name. */
  contracts: string
  contractsSource: string
  logo: string
  accent: string
  background: string
}

export interface DeskFields {
  name: string
  chains: string[]
  website: string | null
  example: string | null
  contracts: DeskContract[]
  contracts_source: string | null
  logo: string | null
  accent: string | null
  background: string | null
}

function webAddress(raw: string): string | null {
  try {
    const u = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`)
    return u.hostname.includes(".") ? `https://${u.host}${u.pathname === "/" ? "" : u.pathname}` : null
  } catch {
    return null
  }
}

/** Check what was typed into the admin form. Says what is wrong, in words. */
export function readDeskInput(i: DeskInput): { ok: true; fields: DeskFields } | { ok: false; error: string } {
  const no = (error: string) => ({ ok: false as const, error })
  const name = i.name.trim()
  if (!name || name.length > 60) return no("Give the protocol a name of up to 60 characters.")
  const chains = [...new Set(i.chains.filter(isDeskChain))]
  if (chains.length === 0) return no("Pick at least one network.")

  const website = i.website.trim() ? webAddress(i.website.trim()) : null
  if (i.website.trim() && !website) return no("That website address doesn't look right.")
  const source = i.contractsSource.trim() ? webAddress(i.contractsSource.trim()) : null
  if (i.contractsSource.trim() && !source) return no("The link for where the contracts came from doesn't look right.")

  const colours: (string | null)[] = []
  for (const [what, raw] of [["button", i.accent], ["page", i.background]] as const) {
    const c = raw.trim().toLowerCase().replace(/^(?!#)/, "#")
    if (raw.trim() && !HEX.test(c)) return no(`The ${what} colour needs to look like #1a2b3c.`)
    colours.push(raw.trim() ? c : null)
  }
  const logo = i.logo || null
  if (logo && (logo.length > LOGO_MAX || !LOGO.test(logo))) return no("That logo can't be used. Try a smaller PNG.")

  let example: string | null = null
  if (i.example.trim()) {
    example = /0x[0-9a-fA-F]{64}(?![0-9a-fA-F])/.exec(i.example)?.[0] ?? null
    if (!example) return no("The example needs to be a transaction link or its full hash.")
  }

  const contracts: DeskContract[] = []
  for (const [n, line] of i.contracts.split("\n").entries()) {
    if (!line.trim()) continue
    const [net = "", address = "", ...rest] = line.split(",").map(s => s.trim())
    const chain = DESK_CHAINS.find(c => c.name.toLowerCase() === net.toLowerCase() || c.id === net.toLowerCase())
    const label = rest.join(", ")
    if (!chain) return no(`Contract line ${n + 1}: "${net}" isn't a network we cover.`)
    if (!(chain.id === "aptos" ? /^0x[0-9a-fA-F]{1,64}$/ : /^0x[0-9a-fA-F]{40}$/).test(address)) return no(`Contract line ${n + 1}: the address isn't complete.`)
    if (!label || label.length > 60) return no(`Contract line ${n + 1}: add a short name after the address.`)
    contracts.push({ chain: chain.id, address, name: label })
  }
  if (contracts.length > 150) return no("That's more than 150 contracts. Keep the ones customers use.")
  return { ok: true, fields: { name, chains, website, example, contracts, contracts_source: source, logo, accent: colours[0]!, background: colours[1]! } }
}
