import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { CovesClient, NSID } from './client'
import { XrpcClient, XrpcError } from './xrpc'
import type { DID } from '$lib/types/atproto'
import type {
  ActorRoles,
  CommunityModeratorsOutput,
  AtUri,
  CID,
  CommunityBanAccountInput,
  CommunityUnbanAccountInput,
  CommunityRemoveModeratorInput,
  CommunityResignModeratorInput,
  CommunityRosterMutationOutput,
  CommunityInvitationInput,
  CommunityInvitationOutput,
  CommunityListInvitationsOutput,
  CommunityInvitationAnswerInput,
  DeclineInvitationOutput,
  ListViewerInvitationsOutput,
  CommunityContentMutationOutput,
  ListBansOutput,
  ListReportsOutput,
  DismissReportsInput,
  DismissReportsOutput,
  RetractCommunityContentLabelInput,
  LabelCommunityContentInput,
  DenyCommunityAppealInput,
  DenyCommunityAppealOutput,
  CommunityModerationState,
  CommunityRemoveCommentInput,
  CommunityRemovePostInput,
  CommunityRestoreCommentInput,
  CommunityRestorePostInput,
  CreateReportInput,
  CreateReportOutput,
  DenyAppealInput,
  DenyAppealOutput,
  GetCommunityParams,
  GetSubjectStateOutput,
  LabelContentInput,
  ListAppealsOutput,
  ModerationMutationResult,
  RemoveContentInput,
  RetractContentLabelInput,
  RestoreContentInput,
  UpdateProfileInput,
} from './types'

// ---------------------------------------------------------------------------
// Setup: spy on XrpcClient prototype methods
// ---------------------------------------------------------------------------

let querySpy: ReturnType<typeof vi.spyOn>
let procedureSpy: ReturnType<typeof vi.spyOn>
let client: CovesClient

beforeEach(() => {
  querySpy = vi.spyOn(XrpcClient.prototype, 'query').mockResolvedValue({})
  procedureSpy = vi
    .spyOn(XrpcClient.prototype, 'procedure')
    .mockResolvedValue(undefined)
  client = new CovesClient({
    fetchFn: globalThis.fetch,
    baseUrl: 'https://api.coves.social',
  })
})

afterEach(() => {
  vi.restoreAllMocks()
})

// ---------------------------------------------------------------------------
// Feed methods
// ---------------------------------------------------------------------------

describe('Feed methods', () => {
  it('getDiscover() calls query with correct NSID', async () => {
    await client.getDiscover({ limit: 20 })

    expect(querySpy).toHaveBeenCalledWith(NSID.getDiscover, {
      limit: 20,
    })
  })

  it('getTimeline() calls query with correct NSID', async () => {
    await client.getTimeline({ cursor: 'abc' })

    expect(querySpy).toHaveBeenCalledWith(NSID.getTimeline, {
      cursor: 'abc',
    })
  })

  it('getCommunityFeed() calls query with correct NSID', async () => {
    await client.getCommunityFeed({ community: 'did:plc:tech' as DID })

    expect(querySpy).toHaveBeenCalledWith(NSID.getCommunityFeed, {
      community: 'did:plc:tech',
    })
  })

  describe('reqId on feed items', () => {
    const firstUri = 'at://did:plc:author/social.coves.community.post/first'
    const secondUri = 'at://did:plc:author/social.coves.community.post/second'

    const feedCalls: Array<
      [string, () => ReturnType<CovesClient['getDiscover']>]
    > = [
      ['getDiscover', () => client.getDiscover({ sort: 'hot' })],
      ['getTimeline', () => client.getTimeline({ sort: 'hot' })],
      [
        'getCommunityFeed',
        () => client.getCommunityFeed({ community: 'did:plc:tech' as DID }),
      ],
    ]

    it.each(feedCalls)(
      '%s copies the response reqId onto every item and keeps its feedContext',
      async (_name, call) => {
        querySpy.mockResolvedValue({
          feed: [
            { post: { uri: firstUri }, feedContext: 'context-1' },
            { post: { uri: secondUri } },
          ],
          cursor: 'next',
          reqId: 'request-1',
        })

        const response = await call()

        expect(
          response.feed.map((item) => ({
            uri: item.post.uri,
            feedContext: item.feedContext,
            reqId: item.reqId,
          })),
        ).toEqual([
          { uri: firstUri, feedContext: 'context-1', reqId: 'request-1' },
          { uri: secondUri, feedContext: undefined, reqId: 'request-1' },
        ])
        expect(response.cursor).toBe('next')
      },
    )
  })
})

// ---------------------------------------------------------------------------
// Comment methods
// ---------------------------------------------------------------------------

describe('Comment methods', () => {
  it('getComments() calls query with correct NSID', async () => {
    await client.getComments({ post: 'at://did:plc:abc/post/1' as AtUri })

    expect(querySpy).toHaveBeenCalledWith(NSID.getComments, {
      post: 'at://did:plc:abc/post/1',
    })
  })

  it('getComments() passes parentRkey through to the query params', async () => {
    await client.getComments({
      post: 'at://did:plc:abc/post/1' as AtUri,
      parentRkey: '3jui7kd2xs22a',
      depth: 6,
    })

    expect(querySpy).toHaveBeenCalledWith(NSID.getComments, {
      post: 'at://did:plc:abc/post/1',
      parentRkey: '3jui7kd2xs22a',
      depth: 6,
    })
  })

  it('getComments() omits parentRkey from the request URL when undefined', async () => {
    // Asserting through the query spy can't distinguish `{ parentRkey:
    // undefined }` from the key being absent (toHaveBeenCalledWith treats
    // them as equal), so pin the behavior at the serialized-URL level with
    // an unmocked query() and a fake fetch instead.
    querySpy.mockRestore()
    const fetchSpy = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ comments: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    )
    const urlClient = new CovesClient({
      fetchFn: fetchSpy as unknown as typeof fetch,
      baseUrl: 'https://api.coves.social',
    })

    await urlClient.getComments({
      post: 'at://did:plc:abc/post/1' as AtUri,
      parentRkey: undefined,
    })

    expect(fetchSpy).toHaveBeenCalledTimes(1)
    const url = new URL(String(fetchSpy.mock.calls[0][0]))
    expect(url.searchParams.has('parentRkey')).toBe(false)
    expect(url.searchParams.get('post')).toBe('at://did:plc:abc/post/1')
  })

  it('createComment() calls procedure with correct NSID', async () => {
    const input = {
      reply: {
        root: {
          uri: 'at://did:plc:abc/post/1' as AtUri,
          cid: 'bafy1' as CID,
        },
        parent: {
          uri: 'at://did:plc:abc/post/1' as AtUri,
          cid: 'bafy1' as CID,
        },
      },
      content: 'Great post!',
    }
    await client.createComment(input)

    expect(procedureSpy).toHaveBeenCalledWith(NSID.createComment, input)
  })

  it('updateComment() calls procedure with correct NSID', async () => {
    const input = {
      uri: 'at://did:plc:abc/comment/1' as AtUri,
      content: 'Updated comment text',
    }
    await client.updateComment(input)

    expect(procedureSpy).toHaveBeenCalledWith(NSID.updateComment, input)
  })

  it('deleteComment() calls procedure with correct NSID', async () => {
    await client.deleteComment({
      uri: 'at://did:plc:abc/comment/1' as AtUri,
    })

    expect(procedureSpy).toHaveBeenCalledWith(NSID.deleteComment, {
      uri: 'at://did:plc:abc/comment/1',
    })
  })
})

