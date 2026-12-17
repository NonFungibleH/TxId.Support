/**
 * What a team can buy from its support page. Prices are in dollars. Nothing is
 * listed here until it can be delivered.
 */
export interface DeskPlan {
  id: "page" | "team" | "public"
  name: string
  /** Dollars a month. Zero is the page they already have. */
  price: number
  points: string[]
  /** The button, or null for the page they already have. */
  ask: string | null
}

/** The free page is for trying it out. A paid team gets ten times as many. */
export const TEAM_DAILY = 100
export const PUBLIC_MONTHLY = 5000

/** Plans appear once a team has got something from its page, never on a first visit. */
export const PLANS_AFTER = 5

export function plansFor(daily: number): DeskPlan[] {
  return [
    { id: "page", name: "Your page today", price: 0, ask: null, points: ["For your support team only", `${daily} lookups a day`, "A reply ready to send", "Your contracts listed"] },
    { id: "team", name: "Team", price: 99, ask: "Ask for Team", points: ["Everything on your page today", `${TEAM_DAILY} lookups a day`, "New errors explained for you", "A monthly report of what goes wrong most"] },
    { id: "public", name: "Public page", price: 299, ask: "Ask for a public page", points: ["Everything in Team", "Customers check for themselves", "Your logo and colors", `${PUBLIC_MONTHLY.toLocaleString("en-US")} customer lookups a month`] },
  ]
}

/**
 * Protocols often find it easier to spend their own token than dollars, so this
 * is a headline of the section and not small print. The price stays in dollars,
 * and we say yes to a token before anybody sends it.
 */
export const PAY = {
  title: "You can pay in your own token",
  detail: "Prices are in dollars. The amount in your token is worked out at its market price on the day you pay, and we'll confirm we can take it first. USDC is fine too.",
}

export function askFor(plan: string, team: string): string {
  const subject = `${plan} for ${team}`
  const body = `Hi TxID,\n\nWe'd like to talk about: ${plan}\nWe'd like to pay in: our own token / USDC / something else\n\n`
  return `mailto:team@txid.support?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
}
