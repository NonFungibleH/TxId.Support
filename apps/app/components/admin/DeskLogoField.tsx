"use client"

import { useState } from "react"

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

/** Their logo, shown beside ours at the top of the page. */
export function DeskLogoField({ logo, onChange }: { logo: string; onChange: (logo: string) => void }) {
  const [bad, setBad] = useState(false)
  return (
    <div className="space-y-1.5 text-sm font-medium">
      <label htmlFor="desk-logo">Logo (optional)</label>
      <div className="flex items-center gap-3">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {logo && <img src={logo} alt="" className="size-9 rounded-md bg-[#0b0c14] object-contain p-0.5" />}
        <input
          id="desk-logo" type="file" accept="image/*" className="block min-w-0 text-sm font-normal text-muted-foreground file:mr-3 file:rounded-lg file:border file:border-border file:bg-background file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-foreground"
          onChange={e => {
            const f = e.target.files?.[0]
            if (f) void toLogo(f).then(l => { setBad(false); onChange(l) }, () => setBad(true))
          }}
        />
        {logo && <button type="button" onClick={() => onChange("")} className="font-normal text-muted-foreground underline underline-offset-4 hover:text-foreground">Remove</button>}
      </div>
      {bad && <p role="alert" className="font-normal text-red-500 dark:text-red-400">That file isn&rsquo;t a picture we can open. Try a PNG.</p>}
    </div>
  )
}
