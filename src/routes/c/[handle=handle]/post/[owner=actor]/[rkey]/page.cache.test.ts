import { beforeEach, describe, expect, it, vi } from 'vitest'

// ---------------------------------------------------------------------------
// Feed-cache gating
//
// Deliberately a separate file from `page.test.ts`: that one replaces the
// `feed()` factory with a fake that always runs its init, which is what makes
// the per-branch API assertions readable. Here the real cache is the subject,
// so only the client and the rune wrappers are faked.
//
// `feed.svelte.ts` reads `browser` and imports `profile`, whose real module
// touches localStorage at import time. The cache only reuses an instance when
// `browser` is true, which is the mode this file cares about.
// ---------------------------------------------------------------------------

vi.mock('$app/environment', () => ({
  browser: true,
  dev: false,
  building: false,
  version: 'test',
}))

vi.mock('$lib/app/state/auth.svelte', () => ({
  profile: { meta: { profile: undefined } },
}))

const mockCovesMethods = vi.hoisted(() => ({
  getProfile: vi.fn(),
  resolveHandle: vi.fn(),
  getPosts: vi.fn(),
  getComments: vi.fn(),
  getCommunity: vi.fn(),
}))

vi.mock('$lib/api/client.svelte', () => ({
  coves: () => mockCovesMethods,
}))

vi.mock('$lib/app/util/reactive.svelte', () => {
  return {
    ReactiveState: class<T> {
      value: T
      constructor(initialValue: T) {
        this.value = initialValue
      }
    },
  }
})

vi.mock('$lib/app/state/settings.svelte', () => ({
  settings: { defaultSort: { comments: 'hot' } },
}))

vi.mock('$lib/api/coves/sort', () => ({
  mapSort: () => ({ sort: 'hot' }),
}))

import { XrpcError } from '$lib/api/coves/xrpc'
import { Feed, feeds } from '$lib/feature/feeds/feed.svelte'
import { load } from './+page'

const OWNER_DID = 'did:plc:author'
const COMMUNITY_DID = 'did:plc:comm'
const COMMUNITY_HANDLE = 'gardening.local.coves.dev'
const RKEY = 'abc123'

const POST_COLLECTION = 'social.coves.community.postv2'
const LEGACY_POST_COLLECTION = 'social.coves.community.post'

const POSTV2_URI = `at://${OWNER_DID}/${POST_COLLECTION}/${RKEY}`
const LEGACY_URI = `at://${OWNER_DID}/${LEGACY_POST_COLLECTION}/${RKEY}`

function makeArgs(
  signedIn = true,
  sessionGeneration?: string,
): Parameters<typeof load>[0] {
  return {
    untrack: <T>(fn: () => T) => fn(),
    parent: async () => ({
      session: signedIn ? { authenticated: true } : null,
      sessionGeneration,
    }),
    params: { handle: COMMUNITY_HANDLE, owner: OWNER_DID, rkey: RKEY },
    url: new URL(
      `https://coves.test/c/${COMMUNITY_HANDLE}/post/${OWNER_DID}/${RKEY}`,
    ),
    fetch: globalThis.fetch,
    route: { id: '/c/[handle=handle]/post/[owner=actor]/[rkey]' },
  } as unknown as Parameters<typeof load>[0]
}

// The author has no usable handle: nothing proves a handle for the repo the
// record lives in, so the DID owner segment is this post's canonical one. That keeps
// the URL free of a redirect and the file free of any identity resolution —
// the cache is what these tests are about.
function hydratedPost(uri: string) {
  return {
    uri,
    cid: 'bafyreigh2akiscaildc',
    rkey: RKEY,
    indexedAt: '2026-01-01T00:00:00.000Z',
    createdAt: '2026-01-01T00:00:00.000Z',
    author: { did: OWNER_DID, handle: 'handle.invalid' },
    community: {
      did: COMMUNITY_DID,
      handle: COMMUNITY_HANDLE,
      name: 'gardening',
    },
    record: { title: 'Hello', content: 'World' },
  }
}

function serve(available: Record<string, unknown>): void {
  mockCovesMethods.getPosts.mockImplementation(
    async ({ uris }: { uris: string[] }) => ({
      posts: uris.map((uri) => available[uri] ?? { uri, notFound: true }),
    }),
  )
}

