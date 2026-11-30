// Draws the placeholder pixel cat and writes:
//   pets/cat/sprites.png          the sprite sheet (32x24 frames, rows listed in pets/cat/config.json)
//   resources/tray.png, tray@2x   the tray icon (the cat's head)
//   build/icon.png                the app icon (256x256)
// Run: npm run sprites            (add --preview <file> to also write an 8x preview)
//
// Parts are drawn as letter grids. Fur letters get a dark outline added around them
// automatically, so a part only needs explicit 'k' where a line sits inside the cat.
import { writeFileSync, mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { deflateSync } from 'node:zlib'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

const PALETTE = {
  k: [43, 34, 54], // outline and eyes
  o: [242, 166, 90], // orange fur
  d: [201, 115, 58], // tabby stripes, far legs
  w: [251, 240, 225], // cream muzzle, chest, paws
  c: [226, 206, 182], // far paws
  p: [245, 163, 174] // nose, inner ears
}

const FW = 32 // frame width
const FH = 24 // frame height

// ---------- parts ----------
const HEAD = [
  '.k.......k.',
  'kpk.....kpk',
  'kppkkkkkppk',
  'koooodooook',
  'kookoookook',
  'kookoookook',
  'koowwpwwook',
  '.koowwwook.',
  '..kkkkkkk..'
]
const HEAD_BLINK = HEAD.map((row, i) => (i === 4 ? 'koooooooook' : i === 5 ? 'kokkoookkok' : row))
// ^ ^ eyes, for purring and rubbing
const HEAD_HAPPY = HEAD.map((row, i) => (i === 4 ? 'kookoookook' : i === 5 ? 'kokokokokok' : row))
// Eyes turned to the side it faces, for watching the cursor
const HEAD_LOOK = HEAD.map((row, i) => (i === 4 || i === 5 ? 'koookoookok' : row))
// Seen from behind, for sulking
// Yawning: eyes shut, mouth opening wide (two frames).
const HEAD_YAWN_A = HEAD.map((row, i) =>
  i === 4 ? 'koooooooook' : i === 5 ? 'kokkoookkok' : i === 7 ? '.kowkpkwok.' : row
)
const HEAD_YAWN_B = HEAD.map((row, i) =>
  i === 4 ? 'koooooooook' : i === 5 ? 'kokkoookkok' : i === 7 ? '.kokpppkok.' : row
)
const HEAD_BACK = [
  '.k.......k.',
  'kok.....kok',
  'kookkkkkook',
  'kooodddoook',
  'koooooooook',
  'kooodddoook',
  'koooooooook',
  '.koooooook.',
  '..kkkkkkk..'
]

const SIT_BODY = [
  '.kooowwwoook.',
  'koooowwwooook',
  'kooodwwwdoook',
  'koooowwwooook',
  'kooodwwwdoook',
  'koooowwwooook',
  'kookookookook',
  'kookookookook',
  'kookwwkwwkook',
  '.kkkkkkkkkkk.'
]
const SIT_TAIL_A = ['.....o.', '......o', '......o', 'ooodooo', 'ooodoo.']
const SIT_TAIL_B = ['.......', '....oo.', '......o', 'ooodooo', 'ooodoo.']

const SIT_BACK = [
  '.koooooooook.',
  'koooodddooook',
  'koooooooooook',
  'koooodddooook',
  'koooooooooook',
  'koooodddooook',
  'koooooooooook',
  'koooooooooook',
  'kwwooooooowwk',
  '.kkkkkkkkkkk.'
]
// Tail straight up beside the back, flicking.
const SULK_TAIL_A = [
  'oo..',
  '.oo.',
  '..oo',
  '..oo',
  '..dd',
  '..oo',
  '..oo',
  '..dd',
  '..oo',
  '..oo',
  '.oo.'
]
const SULK_TAIL_B = ['...o', '..oo', ...SULK_TAIL_A.slice(2)]

const WALK_BODY = [
  '.oodoodoodoodoo.',
  'oodoodoodoodoooo',
  'oooooooooooooooo',
  'oooooooooooowwww',
  'oooooooooooowwww',
  '.oooooooooowwww.'
]
const WALK_TAIL_A = [
  '.dd.....',
  'oo......',
  'oo......',
  'dd......',
  '.oo.....',
  '.oo.....',
  '..dd....',
  '...oo...',
  '....ooo.',
  '.....ooo'
]
const WALK_TAIL_B = [
  '...dd...',
  '..oo....',
  '.oo.....',
  'dd......',
  '.oo.....',
  '.oo.....',
  '..dd....',
  '...oo...',
  '....ooo.',
  '.....ooo'
]
const legN = (fur, paw, n) => [...Array(n).fill(fur + fur), paw + paw]
const leg = (fur, paw, lifted) => legN(fur, paw, lifted ? 4 : 5)

// Crouched low before a pounce, tail twitching.
const CROUCH_TAIL_A = ['.o......', '.oo.....', '..oooo..', '.....ooo']
const CROUCH_TAIL_B = ['........', 'oo......', '.ooooo..', '.....ooo']
// Mid-leap: front legs reaching, back legs kicking, tail streaming behind.
const POUNCE_TAIL = ['oo.....', '.ooooo.', '....ooo']
const REACH = (fur, paw) => [
  fur + fur + '...',
  '.' + fur + fur + '..',
  '..' + fur + fur + '.',
  '...' + paw + paw
]
const KICK = (fur, paw) => [
  '...' + fur + fur,
  '..' + fur + fur + '.',
  '.' + fur + fur + '..',
  paw + paw + '...'
]

const LOAF = [
  '....oooooooooo....',
  '..oodoodoodoodoo..',
  '.oooooooooooooooo.',
  'oooooooooooooooooo',
  'oooooooooooooooooo',
  'oooooooooooooooooo',
  '.oooooooooooooooo.'
]
const LOAF_BREATH = ['......oooooo......', '..oooooooooooooo..', ...LOAF.slice(1)]
const SLEEP_TAIL = ['ddddoooddd', '.oooodddd.']
const PAWS = ['ww.ww']

const DANGLE_BODY = [
  'ooowwwooo',
  'ooowwwooo',
  'oodwwwdoo',
  'ooowwwooo',
  'oodwwwdoo',
  'ooowwwooo',
  '.ooooooo.',
  '.oo...oo.',
  '.oo...oo.',
  '.ww...ww.'
]
const ARM = ['oo', 'oo', 'oo', 'oo', 'ww']
const ARM_UP = ['ww', 'oo', 'oo', 'oo']
const DANGLE_TAIL = ['o', 'o', 'o', 'd']

// ---------- drawing ----------
const blank = () => Array.from({ length: FH }, () => Array(FW).fill('.'))

function stamp(frame, part, x, y) {
  const width = part[0].length
  part.forEach((row, j) => {
    if (row.length !== width)
      throw new Error(`part row ${j} is ${row.length} wide, expected ${width}: "${row}"`)
    ;[...row].forEach((ch, i) => {
      if (ch === '.') return
      const fx = x + i
      const fy = y + j
      if (fx < 0 || fy < 0 || fx >= FW || fy >= FH)
        throw new Error(`pixel outside frame at ${fx},${fy}`)
      frame[fy][fx] = ch
    })
  })
  return frame
}

// Any empty pixel touching fur (up, down, left, right) becomes outline.
function outline(frame) {
  const out = frame.map((row) => [...row])
  for (let y = 0; y < FH; y++)
    for (let x = 0; x < FW; x++) {
      if (frame[y][x] !== '.') continue
      const near = [
        [x + 1, y],
        [x - 1, y],
        [x, y + 1],
        [x, y - 1]
      ]
      if (
        near.some(
          ([nx, ny]) => ny >= 0 && ny < FH && nx >= 0 && nx < FW && !'.k'.includes(frame[ny][nx])
        )
      )
        out[y][x] = 'k'
    }
  return out
}

function sit({ tail = SIT_TAIL_A, head = HEAD, headY = 5 } = {}) {
  const f = blank()
  stamp(f, tail, 22, 18)
  stamp(f, SIT_BODY, 10, 14)
  stamp(f, head, 11, headY)
  return outline(f)
}

function sulk(i) {
  const f = blank()
  stamp(f, i ? SULK_TAIL_B : SULK_TAIL_A, 21, 11)
  stamp(f, SIT_BACK, 10, 14)
  stamp(f, HEAD_BACK, 11, 5)
  return outline(f)
}

function crouch(i) {
  const f = blank()
  const wiggle = i ? -1 : 0
  stamp(f, legN('d', 'c', 2), 11 + wiggle, 20)
  stamp(f, legN('d', 'c', 2), 18, 20)
  stamp(f, i ? CROUCH_TAIL_B : CROUCH_TAIL_A, 0 + wiggle + 1, 12)
  stamp(f, WALK_BODY, 7 + wiggle, 14)
  stamp(f, legN('o', 'w', 2), 8 + wiggle, 20)
  stamp(f, legN('o', 'w', 2), 21, 20)
  stamp(f, HEAD_LOOK, 20, 10)
  return outline(f)
}

function pounce() {
  const f = blank()
  stamp(f, KICK('d', 'c'), 5, 13)
  stamp(f, REACH('d', 'c'), 19, 14)
  stamp(f, POUNCE_TAIL, 0, 6)
  stamp(f, WALK_BODY, 6, 8)
  stamp(f, KICK('o', 'w'), 3, 14)
  stamp(f, REACH('o', 'w'), 21, 13)
  stamp(f, HEAD_LOOK, 20, 3)
  return outline(f)
}

// Belly up with paws in the air: the roll-over trick.
const BELLY = [
  '.wwwwwwwwwwwwww.',
  'wwwwwwwwwwwwwwww',
  'oooooooooooooooo',
  'oodoodoodoodoooo',
  'oooooooooooooooo',
  '.oooooooooooooo.'
]
const PAW_UP = (lift) => ['ww', ...Array(2 + lift).fill('oo')]
const FLOOR_TAIL_A = ['oooooo', 'dd....']
const FLOOR_TAIL_B = ['..oooo', 'oodd..']

function roll(i) {
  const f = blank()
  const legs = i
    ? [
        [9, 1],
        [11, 0],
        [14, 1],
        [18, 0]
      ]
    : [
        [8, 0],
        [11, 1],
        [15, 0],
        [18, 1]
      ]
  stamp(f, i ? FLOOR_TAIL_B : FLOOR_TAIL_A, 1, 19)
  stamp(f, BELLY, 6, 16)
  for (const [x, lift] of legs) stamp(f, PAW_UP(lift), x, 13 - lift)
  stamp(f, HEAD_HAPPY, 20, 14)
  return outline(f)
}

/** Standing on its hind legs, waving one paw then the other. */
function dance(i) {
  const f = blank()
  stamp(f, DANGLE_BODY, 12, 13)
  stamp(f, DANGLE_TAIL, i ? 17 : 15, 19)
  stamp(f, i ? ARM : ARM_UP, 9, i ? 13 : 8)
  stamp(f, i ? ARM_UP : ARM, 21, i ? 8 : 13)
  stamp(f, HEAD_HAPPY, 11 + (i ? 1 : 0), 4)
  return outline(f)
}

/** Waking up: a long play-bow stretch, front paws flat out, rear up, tail high. */
function stretch(i) {
  const f = blank()
  const rear = WALK_BODY.map((row) => row.slice(0, 9))
  const front = WALK_BODY.map((row) => row.slice(7))
  stamp(f, leg('d', 'c', false), 9, 17)
  stamp(f, i ? WALK_TAIL_B : WALK_TAIL_A, 1, 2)
  stamp(f, rear, 6, 11)
  stamp(f, front, 13, 14)
  stamp(f, leg('o', 'w', false), 7, 17)
  stamp(f, ['ooooooww', 'ooooooww'], 19 + i, 20)
  stamp(f, HEAD_BLINK, 21, 12)
  return outline(f)
}

/** Standing side-on; `head` and `headAt` change for rubbing and eating. */
function stand({ head = HEAD, headAt = [19, 5], lean = 0, tail = WALK_TAIL_A } = {}) {
  const f = blank()
  stamp(f, leg('d', 'c', false), 11, 17)
  stamp(f, leg('d', 'c', false), 17, 17)
  stamp(f, tail, 1, 2)
  stamp(f, WALK_BODY, 7 + lean, 11)
  stamp(f, leg('o', 'w', false), 8, 17)
  stamp(f, leg('o', 'w', false), 20, 17)
  stamp(f, head, headAt[0], headAt[1])
  return outline(f)
}

// Legs: [x, lifted] for near back, far back, far front, near front.
const WALK_LEGS = [
  [
    [8, false],
    [11, false],
    [17, false],
    [20, false]
  ],
  [
    [10, true],
    [10, false],
    [18, true],
    [19, false]
  ],
  [
    [11, false],
    [8, false],
    [20, false],
    [17, false]
  ],
  [
    [10, false],
    [10, true],
    [18, false],
    [19, true]
  ]
]
function walk(i) {
  const f = blank()
  const [nearBack, farBack, farFront, nearFront] = WALK_LEGS[i]
  stamp(f, leg('d', 'c', farBack[1]), farBack[0], 17)
  stamp(f, leg('d', 'c', farFront[1]), farFront[0], 17)
  stamp(f, i < 2 ? WALK_TAIL_A : WALK_TAIL_B, 1, 2)
  stamp(f, WALK_BODY, 7, 11)
  stamp(f, leg('o', 'w', nearBack[1]), nearBack[0], 17)
  stamp(f, leg('o', 'w', nearFront[1]), nearFront[0], 17)
  stamp(f, HEAD, 19, 5)
  return outline(f)
}

function sleep(breath) {
  const f = blank()
  const loaf = breath ? LOAF_BREATH : LOAF
  stamp(f, loaf, 4, 23 - loaf.length)
  stamp(f, SLEEP_TAIL, 5, 21)
  stamp(f, HEAD_BLINK, 17, 13)
  stamp(f, PAWS, 20, 22)
  return outline(f)
}

function dangle(falling) {
  const f = blank()
  stamp(f, DANGLE_BODY, 12, 10)
  stamp(f, DANGLE_TAIL, 16, 17)
  if (falling) {
    stamp(f, ARM_UP, 9, 7)
    stamp(f, ARM_UP, 21, 7)
  } else {
    stamp(f, ARM, 9, 10)
    stamp(f, ARM, 21, 10)
  }
  stamp(f, HEAD, 11, 1)
  return outline(f)
}

// Rows of the sheet. Keep in step with pets/cat/config.json.
const SHEET = [
  [sit(), sit({ tail: SIT_TAIL_B }), sit({ head: HEAD_BLINK }), sit({ head: HEAD_LOOK })],
  [walk(0), walk(1), walk(2), walk(3)],
  [sleep(false), sleep(true)],
  [dangle(false), dangle(true)],
  [sit({ head: HEAD_HAPPY }), sit({ head: HEAD_HAPPY, tail: SIT_TAIL_B, headY: 6 })],
  [crouch(0), crouch(1), pounce()],
  [
    stand({ head: HEAD_HAPPY, headAt: [19, 5] }),
    stand({ head: HEAD_HAPPY, headAt: [20, 6], lean: 1, tail: WALK_TAIL_B })
  ],
  [stand({ head: HEAD_BLINK, headAt: [20, 12] }), stand({ head: HEAD_BLINK, headAt: [20, 13] })],
  [sulk(0), sulk(1)],
  [sit({ head: HEAD_YAWN_A }), sit({ head: HEAD_YAWN_B })],
  [stretch(0), stretch(1)],
  [roll(0), roll(1)],
  [dance(0), dance(1)]
]

// ---------- PNG ----------
const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
function crc32(buf) {
  let c = 0xffffffff
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
function chunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([len, body, crc])
}
function png(width, height, pixelAt) {
  const raw = Buffer.alloc((width * 4 + 1) * height)
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0
    for (let x = 0; x < width; x++) {
      const rgba = pixelAt(x, y)
      rgba.forEach((v, i) => (raw[y * (width * 4 + 1) + 1 + x * 4 + i] = v))
    }
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 6 // RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0))
  ])
}
const rgba = (ch) => (ch === '.' ? [0, 0, 0, 0] : [...PALETTE[ch], 255])