// ---------------------------------------------------------------------------
// Vote methods
// ---------------------------------------------------------------------------

describe('Vote methods', () => {
  it('createVote() calls procedure with correct NSID', async () => {
    const input = {
      subject: {
        uri: 'at://did:plc:abc/post/1' as AtUri,
        cid: 'bafy1' as CID,
      },
      direction: 'up' as const,
    }
    await client.createVote(input)

    expect(procedureSpy).toHaveBeenCalledWith(NSID.createVote, input)
  })

  it('deleteVote() calls procedure with correct NSID', async () => {
    const input = {
      subject: {
        uri: 'at://did:plc:abc/post/1' as AtUri,
        cid: 'bafy1' as CID,
      },
    }
    await client.deleteVote(input)

    expect(procedureSpy).toHaveBeenCalledWith(NSID.deleteVote, input)
  })
})

// ---------------------------------------------------------------------------
// Actor methods
// ---------------------------------------------------------------------------

describe('Actor methods', () => {
  it('getProfile() calls query with correct NSID', async () => {
    await client.getProfile({ actor: 'did:plc:abc123' as DID })

    expect(querySpy).toHaveBeenCalledWith(NSID.getProfile, {
      actor: 'did:plc:abc123',
    })
  })

  it('updateProfile() calls the authenticated profile procedure', async () => {
    const input = {
      displayName: 'Alice Example',
      description: 'Hello from Coves',
      avatarBlob: 'YXZhdGFy',
      avatarMimeType: 'image/png',
    } satisfies UpdateProfileInput

    await client.updateProfile(input)

    expect(procedureSpy).toHaveBeenCalledWith(NSID.updateProfile, input)
  })

  it('getActorPosts() calls query with correct NSID', async () => {
    await client.getActorPosts({ actor: 'did:plc:abc123' as DID, limit: 10 })

    expect(querySpy).toHaveBeenCalledWith(NSID.getActorPosts, {
      actor: 'did:plc:abc123',
      limit: 10,
    })
  })

  it('getActorComments() calls query with correct NSID', async () => {
    await client.getActorComments({ actor: 'did:plc:abc123' as DID })

    expect(querySpy).toHaveBeenCalledWith(NSID.getActorComments, {
      actor: 'did:plc:abc123',
    })
  })

  it('getActorLikes() calls query with the getLikes NSID', async () => {
    await client.getActorLikes({
      actor: 'did:plc:abc123' as DID,
      limit: 20,
      cursor: 'l2',
    })

    expect(querySpy).toHaveBeenCalledWith('social.coves.actor.getLikes', {
      actor: 'did:plc:abc123',
      limit: 20,
      cursor: 'l2',
    })
  })

  it('blockUser() calls procedure with correct NSID', async () => {
    await client.blockUser({ subject: 'did:plc:abc123' as DID })

    expect(procedureSpy).toHaveBeenCalledWith(NSID.blockUser, {
      subject: 'did:plc:abc123',
    })
  })

  it('unblockUser() calls procedure with correct NSID', async () => {
    await client.unblockUser({ subject: 'did:plc:abc123' as DID })

    expect(procedureSpy).toHaveBeenCalledWith(NSID.unblockUser, {
      subject: 'did:plc:abc123',
    })
  })
})

// ---------------------------------------------------------------------------
// Community methods
// ---------------------------------------------------------------------------

describe('Identity methods', () => {
  it('resolveHandle() calls query with the atproto identity NSID', async () => {
    querySpy.mockResolvedValue({ did: 'did:plc:alice' })

    await client.resolveHandle({ handle: 'alice.coves.social' })

    expect(querySpy).toHaveBeenCalledWith(NSID.resolveHandle, {
      handle: 'alice.coves.social',
    })
    expect(NSID.resolveHandle).toBe('com.atproto.identity.resolveHandle')
  })

  it('resolveHandle() returns the did from the response', async () => {
    querySpy.mockResolvedValue({ did: 'did:plc:alice' })

    const result = await client.resolveHandle({ handle: 'alice.coves.social' })

    expect(result).toEqual({ did: 'did:plc:alice' })
  })
})

describe('Community methods', () => {
  it('getCommunity() calls query with correct NSID', async () => {
    await client.getCommunity({ community: 'did:plc:tech' as DID })

    expect(querySpy).toHaveBeenCalledWith(NSID.getCommunity, {
      community: 'did:plc:tech',
    })
  })

  it.each([
    { kind: 'a name@origin address', community: 'gaming@coves.social' },
    { kind: 'a bare community name', community: 'gaming' },
  ])('getCommunity() accepts $kind', async ({ community }) => {
    // Type-level too: these literals only assign to GetCommunityParams once
    // `community` is widened past DID | Handle, which `pnpm check` enforces —
    // vitest does not type-check, so the runtime half is what runs here.
    const params: GetCommunityParams = { community }
    await client.getCommunity(params)

    expect(querySpy).toHaveBeenCalledWith(NSID.getCommunity, { community })
  })

  it('listCommunities() calls query with correct NSID', async () => {
    await client.listCommunities({ limit: 25 })

    expect(querySpy).toHaveBeenCalledWith(NSID.listCommunities, {
      limit: 25,
    })
  })

  it('searchCommunities() calls query with correct NSID', async () => {
    await client.searchCommunities({ q: 'rust' })

    expect(querySpy).toHaveBeenCalledWith(NSID.searchCommunities, {
      q: 'rust',
    })
  })

  it('createCommunity() calls procedure with correct NSID', async () => {
    const input = {
      name: 'rust',
      description: 'Rust programming language',
      visibility: 'public' as const,
    }
    await client.createCommunity(input)

    expect(procedureSpy).toHaveBeenCalledWith(NSID.createCommunity, input)
  })

  it('updateCommunity() calls procedure social.coves.community.update with the input', async () => {
    const input = {
      communityDid: 'did:plc:modarea' as DID,
      displayName: 'Mod Area',
      visibility: 'unlisted' as const,
    }
    await client.updateCommunity(input)

    expect(NSID.updateCommunity).toBe('social.coves.community.update')
    expect(procedureSpy).toHaveBeenCalledWith('social.coves.community.update', {
      communityDid: 'did:plc:modarea',
      displayName: 'Mod Area',
      visibility: 'unlisted',
    })
  })

  it('subscribe() calls procedure with correct NSID', async () => {
    await client.subscribe({ community: 'did:plc:tech' as DID })

    expect(procedureSpy).toHaveBeenCalledWith(NSID.subscribe, {
      community: 'did:plc:tech',
    })
  })

  it('unsubscribe() calls procedure with correct NSID', async () => {
    await client.unsubscribe({ community: 'did:plc:tech' as DID })

    expect(procedureSpy).toHaveBeenCalledWith(NSID.unsubscribe, {
      community: 'did:plc:tech',
    })
  })

  it('blockCommunity() calls procedure with correct NSID', async () => {
    await client.blockCommunity({ community: 'did:plc:spam' as DID })

    expect(procedureSpy).toHaveBeenCalledWith(NSID.blockCommunity, {
      community: 'did:plc:spam',
    })
  })

  it('unblockCommunity() calls procedure with correct NSID', async () => {
    await client.unblockCommunity({ community: 'did:plc:spam' as DID })

    expect(procedureSpy).toHaveBeenCalledWith(NSID.unblockCommunity, {
      community: 'did:plc:spam',
    })
  })

  it('getBlockedCommunities() calls query with pagination parameters', async () => {
    await client.getBlockedCommunities({ limit: 100, cursor: '100' })

    expect(querySpy).toHaveBeenCalledWith(NSID.getBlockedCommunities, {
      limit: 100,
      cursor: '100',
    })
  })
})

