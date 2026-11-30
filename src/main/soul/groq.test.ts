import { describe, expect, it } from 'vitest'
import { AllPoolsBusy, Groq, GroqError, GroqOffline, parseDuration, type FetchFn } from './groq'

const MODELS = {
  think: 'openai/gpt-oss-20b',
  talk: 'openai/gpt-oss-120b',
  spare: 'qwen/qwen3.8-27b',
  hear: 'whisper-large-v3-turbo'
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

describe('Groq quota', () => {
  const limits = (
    remaining: number,
    resetReq = '1m26.4s',
    tokens = 7000
  ): Record<string, string> => ({
    'x-ratelimit-limit-requests': '1000',
    'x-ratelimit-remaining-requests': String(remaining),
    'x-ratelimit-reset-requests': resetReq,
    'x-ratelimit-limit-tokens': '8000',
    'x-ratelimit-remaining-tokens': String(tokens),
    'x-ratelimit-reset-tokens': '3s'
  })

  it('reads what is left from every reply', async () => {
    const f = fakeGroq(() => ({ status: 200, headers: limits(812) }))
    const g = new Groq(['k1'], { ...MODELS, spare: '', talk: '' }, f.fetch)
    expect(g.status().requestsLeft).toBeNull() // nothing known yet
    await g.chat('think', REQ)
    expect(g.status()).toEqual({
      level: 'ok',
      retryAt: null,
      requestsLeft: 812,
      usablePools: 1,
      totalPools: 1
    })
  })

  it('skips a pool it knows is empty without spending a request on it', async () => {
    let t = 0
    const f = fakeGroq((c) =>
      c.key === 'k1' ? { status: 200, headers: limits(0) } : { status: 200, headers: limits(500) }
    )
    const g = new Groq(['k1', 'k2'], { ...MODELS, spare: '', talk: '' }, f.fetch, () => t)
    await g.chat('think', REQ) // key 1 answers, but says it has nothing left
    await g.chat('think', REQ)
    expect(f.calls.map((c) => c.key)).toEqual(['k1', 'k2'])
    t = 90_000 // key 1 refills a request
    await g.chat('think', REQ)
    expect(f.calls.map((c) => c.key)).toEqual(['k1', 'k2', 'k1'])
  })

  it('waits out a pool short on tokens this minute', async () => {
    let t = 0
    const f = fakeGroq(() => ({ status: 200, headers: limits(900, '1m', 200) }))
    const g = new Groq(['k1', 'k2'], { ...MODELS, spare: '', talk: '' }, f.fetch, () => t)
    await g.chat('think', REQ)
    await g.chat('think', REQ)
    expect(f.calls.map((c) => c.key)).toEqual(['k1', 'k2'])
    t = 4000
    await g.chat('think', REQ)
    expect(f.calls[2].key).toBe('k1')
  })

  it('is low once every pool has reported little left, and empty with a retry time', async () => {
    let t = 0
    const f = fakeGroq(() => ({ status: 200, headers: limits(20) }))
    const g = new Groq(['k1', 'k2'], { ...MODELS, spare: '', talk: '' }, f.fetch, () => t)
    await g.chat('think', REQ)
    expect(g.status().level).toBe('ok') // key 2 is untouched, so probably still full

    // Key 1 rests, key 2 answers and reports 20 left: every usable pool is low.
    const k2only = new Groq(
      ['k1', 'k2'],
      { ...MODELS, spare: '', talk: '' },
      fakeGroq((c) =>
        c.key === 'k1'
          ? { status: 429, headers: { 'retry-after': '5' } }
          : { status: 200, headers: limits(20) }
      ).fetch,
      () => t
    )
    await k2only.chat('think', REQ) // key 1 rests 5 s, key 2 reports 20 left
    expect(k2only.status().level).toBe('low')

    k2only.simulateEmpty(2 * 60_000)
    expect(k2only.status()).toMatchObject({
      level: 'empty',
      retryAt: t + 2 * 60_000,
      usablePools: 0
    })
    t += 2 * 60_000 + 1
    expect(k2only.status().level).not.toBe('empty')
  })

  it('tells "no internet" apart from "out of quota"', async () => {
    const offline: FetchFn = async () => {
      throw new TypeError('fetch failed')
    }
    await expect(new Groq(['k1', 'k2'], MODELS, offline).chat('think', REQ)).rejects.toBeInstanceOf(
      GroqOffline
    )
  })
})

describe('Groq hearing', () => {
  it('sends the audio to Whisper as a file and reads back the text', async () => {
    let seen: { url: string; form: FormData; auth: string } | null = null
    const f: FetchFn = async (url, init) => {
      seen = {
        url,
        form: init.body as FormData,
        auth: String((init.headers as Record<string, string>).Authorization)
      }
      return new Response(JSON.stringify({ text: ' Mochi, roll over. ' }), { status: 200 })
    }
    const text = await new Groq(['k1'], MODELS, f).transcribe(
      new Uint8Array([1, 2, 3]),
      'audio/webm',
      'Mochi'
    )
    expect(text).toBe('Mochi, roll over.')
    expect(seen!.url).toBe('https://api.groq.com/openai/v1/audio/transcriptions')
    expect(seen!.auth).toBe('Bearer k1')
    expect(seen!.form.get('model')).toBe('whisper-large-v3-turbo')
    expect(seen!.form.get('prompt')).toBe('Mochi')
    const file = seen!.form.get('file') as File
    expect(file.name).toBe('speech.webm')
    expect(file.size).toBe(3)
  })

  it('moves to the other key, then the other Whisper model, when one is used up', async () => {
    const calls: string[] = []
    const f: FetchFn = async (_url, init) => {
      const form = init.body as FormData
      const key = String((init.headers as Record<string, string>).Authorization).replace(
        'Bearer ',
        ''
      )
      calls.push(`${key}:${form.get('model')}`)
      return calls.length < 3
        ? new Response('{}', { status: 429, headers: { 'retry-after': '60' } })
        : new Response(JSON.stringify({ text: 'hello' }), { status: 200 })
    }
    expect(
      await new Groq(['k1', 'k2'], MODELS, f).transcribe(new Uint8Array([1]), 'audio/webm')
    ).toBe('hello')
    expect(calls).toEqual([
      'k1:whisper-large-v3-turbo',
      'k2:whisper-large-v3-turbo',
      'k1:whisper-large-v3'
    ])
  })
})
