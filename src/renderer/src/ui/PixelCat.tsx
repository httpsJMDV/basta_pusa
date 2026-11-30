import { useEffect, useRef, useState } from 'react'
import type { AnimName, PetConfig } from '../../../shared/types'

interface Sheet {
  img: ImageBitmap
  config: PetConfig
}

/** The pet's own sprite, drawn crisp at a whole-pixel scale. */
export function PixelCat({
  anim,
  scale = 4
}: {
  anim: AnimName
  scale?: number
}): React.JSX.Element {
  const ref = useRef<HTMLCanvasElement>(null)
  const [sheet, setSheet] = useState<Sheet | null>(null)

  useEffect(() => {
    let cancelled = false
    void window.pusa.loadPet().then(async (bundle) => {
      const bytes = bundle.sheets[bundle.config.sheet]
      const img = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: 'image/png' }))
      if (!cancelled) setSheet({ img, config: bundle.config })
    })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    const canvas = ref.current
    if (!sheet || !canvas) return
    const ctx = canvas.getContext('2d')!
    const { config, img } = sheet
    const def = config.animations[anim] ?? config.animations.sit!
    const w = def.frameWidth ?? config.frameWidth
    const h = def.frameHeight ?? config.frameHeight
    const started = performance.now()
    let raf = 0
    const draw = (t: number): void => {
      const i = Math.floor(((t - started) / 1000) * def.fps) % def.frames
      ctx.imageSmoothingEnabled = false
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(img, ((def.start ?? 0) + i) * w, def.row * h, w, h, 0, 0, w * scale, h * scale)
      raf = requestAnimationFrame(draw)
    }
    raf = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(raf)
  }, [sheet, anim, scale])

  return (
    <canvas
      ref={ref}
      width={32 * scale}
      height={24 * scale}
      style={{ imageRendering: 'pixelated' }}
      aria-hidden
    />
  )
}