describe('checkHandleAvailability', () => {
  it('sends GET /xrpc/social.coves.actor.checkHandleAvailability with the handle and returns the body', async () => {
    querySpy.mockRestore()
    const fetchSpy = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ available: false, reason: 'taken' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    )
    const urlClient = new CovesClient({
      fetchFn: fetchSpy as unknown as typeof fetch,
      baseUrl: 'https://api.coves.social',
    })

    const result = await urlClient.checkHandleAvailability({
      handle: 'nba.coves.social',
    })

    expect(fetchSpy).toHaveBeenCalledTimes(1)
    const url = new URL(String(fetchSpy.mock.calls[0][0]))
    expect(url.pathname).toBe(
      '/xrpc/social.coves.actor.checkHandleAvailability',
    )
    expect(url.searchParams.get('handle')).toBe('nba.coves.social')
    expect(result).toEqual({ available: false, reason: 'taken' })
  })
})

describe('getCreationAllowance', () => {
  it('sends GET /xrpc/social.coves.community.getCreationAllowance with no parameters and returns the body', async () => {
    querySpy.mockRestore()
    const allowance = {
      canCreate: true,
      limit: 4,
      remaining: 3,
      nextAvailableAt: '2026-12-13T15:30:00.000Z',
    }
    const fetchSpy = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify(allowance), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    )
    const urlClient = new CovesClient({
      fetchFn: fetchSpy as unknown as typeof fetch,
      baseUrl: 'https://api.coves.social',
    })

    const result = await urlClient.getCreationAllowance()

    expect(fetchSpy).toHaveBeenCalledTimes(1)
    const [input, init] = fetchSpy.mock.calls[0]
    const url = new URL(String(input))
    expect(url.pathname).toBe(
      '/xrpc/social.coves.community.getCreationAllowance',
    )
    expect(url.search).toBe('')
    expect((init?.method ?? 'GET').toUpperCase()).toBe('GET')
    expect(result).toEqual({
      canCreate: true,
      limit: 4,
      remaining: 3,
      nextAvailableAt: '2026-12-13T15:30:00.000Z',
    })
  })
})

// ---------------------------------------------------------------------------
// Post methods
// ---------------------------------------------------------------------------

describe('Post methods', () => {
  it('createPost() calls procedure with correct NSID', async () => {
    const input = {
      community: 'did:plc:tech' as DID,
      title: 'Hello World',
      content: 'My first post',
    }
    await client.createPost(input)

    expect(procedureSpy).toHaveBeenCalledWith(NSID.createPost, input)
  })

  it('deletePost() calls procedure with correct NSID', async () => {
    await client.deletePost({ uri: 'at://did:plc:abc/post/1' as AtUri })

    expect(procedureSpy).toHaveBeenCalledWith(NSID.deletePost, {
      uri: 'at://did:plc:abc/post/1',
    })
  })

  it('getPosts() calls query with a repeated uris array', async () => {
    await client.getPosts({
      uris: [
        'at://did:plc:abc/post/1' as AtUri,
        'at://did:plc:abc/post/2' as AtUri,
      ],
    })

    expect(querySpy).toHaveBeenCalledWith(NSID.getPost, {
      uris: ['at://did:plc:abc/post/1', 'at://did:plc:abc/post/2'],
    })
  })

  it('getPost() wraps the batch endpoint with a single URI', async () => {
    const post = { uri: 'at://did:plc:abc/post/1', cid: 'bafy1' }
    querySpy.mockResolvedValueOnce({ posts: [post] })

    const result = await client.getPost('at://did:plc:abc/post/1' as AtUri)

    expect(querySpy).toHaveBeenCalledWith(NSID.getPost, {
      uris: ['at://did:plc:abc/post/1'],
    })
    expect(result).toBe(post)
  })

  it('getPost() throws when the batch endpoint returns an empty array', async () => {
    querySpy.mockResolvedValueOnce({ posts: [] })

    await expect(
      client.getPost('at://did:plc:abc/post/1' as AtUri),
    ).rejects.toThrow(/0 posts, expected exactly 1/)
  })

  it('getPost() throws when posts is missing from the response', async () => {
    querySpy.mockResolvedValueOnce({})

    await expect(
      client.getPost('at://did:plc:abc/post/1' as AtUri),
    ).rejects.toThrow(/non-array posts field, expected exactly 1/)
  })

  it('getPost() throws when posts is not an array', async () => {
    querySpy.mockResolvedValueOnce({ posts: null })

    await expect(
      client.getPost('at://did:plc:abc/post/1' as AtUri),
    ).rejects.toThrow(/non-array posts field, expected exactly 1/)
  })
})

// ---------------------------------------------------------------------------
// Moderation methods
// ---------------------------------------------------------------------------

describe('Moderation methods', () => {
  it('B12: listActions queries the public NSID and returns the response unchanged', async () => {
    const response = {
      actions: [
        {
          ref: { serviceDid: 'did:web:coves.test', actionId: 'act-2' },
          action: 'remove',
          authorityDid: 'did:web:coves.test',
          scope: { kind: 'instance' },
          origin: 'local',
          createdAt: '2026-10-07T12:00:00.000Z',
        },
      ],
      cursor: 'c2',
    }
    querySpy.mockResolvedValueOnce(response)

    const returned = await client.listActions({ limit: 50, cursor: 'c1' })

    expect(querySpy).toHaveBeenCalledWith(
      'social.coves.moderation.listActions',
      {
        limit: 50,
        cursor: 'c1',
      },
    )
    expect(returned).toBe(response)
  })

  it('submitReport() calls procedure with correct NSID and input', async () => {
    const input = {
      targetUri: 'at://did:plc:abc/social.coves.community.post/1' as AtUri,
      reason: 'spam' as const,
      explanation: 'unsolicited advertising',
    }
    procedureSpy.mockResolvedValueOnce({ success: true, reportId: 42 })

    const result = await client.submitReport(input)

    expect(procedureSpy).toHaveBeenCalledWith(NSID.submitReport, input)
    expect(result).toEqual({ success: true, reportId: 42 })
  })

  it('submitReport() sends payloads without an explanation unchanged', async () => {
    const input = {
      targetUri: 'at://did:plc:abc/social.coves.community.comment/9' as AtUri,
      reason: 'harassment' as const,
    }
    procedureSpy.mockResolvedValueOnce({ success: true, reportId: 7 })

    await client.submitReport(input)

    expect(procedureSpy).toHaveBeenCalledWith(NSID.submitReport, input)
  })

  it('createReport() posts the literal atproto procedure NSID with the input body and returns the output unchanged', async () => {
    const input: CreateReportInput = {
      reasonType: 'com.atproto.moderation.defs#reasonAppeal',
      subject: {
        $type: 'com.atproto.repo.strongRef',
        uri: 'at://did:plc:author/social.coves.community.postv2/p1' as AtUri,
        cid: 'bafy-onscreen' as CID,
      },
      reason: 'This is a landscape photo.',
    }
    const output: CreateReportOutput = {
      id: 12,
      reasonType: 'com.atproto.moderation.defs#reasonAppeal',
      subject: input.subject,
      reportedBy: 'did:plc:author' as DID,
      createdAt: '2026-11-30T12:00:00.000Z',
    }
    procedureSpy.mockResolvedValueOnce(output)

    const returned = await client.createReport(input)

    expect(procedureSpy).toHaveBeenCalledWith(
      'com.atproto.moderation.createReport',
      input,
    )
    expect(returned).toBe(output)
  })
})

