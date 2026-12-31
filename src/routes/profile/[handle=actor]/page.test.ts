import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// ---------------------------------------------------------------------------
// Mocks
//
// The loader is exercised for its error translation only: what an upstream XRPC
// failure turns into by the time it reaches SvelteKit's router. `$app/environment`
// is deliberately NOT mocked — with `browser` false, `feed()` hands back a fresh
// Feed per load, so no cached success can shadow a rejecting mock.
// ---------------------------------------------------------------------------

const mockCovesMethods = vi.hoisted(() => ({
  getProfile: vi.fn(),
  getActorPosts: vi.fn(),
  getActorComments: vi.fn(),
  getActorLikes: vi.fn(),
  getSaved: vi.fn(),
  getPosts: vi.fn(),
}))

// The factory itself is a spy so the loader's client construction is
// observable — see the fetch pass-through assertion in the happy-path test.
const mockCoves = vi.hoisted(() => vi.fn(() => mockCovesMethods))

vi.mock('$lib/api/client.svelte', () => ({
  coves: mockCoves,
}))

// `feed.svelte.ts` imports `profile` purely for its cache-clearing effect; the
// real module reads localStorage at import time, which node has no notion of.
vi.mock('$lib/app/state/auth.svelte', () => ({
  profile: { meta: { profile: undefined } },
}))

import { isHttpError, isRedirect } from '@sveltejs/kit'
import { XrpcError } from '$lib/api/coves/xrpc'
import { load } from './+page'

function makeArgs(handle: string, query = ''): Parameters<typeof load>[0] {
  return {
    params: { handle },
    parent: async () => ({
      session: { authenticated: true, account: profileFixture },
    }),
    url: new URL(`https://coves.test/profile/${handle}${query}`),
    // A distinct spy, not globalThis.fetch: the pass-through assertion below
    // must be able to tell SvelteKit's per-request fetch from the global one.
    fetch: vi.fn(),
    route: { id: '/profile/[handle=actor]' },
  } as unknown as Parameters<typeof load>[0]
}

/** Resolves with whatever the promise rejected with; fails if it resolves. */
async function rejection(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    (value) => {
      throw new Error(
        `expected load to reject, but it resolved with ${JSON.stringify(value)}`,
      )
    },
    (err: unknown) => err,
  )
}

const profileFixture = {
  did: 'did:plc:alice',
  handle: 'alice.coves.social',
}
const postsFixture = { posts: [] }
const commentsFixture = { comments: [] }
const likesFixture = {
  feed: [
    {
      $type: 'social.coves.actor.getLikes#likedPost',
      post: { uri: 'at://did:plc:bob/social.coves.community.post/liked' },
    },
  ],
  cursor: 'l3',
}

const likedPostItem = {
  $type: 'social.coves.actor.getLikes#likedPost',
  post: { uri: 'at://did:plc:bob/social.coves.community.post/p1' },
}
const likedCommentItem = {
  $type: 'social.coves.actor.getLikes#likedComment',
  comment: { uri: 'at://did:plc:dave/social.coves.community.comment/c1' },
  post: { uri: 'at://did:plc:carol/social.coves.community.post/p2' },
}
const unknownItem = {
  $type: 'social.coves.actor.getLikes#likedSomethingNew',
  post: { uri: 'at://did:plc:erin/social.coves.community.post/p3' },
}

