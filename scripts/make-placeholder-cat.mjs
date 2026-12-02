// Draws the pixel cat and writes:
//   pets/cat/sprites.png          the sprite sheet (32x24 frames, rows listed in pets/cat/config.json)
//   pets/cat/sprites-<skin>.png   the same sheet in each skin (Christmas, Halloween, ...)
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

const CLASSIC = {
  k: [43, 34, 54], // outline
  e: [43, 34, 54], // eyes
  o: [242, 166, 90], // orange fur
  d: [201, 115, 58], // tabby stripes, far legs
  w: [251, 240, 225], // cream muzzle, chest, paws
  c: [226, 206, 182], // far paws
  p: [245, 163, 174], // nose, inner ears
  // What skins wear
  r: [214, 40, 57], // Santa red
  W: [255, 255, 255], // white trim, pom-pom
  g: [38, 140, 84], // scarf green
  v: [92, 62, 140], // witch hat
  V: [55, 36, 88], // witch hat brim
  n: [255, 140, 26], // orange band
  h: [255, 92, 138], // bow
  l: [255, 178, 205], // bow knot
  b: [28, 28, 38], // sunglasses
  B: [120, 170, 230], // sunglasses shine
  f: [255, 84, 112], // flower
  y: [255, 210, 63], // flower middle, gold
  K: [46, 40, 50], // patches
  u: [150, 98, 56], // brown hats
  U: [104, 66, 38],
  z: [62, 92, 204], // wizard blue
  G: [96, 184, 84], // frog green
  j: [120, 200, 120] // green eyes
}

const coat = (o, d, w, c, p, e) => ({ ...CLASSIC, o, d, w, c, p, ...(e ? { e } : {}) })
const SKIN_PALETTES = {
  classic: CLASSIC,
  tuxedo: coat(
    [42, 40, 48],
    [30, 28, 36],
    [250, 250, 252],
    [200, 200, 206],
    [240, 150, 170],
    [140, 200, 90]
  ),
  siamese: coat(
    [242, 228, 204],
    [110, 78, 60],
    [255, 248, 236],
    [214, 200, 180],
    [120, 82, 70],
    [80, 150, 230]
  ),
  gray: coat([152, 154, 166], [112, 114, 126], [230, 230, 236], [196, 196, 204], [240, 160, 176]),
  calico: coat([252, 246, 238], [232, 140, 62], [255, 255, 255], [226, 218, 208], [245, 163, 174]),
  royal: CLASSIC,
  ninja: coat(
    [48, 44, 54],
    [34, 30, 40],
    [76, 70, 84],
    [62, 58, 70],
    [170, 120, 160],
    [255, 200, 70]
  ),
  astronaut: CLASSIC,
  pirate: CLASSIC,
  chef: CLASSIC,
  detective: coat(
    [196, 140, 92],
    [150, 102, 62],
    [244, 226, 200],
    [210, 190, 164],
    [245, 163, 174]
  ),
  wizard: coat([152, 154, 166], [112, 114, 126], [230, 230, 236], [196, 196, 204], [240, 160, 176]),
  cowboy: CLASSIC,
  bee: coat([252, 204, 56], [44, 38, 44], [255, 240, 182], [226, 206, 150], [245, 163, 174]),
  frog: CLASSIC,
  punk: coat(
    [60, 56, 66],
    [40, 36, 46],
    [90, 84, 98],
    [74, 70, 82],
    [255, 92, 138],
    [255, 92, 138]
  ),
  party: CLASSIC,
  dj: coat(
    [42, 40, 48],
    [30, 28, 36],
    [250, 250, 252],
    [200, 200, 206],
    [240, 150, 170],
    [140, 200, 90]
  ),
  ghost: coat(
    [236, 240, 252],
    [204, 212, 234],
    [255, 255, 255],
    [220, 226, 240],
    [190, 200, 232],
    [60, 60, 90]
  ),
  angel: coat([252, 246, 240], [236, 216, 206], [255, 255, 255], [232, 222, 218], [255, 170, 190]),
  golden: coat(
    [250, 200, 60],
    [222, 160, 32],
    [255, 236, 164],
    [236, 206, 120],
    [255, 170, 120],
    [120, 70, 20]
  ),
  christmas: CLASSIC,
  summer: CLASSIC,
  // A black cat with amber-ish inner ears.
  halloween: {
    ...CLASSIC,
    k: [20, 16, 26],
    e: [255, 183, 46], // glowing amber eyes
    o: [66, 58, 76],
    d: [48, 42, 56],
    w: [92, 84, 104],
    c: [78, 70, 88],
    p: [170, 120, 190]
  },
  // A white cat with pink.
  valentine: {
    ...CLASSIC,
    k: [92, 52, 58],
    o: [252, 246, 242],
    d: [236, 214, 208],
    w: [255, 255, 255],
    c: [232, 222, 218],
    p: [255, 150, 172]
  }
}
let PALETTE = CLASSIC
let SKIN = 'classic'