describe('Admin moderation methods', () => {
  const subject =
    'at://did:plc:author/social.coves.community.comment/c1' as AtUri
  const state = {
    subject,
    version: 'v1',
    recordState: 'present',
    moderation: { state: 'removed' },
  } satisfies GetSubjectStateOutput['state']
  const mutation = {
    outcome: 'applied',
    state,
  } satisfies ModerationMutationResult
  const input: RemoveContentInput = {
    subject: { uri: subject, cid: 'bafy...c1' as CID },
    expectedVersion: 'v1',
    idempotencyKey: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    reason: 'social.coves.moderation.defs#reasonSpam',
  }

  it('B11: getSubjectState queries the literal NSID and returns the response unchanged', async () => {
    const response: GetSubjectStateOutput = { state }
    querySpy.mockResolvedValueOnce(response)

    const returned = await client
      .getSubjectState({ subject })
      .catch((error: unknown) => error)

    expect(querySpy).toHaveBeenCalledWith(
      'social.coves.moderation.getSubjectState',
      {
        subject,
      },
    )
    expect(returned).toBe(response)
  })

  it('B11: getSubjectState propagates a rejected sentinel', async () => {
    const sentinel = new Error('query rejected')
    querySpy.mockRejectedValueOnce(sentinel)

    await expect(client.getSubjectState({ subject })).rejects.toBe(sentinel)
    expect(querySpy).toHaveBeenCalledWith(
      'social.coves.moderation.getSubjectState',
      {
        subject,
      },
    )
  })

  it('B11: removeContent calls the literal procedure NSID and returns the result unchanged', async () => {
    procedureSpy.mockResolvedValueOnce(mutation)

    const returned = await client
      .removeContent(input)
      .catch((error: unknown) => error)

    expect(procedureSpy).toHaveBeenCalledWith(
      'social.coves.moderation.removeContent',
      input,
    )
    expect(returned).toBe(mutation)
  })

  it('B11: removeContent propagates a rejected sentinel', async () => {
    const sentinel = new Error('procedure rejected')
    procedureSpy.mockRejectedValueOnce(sentinel)

    await expect(client.removeContent(input)).rejects.toBe(sentinel)
    expect(procedureSpy).toHaveBeenCalledWith(
      'social.coves.moderation.removeContent',
      input,
    )
  })

  it('L-C3: labelContent posts the literal procedure NSID and returns the mutation result unchanged', async () => {
    const labelInput: LabelContentInput = {
      subject: {
        uri: 'at://did:plc:author/social.coves.community.postv2/p1' as AtUri,
        cid: 'bafy-onscreen' as CID,
      },
      labelValue: 'nsfw',
      expectedVersion: 'v1',
      idempotencyKey: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    }
    procedureSpy.mockResolvedValueOnce(mutation)
    const returned = await client
      .labelContent(labelInput)
      .catch((error: unknown) => error)

    expect(procedureSpy).toHaveBeenCalledWith(
      'social.coves.moderation.labelContent',
      labelInput,
    )
    expect(returned).toBe(mutation)
  })

  it('X-C0: retractContentLabel posts the literal procedure NSID and returns the mutation result unchanged', async () => {
    const retractInput: RetractContentLabelInput = {
      actionId: 'l1',
      expectedVersion: 'v4',
      idempotencyKey: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      reviewedSubject: {
        uri: 'at://did:plc:author/social.coves.community.postv2/p1' as AtUri,
        cid: 'bafy-onscreen' as CID,
      },
    }
    procedureSpy.mockResolvedValueOnce(mutation)

    const returned = await client
      .retractContentLabel(retractInput)
      .catch((error: unknown) => error)

    expect(procedureSpy).toHaveBeenCalledWith(
      'social.coves.moderation.retractContentLabel',
      retractInput,
    )
    expect(returned).toBe(mutation)
  })

  it.each([
    { case: 'no params', params: undefined },
    { case: 'limit and cursor', params: { limit: 25, cursor: 'c-2' } },
  ])(
    'D1: listAppeals queries the literal NSID with $case and returns the response unchanged',
    async ({ params }) => {
      const response: ListAppealsOutput = {
        appeals: [
          {
            subject,
            subjectType: 'comment',
            reasons: ['appeal'],
            reportCount: 1,
            firstReportedAt: '2026-11-29T10:00:00.000Z',
            lastReportedAt: '2026-11-29T10:00:00.000Z',
            appealId: '9007199254740993',
            appealedActionId: 'l1',
            subjectCid: 'bafy...c1' as CID,
            appellantDid: 'did:plc:author' as DID,
          },
        ],
        cursor: 'c-3',
      }
      querySpy.mockResolvedValueOnce(response)

      const returned = await client.listAppeals(params)

      // No params may go out as undefined or as an empty object.
      expect(querySpy.mock.calls[0]?.[0]).toBe(
        'social.coves.moderation.listAppeals',
      )
      expect(querySpy.mock.calls[0]?.[1] ?? {}).toEqual(params ?? {})
      expect(returned).toBe(response)
      expect(returned.appeals[0]?.appealId).toBe('9007199254740993')
    },
  )

  it('D1: listAppeals propagates a rejected sentinel', async () => {
    const sentinel = new XrpcError(403, 'Forbidden', 'not an admin')
    querySpy.mockRejectedValueOnce(sentinel)

    await expect(client.listAppeals({ limit: 25 })).rejects.toBe(sentinel)
  })

  const denyInput: DenyAppealInput = {
    appealId: '9007199254740993',
    idempotencyKey: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  }

  it('D1: denyAppeal posts the literal procedure NSID with the input and returns the result unchanged', async () => {
    const result: DenyAppealOutput = {
      appealId: '9007199254740993',
      status: 'resolved',
      outcome: 'denied',
      resolvedAt: '2026-11-30T09:00:00.000Z',
    }
    procedureSpy.mockResolvedValueOnce(result)

    const returned = await client.denyAppeal(denyInput)

    expect(procedureSpy).toHaveBeenCalledWith(
      'social.coves.moderation.denyAppeal',
      {
        appealId: '9007199254740993',
        idempotencyKey: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      },
    )
    expect(returned).toBe(result)
  })

  it('D1: denyAppeal propagates a rejected sentinel', async () => {
    const sentinel = new XrpcError(400, 'AppealAlreadyResolved', 'decided')
    procedureSpy.mockRejectedValueOnce(sentinel)

    await expect(client.denyAppeal(denyInput)).rejects.toBe(sentinel)
  })

  const restoreInput: RestoreContentInput = {
    actionId: 'a1',
    expectedVersion: 'v1',
    idempotencyKey: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    reason: 'social.coves.moderation.defs#reasonSpam',
    reviewedSubject: { uri: subject, cid: 'bafy...c1' as CID },
    privateNote: 'checked',
  }

  it('R-K1: restoreContent calls the literal procedure NSID and returns the result unchanged', async () => {
    procedureSpy.mockResolvedValueOnce(mutation)

    const returned = await client.restoreContent(restoreInput)

    expect(procedureSpy).toHaveBeenCalledWith(
      'social.coves.moderation.restoreContent',
      restoreInput,
    )
    expect(returned).toBe(mutation)
  })

  it('R-K1: restoreContent propagates a rejected sentinel', async () => {
    const sentinel = new Error('procedure rejected')
    procedureSpy.mockRejectedValueOnce(sentinel)

    await expect(client.restoreContent(restoreInput)).rejects.toBe(sentinel)
    expect(procedureSpy).toHaveBeenCalledWith(
      'social.coves.moderation.restoreContent',
      restoreInput,
    )
  })
})

