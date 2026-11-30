import { ImageSource, Rectangle, Texture } from 'pixi.js'
import type { AnimName, PetBundle, PetConfig } from '../../../shared/types'

/** One animation, cut out of its sheet and ready to draw. */
export interface FrameSet {
  textures: Texture[]
  /** Per frame: 1 where the art has a pixel, for clicking only on the cat itself. */
  masks: Uint8Array[]
  width: number
  height: number
  fps: number
  loop: boolean
  anchor: [number, number]
}

export interface LoadedPet {
  config: PetConfig
  anims: Partial<Record<AnimName, FrameSet>>
}

interface Sheet {
  source: ImageSource
  pixels: ImageData
}

export async function loadPetTextures(bundle: PetBundle): Promise<LoadedPet> {
  const { config } = bundle
  const sheets = new Map<string, Sheet>()
  for (const [file, bytes] of Object.entries(bundle.sheets)) {
    const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: 'image/png' }))
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
    const ctx = canvas.getContext('2d')!
    ctx.drawImage(bitmap, 0, 0)
    const pixels = ctx.getImageData(0, 0, bitmap.width, bitmap.height)
    // 'nearest' keeps pixel art sharp when scaled up.
    sheets.set(file, {
      source: new ImageSource({ resource: bitmap, scaleMode: 'nearest' }),
      pixels
    })
  }

  const anims: LoadedPet['anims'] = {}
  for (const [name, def] of Object.entries(config.animations) as [
    AnimName,
    NonNullable<PetConfig['animations'][AnimName]>
  ][]) {
    const sheet = sheets.get(def.sheet ?? config.sheet)
    if (!sheet) throw new Error(`Missing sheet for animation "${name}"`)
    const w = def.frameWidth ?? config.frameWidth
    const h = def.frameHeight ?? config.frameHeight
    const textures: Texture[] = []
    const masks: Uint8Array[] = []
    for (let i = 0; i < def.frames; i++) {
      const x = ((def.start ?? 0) + i) * w
      const y = def.row * h
      if (x + w > sheet.pixels.width || y + h > sheet.pixels.height)
        throw new Error(`Animation "${name}" frame ${i} is outside its sheet`)
      textures.push(new Texture({ source: sheet.source, frame: new Rectangle(x, y, w, h) }))
      masks.push(maskOf(sheet.pixels, x, y, w, h))
    }
    anims[name] = {
      textures,
      masks,
      width: w,
      height: h,
      fps: def.fps,
      loop: def.loop ?? true,
      anchor: def.anchor ?? config.anchor
    }
  }
  return { config, anims }
}

function maskOf(img: ImageData, x0: number, y0: number, w: number, h: number): Uint8Array {
  const mask = new Uint8Array(w * h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      mask[y * w + x] = img.data[((y0 + y) * img.width + x0 + x) * 4 + 3] > 0 ? 1 : 0
  return mask
}
