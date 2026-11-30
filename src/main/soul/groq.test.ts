import { describe, expect, it } from 'vitest'
import { AllPoolsBusy, Groq, GroqError, parseDuration, type FetchFn } from './groq'

const MODELS = {
  think: 'openai/gpt-oss-20b',
  talk: 'openai/gpt-oss-120b',
  spare: 'qwen/qwen3.8-27b'
}
const REQ = { messages: [{ role: 'user' as const, content: 'hi' }], json: true, maxTokens: 100 }

interface Call {
  key: string
  model: string
  body: Record<string, unknown>
}

/** A pretend Groq: answers each call from a script, and records what was asked. */
function fakeGroq(
  answer: (c: Call) => { status: number; headers?: Record<string, string>; body?: unknown }
): {
  fetch: FetchFn
  calls: Call[]
} {
  const calls: Call[] = []
  const fetchFn: FetchFn = async (_url, init) => {
    const body = JSON.parse(String(init.body)) as Record<string, unknown>
    const key = String((init.headers as Record<string, string>).Authorization).replace(
      'Bearer ',
      ''
    )
    const call = { key, model: String(body.model), body }
    calls.push(call)
    const a = answer(call)
    return new Response(
      JSON.stringify(a.body ?? { choices: [{ message: { content: '{"ok":true}' } }] }),
      {
        status: a.status,
        headers: a.headers
      }
    )
  }
  return { fetch: fetchFn, calls }
}

describe('Groq pools', () => {
  it('tries key 1 then key 2 on the small model, then the other models', () => {
    const g = new Groq(['k1', 'k2'], MODELS)
    expect(g.pools('think').map((p) => `${p.keyIndex + 1}:${p.model}`)).toEqual([
      '1:openai/gpt-oss-20b',
      '2:openai/gpt-oss-20b',
      '1:qwen/qwen3.8-27b',
      '2:qwen/qwen3.8-27b',
      '1:openai/gpt-oss-120b',
      '2:openai/gpt-oss-120b'
    ])
    expect(g.pools('talk')[0]).toEqual({ keyIndex: 0, model: 'openai/gpt-oss-120b' })
  })

  it('asks for JSON and low reasoning on gpt-oss', async () => {
    const f = fakeGroq(() => ({ status: 200 }))
    await new Groq(['k1'], MODELS, f.fetch).chat('think', REQ)
    expect(f.calls[0].body).toMatchObject({
      model: 'openai/gpt-oss-20b',
      response_format: { type: 'json_object' },
      reasoning_effort: 'low',
      max_completion_tokens: 100
    })
  })

  it('moves to key 2 when key 1 is rate limited, and rests key 1 until Groq says', async () => {
    let t = 0
    const f = fakeGroq((c) =>
      c.key === 'k1' ? { status: 429, headers: { 'retry-after': '30' } } : { status: 200 }
    )
    const g = new Groq(['k1', 'k2'], MODELS, f.fetch, () => t)
    expect(await g.chat('think', REQ)).toBe('{"ok":true}')
    expect(f.calls.map((c) => c.key)).toEqual(['k1', 'k2'])

    await g.chat('think', REQ) // key 1 still resting: straight to key 2
    expect(f.calls.map((c) => c.key)).toEqual(['k1', 'k2', 'k2'])

    t = 31_000
    await g.chat('think', REQ) // rested: key 1 again (still limited in this script)
    expect(f.calls.slice(3).map((c) => c.key)).toEqual(['k1', 'k2'])
  })

  it('says when everything is resting, and when the first pool is free again', async () => {
    const f = fakeGroq(() => ({ status: 429, headers: { 'retry-after': '1m30s' } }))
    const g = new Groq(['k1', 'k2'], MODELS, f.fetch, () => 1000)
    const err = await g.chat('think', REQ).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(AllPoolsBusy)
    expect((err as AllPoolsBusy).retryAt).toBe(1000 + 90_000)
    expect(f.calls).toHaveLength(6)
  })

  it('skips every model on a bad key', async () => {
    const f = fakeGroq((c) => (c.key === 'bad' ? { status: 401 } : { status: 200 }))
    const g = new Groq(['bad', 'good'], MODELS, f.fetch)
    await g.chat('think', REQ)
    await g.chat('talk', REQ)
    expect(f.calls.filter((c) => c.key === 'bad')).toHaveLength(1)
  })

  it('fails clearly without keys or with an empty reply', async () => {
    await expect(new Groq([], MODELS).chat('think', REQ)).rejects.toBeInstanceOf(GroqError)
    const f = fakeGroq(() => ({ status: 200, body: { choices: [{ message: { content: '' } }] } }))
    await expect(
      new Groq(['k1'], { ...MODELS, spare: '', talk: '' }, f.fetch).chat('think', REQ)
    ).rejects.toThrow(/Empty reply/)
  })
})

describe('parseDuration', () => {
  it("reads Groq's reset times", () => {
    expect(parseDuration('1m26.4s')).toBe(86_400)
    expect(parseDuration('2.639s')).toBe(2639)
    expect(parseDuration('7.66ms')).toBe(8)
    expect(parseDuration('1h2m')).toBe(3_720_000)
    expect(parseDuration('30')).toBe(30_000)
    expect(parseDuration(null)).toBeNull()
    expect(parseDuration('soon')).toBeNull()
  })
})