// ---------------------------------------------------------------------------
// Notification methods
// ---------------------------------------------------------------------------

describe('Notification methods', () => {
  // Observe the request that leaves the client: restore the file-level
  // query spy so the real XrpcClient builds the URL for a fake fetch.
  function notificationsFetch() {
    querySpy.mockRestore()
    const fetchSpy = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ notifications: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    )
    const notificationsClient = new CovesClient({
      fetchFn: fetchSpy as unknown as typeof fetch,
      baseUrl: 'https://api.coves.social',
    })
    return { fetchSpy, notificationsClient }
  }

  it('listNotifications() sends one GET to listNotifications with limit and cursor', async () => {
    const { fetchSpy, notificationsClient } = notificationsFetch()

    await notificationsClient.listNotifications({ limit: 10, cursor: 'c1' })

    expect(fetchSpy).toHaveBeenCalledTimes(1)
    const [requested, init] = fetchSpy.mock.calls[0]
    const url = new URL(String(requested))
    expect(url.origin).toBe('https://api.coves.social')
    expect(url.pathname).toBe(
      '/xrpc/social.coves.notification.listNotifications',
    )
    expect([...url.searchParams.entries()].sort()).toEqual([
      ['cursor', 'c1'],
      ['limit', '10'],
    ])
    expect(init?.method ?? 'GET').toBe('GET')
  })

  it('listNotifications({}) sends neither limit nor cursor', async () => {
    const { fetchSpy, notificationsClient } = notificationsFetch()

    await notificationsClient.listNotifications({})

    expect(fetchSpy).toHaveBeenCalledTimes(1)
    const [requested, init] = fetchSpy.mock.calls[0]
    const url = new URL(String(requested))
    expect(url.pathname).toBe(
      '/xrpc/social.coves.notification.listNotifications',
    )
    expect([...url.searchParams.keys()]).toEqual([])
    expect(init?.method ?? 'GET').toBe('GET')
  })
})

// ---------------------------------------------------------------------------
// Media: uploadImage over the real XrpcClient transport with a fake fetch
// ---------------------------------------------------------------------------

describe('uploadImage', () => {
  const uploadResponse = {
    blob: {
      $type: 'blob',
      ref: { $link: 'bafkreiuploadedimage' },
      mimeType: 'image/webp',
      size: 48213,
    },
    mimeType: 'image/webp',
    size: 48213,
    aspectRatio: { width: 1200, height: 800 },
  }

  interface CapturedRequest {
    url: string
    init: RequestInit | undefined
  }

  /** A fetch that never answers on its own and rejects when its signal aborts. */
  function pendingUntilAbortedFetch() {
    const requests: CapturedRequest[] = []
    const fetchFn = ((input: RequestInfo | URL, init?: RequestInit) => {
      requests.push({ url: String(input), init })
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () =>
          reject(init.signal?.reason),
        )
      })
    }) as typeof fetch
    return {
      requests,
      uploadClient: new CovesClient({
        fetchFn,
        baseUrl: 'https://api.coves.social',
      }),
    }
  }

  function answeringFetch(status: number, body: unknown) {
    const requests: CapturedRequest[] = []
    const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) => {
      requests.push({ url: String(input), init })
      return new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
      })
    }) as typeof fetch
    return {
      requests,
      uploadClient: new CovesClient({
        fetchFn,
        baseUrl: 'https://api.coves.social',
      }),
    }
  }

  afterEach(() => {
    vi.useRealTimers()
  })

  it('POSTs the Blob unchanged with the given Content-Type and returns the output intact', async () => {
    const { requests, uploadClient } = answeringFetch(200, uploadResponse)
    const file = new Blob(['not really webp'], { type: 'text/plain' })

    const output = await uploadClient.uploadImage(file, 'image/webp')

    expect(output).toEqual({
      blob: {
        $type: 'blob',
        ref: { $link: 'bafkreiuploadedimage' },
        mimeType: 'image/webp',
        size: 48213,
      },
      mimeType: 'image/webp',
      size: 48213,
      aspectRatio: { width: 1200, height: 800 },
    })
    expect(requests).toHaveLength(1)
    const url = new URL(requests[0]?.url ?? 'about:blank')
    expect(url.origin).toBe('https://api.coves.social')
    expect(url.pathname).toBe('/xrpc/social.coves.media.uploadImage')
    expect(requests[0]?.init?.method).toBe('POST')
    expect(requests[0]?.init?.body).toBe(file)
    expect(new Headers(requests[0]?.init?.headers).get('Content-Type')).toBe(
      'image/webp',
    )
  })

  it('aborts the request at 120,000 ms, not before, and rejects', async () => {
    vi.useFakeTimers()
    const { requests, uploadClient } = pendingUntilAbortedFetch()

    const settled = uploadClient
      .uploadImage(new Blob(['pixels']), 'image/png')
      .then(
        () => 'resolved',
        () => 'rejected',
      )

    await vi.advanceTimersByTimeAsync(119_999)
    expect(requests[0]?.init?.signal?.aborted).toBe(false)

    await vi.advanceTimersByTimeAsync(1)
    expect(requests[0]?.init?.signal?.aborted).toBe(true)
    expect(await settled).toBe('rejected')
  })

  it("aborts the request when the caller's signal aborts, and rejects", async () => {
    const { requests, uploadClient } = pendingUntilAbortedFetch()
    const controller = new AbortController()

    const settled = uploadClient
      .uploadImage(new Blob(['pixels']), 'image/png', {
        signal: controller.signal,
      })
      .then(
        () => 'resolved',
        () => 'rejected',
      )
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(requests[0]?.init?.signal?.aborted).toBe(false)

    controller.abort()

    expect(requests[0]?.init?.signal?.aborted).toBe(true)
    expect(await settled).toBe('rejected')
  })

  it('rejects with the XRPC error name and status from a JSON error body', async () => {
    const { uploadClient } = answeringFetch(429, { error: 'UploadRateLimited' })

    const error = await uploadClient
      .uploadImage(new Blob(['pixels']), 'image/png')
      .then(
        () => undefined,
        (rejection: unknown) => rejection,
      )

    expect(error).toBeInstanceOf(XrpcError)
    expect(error).toMatchObject({ errorName: 'UploadRateLimited', status: 429 })
  })
})