describe('profile loader', () => {
  let consoleError: ReturnType<typeof vi.spyOn>

  beforeEach(() => {
    // `Feed.load` console.errors every rejection before rethrowing it.
    consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})

    mockCoves.mockClear()
    mockCovesMethods.getProfile.mockReset().mockResolvedValue(profileFixture)
    mockCovesMethods.getActorPosts.mockReset().mockResolvedValue(postsFixture)
    mockCovesMethods.getActorComments
      .mockReset()
      .mockResolvedValue(commentsFixture)
    mockCovesMethods.getActorLikes.mockReset().mockResolvedValue(likesFixture)
    mockCovesMethods.getSaved.mockReset()
    mockCovesMethods.getPosts.mockReset()
  })

  afterEach(() => {
    consoleError.mockRestore()
  })

  // Every other test here asserts a rejection, so a loader that threw
  // unconditionally would fail exactly one of them. This is the one.
  it('returns the profile and posts for the default posts tab', async () => {
    const args = makeArgs('alice.coves.social', '?postsCursor=posts2')
    const result = await load(args)

    expect(result.data.value).toEqual({
      profile: profileFixture,
      tab: 'posts',
      posts: postsFixture,
    })
    // SvelteKit's per-request fetch must reach the client factory — it
    // carries SSR cookie/credential forwarding, and no other assertion
    // notices if the loader silently drops it for the global fetch.
    expect(mockCoves).toHaveBeenCalledWith({ func: args.fetch })
    expect(mockCovesMethods.getProfile).toHaveBeenCalledWith({
      actor: 'alice.coves.social',
    })
    expect(mockCovesMethods.getActorPosts).toHaveBeenCalledWith({
      actor: 'alice.coves.social',
      limit: 20,
      cursor: 'posts2',
    })
    expect(mockCovesMethods.getActorComments).not.toHaveBeenCalled()
  })

  // `all` is the retired mixed view; old links land on the posts tab.
  it.each(['', '?type=posts', '?type=all', '?type=bogus'])(
    'opens the posts tab for %j',
    async (query) => {
      const result = await load(makeArgs('alice.coves.social', query))
      expect(result.data.value?.tab).toBe('posts')
      expect(mockCovesMethods.getActorComments).not.toHaveBeenCalled()
    },
  )

  it('loads comments with their hydrated parent posts for the comments tab', async () => {
    const postA = {
      uri: 'at://did:plc:alice/social.coves.community.post/a',
      author: { did: 'did:plc:alice' },
    }
    const missing = {
      uri: 'at://did:plc:bob/social.coves.community.post/b',
      notFound: true,
    }
    const comments = {
      comments: [
        { uri: 'at://did:plc:alice/c/1', post: { uri: postA.uri } },
        { uri: 'at://did:plc:alice/c/2', post: { uri: postA.uri } },
        { uri: 'at://did:plc:alice/c/3', post: { uri: missing.uri } },
      ],
      cursor: 'next',
    }
    mockCovesMethods.getActorComments.mockResolvedValue(comments)
    mockCovesMethods.getPosts.mockResolvedValue({ posts: [postA, missing] })

    const result = await load(
      makeArgs('alice.coves.social', '?type=comments&commentsCursor=c2'),
    )

    expect(result.data.value).toEqual({
      profile: profileFixture,
      tab: 'comments',
      comments,
      // Unhydrated parents are dropped; their comments render without context.
      commentPosts: [postA],
    })
    expect(mockCovesMethods.getActorComments).toHaveBeenCalledWith({
      actor: 'alice.coves.social',
      limit: 20,
      cursor: 'c2',
    })
    // Deduplicated: two comments share one parent.
    expect(mockCovesMethods.getPosts).toHaveBeenCalledWith({
      uris: [postA.uri, missing.uri],
    })
    expect(mockCovesMethods.getActorPosts).not.toHaveBeenCalled()
  })

  // Parent posts only add context, so a failed lookup still shows the
  // comments, just without community, title or permalink.
  it('still returns the comments when the parent-post lookup fails', async () => {
    const comments = {
      comments: [
        {
          uri: 'at://did:plc:alice/c/1',
          post: { uri: 'at://did:plc:alice/social.coves.community.post/a' },
        },
      ],
    }
    mockCovesMethods.getActorComments.mockResolvedValue(comments)
    mockCovesMethods.getPosts.mockRejectedValue(
      new XrpcError(502, 'UpstreamFailure', 'boom'),
    )
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    const result = await load(makeArgs('alice.coves.social', '?type=comments'))

    expect(result.data.value).toEqual({
      profile: profileFixture,
      tab: 'comments',
      comments,
      commentPosts: [],
    })
    warn.mockRestore()
  })

  // getPosts takes 1–25 URIs, so an empty comments page must skip it.
  it('skips the parent-post lookup when there are no comments', async () => {
    const result = await load(makeArgs('alice.coves.social', '?type=comments'))

    expect(result.data.value).toEqual({
      profile: profileFixture,
      tab: 'comments',
      comments: commentsFixture,
      commentPosts: [],
    })
    expect(mockCovesMethods.getPosts).not.toHaveBeenCalled()
  })

  it('selects the owner’s Saves filter but leaves private reads to the browser', async () => {
    const result = await load(
      makeArgs('did:plc:alice', '?type=saves&likes=posts&saves=comments'),
    )
    expect(result.data.value).toMatchObject({
      profile: profileFixture,
      tab: 'saves',
      savesFilter: 'comments',
    })
    expect(mockCovesMethods.getSaved).not.toHaveBeenCalled()
  })

  it('redirects a reassigned handle to posts before reading the viewer’s saves', async () => {
    mockCovesMethods.getProfile.mockResolvedValue({
      ...profileFixture,
      did: 'did:plc:bob',
    })
    await expect(
      load(makeArgs('alice.coves.social', '?type=saves&saves=comments')),
    ).rejects.toMatchObject({
      status: 307,
      location: '/profile/alice.coves.social?type=posts',
    })
    expect(mockCovesMethods.getSaved).not.toHaveBeenCalled()
  })

  it('loads the liked posts for the likes tab', async () => {
    const result = await load(
      makeArgs('alice.coves.social', '?type=likes&likesCursor=l2'),
    )

    expect(result.data.value).toEqual({
      profile: profileFixture,
      tab: 'likes',
      likesFilter: 'all',
      likes: likesFixture,
    })
    expect(mockCovesMethods.getActorLikes).toHaveBeenCalledWith({
      actor: 'alice.coves.social',
      limit: 20,
      cursor: 'l2',
    })
    expect(mockCovesMethods.getActorPosts).not.toHaveBeenCalled()
    expect(mockCovesMethods.getActorComments).not.toHaveBeenCalled()
  })

  // ?likes= narrows the mixed list; any other value (or none) is All, which
  // sends no filter at all. One cursor param, likesCursor, serves every filter.
  it.each([
    ['?type=likes', { actor: 'alice.coves.social', limit: 20 }, 'all'],
    [
      '?type=likes&likes=posts',
      { actor: 'alice.coves.social', limit: 20, filter: 'posts' },
      'posts',
    ],
    [
      '?type=likes&likes=comments',
      { actor: 'alice.coves.social', limit: 20, filter: 'comments' },
      'comments',
    ],
    [
      '?type=likes&likes=comments&likesCursor=c1',
      {
        actor: 'alice.coves.social',
        limit: 20,
        cursor: 'c1',
        filter: 'comments',
      },
      'comments',
    ],
    [
      '?type=likes&likes=all',
      { actor: 'alice.coves.social', limit: 20 },
      'all',
    ],
    [
      '?type=likes&likes=bogus',
      { actor: 'alice.coves.social', limit: 20 },
      'all',
    ],
  ])(
    'maps %s to the getActorLikes filter and likesFilter',
    async (query, expectedParams, expectedFilter) => {
      const result = await load(makeArgs('alice.coves.social', query))

      expect(mockCovesMethods.getActorLikes).toHaveBeenCalledTimes(1)
      const [params] = mockCovesMethods.getActorLikes.mock.calls[0]
      expect(params).toEqual(expectedParams)
      expect(Object.hasOwn(params, 'filter')).toBe('filter' in expectedParams)
      expect(result.data.value).toMatchObject({
        tab: 'likes',
        likesFilter: expectedFilter,
      })
    },
  )

  // Items with an unknown $type are dropped; the cursor survives even when
  // nothing is left, so the page can keep following it. Liked comments carry
  // their root post, so no getPosts lookup is made.
  it.each([
    [
      'a mixed page with an unknown item',
      { feed: [likedCommentItem, unknownItem, likedPostItem], cursor: 'c2' },
      { feed: [likedCommentItem, likedPostItem], cursor: 'c2' },
    ],
    ['an empty page', { feed: [], cursor: 'c2' }, { feed: [], cursor: 'c2' }],
    [
      'a page of only unknown items',
      { feed: [unknownItem], cursor: 'c2' },
      { feed: [], cursor: 'c2' },
    ],
  ])('returns %s as the known items and cursor', async (_name, page, likes) => {
    mockCovesMethods.getActorLikes.mockResolvedValue(page)

    const result = await load(makeArgs('alice.coves.social', '?type=likes'))

    expect(result.data.value).toEqual({
      profile: profileFixture,
      tab: 'likes',
      likesFilter: 'all',
      likes,
    })
    expect(mockCovesMethods.getPosts).not.toHaveBeenCalled()
  })

  // Likes are private to their owner: a signed-out viewer gets 401
  // AuthenticationRequired and anyone else 403 NotAllowed. A shared ?type=likes
  // link then redirects to the profile's posts tab, so the URL says posts and
  // posts pagination (?type=posts&postsCursor=X) is not read as a likes page.
  // Every other query param, the likes cursor included, is dropped.
  it.each([
    [401, 'AuthenticationRequired', '?type=likes'],
    [403, 'NotAllowed', '?type=likes'],
    [
      401,
      'AuthenticationRequired',
      '?type=likes&likesCursor=l2&postsCursor=p9',
    ],
    [403, 'NotAllowed', '?type=likes&likesCursor=l2&postsCursor=p9'],
  ])(
    'redirects to the posts tab when getActorLikes answers %i %s (%s)',
    async (status, errorName, query) => {
      mockCovesMethods.getActorLikes.mockRejectedValue(
        new XrpcError(status, errorName, 'not yours'),
      )

      const thrown = await rejection(
        load(makeArgs('alice.coves.social', query)),
      )

      expect(mockCovesMethods.getActorLikes).toHaveBeenCalled()
      expect(isRedirect(thrown)).toBe(true)
      expect(thrown).toMatchObject({
        status: 307,
        location: '/profile/alice.coves.social?type=posts',
      })
    },
  )

  // Only the backend's not-the-owner answers redirect; anything else is a real
  // fault. A 401/403 with another error name (the frontend proxy's 403
  // Forbidden, for one) is rethrown unchanged.
  it.each([
    [404, 'UnknownError'],
    [500, 'InternalServerError'],
    [403, 'Forbidden'],
    [401, 'InvalidToken'],
  ])('propagates a %i %s from getActorLikes', async (status, errorName) => {
    const upstream = new XrpcError(status, errorName, 'boom')
    mockCovesMethods.getActorLikes.mockRejectedValue(upstream)

    const thrown = await rejection(
      load(makeArgs('alice.coves.social', '?type=likes')),
    )

    expect(thrown).toBe(upstream)
  })

  // A missing account answers 404 from both calls. The likes rejection settling
  // first must not decide the outcome: the profile's answer wins.
  it('keeps the profile 404 when getActorLikes rejects with 404 first', async () => {
    mockCovesMethods.getProfile.mockImplementation(
      () =>
        new Promise((_, reject) => {
          setTimeout(
            () =>
              reject(new XrpcError(404, 'ProfileNotFound', 'user not found')),
            10,
          )
        }),
    )
    mockCovesMethods.getActorLikes.mockRejectedValue(
      new XrpcError(404, 'ActorNotFound', 'actor not found'),
    )

    const thrown = await rejection(
      load(makeArgs('ghost.coves.social', '?type=likes')),
    )

    expect(isHttpError(thrown)).toBe(true)
    expect(thrown).toMatchObject({
      status: 404,
      body: { message: 'couldnt_find_person' },
    })
  })

  // Same race on the posts and comments tabs: a missing account 404s every
  // call, so the tab call settling first must not turn the profile 404 into a 500.
  it.each([
    ['getActorPosts', mockCovesMethods.getActorPosts, ''] as const,
    [
      'getActorComments',
      mockCovesMethods.getActorComments,
      '?type=comments',
    ] as const,
  ])(
    'keeps the profile 404 when %s rejects with 404 first',
    async (_name, method, query) => {
      mockCovesMethods.getProfile.mockImplementation(
        () =>
          new Promise((_, reject) => {
            setTimeout(
              () =>
                reject(new XrpcError(404, 'ProfileNotFound', 'user not found')),
              10,
            )
          }),
      )
      method.mockRejectedValue(
        new XrpcError(404, 'ActorNotFound', 'actor not found'),
      )

      const thrown = await rejection(
        load(makeArgs('ghost.coves.social', query)),
      )

      expect(isHttpError(thrown)).toBe(true)
      expect(thrown).toMatchObject({
        status: 404,
        body: { message: 'couldnt_find_person' },
      })
    },
  )

  // B1 — an upstream 404 must reach the router as a 404 whose message is the
  // i18n key `couldnt_find_person`. The key shape is load-bearing: `errorMessage`
  // in src/lib/app/util/error.ts only translates messages matching /^[\w-]+$/, so a
  // prose message would silently ship untranslated to every locale.
  //
  // Parameterised over the 404 shapes the client can actually produce, because
  // the status is what decides routing — never the wording of `message`. The
  // last row is what `XrpcClient#parseError` synthesises when a 404 response
  // body is not the XRPC error JSON (e.g. a proxy-level miss).
  //
  // Scoped to `getProfile`: only that call answers "does this account exist?".
  it.each([
    ['ProfileNotFound', 'user not found'],
    ['NotFound', 'Profile not found'],
    ['UnknownError', 'XRPC request failed with status 404'],
  ])(
    'turns an upstream 404 (%s: "%s") into a 404 keyed couldnt_find_person',
    async (errorName, message) => {
      mockCovesMethods.getProfile.mockRejectedValue(
        new XrpcError(404, errorName, message),
      )

      const thrown = await rejection(load(makeArgs('ghost.coves.social')))

      expect(isHttpError(thrown)).toBe(true)
      expect(thrown).toMatchObject({
        status: 404,
        body: { message: 'couldnt_find_person' },
      })
    },
  )

  // B2 — a non-404 upstream failure is not the loader's to reinterpret: the
  // original XrpcError must reach the caller with its own status and error name
  // intact, rather than every failure being flattened into one server error.
  it.each([
    [500, 'InternalServerError', 'boom'],
    [401, 'AuthenticationRequired', 'Invalid token'],
    [502, 'UpstreamFailure', 'PDS unreachable'],
  ])(
    'propagates the original XrpcError for a %i upstream failure',
    async (status, errorName, message) => {
      const upstream = new XrpcError(status, errorName, message)
      mockCovesMethods.getProfile.mockRejectedValue(upstream)

      const thrown = await rejection(load(makeArgs('alice.coves.social')))

      expect(thrown).toBe(upstream)
      expect(isHttpError(thrown)).toBe(false)
    },
  )

  // A failure that never reached XRPC — a DNS miss, an aborted request, a
  // programming error inside the init closure — is likewise not the loader's to
  // reinterpret. Without this, an `instanceof XrpcError` check could be widened
  // to catch everything and no test would notice.
  it('propagates a rejection that is not an XrpcError at all', async () => {
    const upstream = new TypeError('fetch failed')
    mockCovesMethods.getProfile.mockRejectedValue(upstream)

    const thrown = await rejection(load(makeArgs('alice.coves.social')))

    expect(thrown).toBe(upstream)
    expect(isHttpError(thrown)).toBe(false)
  })

  // B3 — not characterization: this is the only test that kills a blanket
  // `error(500, 'Failed to load profile')` fallback, because the 400 it expects
  // is an HttpError rather than an XrpcError and so takes a different path out
  // of the catch. Deleting it reopens that hole.
  it('rejects an actor that is neither a handle nor a DID with a 400', async () => {
    const thrown = await rejection(load(makeArgs('not-an-identifier')))

    expect(thrown).toMatchObject({
      status: 400,
      body: { message: 'Invalid user identifier' },
    })
    expect(mockCovesMethods.getProfile).not.toHaveBeenCalled()
  })

  // B4 — each tab's calls share one `Promise.all`, so any of them can be the
  // rejecter, but only `getProfile` speaks to whether the account
  // exists. A stale AppView or a proxy misroute 404ing the posts or comments
  // call is an infrastructure fault; rendering "that user doesn't exist" for it
  // tells the viewer a deleted-account story about a service outage.
  it.each([
    ['getActorPosts', mockCovesMethods.getActorPosts, ''] as const,
    [
      'getActorComments',
      mockCovesMethods.getActorComments,
      '?type=comments',
    ] as const,
  ])(
    'propagates a 404 from %s rather than calling the actor missing',
    async (_name, method, query) => {
      const upstream = new XrpcError(
        404,
        'UnknownError',
        'XRPC request failed with status 404',
      )
      method.mockRejectedValue(upstream)

      const thrown = await rejection(
        load(makeArgs('alice.coves.social', query)),
      )

      expect(thrown).toBe(upstream)
      expect(isHttpError(thrown)).toBe(false)
    },
  )
})
