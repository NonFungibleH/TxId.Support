"use client"

import { useState } from "react"
import { deskTheme } from "@/lib/desk/brand"

const SIZE = 128

/** Any picture the browser can open, redrawn small. Redrawing also drops whatever else was in the file. */
async function toLogo(file: File): Promise<string> {
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const w = img.naturalWidth || SIZE, h = img.naturalHeight || SIZE
    const scale = SIZE / Math.max(w, h)
    const canvas = document.createElement("canvas")
    canvas.width = canvas.height = SIZE
    const ctx = canvas.getContext("2d")
    if (!ctx) throw new Error("no canvas")
    ctx.drawImage(img, (SIZE - w * scale) / 2, (SIZE - h * scale) / 2, w * scale, h * scale)
    return canvas.toDataURL("image/webp", 0.92)
  } finally {
    URL.revokeObjectURL(url)
  }
}

interface Brand { logo: string; accent: string; background: string }

export function DeskBrandFields({ name, value, field, onChange }: { name: string; value: Brand; field: string; onChange: (patch: Partial<Brand>) => void }) {
  const [bad, setBad] = useState(false)
  const theme = deskTheme(value.accent.trim().toLowerCase() || null, value.background.trim().toLowerCase() || null)
  const colour = (label: string, key: "accent" | "background", hint: string) => (
    <label className="space-y-1.5 text-sm font-medium">{label}
      <span className="flex gap-2">
        <input type="color" aria-label={`Pick the ${label.toLowerCase()}`} value={/^#[0-9a-f]{6}$/i.test(value[key]) ? value[key].toLowerCase() : "#4f46e5"} onChange={e => onChange({ [key]: e.target.value })} className="h-9 w-11 shrink-0 cursor-pointer rounded-lg border border-input bg-background p-1" />
        <input value={value[key]} onChange={e => onChange({ [key]: e.target.value })} placeholder={hint} maxLength={7} className={field} />
      </span>
    </label>
  )
  return (
    <fieldset className="space-y-3">
      <legend className="text-sm font-medium">Their look (optional)</legend>
      <div className="grid items-end gap-4 sm:grid-cols-3">
        <div className="space-y-1.5 text-sm font-medium">
          <label htmlFor="desk-logo">Logo</label>
          <input
            id="desk-logo" type="file" accept="image/*" className="block w-full text-sm font-normal text-muted-foreground file:mr-3 file:rounded-lg file:border file:border-border file:bg-background file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-foreground"
            onChange={e => {
              const f = e.target.files?.[0]
              if (f) void toLogo(f).then(logo => { setBad(false); onChange({ logo }) }, () => setBad(true))
            }}
          />
        </div>
        {colour("Button colour", "accent", "#4f46e5")}
        {colour("Page colour", "background", "#0a0c12")}
      </div>
      {bad && <p role="alert" className="text-sm text-red-500 dark:text-red-400">That file isn&rsquo;t a picture we can open. Try a PNG.</p>}
      <div style={{ background: theme.background, color: `hsl(${theme.vars["--foreground"]})` }} className="flex items-center gap-3 rounded-lg border border-border px-4 py-3 text-sm">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {value.logo && <img src={value.logo} alt="" className="size-8 rounded-md object-contain" />}
        <span className="font-semibold">{name.trim() || "Protocol name"}</span>
        <span style={{ background: theme.vars["--desk-accent"], color: theme.vars["--desk-on-accent"] }} className="ml-auto rounded-lg px-3 py-1.5 font-semibold">Check</span>
      </div>
      {value.logo && <button type="button" onClick={() => onChange({ logo: "" })} className="text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground">Remove the logo</button>}
    </fieldset>
  )
}