const FW = 32 // frame width
const FH = 24 // frame height

// ---------- parts ----------
const HEAD = [
  '.k.......k.',
  'kpk.....kpk',
  'kppkkkkkppk',
  'koooodooook',
  'kooeoooeook',
  'kooeoooeook',
  'koowwpwwook',
  '.koowwwook.',
  '..kkkkkkk..'
]
const HEAD_BLINK = HEAD.map((row, i) => (i === 4 ? 'koooooooook' : i === 5 ? 'kokkoookkok' : row))
// ^ ^ eyes, for purring and rubbing
const HEAD_HAPPY = HEAD.map((row, i) => (i === 4 ? 'kooeoooeook' : i === 5 ? 'kokokokokok' : row))
// Eyes turned to the side it faces, for watching the cursor
const HEAD_LOOK = HEAD.map((row, i) => (i === 4 || i === 5 ? 'koooeoooeok' : row))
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
const SIT_TAIL_C = ['.......', '.....o.', '......o', 'ooodooo', 'ooodoo.'] // between A and B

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
const LOAF_HALF = ['........oo........', '..oooooooooooooo..', ...LOAF.slice(1)] // breathing in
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

// ---------- climbing (seen from behind, gripping) ----------
const CLIMB_BODY = [
  '..ooooooo..',
  '.ooodddooo.',
  '.ooooooooo.',
  '.ooodddooo.',
  '.ooooooooo.',
  '.ooodddooo.',
  '..ooooooo..',
  '...ooooo...'
]
const PAW_REACH = ['ww', 'oo', 'oo', 'oo']
const FOOT_PUSH = ['oo', 'oo', 'ww']
const HANG_TAIL = ['o', 'o', 'd', 'o', 'd']

// Climbing: front paws reach up one after the other, back feet push, tail hangs and sways.
function climb(i) {
  const f = blank()
  const left = i === 0 ? 2 : i === 2 ? 5 : 4 // how high each front paw is (smaller = higher)
  const right = i === 2 ? 2 : i === 0 ? 5 : 4
  stamp(f, CLIMB_BODY, 11, 8)
  stamp(f, PAW_REACH, 9, left)
  stamp(f, PAW_REACH, 21, right)
  stamp(f, FOOT_PUSH, 10, i === 0 ? 14 : 15)
  stamp(f, FOOT_PUSH, 20, i === 2 ? 14 : 15)
  stamp(f, HANG_TAIL, 16 + (i === 1 ? 1 : i === 3 ? -1 : 0), 16)
  putHead(f, HEAD_BACK, 11, 0)
  return outline(f)
}

