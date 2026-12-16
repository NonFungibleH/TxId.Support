import { cache } from "react"
import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { openDesk } from "@/lib/desk/store"
import { canListWallet, deskChain } from "@/lib/desk/chains"
import { deskTheme } from "@/lib/desk/brand"
import { walletUrl } from "@/lib/desk/lookup"
import { DeskApp } from "@/components/desk/DeskApp"

export const dynamic = "force-dynamic"

const read = cache(openDesk)

export async function generateMetadata({ params }: { params: { link: string } }): Promise<Metadata> {
  const opened = await read(params.link).catch(() => null)
  return {
    title: opened ? `${opened.desk.name} support desk (private)` : "TxID",
    description: opened ? `A private page for the ${opened.desk.name} support team, made by TxID.` : "",
    ...(opened?.desk.logo ? { icons: { icon: opened.desk.logo } } : {}),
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
      logo={desk.logo}
      theme={deskTheme(desk.accent, desk.background)}
      contracts={desk.contracts.map(c => ({ name: c.name, address: c.address, network: deskChain(c.chain)?.name ?? c.chain, url: walletUrl(c.chain, c.address) }))}
      contractsSource={desk.contractsSource}
      contractsCheckedOn={desk.contractsCheckedOn}
      networks={desk.chains.map(c => ({ name: deskChain(c)?.name ?? c, wallets: canListWallet(c) }))}
      example={desk.example}
      note={operator && desk.id !== "demo" ? (desk.enabled ? "You're signed in as TxID, so your lookups aren't counted." : "This page is switched off. Only you can see it.") : null}
    />
  )
}
