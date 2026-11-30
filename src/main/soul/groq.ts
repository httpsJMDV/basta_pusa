// Groq's free plan through its OpenAI-compatible chat API. Two free accounts (two keys) times a
// few models give separate quota pools. Every reply carries rate-limit headers, so the client
// always knows roughly what each pool has left: a request walks down the pools in order, skips
// any pool it knows is empty (without spending a request to find out), and reports when every
// pool is empty so the cat can go to bed until the first one refills.

const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions'

export type FetchFn = (url: string, init: RequestInit) => Promise<Response>

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

export interface ChatRequest {
  messages: ChatMessage[]
  json: boolean
  maxTokens: number
  temperature?: number
}

/** Small model for routine thoughts, big model for writing the soul, a spare from another family. */
export interface Models {
  think: string
  talk: string
  spare: string
  /** Speech to text. */
  hear: string
}

/** The free models on Groq as of Nov 2026 (the Llama chat models were retired). */
export const DEFAULT_MODELS: Models = {
  think: 'openai/gpt-oss-20b',
  talk: 'openai/gpt-oss-120b',
  spare: 'qwen/qwen3.8-27b',
  hear: 'whisper-large-v3-turbo'
}

/** Used for hearing when the fast Whisper model is out. */
const HEAR_SPARE = 'whisper-large-v3'

export type Purpose = 'think' | 'talk' | 'hear'

interface Pool {
  keyIndex: number
  model: string
}

/** What one pool (a key on a model) has left, as Groq last told us. */
interface PoolQuota {
  limitRequests?: number
  remainingRequests?: number
  /** When the next request frees up (Groq refills a little at a time through the day). */
  requestsFreeAt?: number
  remainingTokens?: number
  tokensFreeAt?: number
  /** Do not use before this: rate limited, bad key, or the model refused. */
  restUntil?: number
  seenAt?: number
}

export type QuotaLevel = 'ok' | 'low' | 'empty'

export interface QuotaStatus {
  level: QuotaLevel
  /** When at least one pool is free again (only when empty). */
  retryAt: number | null
  /** Requests left across the pools Groq has told us about, or null before the first reply. */
  requestsLeft: number | null
  usablePools: number
  totalPools: number
}

export class GroqError extends Error {
  constructor(
    message: string,
    readonly status: number,
    /** How long Groq asked us to wait, when it said. */
    readonly retryAfterMs: number | null = null
  ) {
    super(message)
  }
}

/** Every pool is used up or resting; the earliest one is free again at `retryAt`. */
export class AllPoolsBusy extends Error {
  constructor(readonly retryAt: number) {
    super('All Groq keys and models are used up for now')
  }
}

/** Groq could not be reached at all (no internet, DNS, timeouts) on any pool. */
export class GroqOffline extends Error {
  constructor() {
    super('Groq cannot be reached')
  }
}

/** "1m26.4s", "2.6s", "7.66ms", "1h2m" → milliseconds. */
export function parseDuration(v: string | null): number | null {
  if (!v) return null
  if (/^\d+(\.\d+)?$/.test(v.trim())) return Math.round(parseFloat(v) * 1000) // plain seconds
  let ms = 0
  let found = false
  for (const m of v.matchAll(/(\d+(?:\.\d+)?)(ms|h|m|s)/g)) {
    found = true
    const n = parseFloat(m[1])
    ms += m[2] === 'h' ? n * 3_600_000 : m[2] === 'm' ? n * 60_000 : m[2] === 's' ? n * 1000 : n
  }
  return found ? Math.round(ms) : null
}

/** Tokens one request may use; a pool with fewer left this minute is skipped until it refills. */
const TOKENS_NEEDED = 1500
/** Below this share of the daily requests (or this many), the mind is "low" and slows down. */
const LOW_SHARE = 0.05
const LOW_FLOOR = 40
/** Remaining counts older than this are too stale to call the mind low. */
const FRESH_MS = 15 * 60_000

export class Groq {
  private quota = new Map<string, PoolQuota>()

  constructor(
    private readonly keys: string[],
    private readonly models: Models,
    private readonly fetchFn: FetchFn = fetch,
    private readonly now: () => number = Date.now
  ) {}

  get hasKeys(): boolean {
    return this.keys.length > 0
  }

