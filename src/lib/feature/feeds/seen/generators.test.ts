import { describe, expect, it, vi } from 'vitest'
import { log } from '$lib/app/util/log'
import { createFeedGeneratorResolver } from './generators'

const DESCRIBE_PATH = '/api/proxy/xrpc/social.coves.feed.describeFeedGenerator'

function describeResponse(): Response {
  return new Response(
    JSON.stringify({
      did: 'did:web:example.test',
      feeds: [
        { uri: 'at://did:web:example.test/social.coves.feed.generator/hot' },
        { uri: 'at://did:web:example.test/social.coves.feed.generator/new' },
        { uri: 'at://did:web:example.test/social.coves.feed.generator/top' },
        {
          uri: 'at://did:web:example.test/social.coves.feed.generator/discover-hot',
        },
      ],
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  )
}

describe('createFeedGeneratorResolver', () => {
  it('resolves record keys to the at-uris the server describes', async () => {
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(describeResponse())
    const resolver = createFeedGeneratorResolver(fetchFn)

    await expect(resolver.resolve('discover-hot')).resolves.toBe(
      'at://did:web:example.test/social.coves.feed.generator/discover-hot',
    )
    await expect(resolver.resolve('hot')).resolves.toBe(
      'at://did:web:example.test/social.coves.feed.generator/hot',
    )
    expect(String(fetchFn.mock.calls[0][0])).toBe(DESCRIBE_PATH)
  })

  it('sends one describe request across several resolves', async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockImplementation(() => Promise.resolve(describeResponse()))
    const resolver = createFeedGeneratorResolver(fetchFn)

    const resolved = await Promise.all([
      resolver.resolve('hot'),
      resolver.resolve('new'),
    ])
    await resolver.resolve('top')

    expect(resolved).toEqual([
      'at://did:web:example.test/social.coves.feed.generator/hot',
      'at://did:web:example.test/social.coves.feed.generator/new',
    ])
    expect(fetchFn).toHaveBeenCalledTimes(1)
  })

  it('resolves an unknown record key to undefined while known keys resolve', async () => {
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(describeResponse())
    const resolver = createFeedGeneratorResolver(fetchFn)

    await expect(resolver.resolve('comments-hot')).resolves.toBeUndefined()
    await expect(resolver.resolve('top')).resolves.toBe(
      'at://did:web:example.test/social.coves.feed.generator/top',
    )
  })

  it.each<[string, () => Promise<Response>]>([
    [
      'a network failure',
      () => Promise.reject(new TypeError('Failed to fetch')),
    ],
    [
      'a 500 response',
      () =>
        Promise.resolve(
          new Response(JSON.stringify({ error: 'InternalServerError' }), {
            status: 500,
          }),
        ),
    ],
  ])(
    'resolves to undefined after %s and retries on the next resolve',
    async (_name, failure) => {
      const fetchFn = vi
        .fn<typeof fetch>()
        .mockImplementationOnce(failure)
        .mockImplementation(() => Promise.resolve(describeResponse()))
      const resolver = createFeedGeneratorResolver(fetchFn)

      await expect(resolver.resolve('hot')).resolves.toBeUndefined()
      await expect(resolver.resolve('hot')).resolves.toBe(
        'at://did:web:example.test/social.coves.feed.generator/hot',
      )
    },
  )

  it.each<[string, () => Promise<Response>, string]>([
    [
      'the describe request fails',
      () => Promise.reject(new TypeError('Failed to fetch')),
      'hot',
    ],
    [
      'the describe response is a 500',
      () => Promise.resolve(new Response(null, { status: 500 })),
      'hot',
    ],
    [
      'the record key is not described',
      () => Promise.resolve(describeResponse()),
      'comments-hot',
    ],
  ])('logs a warning when %s', async (_name, response, recordKey) => {
    const warn = vi.spyOn(log, 'warn').mockImplementation(() => {})
    const resolver = createFeedGeneratorResolver(
      vi.fn<typeof fetch>().mockImplementation(response),
    )

    await expect(resolver.resolve(recordKey)).resolves.toBeUndefined()

    expect(warn).toHaveBeenCalled()
  })

  it('logs no warning for a described record key', async () => {
    const warn = vi.spyOn(log, 'warn').mockImplementation(() => {})
    const resolver = createFeedGeneratorResolver(
      vi.fn<typeof fetch>().mockResolvedValue(describeResponse()),
    )

    await expect(resolver.resolve('hot')).resolves.toBe(
      'at://did:web:example.test/social.coves.feed.generator/hot',
    )

    expect(warn).not.toHaveBeenCalled()
  })
})