describe('post loader feed cache', () => {
  beforeEach(() => {
    mockCovesMethods.getProfile.mockReset()
    mockCovesMethods.resolveHandle.mockReset()
    mockCovesMethods.getPosts.mockReset()
    mockCovesMethods.getComments.mockReset()
    mockCovesMethods.getCommunity.mockReset()
    // The cache is module state shared by every test in the process.
    feeds.clear()

    mockCovesMethods.getComments.mockResolvedValue({ comments: [] })
    serve({ [POSTV2_URI]: hydratedPost(POSTV2_URI) })
  })

  it('refreshes signed-in post and comment votes even with a feed preload', async () => {
    const stale = hydratedPost(POSTV2_URI)
    const home = new Feed<unknown, unknown>(() => undefined)
    home.update({ feed: [{ post: stale }] })
    feeds.set('/', home)
    const comment = {
      uri: 'at://did:plc:other/social.coves.community.comment/1',
    }
    const original = { comments: [{ comment }] }
    const liked = {
      comments: [{ comment: { ...comment, viewer: { vote: 'up' } } }],
    }
    mockCovesMethods.getComments
      .mockResolvedValueOnce(original)
      .mockResolvedValueOnce(liked)

    const first = await load(makeArgs())
    await expect(first.data.value.comments).resolves.toEqual(original)
    serve({ [POSTV2_URI]: { ...stale, viewer: { vote: 'down' } } })
    const reopened = await load(makeArgs())
    expect(reopened.data.value.post?.viewer?.vote).toBe('down')
    await expect(reopened.data.value.comments).resolves.toEqual(liked)

    expect(mockCovesMethods.getPosts).toHaveBeenCalledTimes(2)
    expect(mockCovesMethods.getComments).toHaveBeenCalledTimes(2)
  })

  it('does not make an open draft depend on session revalidation', async () => {
    const args = makeArgs()
    const parent = args.parent
    let tracking = true
    let dependsOnSession = false
    await load({
      ...args,
      parent: () => {
        dependsOnSession = tracking
        return parent()
      },
      untrack: (fn) => {
        tracking = false
        const result = fn()
        tracking = true
        return result
      },
    })
    expect(dependsOnSession).toBe(false)
  })

  it('does not cache viewer data when the cookie check failed', async () => {
    serve({
      [POSTV2_URI]: { ...hydratedPost(POSTV2_URI), viewer: { vote: 'up' } },
    })
    await load(makeArgs(false, 'unverified'))
    serve({ [POSTV2_URI]: hydratedPost(POSTV2_URI) })
    expect(
      (await load(makeArgs(false))).data.value.post?.viewer,
    ).toBeUndefined()
  })

  it('confirms a missing speculative root once after the post hydrates', async () => {
    mockCovesMethods.getComments.mockRejectedValueOnce(
      new XrpcError(404, 'RootNotFound', 'not indexed yet'),
    )
    await expect((await load(makeArgs())).data.value.comments).resolves.toEqual(
      { comments: [] },
    )
    expect(mockCovesMethods.getComments).toHaveBeenCalledTimes(2)
  })

  it('starts the thread before the post resolves and discards a wrong collection', async () => {
    const pending = Promise.withResolvers<unknown>()
    mockCovesMethods.getPosts.mockReturnValueOnce(pending.promise)
    mockCovesMethods.getComments.mockRejectedValueOnce(
      new Error('wrong collection'),
    )
    const opened = load(makeArgs())
    await vi.waitFor(() =>
      expect(mockCovesMethods.getComments).toHaveBeenCalledTimes(1),
    )
    pending.resolve({
      posts: [{ uri: POSTV2_URI, notFound: true }, hydratedPost(LEGACY_URI)],
    })
    await expect((await opened).data.value.comments).resolves.toEqual({
      comments: [],
    })
    expect(mockCovesMethods.getComments).toHaveBeenCalledTimes(2)
    expect(mockCovesMethods.getComments).toHaveBeenLastCalledWith(
      expect.objectContaining({ post: LEGACY_URI }),
    )
  })

  it('uses the explicit collection for both reads despite a different feed hint', async () => {
    const home = new Feed<unknown, unknown>(() => undefined)
    home.update({ feed: [{ post: hydratedPost(POSTV2_URI) }] })
    feeds.set('/', home)
    serve({ [LEGACY_URI]: hydratedPost(LEGACY_URI) })
    const args = makeArgs()
    args.url.searchParams.set('uri', LEGACY_URI)
    const { data } = await load(args)
    expect(data.value.post?.uri).toBe(LEGACY_URI)
    expect(mockCovesMethods.getComments).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ post: LEGACY_URI }),
    )
  })

  it('waits for indexing before requesting comments at the same URI', async () => {
    const args = makeArgs()
    args.url.searchParams.set('uri', POSTV2_URI)
    mockCovesMethods.getPosts.mockResolvedValueOnce({
      posts: [{ uri: POSTV2_URI, notFound: true }],
    })
    mockCovesMethods.getComments.mockImplementation(() => {
      expect(mockCovesMethods.getPosts).toHaveBeenCalledTimes(2)
      return Promise.resolve({ comments: [] })
    })
    await expect((await load(args)).data.value.comments).resolves.toEqual({
      comments: [],
    })
    expect(mockCovesMethods.getComments).toHaveBeenCalledTimes(1)
  })

  it('keeps guest legacy results separate from signed-in votes', async () => {
    serve({ [LEGACY_URI]: hydratedPost(LEGACY_URI) })

    await load(makeArgs(false))
    await load(makeArgs(false))

    expect(mockCovesMethods.getPosts).toHaveBeenCalledTimes(1)
    expect(mockCovesMethods.getComments).toHaveBeenCalledTimes(1)
    expect(mockCovesMethods.getComments).toHaveBeenLastCalledWith(
      expect.objectContaining({ post: LEGACY_URI }),
    )
    serve({
      [LEGACY_URI]: { ...hydratedPost(LEGACY_URI), viewer: { vote: 'up' } },
    })
    expect((await load(makeArgs())).data.value.post?.viewer?.vote).toBe('up')
    expect(
      (await load(makeArgs(false))).data.value.post?.viewer,
    ).toBeUndefined()
  })
})
