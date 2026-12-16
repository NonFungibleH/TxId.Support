import { cache } from "react"
import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { openDesk } from "@/lib/desk/store"
import { canListWallet, deskChain } from "@/lib/desk/chains"
import { DeskApp } from "@/components/desk/DeskApp"

export const dynamic = "force-dynamic"

const read = cache(openDesk)

export async function generateMetadata({ params }: { params: { link: string } }): Promise<Metadata> {
  const opened = await read(params.link).catch(() => null)
  return {
    title: opened ? `${opened.desk.name} support lookup | TxID` : "TxID",
    description: "Paste a wallet or a transaction to see why it failed.",
    // Private page. The X-Robots-Tag header in next.config.mjs says the same.
    robots: { index: false, follow: false, noarchive: true, nosnippet: true },
    referrer: "no-referrer",
  }
}

export default async function DeskPage({ params }: { params: { link: string } }) {
  const opened = await read(params.link)
  if (!opened) notFound()
  const { desk, operator } = opened
  return (
    <DeskApp
      link={desk.link}
      name={desk.name}
      networks={desk.chains.map(c => ({ name: deskChain(c)?.name ?? c, wallets: canListWallet(c) }))}
      example={desk.example}
      note={operator && desk.id !== "demo" ? (desk.enabled ? "You're signed in as TxID, so your lookups aren't counted." : "This page is switched off. Only you can see it.") : null}
    />
  )
}
