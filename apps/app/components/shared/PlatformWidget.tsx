"use client"

import { useEffect } from "react"
import { usePathname } from "next/navigation"

const WIDGET_KEY = process.env.NEXT_PUBLIC_PLATFORM_WIDGET_KEY
const WIDGET_URL = process.env.NEXT_PUBLIC_WIDGET_URL ?? "https://app.txid.support"

export function PlatformWidget() {
  // A support desk belongs to a protocol's own support team. Our assistant in
  // the corner of it would be answering their work with ours.
  const onDesk = usePathname()?.startsWith("/desk") ?? false

  useEffect(() => {
    if (!WIDGET_KEY || onDesk) return
    if (document.getElementById("txid-platform-script")) return

    const script = document.createElement("script")
    script.id = "txid-platform-script"
    script.src = `${WIDGET_URL}/widget.js`
    script.setAttribute("data-key", WIDGET_KEY)
    document.body.appendChild(script)

    return () => {
      document.getElementById("txid-platform-script")?.remove()
    }
  }, [onDesk])

  return null
}
