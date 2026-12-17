import Link from "next/link"
import { notFound } from "next/navigation"
import { isCurrentUserAdmin } from "@/lib/admin-auth"
import { listDesks } from "@/lib/actions/desks"
import { DESK_CHAINS } from "@/lib/desk/chains"
import { REGISTRY } from "@/lib/resolution/registry"
import { REASONS } from "@/lib/desk/usage"
import { DesksManager } from "@/components/admin/DesksManager"

export const dynamic = "force-dynamic"

/** "SLIPPAGE_EXCEEDED" as "Slippage exceeded". */
const plain = (cause: string) => cause[0]! + cause.slice(1).toLowerCase().replace(/_/g, " ")
const NAMES = {
  chains: Object.fromEntries(DESK_CHAINS.map(c => [c.id, c.name])),
  reasons: { ...Object.fromEntries(Object.entries(REGISTRY).map(([code, e]) => [code, plain(e.cause)])), ...REASONS },
}

export default async function AdminDesksPage() {
  if (!(await isCurrentUserAdmin())) return notFound()
  const r = await listDesks()

  return (
    <div className="min-h-screen space-y-8 bg-background p-6 md:p-10">
      <div>
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <h1 className="text-3xl font-bold">Support pages</h1>
          <Link href="/admin" className="text-sm text-muted-foreground hover:text-foreground">Back to admin</Link>
        </div>
        <p className="mt-1 max-w-2xl text-muted-foreground">
          One private page per protocol. Send a team its link and they can look up any customer&rsquo;s wallet or transaction, with no account. Anyone with the link can open the page.
        </p>
      </div>
      {r.ok ? (
        <DesksManager desks={r.desks} statsMissing={r.statsMissing} usage={r.usage} needsUpdate={r.needsUpdate} today={r.today} names={NAMES} chains={DESK_CHAINS.map(c => ({ id: c.id, name: c.name }))} />
      ) : (
        <div role="alert" className="max-w-2xl rounded-xl border border-amber-500/40 bg-amber-500/10 p-5">
          <p className="font-semibold">{r.needsMigration ? "The database needs an update first" : "The support pages couldn't be loaded"}</p>
          <p className="mt-1 text-sm text-muted-foreground">
            {r.needsMigration ? "Run supabase/migrations/20261216000001_support_desks.sql in the Supabase SQL editor, then reload." : "The database didn't answer. Nothing has been lost. Reload in a minute."}
          </p>
        </div>
      )}
    </div>
  )
}