  /** Key 1 then key 2 on the preferred model, then the other models the same way. */
  pools(purpose: Purpose): Pool[] {
    const order =
      purpose === 'hear'
        ? [this.models.hear, HEAR_SPARE]
        : purpose === 'think'
          ? [this.models.think, this.models.spare, this.models.talk]
          : [this.models.talk, this.models.spare, this.models.think]
    const models = [...new Set(order.filter(Boolean))]
    return models.flatMap((model) => this.keys.map((_, keyIndex) => ({ keyIndex, model })))
  }

  async chat(purpose: Purpose, req: ChatRequest): Promise<string> {
    return this.withPools(purpose, (pool) => this.send(pool, req))
  }

  /** Speech to text with Whisper. The prompt helps it spell names ("Mochi, roll over"). */
  async transcribe(audio: Uint8Array, mime: string, prompt = ''): Promise<string> {
    return this.withPools('hear', (pool) => this.sendAudio(pool, audio, mime, prompt))
  }

  /** Runs a request on the first free pool, moving down the list on limits and errors. */
  private async withPools<T>(purpose: Purpose, run: (pool: Pool) => Promise<T>): Promise<T> {
    if (!this.hasKeys) throw new GroqError('No Groq key yet', 401)
    let lastError: unknown = null
    let tried = 0
    let unreachable = 0
    for (const pool of this.pools(purpose)) {
      if (this.freeAt(pool) > this.now()) continue
      tried++
      try {
        return await run(pool)
      } catch (err) {
        lastError = err
        if (!(err instanceof GroqError)) {
          unreachable++ // network trouble: try the next pool
          continue
        }
        const q = this.entry(pool)
        if (err.status === 429) {
          q.restUntil = this.now() + (err.retryAfterMs ?? 60_000)
        } else if (err.status === 401 || err.status === 403) {
          // A bad key: rest every pool on it for a while.
          for (const p of this.allPools().filter((p) => p.keyIndex === pool.keyIndex))
            this.entry(p).restUntil = this.now() + 10 * 60_000
        } else if (err.status === 400 || err.status === 404) {
          // This model refuses the request (or is gone): skip it for a while.
          q.restUntil = this.now() + 30 * 60_000
        }
      }
    }
    if (tried > 0 && unreachable === tried) throw new GroqOffline()
    const free = this.pools(purpose).map((p) => this.freeAt(p))
    if (free.every((t) => t > this.now())) throw new AllPoolsBusy(Math.min(...free))
    throw lastError instanceof Error ? lastError : new Error('Groq request failed')
  }

  /** How the quota looks for a purpose: fine, running low, or empty until `retryAt`. */
  status(purpose: Purpose = 'think'): QuotaStatus {
    const now = this.now()
    const pools = this.pools(purpose)
    const usable = pools.filter((p) => this.freeAt(p) <= now)
    if (pools.length > 0 && usable.length === 0) {
      return {
        level: 'empty',
        retryAt: Math.min(...pools.map((p) => this.freeAt(p))),
        requestsLeft: 0,
        usablePools: 0,
        totalPools: pools.length
      }
    }
    // Pools never used yet are full as far as we know, so the mind is only low once every
    // usable pool has recently reported that little is left.
    let left = 0
    let limit = 0
    let allKnown = usable.length > 0
    let anyKnown = false
    for (const p of usable) {
      const q = this.quota.get(poolId(p))
      if (q?.remainingRequests === undefined || q.limitRequests === undefined) {
        allKnown = false
        continue
      }
      anyKnown = true
      left += q.remainingRequests
      limit += q.limitRequests
      if (now - (q.seenAt ?? 0) > FRESH_MS) allKnown = false
    }
    const low = allKnown && left < Math.max(LOW_FLOOR, limit * LOW_SHARE)
    return {
      level: low ? 'low' : 'ok',
      retryAt: null,
      requestsLeft: anyKnown ? left : null,
      usablePools: usable.length,
      totalPools: pools.length
    }
  }

  /** Developer only: pretend every pool is used up for a while, to see the cat go to bed. */
  simulateEmpty(ms: number): void {
    for (const p of this.allPools()) this.entry(p).restUntil = this.now() + ms
  }

  // ---------- inside ----------

  private allPools(): Pool[] {
    return [...this.pools('think'), ...this.pools('talk'), ...this.pools('hear')].filter(
      (p, i, all) => all.findIndex((o) => poolId(o) === poolId(p)) === i
    )
  }

  private entry(pool: Pool): PoolQuota {
    const id = poolId(pool)
    let q = this.quota.get(id)
    if (!q) this.quota.set(id, (q = {}))
    return q
  }

