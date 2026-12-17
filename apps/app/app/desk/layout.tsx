import { Space_Grotesk, Space_Mono } from "next/font/google"
import "./desk.css"

// The two faces txid.support uses beside Inter. Loaded here, not in the root
// layout, so the dashboard and the widget don't pay for them.
const display = Space_Grotesk({ subsets: ["latin"], variable: "--font-desk-display", display: "swap" })
const mono = Space_Mono({ subsets: ["latin"], weight: ["400", "700"], variable: "--font-desk-mono", display: "swap" })

export default function DeskLayout({ children }: { children: React.ReactNode }) {
  return <div className={`desk ${display.variable} ${mono.variable}`}>{children}</div>
}