// Hanging from an edge by its front paws (the paws are the very top row, hooked over the
// edge), front legs stretched straight up, the body long and dangling, back feet scrabbling at
// the wall and the tail swinging. Three frames: the feet paddle and the body sways.
const HANG_ARM = ['ww', 'oo', 'oo', 'oo', 'oo']
const HANG_BODY = [
  '.ooooooo.',
  'ooowwwooo',
  'oodwwwdoo',
  'ooowwwooo',
  'oodwwwdoo',
  '.ooooooo.',
  '..ooooo..'
]
function hang(i) {
  const f = blank()
  const sway = i === 1 ? 1 : 0
  stamp(f, HANG_ARM, 11, 0)
  stamp(f, HANG_ARM, 19, 0)
  putHead(f, HEAD_LOOK, 11 + sway, 3) // eyes up and to the side: "help"
  stamp(f, HANG_BODY, 12 + sway, 11)
  // Back feet: one up, one down, swapping, like pedalling at the wall.
  const [l, r] = i === 0 ? [17, 19] : i === 1 ? [18, 18] : [19, 17]
  stamp(f, ['oo', 'oo', 'ww'], 12 + sway, l)
  stamp(f, ['oo', 'oo', 'ww'], 19 + sway, r)
  stamp(f, ['o', 'o', 'd', 'o'], 16 + sway + (i === 2 ? 1 : i === 0 ? -1 : 0), 18)
  return outline(f)
}

// ---------- bunny-kicking a toy: on its side, hugging it, back feet pedalling ----------
const SIDE_BODY = [
  '...oooooooooooo...',
  '.oodoodoodoodoooo.',
  'oooooooooooooooooo',
  'oooooooowwwwwwoooo',
  '.oooooowwwwwwwooo.',
  '..oooooooooooooo..'
]
function kick(i) {
  const f = blank()
  stamp(f, SIDE_BODY, 6, 15)
  // Back feet: stretched out behind, then pulled in to the belly, kicking.
  if (i === 1) {
    stamp(f, ['oow', 'oo.'], 5, 13)
    stamp(f, ['ooow'], 3, 17)
  } else {
    stamp(f, ['ww..', '.oo.', '..oo'], 2 + (i === 2 ? 1 : 0), 12)
    stamp(f, ['oooow'], 1, 18 + (i === 2 ? -1 : 0))
  }
  // Front paws wrapped round the toy.
  stamp(f, ['ww'], 23, 17)
  stamp(f, ['ww'], 23, 20)
  stamp(f, ['ddoo'], 3, 20) // the tail, lashing
  putHead(f, HEAD_HAPPY, 19, 8)
  return outline(f)
}

// ---------- idle fidgets ----------
// Grooming: sitting, a front paw up at its mouth, eyes shut (licking it).
function groom(i) {
  const f = blank()
  stamp(f, SIT_TAIL_A, 22, 18)
  stamp(f, SIT_BODY, 10, 14)
  putHead(f, HEAD_BLINK, 11, 5)
  stamp(f, ['ww', 'oo', 'oo', 'oo'], 17, i ? 11 : 10)
  if (!i) stamp(f, ['p'], 16, 12) // a little pink tongue
  return outline(f)
}

// Scratching an ear with a back foot, head tipped.
function scratch(i) {
  const f = blank()
  stamp(f, SIT_TAIL_B, 22, 18)
  stamp(f, SIT_BODY, 10, 14)
  putHead(f, HEAD_BLINK, 12, 6)
  stamp(f, ['ww..', '.oo.', '..oo', '...o'], 7, i ? 7 : 8)
  return outline(f)
}

// Kneading ("making biscuits"): standing, front paws pressing down in turn, eyes happy.
function knead(i) {
  const f = blank()
  stamp(f, leg('d', 'c', false), 11, 17)
  stamp(f, leg('d', 'c', i === 0), 17, 17)
  stamp(f, WALK_TAIL_B, 1, 2)
  stamp(f, WALK_BODY, 7, 11)
  stamp(f, leg('o', 'w', false), 8, 17)
  stamp(f, leg('o', 'w', i === 1), 20, 17)
  putHead(f, HEAD_HAPPY, 19, 6)
  return outline(f)
}

// A loaf: lying with its paws tucked under, awake (it blinks on the second frame).
function loaf(i) {
  const f = blank()
  stamp(f, LOAF, 4, 16)
  stamp(f, SLEEP_TAIL, 5, 21)
  putHead(f, i ? HEAD_BLINK : HEAD, 17, 10)
  return outline(f)
}