// ---------------------------------------------------------------------------
// Bluesky profile import
// ---------------------------------------------------------------------------

describe('Bluesky profile import methods', () => {
  it('getBlueskyProfileImport() queries social.coves.actor.getBlueskyProfileImport', async () => {
    const response = {
      status: 'offer',
      fields: [{ field: 'displayName', bluesky: 'Alice', covesIsEmpty: true }],
    }
    querySpy.mockResolvedValue(response)

    const result = await client.getBlueskyProfileImport()

    expect(querySpy).toHaveBeenCalledTimes(1)
    expect(querySpy.mock.calls[0][0]).toBe(
      'social.coves.actor.getBlueskyProfileImport',
    )
    expect(result).toEqual(response)
  })

  it('importBlueskyProfile() posts social.coves.actor.importBlueskyProfile with the chosen fields', async () => {
    await client.importBlueskyProfile({ fields: ['displayName', 'avatar'] })

    expect(procedureSpy).toHaveBeenCalledWith(
      'social.coves.actor.importBlueskyProfile',
      { fields: ['displayName', 'avatar'] },
    )
  })
})

describe('Community moderation methods', () => {
  const commentUri =
    'at://did:plc:author/social.coves.community.comment/c1' as AtUri
  const state: CommunityModerationState = {
    community: 'did:plc:community' as DID,
    subject: commentUri,
    kind: 'comment',
    version: 7,
    comment: { removed: false },
  }
  const removeInput: CommunityRemoveCommentInput = {
    subject: commentUri,
    code: 'spam',
    reason: 'Off-topic link',
    expectedVersion: 7,
    idempotencyKey: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  }
  const restoreInput: CommunityRestoreCommentInput = {
    subject: commentUri,
    expectedVersion: 8,
    idempotencyKey: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  }
  const removed: CommunityContentMutationOutput = {
    uri: commentUri,
    version: 8,
    actionId: 'action-1',
    alreadyApplied: false,
  }
  const restored: CommunityContentMutationOutput = {
    uri: commentUri,
    version: 9,
    alreadyApplied: true,
  }
  const postUri =
    'at://did:plc:community/social.coves.community.post/post1' as AtUri
  const removePostInput: CommunityRemovePostInput = {
    subject: postUri,
    code: 'off-topic',
    reason: 'Not about gardening',
    expectedVersion: 3,
    idempotencyKey: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  }
  const restorePostInput: CommunityRestorePostInput = {
    subject: postUri,
    expectedVersion: 4,
    idempotencyKey: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
  }
  const postRemoved: CommunityContentMutationOutput = {
    uri: postUri,
    version: 4,
    actionId: 'action-2',
    alreadyApplied: false,
  }
  const postRestored: CommunityContentMutationOutput = {
    uri: postUri,
    version: 5,
    alreadyApplied: false,
  }
  const banInput: CommunityBanAccountInput = {
    community: 'did:plc:community' as DID,
    subject: 'did:plc:author' as DID,
    reason: 'Spam links',
    expiresAt: '2026-12-05T12:00:00.000Z',
    expectedVersion: 7,
    idempotencyKey: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
  }
  const banned: CommunityContentMutationOutput = {
    uri: 'at://did:plc:community/social.coves.community.ban/ban1' as AtUri,
    version: 8,
    actionId: 'action-3',
    alreadyApplied: false,
  }
  const unbanInput: CommunityUnbanAccountInput = {
    community: 'did:plc:community' as DID,
    subject: 'did:plc:author' as DID,
    expectedVersion: 8,
    idempotencyKey: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
  }
  const unbanned: CommunityContentMutationOutput = {
    uri: 'at://did:plc:community/social.coves.community.ban/ban1' as AtUri,
    version: 9,
    actionId: 'action-4',
    alreadyApplied: false,
  }
  const removeModeratorInput: CommunityRemoveModeratorInput = {
    community: 'did:plc:community' as DID,
    subject: 'did:plc:moderator' as DID,
    expectedVersion: 7,
    idempotencyKey: '11111111-1111-4111-8111-111111111111',
  }
  const moderatorRemoved: CommunityRosterMutationOutput = {
    community: 'did:plc:community' as DID,
    subject: 'did:plc:moderator' as DID,
    version: 8,
  }
  const resignModeratorInput: CommunityResignModeratorInput = {
    community: 'did:plc:community' as DID,
    expectedVersion: 8,
    idempotencyKey: '22222222-2222-4222-8222-222222222222',
  }
  const moderatorResigned: CommunityRosterMutationOutput = {
    community: 'did:plc:community' as DID,
    subject: 'did:plc:moderator' as DID,
    version: 9,
  }
  const invitationInput: CommunityInvitationInput = {
    community: 'did:plc:community' as DID,
    subject: 'dave.test',
    expectedVersion: 7,
    idempotencyKey: '33333333-3333-4333-8333-333333333333',
  }
  const invited: CommunityInvitationOutput = {
    invitation: {
      id: 'invitation-1',
      community: 'did:plc:community' as DID,
      subject: 'did:plc:dave' as DID,
      role: 'moderator',
      inviter: 'did:plc:alice' as DID,
      createdAt: '2026-11-28T12:00:00.000Z',
      expiresAt: '2026-12-05T12:00:00.000Z',
    },
    version: 8,
  }
  const offerInput: CommunityInvitationInput = {
    community: 'did:plc:community' as DID,
    subject: 'did:plc:moderator',
    expectedVersion: 8,
    idempotencyKey: '44444444-4444-4444-8444-444444444444',
  }
  const offered: CommunityInvitationOutput = {
    invitation: {
      id: 'invitation-2',
      community: 'did:plc:community' as DID,
      subject: 'did:plc:moderator' as DID,
      role: 'owner',
      inviter: 'did:plc:alice' as DID,
      createdAt: '2026-11-28T12:00:00.000Z',
      expiresAt: '2026-12-05T12:00:00.000Z',
    },
    version: 9,
  }
  const invitations: CommunityListInvitationsOutput = {
    invitations: [invited.invitation, offered.invitation],
  }
  const viewerInvitations: ListViewerInvitationsOutput = {
    invitations: [{ invitation: offered.invitation, rosterVersion: 9 }],
  }
  const answerInput: CommunityInvitationAnswerInput = {
    invitation: 'invitation-2',
    expectedVersion: 9,
    idempotencyKey: '55555555-5555-4555-8555-555555555555',
  }
  const accepted: CommunityRosterMutationOutput = {
    community: 'did:plc:community' as DID,
    subject: 'did:plc:moderator' as DID,
    version: 10,
  }
  const declined: DeclineInvitationOutput = { invitation: 'invitation-2' }
  const bans: ListBansOutput = {
    bans: [
      {
        subject: 'did:plc:author' as DID,
        uri: 'at://did:plc:community/social.coves.community.ban/ban2' as AtUri,
        cid: 'bafyban2',
        indexedAt: '2026-11-20T12:00:00.000Z',
        active: true,
        reason: 'Spam links',
        expiresAt: '2026-12-05T12:00:00.000Z',
      },
    ],
    cursor: 'c2',
  }
  const actorRoles: ActorRoles = {
    actor: 'did:plc:moderator' as DID,
    roles: [
      {
        community: 'did:plc:community' as DID,
        role: 'moderator',
        createdAt: '2026-11-01T00:00:00.000Z',
      },
    ],
  }
  const moderators: CommunityModeratorsOutput = {
    community: 'did:plc:community' as DID,
    owner: {
      subject: 'did:plc:owner' as DID,
      role: 'owner',
      createdAt: '2026-10-01T00:00:00.000Z',
    },
    moderators: [
      {
        subject: 'did:plc:moderator' as DID,
        role: 'moderator',
        createdAt: '2026-11-01T00:00:00.000Z',
      },
    ],
  }

  const reports: ListReportsOutput = {
    reports: [
      {
        subject: commentUri,
        subjectType: 'comment',
        commentState: 'blocked',
        reasons: ['harassment', 'spam'],
        reportCount: 2,
        firstReportedAt: '2026-11-20T12:00:00.000Z',
        lastReportedAt: '2026-11-21T12:00:00.000Z',
      },
    ],
    cursor: 'r2',
  }
  const dismissInput: DismissReportsInput = {
    community: 'did:plc:community' as DID,
    subject: commentUri,
    idempotencyKey: 'dismiss-key-1',
  }
  const dismissed: DismissReportsOutput = { dismissedCount: 2 }
  const retractLabelInput: RetractCommunityContentLabelInput = {
    subject: commentUri,
    labelValue: 'nsfw',
    expectedVersion: 7,
    idempotencyKey: 'retract-key-1',
  }
  const labelRetracted: CommunityContentMutationOutput = {
    uri: 'at://did:plc:community/social.coves.community.contentLabel/l1' as AtUri,
    version: 8,
    actionId: 'action-3',
    alreadyApplied: false,
  }
  const labelInput: LabelCommunityContentInput = {
    subject: commentUri,
    cid: 'bafyreicommentcid' as CID,
    labelValue: 'nsfw',
    expectedVersion: 7,
    idempotencyKey: 'label-key-1',
  }
  const labelApplied: CommunityContentMutationOutput = {
    uri: 'at://did:plc:community/social.coves.community.contentLabel/l2' as AtUri,
    version: 8,
    actionId: 'action-4',
    alreadyApplied: false,
  }
  const denyAppealInput: DenyCommunityAppealInput = {
    appealId: '42',
    idempotencyKey: 'deny-key-1',
  }
  const appealDenied: DenyCommunityAppealOutput = {
    appealId: '42',
    status: 'resolved',
    outcome: 'denied',
    resolvedAt: '2026-12-01T12:00:00.000Z',
  }

  it.each([
    {
      method: 'getCommunityState',
      transport: 'query',
      nsid: 'social.coves.moderation.getCommunityState',
      argument: { subject: commentUri },
      response: state,
      call: (c: CovesClient) => c.getCommunityState({ subject: commentUri }),
    },
    {
      method: 'removeComment',
      transport: 'procedure',
      nsid: 'social.coves.community.removeComment',
      argument: removeInput,
      response: removed,
      call: (c: CovesClient) => c.removeComment(removeInput),
    },
    {
      method: 'restoreComment',
      transport: 'procedure',
      nsid: 'social.coves.community.restoreComment',
      argument: restoreInput,
      response: restored,
      call: (c: CovesClient) => c.restoreComment(restoreInput),
    },
    {
      method: 'removePost',
      transport: 'procedure',
      nsid: 'social.coves.community.removePost',
      argument: removePostInput,
      response: postRemoved,
      call: (c: CovesClient) => c.removePost(removePostInput),
    },
    {
      method: 'restorePost',
      transport: 'procedure',
      nsid: 'social.coves.community.restorePost',
      argument: restorePostInput,
      response: postRestored,
      call: (c: CovesClient) => c.restorePost(restorePostInput),
    },
    {
      method: 'banAccount',
      transport: 'procedure',
      nsid: 'social.coves.community.banAccount',
      argument: banInput,
      response: banned,
      call: (c: CovesClient) => c.banAccount(banInput),
    },
    {
      method: 'unbanAccount',
      transport: 'procedure',
      nsid: 'social.coves.community.unbanAccount',
      argument: unbanInput,
      response: unbanned,
      call: (c: CovesClient) => c.unbanAccount(unbanInput),
    },
    {
      method: 'removeModerator',
      transport: 'procedure',
      nsid: 'social.coves.community.removeModerator',
      argument: removeModeratorInput,
      response: moderatorRemoved,
      call: (c: CovesClient) => c.removeModerator(removeModeratorInput),
    },
    {
      method: 'resignModerator',
      transport: 'procedure',
      nsid: 'social.coves.community.resignModerator',
      argument: resignModeratorInput,
      response: moderatorResigned,
      call: (c: CovesClient) => c.resignModerator(resignModeratorInput),
    },
    {
      method: 'inviteModerator',
      transport: 'procedure',
      nsid: 'social.coves.community.inviteModerator',
      argument: invitationInput,
      response: invited,
      call: (c: CovesClient) => c.inviteModerator(invitationInput),
    },
    {
      method: 'offerOwnership',
      transport: 'procedure',
      nsid: 'social.coves.community.offerOwnership',
      argument: offerInput,
      response: offered,
      call: (c: CovesClient) => c.offerOwnership(offerInput),
    },
    {
      method: 'listInvitations',
      transport: 'query',
      nsid: 'social.coves.community.listInvitations',
      argument: { community: 'did:plc:community' },
      response: invitations,
      call: (c: CovesClient) =>
        c.listInvitations({ community: 'did:plc:community' as DID }),
    },
    {
      method: 'listViewerInvitations',
      transport: 'query',
      nsid: 'social.coves.community.listViewerInvitations',
      argument: undefined,
      response: viewerInvitations,
      call: (c: CovesClient) => c.listViewerInvitations(),
    },
    {
      method: 'acceptInvitation',
      transport: 'procedure',
      nsid: 'social.coves.community.acceptInvitation',
      argument: answerInput,
      response: accepted,
      call: (c: CovesClient) => c.acceptInvitation(answerInput),
    },
    {
      method: 'declineInvitation',
      transport: 'procedure',
      nsid: 'social.coves.community.declineInvitation',
      argument: answerInput,
      response: declined,
      call: (c: CovesClient) => c.declineInvitation(answerInput),
    },
    {
      method: 'listBans',
      transport: 'query',
      nsid: 'social.coves.community.listBans',
      argument: { community: 'did:plc:community', cursor: 'c1' },
      response: bans,
      call: (c: CovesClient) =>
        c.listBans({ community: 'did:plc:community' as DID, cursor: 'c1' }),
    },
    {
      method: 'getActorRoles',
      transport: 'query',
      nsid: 'social.coves.community.getActorRoles',
      argument: { actor: 'did:plc:moderator' },
      response: actorRoles,
      call: (c: CovesClient) =>
        c.getActorRoles({ actor: 'did:plc:moderator' as DID }),
    },
    {
      method: 'getModerators',
      transport: 'query',
      nsid: 'social.coves.community.getModerators',
      argument: { community: 'did:plc:community' },
      response: moderators,
      call: (c: CovesClient) =>
        c.getModerators({ community: 'did:plc:community' }),
    },
    {
      method: 'listReports',
      transport: 'query',
      nsid: 'social.coves.community.listReports',
      argument: { community: 'did:plc:community', cursor: 'r1' },
      response: reports,
      call: (c: CovesClient) =>
        c.listReports({ community: 'did:plc:community' as DID, cursor: 'r1' }),
    },
    {
      method: 'dismissReports',
      transport: 'procedure',
      nsid: 'social.coves.community.dismissReports',
      argument: {
        community: 'did:plc:community',
        subject: commentUri,
        idempotencyKey: 'dismiss-key-1',
      },
      response: dismissed,
      call: (c: CovesClient) => c.dismissReports(dismissInput),
    },
    {
      method: 'retractCommunityContentLabel',
      transport: 'procedure',
      nsid: 'social.coves.community.retractContentLabel',
      argument: {
        subject: commentUri,
        labelValue: 'nsfw',
        expectedVersion: 7,
        idempotencyKey: 'retract-key-1',
      },
      response: labelRetracted,
      call: (c: CovesClient) =>
        c.retractCommunityContentLabel(retractLabelInput),
    },
    {
      method: 'labelCommunityContent',
      transport: 'procedure',
      nsid: 'social.coves.community.labelContent',
      argument: {
        subject: commentUri,
        cid: 'bafyreicommentcid',
        labelValue: 'nsfw',
        expectedVersion: 7,
        idempotencyKey: 'label-key-1',
      },
      response: labelApplied,
      call: (c: CovesClient) => c.labelCommunityContent(labelInput),
    },
    {
      method: 'denyCommunityAppeal',
      transport: 'procedure',
      nsid: 'social.coves.community.denyAppeal',
      argument: { appealId: '42', idempotencyKey: 'deny-key-1' },
      response: appealDenied,
      call: (c: CovesClient) => c.denyCommunityAppeal(denyAppealInput),
    },
  ])(
    'B1: $method calls $transport $nsid and returns the response unchanged',
    async ({ transport, nsid, argument, response, call }) => {
      const spy = transport === 'query' ? querySpy : procedureSpy
      spy.mockResolvedValueOnce(response)

      const returned = await call(client).catch((error: unknown) => error)

      const expectedArguments =
        argument === undefined ? [nsid] : [nsid, argument]
      expect(spy).toHaveBeenCalledWith(...expectedArguments)
      expect(returned).toBe(response)
    },
  )
})

