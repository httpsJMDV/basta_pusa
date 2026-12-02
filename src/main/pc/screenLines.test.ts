import { describe, expect, it } from 'vitest'
import { SteadyLines, findLines, findMovingBox, findWalls, type Bitmap } from './screenLines'

/** A width x height image filled with one grey, with helpers to paint on it. */
function image(
  width: number,
  height: number,
  grey = 30
): Bitmap & {
  fill(x0: number, y0: number, x1: number, y1: number, grey: number): void
} {
  const data = new Uint8Array(width * height * 4)
  const img = {
    data,
    width,
    height,
    fill(x0: number, y0: number, x1: number, y1: number, g: number): void {
      for (let y = y0; y < y1; y++)
        for (let x = x0; x < x1; x++) {
          const i = (y * width + x) * 4
          data[i] = data[i + 1] = data[i + 2] = g
          data[i + 3] = 255
        }
    }
  }
  img.fill(0, 0, width, height, grey)
  return img
}

describe('findLines', () => {
  it('finds the border between two panels as one line', () => {
    const img = image(400, 200)
    img.fill(0, 120, 400, 200, 60) // a lighter panel below row 120
    const lines = findLines(img, { minLength: 150 })
    expect(lines).toHaveLength(1)
    expect(lines[0]).toMatchObject({ x0: 0, x1: 400 })
    expect(Math.abs(lines[0].y - 120)).toBeLessThanOrEqual(1)
  })

  it('finds a thin rule, but not one too short to stand on', () => {
    const img = image(400, 200)
    img.fill(50, 80, 350, 81, 90) // 300 px long, 1 px thick
    img.fill(10, 150, 100, 151, 90) // only 90 px
    const lines = findLines(img, { minLength: 150 })
    expect(lines).toHaveLength(1)
    expect(lines[0]).toMatchObject({ x0: 50, x1: 350 })
  })

  it('ignores a soft gradient and scattered text-like marks', () => {
    const img = image(400, 200)
    for (let y = 0; y < 200; y++) img.fill(0, y, 400, y + 1, 20 + Math.floor(y / 5))
    for (let x = 0; x < 400; x += 14) img.fill(x, 60, x + 5, 70, 200) // "letters" with gaps
    expect(findLines(img, { minLength: 150 })).toEqual([])
  })

  it('bridges a part it was told to ignore (the cat standing on the line)', () => {
    const img = image(400, 200)
    img.fill(0, 120, 400, 200, 60)
    img.fill(150, 60, 250, 125, 200) // the cat, drawn over the line
    const ignore = [{ x: 145, y: 55, width: 110, height: 75 }]
    const lines = findLines(img, { minLength: 300, ignore })
    expect(lines).toHaveLength(1)
    expect(lines[0].x1 - lines[0].x0).toBe(400)
  })
})

describe('findLines beside the cat', () => {
  it('does not make a line under the cat out of a scrap of edge next to it', () => {
    const img = image(400, 200)
    img.fill(130, 100, 150, 101, 200) // 20 px of something (a letter) right beside the cat
    img.fill(150, 40, 260, 104, 200) // the cat
    const ignore = [{ x: 150, y: 30, width: 110, height: 80 }]
    expect(findLines(img, { minLength: 150, ignore })).toEqual([])
  })
})

describe('SteadyLines', () => {
  it('keeps a line only once it has been seen twice', () => {
    const steady = new SteadyLines()
    const l = { x0: 0, x1: 300, y: 100 }
    expect(steady.update([l])).toEqual([])
    expect(steady.update([{ ...l, y: 101 }])).toHaveLength(1)
    expect(steady.update([{ x0: 0, x1: 300, y: 400 }])).toEqual([])
  })
})

describe('findWalls', () => {
  it('finds a long vertical divider, and not a short one', () => {
    const img = {
      data: new Uint8Array(200 * 300 * 4).fill(30),
      width: 200,
      height: 300
    }
    const paint = (x0: number, y0: number, x1: number, y1: number): void => {
      for (let y = y0; y < y1; y++)
        for (let x = x0; x < x1; x++) img.data.fill(200, (y * 200 + x) * 4, (y * 200 + x) * 4 + 3)
    }
    paint(120, 40, 121, 260) // a 220 px divider
    paint(40, 10, 41, 60) // 50 px: too short
    const walls = findWalls(img, { minLength: 150 })
    expect(walls).toHaveLength(1)
    expect(walls[0]).toMatchObject({ y0: 40, y1: 260 })
    expect(Math.abs(walls[0].x - 120)).toBeLessThanOrEqual(1)
  })
})

describe('findMovingBox', () => {
  const frame = (w: number, h: number, paint: (x: number, y: number) => number): Bitmap => {
    const data = new Uint8Array(w * h * 4)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) data.fill(paint(x, y), (y * w + x) * 4, (y * w + x) * 4 + 3)
    return { data, width: w, height: h }
  }

  it('finds the playing video: the big patch that changed', () => {
    const page = (_x: number, y: number): number => (y < 30 ? 200 : 40)
    const a = frame(640, 400, page)
    const b = frame(640, 400, (x, y) =>
      x >= 96 && x < 416 && y >= 64 && y < 240 ? (x * 7 + y * 3) % 255 : page(x, y)
    )
    const box = findMovingBox(a, b, { minWidth: 200, minHeight: 100 })
    expect(box).not.toBeNull()
    expect(box!.x).toBeLessThanOrEqual(96)
    expect(box!.x + box!.width).toBeGreaterThanOrEqual(400)
    expect(box!.y + box!.height).toBeGreaterThanOrEqual(224)
  })

  it('nothing moving, or only something small (a cursor, the cat): no video', () => {
    const a = frame(640, 400, () => 40)
    expect(findMovingBox(a, a, { minWidth: 200, minHeight: 100 })).toBeNull()
    const b = frame(640, 400, (x, y) => (x < 48 && y < 48 ? 255 : 40))
    expect(findMovingBox(a, b, { minWidth: 200, minHeight: 100 })).toBeNull()
  })
})