// ---------- what skins wear ----------
// Each is [part, dx, dy] from the head's top left. 'face' parts are left off the back of the head.
const OUTFITS = {
  classic: [],
  christmas: [
    [['.....rrrr....', '...rrrrrrrrWW', '..rrrrrrrrrWW', '.WWWWWWWWWWW.'], -1, -2],
    [['grgrgrgrg'], 1, 8]
  ],
  halloween: [
    [['......vV.....', '.....vvv.....', '....vvvvv....', '....nnnnn....', '.VVVVVVVVVVV.'], -1, -4]
  ],
  valentine: [[['hh.hh', 'hhlhh', 'hh.hh'], 7, -1]],
  summer: [
    [['bbbbbbb', 'bBb.bBb'], 2, 4, 'face'],
    [['.f.', 'fyf', '.f.'], -1, -1]
  ],
  tuxedo: [[['bb.bb', '.bbb.'], 3, 8]], // a little bow tie
  siamese: [],
  gray: [],
  calico: [
    [['KK', 'KK'], 1, 3],
    [['.KK', 'KK.'], 7, 2]
  ],
  royal: [[['y.y.y', 'yyyyy', 'yryry'], 3, -2]],
  ninja: [
    [['rrrrrrrrrrr'], 0, 3],
    [['.rr', 'rr.'], 10, 3]
  ],
  astronaut: [
    [
      [
        '...BBBBBBB...',
        '.BB.......BB.',
        'B...........B',
        'B...........B',
        'B...........B',
        'B...........B',
        'B...........B',
        'B...........B',
        '.BB.......BB.',
        '...BBBBBBB...'
      ],
      -1,
      -1
    ]
  ],
  pirate: [
    [['..rrrrrrr..', '.rrWrrrWrr.', 'rrrrrrrrrrr'], 0, -1],
    [['bb', 'bb'], 6, 4, 'face']
  ],
  chef: [[['..WWWWWWW..', '.WWWWWWWWW.', '.WWWWWWWWW.', '..WWWWWWW..', '..WWWWWWW..'], 0, -4]],
  detective: [[['...uuuuu...', '..uUuuuUu..', '.uuuuuuuuuu', 'U.........U'], 0, -2]],
  wizard: [[['......zy...', '.....zzz...', '....zzyzz..', '...zzzzzzz.', 'zzzzzzzzzzz'], 0, -4]],
  cowboy: [
    [['...uuuuu...', '..uuUuuuu..'], 0, -2],
    [['uuuuuuuuuuuuu'], -1, 0]
  ],
  bee: [[['y...y', 'b...b', '.b.b.'], 3, -3]],
  frog: [
    [['.WbW...WbW.', 'GGGGGGGGGGG'], 0, -2],
    [['G', 'G', 'G', 'G'], 0, 0],
    [['G', 'G', 'G', 'G'], 10, 0]
  ],
  punk: [[['..h.h.h..', '..hhhhh..'], 1, -2]],
  party: [[['....y....', '...rBr...', '..BrBrB..', '.rBrBrBr.'], 1, -4]],
  dj: [
    [['..bbbbbbb..', '.b.......b.'], 0, -1],
    [['bb', 'bb', 'bb'], -1, 3],
    [['bb', 'bb', 'bb'], 10, 3]
  ],
  ghost: [],
  angel: [[['...yyyyy...', '..y.....y..', '...yyyyy...'], 0, -4]],
  golden: [[['y.....y'], 2, -1]]
}

// Like stamp, but anything outside the frame is simply cut off.
function stampClipped(frame, part, x, y) {
  part.forEach((row, j) =>
    [...row].forEach((ch, i) => {
      const fx = x + i
      const fy = y + j
      if (ch !== '.' && fx >= 0 && fy >= 0 && fx < FW && fy < FH) frame[fy][fx] = ch
    })
  )
}

// The head, and whatever the current skin wears on it.
function putHead(frame, head, x, y) {
  stamp(frame, head, x, y)
  for (const [part, dx, dy, kind] of OUTFITS[SKIN]) {
    if (kind === 'face' && head === HEAD_BACK) continue
    stampClipped(frame, part, x + dx, y + dy)
  }
  return frame
}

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
  putHead(f, head, 11, headY)
  return outline(f)
}