// ---------------------------------------------------------------------------
// Email verification
// ---------------------------------------------------------------------------

interface RecordedRequest {
  url: string
  method: string
  body: string
}

/** A client on the real XRPC transport that records each request it sends. */
function recordingClient(status: number, responseBody: unknown) {
  querySpy.mockRestore()
  procedureSpy.mockRestore()
  const requests: RecordedRequest[] = []
  const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init)
    requests.push({
      url: request.url,
      method: request.method,
      body: await request.text(),
    })
    return new Response(JSON.stringify(responseBody), {
      status,
      headers: { 'Content-Type': 'application/json' },
    })
  }) as typeof fetch
  const recordedClient = new CovesClient({
    fetchFn,
    baseUrl: 'https://api.coves.social',
  })
  return { recordedClient, requests }
}

describe('Email verification methods', () => {
  it('requestEmailVerification() POSTs social.coves.actor.requestEmailVerification', async () => {
    const { recordedClient, requests } = recordingClient(200, {})

    await recordedClient.requestEmailVerification()

    expect(requests.map(({ url, method }) => ({ url, method }))).toEqual([
      {
        url: 'https://api.coves.social/xrpc/social.coves.actor.requestEmailVerification',
        method: 'POST',
      },
    ])
  })

  it('confirmEmailVerification() POSTs the code as JSON to social.coves.actor.confirmEmailVerification', async () => {
    const { recordedClient, requests } = recordingClient(200, {})

    await recordedClient.confirmEmailVerification('123456')

    expect(requests).toHaveLength(1)
    expect(requests[0]?.url).toBe(
      'https://api.coves.social/xrpc/social.coves.actor.confirmEmailVerification',
    )
    expect(requests[0]?.method).toBe('POST')
    expect(JSON.parse(requests[0]?.body ?? '')).toEqual({ code: '123456' })
  })

  it('confirmEmailVerification() rejects with the XRPC error name from the response', async () => {
    const { recordedClient } = recordingClient(400, {
      error: 'InvalidEmailCode',
      message: 'The code is not correct',
    })

    await expect(
      recordedClient.confirmEmailVerification('123456'),
    ).rejects.toMatchObject({ status: 400, errorName: 'InvalidEmailCode' })
  })
})

