// Groq's free plan through its OpenAI-compatible chat API. Two free accounts (two keys) times a
// few models give separate quota pools; a request walks down them in order and skips any pool
// that recently said "rate limited". Phase 4 adds reading the remaining quota from every reply
// and putting the cat to bed when every pool is empty.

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
}

/** The free models on Groq as of Nov 2026 (the Llama chat models were retired). */
export const DEFAULT_MODELS: Models = {
  think: 'openai/gpt-oss-20b',
  talk: 'openai/gpt-oss-120b',
  spare: 'qwen/qwen3.8-27b'
}

export type Purpose = 'think' | 'talk'

interface Pool {
  keyIndex: number
  model: string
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

/** Every pool is resting; the earliest one is free again at `retryAt`. */
export class AllPoolsBusy extends Error {
  constructor(readonly retryAt: number) {
    super('All Groq keys and models are resting')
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

export class Groq {
  private restUntil = new Map<string, number>()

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
      purpose === 'think'
        ? [this.models.think, this.models.spare, this.models.talk]
        : [this.models.talk, this.models.spare, this.models.think]
    const models = [...new Set(order.filter(Boolean))]
    return models.flatMap((model) => this.keys.map((_, keyIndex) => ({ keyIndex, model })))
  }

  async chat(purpose: Purpose, req: ChatRequest): Promise<string> {
    if (!this.hasKeys) throw new GroqError('No Groq key yet', 401)
    let lastError: unknown = null
    for (const pool of this.pools(purpose)) {
      const id = poolId(pool)
      if ((this.restUntil.get(id) ?? 0) > this.now()) continue
      try {
        return await this.send(pool, req)
      } catch (err) {
        lastError = err
        if (!(err instanceof GroqError)) continue // network trouble: try the next pool
        if (err.status === 429) {
          this.restUntil.set(id, this.now() + (err.retryAfterMs ?? 60_000))
        } else if (err.status === 401 || err.status === 403) {
          // A bad key: rest every pool on it for a while.
          for (const p of this.pools(purpose).filter((p) => p.keyIndex === pool.keyIndex))
            this.restUntil.set(poolId(p), this.now() + 10 * 60_000)
        } else if (err.status === 400 || err.status === 404) {
          // This model refuses the request (or is gone): skip it for a while.
          this.restUntil.set(id, this.now() + 30 * 60_000)
        }
      }
    }
    const resting = this.pools(purpose).map((p) => this.restUntil.get(poolId(p)) ?? 0)
    if (resting.every((t) => t > this.now())) throw new AllPoolsBusy(Math.min(...resting))
    throw lastError instanceof Error ? lastError : new Error('Groq request failed')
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
    if (!res.ok) {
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
      throw new GroqError(`Groq ${res.status} on ${pool.model}: ${detail}`.trim(), res.status, wait)
    }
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