function sulk(i) {
  const f = blank()
  stamp(f, i ? SULK_TAIL_B : SULK_TAIL_A, 21, 11)
  stamp(f, SIT_BACK, 10, 14)
  putHead(f, HEAD_BACK, 11, 5)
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
  putHead(f, HEAD_LOOK, 20, 10)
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
  putHead(f, HEAD_LOOK, 20, 3)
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
  putHead(f, HEAD_HAPPY, 20, 14)
  return outline(f)
}

/** Standing on its hind legs, waving one paw then the other. */
function dance(i) {
  const f = blank()
  stamp(f, DANGLE_BODY, 12, 13)
  stamp(f, DANGLE_TAIL, i ? 17 : 15, 19)
  stamp(f, i ? ARM : ARM_UP, 9, i ? 13 : 8)
  stamp(f, i ? ARM_UP : ARM, 21, i ? 8 : 13)
  putHead(f, HEAD_HAPPY, 11 + (i ? 1 : 0), 4)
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
  putHead(f, HEAD_BLINK, 21, 12)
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
  putHead(f, head, headAt[0], headAt[1])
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
// Eight steps: the four poses above and one in between each pair.
function walkLegs(k) {
  const a = WALK_LEGS[Math.floor(k / 2)]
  if (k % 2 === 0) return a
  const b = WALK_LEGS[(Math.floor(k / 2) + 1) % 4]
  return a.map(([x, up], i) => [Math.round((x + b[i][0]) / 2), up || b[i][1]])
}
function walk(k) {
  const f = blank()
  const i = Math.floor(k / 2)
  const [nearBack, farBack, farFront, nearFront] = walkLegs(k)
  stamp(f, leg('d', 'c', farBack[1]), farBack[0], 17)
  stamp(f, leg('d', 'c', farFront[1]), farFront[0], 17)
  stamp(f, i < 2 ? WALK_TAIL_A : WALK_TAIL_B, 1, 2)
  stamp(f, WALK_BODY, 7, 11)
  stamp(f, leg('o', 'w', nearBack[1]), nearBack[0], 17)
  stamp(f, leg('o', 'w', nearFront[1]), nearFront[0], 17)
  // The head bobs a pixel on the steps where a paw is up.
  putHead(f, HEAD, 19, nearBack[1] || nearFront[1] ? 6 : 5)
  return outline(f)
}

function sleep(breath) {
  const f = blank()
  const loaf = breath === 'half' ? LOAF_HALF : breath ? LOAF_BREATH : LOAF
  stamp(f, loaf, 4, 23 - loaf.length)
  stamp(f, SLEEP_TAIL, 5, 21)
  putHead(f, HEAD_BLINK, 17, 13)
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
  putHead(f, HEAD, 11, 1)
  return outline(f)
}

// Rows of the sheet. Keep in step with pets/cat/config.json.
const buildSheet = () => [
  [
    sit(),
    sit({ tail: SIT_TAIL_C }),
    sit({ tail: SIT_TAIL_B }),
    sit({ tail: SIT_TAIL_C }),
    sit({ head: HEAD_BLINK }),
    sit({ head: HEAD_LOOK })
  ],
  [0, 1, 2, 3, 4, 5, 6, 7].map(walk),
  [sleep(false), sleep('half'), sleep(true), sleep('half')],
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
  [dance(0), dance(1)],
  [climb(0), climb(1), climb(2), climb(3)],
  [hang(0), hang(1), hang(2), hang(1)],
  // Falling: belly up at first, twisting round, then feet down ready to land.
  [roll(0), pounce(), dangle(true)],
  [kick(0), kick(1), kick(2), kick(1)],
  [groom(0), groom(1), scratch(0), scratch(1), knead(0), knead(1), loaf(0), loaf(1)]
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

let SHEET = buildSheet()
const cols = Math.max(...SHEET.map((r) => r.length))
const sheetPixel = (x, y) => {
  const frame = SHEET[Math.floor(y / FH)][Math.floor(x / FW)]
  return rgba(frame ? frame[y % FH][x % FW] : '.')
}
for (const skin of Object.keys(OUTFITS)) {
  SKIN = skin
  PALETTE = SKIN_PALETTES[skin]
  SHEET = buildSheet()
  const file = skin === 'classic' ? 'sprites.png' : `sprites-${skin}.png`
  write(`pets/cat/${file}`, png(cols * FW, SHEET.length * FH, sheetPixel))
}
// The icons and the preview use the classic cat.
SKIN = 'classic'
PALETTE = CLASSIC
SHEET = buildSheet()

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

// ---------- things and food: pets/cat/items.png ----------
// Row 0: 16x16 things (fish, coffee, yarn, mouse, sock, spilled), feet on the bottom row.
// Row 1: 20x12 bowls: empty, then kibble, fish, tuna, chicken, shrimp, milk (src/shared/items.ts).
const ITEM_PALETTE = {
  k: [43, 34, 54],
  e: [20, 20, 28],
  b: [92, 146, 204], // fish
  B: [178, 214, 238],
  f: [62, 104, 160],
  w: [250, 250, 248], // mug
  c: [111, 66, 38], // coffee
  r: [224, 60, 80], // heart on the mug
  s: [205, 212, 224], // steam
  y: [232, 84, 110], // yarn
  Y: [176, 46, 76],
  g: [158, 160, 172], // toy mouse
  p: [246, 168, 182],
  t: [220, 150, 160],
  R: [214, 60, 70], // sock stripes
  W: [255, 255, 255], // bowl
  L: [120, 176, 236],
  D: [72, 120, 196],
  n: [170, 104, 52], // kibble
  N: [128, 74, 34],
  P: [242, 150, 150], // tuna
  m: [178, 104, 56], // chicken
  M: [255, 246, 214], // milk (creamy, so it shows against the white rim)
  a: [96, 176, 240], // water
  A: [210, 238, 255], // a glint on the water
  o: [214, 150, 70], // the treat: a golden fish cracker
  O: [255, 140, 90] // shrimp
}
const pad = (rows, h) => [...Array(h - rows.length).fill('.'.repeat(rows[0].length)), ...rows]
const THINGS = {
  treat: pad(
    ['......oo..', '..oooooooo', '.oeooooooo', '..oooooooo', '......oo..'].map((r) =>
      r.padEnd(16, '.')
    ),
    16
  ),
  fish: pad(
    [
      '......ff........',
      '....bbbbbb...ff.',
      '..bbbbbbbbb.fff.',
      '.bebbbbbbbbbbff.',
      '.bbbbbbbbbbbbf..',
      '..BBBBBBBBBbbff.',
      '....BBBBBB..fff.',
      '......ff.....ff.'
    ],
    16
  ),
  coffee: pad(
    [
      '.....s..s.......',
      '......s..s......',
      '.....s..s.......',
      '................',
      '...wwwwwwww.....',
      '...wccccccw.....',
      '...wwwwwwwwww...',
      '...wrrwwwwww.w..',
      '...wrrwwwwww.w..',
      '...wwwwwwwwww...',
      '...wwwwwwww.....',
      '....wwwwww......'
    ],
    16
  ),
  yarn: pad(
    [
      '.....yyyyy......',
      '....yYyyyYy.....',
      '...yyYyyYyyy....',
      '...yYyyYyyYy....',
      '...yyyYyyYyyy...',
      '...yYyyYyyyyyy..',
      '....yyYyyYy..yy.',
      '.....yyyyy......'
    ],
    16
  ),
  mouse: pad(
    [
      '.......gg.......',
      '......gpgg......',
      '....ggggggg.....',
      '...gggggggge....',
      '..ggggggggggp...',
      't.ggggggggggg...',
      '.tt.gggggggg....'
    ],
    16
  ),
  sock: pad(
    [
      '.....wwww.......',
      '.....RRRR.......',
      '.....wwww.......',
      '.....RRRR.......',
      '.....wwww.......',
      '.....RRRRR......',
      '.....wwwwwww....',
      '......RRRRRRR...',
      '.......wwwwww...'
    ],
    16
  ),
  spilled: pad(
    [
      '...wwwwwww......',
      '..wwwwwwwwwc....',
      '..wrrwwwwwwcc...',
      '...wwwwwwwcccc..',
      'cccccccccccccccc',
      '.cccccccccccccc.'
    ],
    16
  )
}
const BOWL = [
  '..................',
  '..................',
  '..................',
  '..................',
  '..................',
  'WWWWWWWWWWWWWWWWWW',
  'LLLLLLLLLLLLLLLLLL',
  '.LLLLLLLWLWLLLLLL.',
  '.LLLLLLWWWLLLLLLL.',
  '..LLLLLLLLLLLLLL..',
  '..DDDDDDDDDDDDDD..'
]
const FOOD_TOPS = {
  kibble: [
    '......nNn.........',
    '...nNnnNnnNn......',
    '..nnNnNnnNnNnNn....'.slice(0, 18),
    '.NnnNnnNnnNnnNnnN.',
    ''
  ],
  fish: [
    '...........ff.....',
    '..bbbbbbb..ff.....',
    '.bebbbbbbbbff.....',
    '..BBBBBBBbbff.....',
    ''
  ],
  tuna: [
    '..................',
    '.....PP.PPP.......',
    '...PPPPPPPPPPP....',
    '..PPPPPPPPPPPPPP..',
    ''
  ],
  chicken: [
    '...........WW.....',
    '....mmmmm..WW.....',
    '..mmmmmmmmWW......',
    '..mmmmmmmmm.......',
    ''
  ],
  shrimp: [
    '..................',
    '....OOO....OOO....',
    '...O..OO..O..OO...',
    '..OOOOOOOOOOOOOOO.',
    ''
  ],
  milk: [
    '..................',
    '..................',
    '..................',
    '..................',
    ''
  ],
  water: [
    '..................',
    '..................',
    '..................',
    '..................',
    ''
  ]
}
function bowlWith(food) {
  const rows = BOWL.map((r) => [...r])
  if (food) {
    const top = FOOD_TOPS[food].filter(Boolean)
    top.forEach((row, j) =>
      [...row.padEnd(18, '.').slice(0, 18)].forEach((ch, i) => {
        if (ch !== '.') rows[1 + j][i] = ch
      })
    )
    if (food === 'water') {
      rows[4] = [...'....aaaaaaaaaa....']
      rows[5] = [...'WaaAaaaaaaaaaaaaaW']
    } else if (food === 'milk') {
      rows[4] = [...'..MMMMMMMMMMMMMM..']
      rows[5] = [...'WMMMMMMMMMMMMMMMMW']
    }
  }
  return rows.map((r) => r.join(''))
}
// Outline any colour that touches empty space, like the cat.
function outlined(rows, w, h) {
  const grid = Array.from({ length: h }, (_, y) => [...(rows[y] ?? '').padEnd(w, '.')].slice(0, w))
  const out = grid.map((r) => [...r])
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (grid[y][x] !== '.') continue
      const touch = [
        [x + 1, y],
        [x - 1, y],
        [x, y + 1],
        [x, y - 1]
      ].some(
        // Steam is a wisp, not a thing: no outline round it.
        ([nx, ny]) => ny >= 0 && ny < h && nx >= 0 && nx < w && !'.ks'.includes(grid[ny][nx])
      )
      if (touch) out[y][x] = 'k'
    }
  return out
}
const ITEM_ORDER = ['fish', 'coffee', 'yarn', 'mouse', 'sock', 'spilled', 'treat']
const FOOD_ORDER = [null, 'kibble', 'fish', 'tuna', 'chicken', 'shrimp', 'milk', 'water']
const thingCells = ITEM_ORDER.map((k) => outlined(THINGS[k], 16, 16))
const bowlCells = FOOD_ORDER.map((f) => outlined(bowlWith(f), 20, 12))
const itemsPixel = (x, y) => {
  let ch = '.'
  if (y < 16) {
    const cell = thingCells[Math.floor(x / 16)]
    if (cell) ch = cell[y][x % 16]
  } else {
    const cell = bowlCells[Math.floor(x / 20)]
    if (cell) ch = cell[y - 16][x % 20]
  }
  return ch === '.' ? [0, 0, 0, 0] : [...ITEM_PALETTE[ch], 255]
}
write('pets/cat/items.png', png(FOOD_ORDER.length * 20, 28, itemsPixel))