// ---------------------------------------------------------------------------
// First sign-in
// ---------------------------------------------------------------------------

describe('First sign-in methods', () => {
  it('getFirstSignIn() GETs social.coves.actor.getFirstSignIn and returns the answer', async () => {
    const { recordedClient, requests } = recordingClient(200, {
      show: true,
    })

    const result = await recordedClient.getFirstSignIn()

    expect(requests.map(({ url, method }) => ({ url, method }))).toEqual([
      {
        url: 'https://api.coves.social/xrpc/social.coves.actor.getFirstSignIn',
        method: 'GET',
      },
    ])
    expect(result).toEqual({ show: true })
  })

  it('dismissFirstSignIn() POSTs social.coves.actor.dismissFirstSignIn', async () => {
    const { recordedClient, requests } = recordingClient(200, {})

    await recordedClient.dismissFirstSignIn()

    expect(requests.map(({ url, method }) => ({ url, method }))).toEqual([
      {
        url: 'https://api.coves.social/xrpc/social.coves.actor.dismissFirstSignIn',
        method: 'POST',
      },
    ])
  })

  it('getFirstSignIn() rejects with AccountNotFound when the account has no Coves row', async () => {
    const { recordedClient } = recordingClient(404, {
      error: 'AccountNotFound',
    })

    const error = await recordedClient.getFirstSignIn().then(
      () => undefined,
      (rejection: unknown) => rejection,
    )

    expect(error).toBeInstanceOf(XrpcError)
    expect(error).toMatchObject({ status: 404, errorName: 'AccountNotFound' })
  })
})