function write(path, buf) {
  const full = resolve(root, path)
  mkdirSync(dirname(full), { recursive: true })
  writeFileSync(full, buf)
  console.log('wrote', path)
}

const cols = Math.max(...SHEET.map((r) => r.length))
const sheetPixel = (x, y) => {
  const frame = SHEET[Math.floor(y / FH)][Math.floor(x / FW)]
  return rgba(frame ? frame[y % FH][x % FW] : '.')
}
write('pets/cat/sprites.png', png(cols * FW, SHEET.length * FH, sheetPixel))

// Icons: the head with its outline, centred and scaled by whole pixels.
function icon(size, scale) {
  const w = HEAD[0].length * scale
  const h = HEAD.length * scale
  const ox = Math.floor((size - w) / 2)
  const oy = Math.floor((size - h) / 2)
  return png(size, size, (x, y) => {
    const hx = Math.floor((x - ox) / scale)
    const hy = Math.floor((y - oy) / scale)
    if (x < ox || y < oy || hx >= HEAD[0].length || hy >= HEAD.length) return [0, 0, 0, 0]
    return rgba(HEAD[hy][hx])
  })
}
write('resources/tray.png', icon(16, 1))
write('resources/tray@2x.png', icon(32, 2))
write('build/icon.png', icon(256, 20))
write('resources/icon.png', icon(256, 20))

const previewAt = process.argv.indexOf('--preview')
if (previewAt > 0) {
  const S = 8
  const W = cols * FW
  const H = SHEET.length * FH
  const bg = (x, y) =>
    (Math.floor(x / FW) + Math.floor(y / FH)) % 2 ? [210, 220, 230, 255] : [235, 240, 245, 255]
  const buf = png(W * S, H * S, (x, y) => {
    const px = Math.floor(x / S)
    const py = Math.floor(y / S)
    const c = sheetPixel(px, py)
    return c[3] ? c : bg(px, py)
  })
  writeFileSync(process.argv[previewAt + 1], buf)
  console.log('wrote preview', process.argv[previewAt + 1])
}
