/**
 * A support desk: one private page for one protocol's support team. They paste
 * what a customer sent them, and get the reason it failed and a reply to send.
 */

export interface DeskContract {
  address: string
  /** Chain id ("0xa86a") or "aptos". */
  chain: string
  name: string
}

export interface Desk {
  id: string
  name: string
  /** Last part of the page's address. Unguessable: whoever has it has the page. */
  link: string
  chains: string[]
  contracts: DeskContract[]
  website: string | null
  /** A real transaction to try first, so the page never opens empty. */
  example: string | null
  enabled: boolean
  /** A small image as a data address. Never a link: opening the page must not tell anyone else. */
  logo: string | null
  /** Where the contract list came from, and the day it was last checked against it. */
  contractsSource: string | null
  contractsCheckedOn: string | null
  /** Lookups between the first of one month and the first of the next, in UTC. */
  monthlyLimit: number
}

/** One network's pulse. `seconds` is the age of its newest block; null when no node would say. */
export interface DeskPulse {
  name: string
  seconds: number | null
}

/** An address that turned out to be a contract, not a customer. */
export interface DeskContractCheck {
  address: string
  /** Where it is on this protocol's own list. Empty means it is not on it. */
  known: { chain: string; chainName: string; name: string; url: string | null }[]
  /** Networks where a contract was found at this address. */
  foundOn: string[]
  /** False when we hold no list for this protocol, so "not on it" would say nothing. */
  haveList: boolean
  reply: string | null
}

export interface DeskTx {
  hash: string
  chain: string
  at: string | null
  /** What they were doing, in words: "Repay borrow", "Sent AVAX". */
  action: string
  /** The function's own name, handed back when asking what it did. */
  method?: string
  /** The protocol's own name for the contract, when it is one of theirs. */
  contractName: string | null
  failed: boolean
  /** Refused by the contract, though every explorer calls it a success. Counted as failed. */
  quiet?: true
  url: string | null
}

export interface DeskNetwork {
  chain: string
  name: string
  /**
   * `read`: a source answered. `unavailable`: nobody did, so nothing can be
   * said about this wallet here.
   */
  status: "read" | "unavailable"
  /** Some may have been refused without being marked failed, and we could not check. */
  quietUnchecked?: true
  /** How many sent transactions were looked at. */
  checked: number
  failed: number
  /** False when older transactions exist beyond the ones looked at. */
  complete: boolean
  /** Set when only the last few days were read, so an empty list is not "never used". */
  days?: number
  /** Nothing sent after this is missing. Absent when `complete`. */
  since?: string
  /** Some recent transactions are known to be missing, and could not be read. */
  behind?: true
  txs: DeskTx[]
}

/** An amount of something, ready to show. */
export interface DeskAmount {
  /** "15.2387 PHAR" */
  text: string
  /** Every digit, for when the short one isn't enough. */
  exact: string
  /** "$0.42" when it ran. Null when there was no price we'd stand behind. */
  usd: string | null
  /** The token's own page, so a lookalike can be checked. Null for the network's coin. */
  url: string | null
}

export interface DeskFact { label: string; text: string; sub?: string; url?: string | null; ours?: true }

/** What a transaction did, told from the customer's side. */
export interface DeskStory {
  at: string | null
  /** "Block 103,378,974": where to look it up. */
  block: string
  /** Left the wallet, and arrived in it. The network fee is in neither. */
  sent: DeskAmount[]
  received: DeskAmount[]
  /** What that came to when it ran: "$4,788". Null when any part has no price we'd stand behind. */
  worth: string | null
  facts: DeskFact[]
  /** Every token movement in the transaction, the customer's or not. */
  moves: { amount: DeskAmount; from: DeskFact; to: DeskFact }[]
  /** How many more there were than we list. */
  more: number
  /** Something the support person should know before relying on the above. */
  note: string | null
}

export interface DeskAnswer {
  hash: string
  outcome: "failed" | "succeeded" | "pending" | "not_found" | "unknown"
  chain: string | null
  chainName: string | null
  /** What they were doing, when the engine could name it. */
  action: string | null
  /** One line for the support person. */
  title: string
  /** Why, in a sentence or two. Our words, never text from the chain. */
  why: string
  /** What gets them moving again, told to the support person. Null when it worked or we don't know. */
  fix: string | null
  /** Ready to paste to the customer. Null when there is nothing safe to say. */
  reply: string | null
  code: string | null
  /** What the chain or contract returned. Untrusted text: shown to the team, never in a reply. */
  technical: string | null
  url: string | null
  /** Refused by the contract, though every explorer calls it a success. */
  quiet?: true
  /** What it did. Absent when it couldn't be read, or there was nothing to read. */
  story?: DeskStory
  /** Set when it was found on a network this protocol is not on. */
  otherNetwork?: boolean
}

export type DeskLookup =
  | { kind: "wallet"; address: string; networks: DeskNetwork[] }
  | { kind: "transaction"; answer: DeskAnswer }
  | { kind: "contract"; check: DeskContractCheck }
  | { kind: "invalid"; message: string }