  /** When this pool can take a request again (now or earlier if it can right away). */
  private freeAt(pool: Pool): number {
    const q = this.quota.get(poolId(pool))
    if (!q) return 0
    let at = q.restUntil ?? 0
    if (q.remainingRequests === 0 && q.requestsFreeAt) at = Math.max(at, q.requestsFreeAt)
    if (q.remainingTokens !== undefined && q.remainingTokens < TOKENS_NEEDED && q.tokensFreeAt)
      at = Math.max(at, q.tokensFreeAt)
    return at
  }

  /** Reads Groq's rate-limit headers; they come with every answer, good or bad. */
  private observe(pool: Pool, headers: Headers): void {
    const num = (name: string): number | undefined => {
      const v = headers.get(name)
      const n = v === null ? NaN : Number(v)
      return Number.isFinite(n) ? n : undefined
    }
    const now = this.now()
    const q = this.entry(pool)
    const limitRequests = num('x-ratelimit-limit-requests')
    const remainingRequests = num('x-ratelimit-remaining-requests')
    const remainingTokens = num('x-ratelimit-remaining-tokens')
    if (
      limitRequests === undefined &&
      remainingRequests === undefined &&
      remainingTokens === undefined
    )
      return
    if (limitRequests !== undefined) q.limitRequests = limitRequests
    if (remainingRequests !== undefined) {
      q.remainingRequests = remainingRequests
      const wait = parseDuration(headers.get('x-ratelimit-reset-requests'))
      q.requestsFreeAt = wait === null ? undefined : now + wait
    }
    if (remainingTokens !== undefined) {
      q.remainingTokens = remainingTokens
      const wait = parseDuration(headers.get('x-ratelimit-reset-tokens'))
      q.tokensFreeAt = wait === null ? undefined : now + wait
    }
    q.seenAt = now
  }

  private async sendAudio(
    pool: Pool,
    audio: Uint8Array,
    mime: string,
    prompt: string
  ): Promise<string> {
    const form = new FormData()
    const ext = mime.includes('ogg') ? 'ogg' : mime.includes('wav') ? 'wav' : 'webm'
    form.append('file', new Blob([new Uint8Array(audio)], { type: mime }), `speech.${ext}`)
    form.append('model', pool.model)
    form.append('response_format', 'json')
    form.append('temperature', '0')
    if (prompt) form.append('prompt', prompt.slice(0, 200))
    const res = await this.fetchFn(GROQ_URL.replace('chat/completions', 'audio/transcriptions'), {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.keys[pool.keyIndex]}` },
      body: form,
      signal: AbortSignal.timeout(20_000)
    })
    this.observe(pool, res.headers)
    if (!res.ok) throw await this.errorFrom(res, pool)
    const data = (await res.json()) as { text?: string }
    return typeof data.text === 'string' ? data.text.trim() : ''
  }

  private async errorFrom(res: Response, pool: Pool): Promise<GroqError> {
    const wait =
      parseDuration(res.headers.get('retry-after')) ??
      parseDuration(res.headers.get('x-ratelimit-reset-requests'))
    let detail = ''
    try {
      const j = (await res.json()) as { error?: { message?: string } }
      detail = j.error?.message ?? ''
    } catch {
      // not JSON
    }
    return new GroqError(`Groq ${res.status} on ${pool.model}: ${detail}`.trim(), res.status, wait)
  }

  private async send(pool: Pool, req: ChatRequest): Promise<string> {
    const body: Record<string, unknown> = {
      model: pool.model,
      messages: req.messages,
      max_completion_tokens: req.maxTokens,
      temperature: req.temperature ?? 0.9
    }
    if (req.json) body.response_format = { type: 'json_object' }
    // Only the gpt-oss models take a reasoning effort; low keeps replies fast and cheap.
    if (pool.model.startsWith('openai/gpt-oss')) body.reasoning_effort = 'low'
    const res = await this.fetchFn(GROQ_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.keys[pool.keyIndex]}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20_000)
    })
    this.observe(pool, res.headers)
    if (!res.ok) throw await this.errorFrom(res, pool)
    const data = (await res.json()) as { choices?: { message?: { content?: string } }[] }
    const content = data.choices?.[0]?.message?.content
    if (typeof content !== 'string' || !content.trim())
      throw new GroqError(`Empty reply from ${pool.model}`, 502)
    return content
  }
}

function poolId(p: Pool): string {
  return `${p.keyIndex}:${p.model}`
}
