import { describe, expect, it, vi } from 'vitest'
import { CovesClient } from '$lib/api/coves/client'
import type {
  AtUri,
  CID,
  CommunityRef,
  GetPostsResponse,
  PostView,
  PostViewUnion,
} from '$lib/api/coves/types'
import type { DID, Handle } from '$lib/types/atproto'
import { createPostRefresh } from './post-refresh'

const uri = 'at://did:plc:author/social.coves.community.post/one' as AtUri
const community: CommunityRef = {
  did: 'did:plc:community' as DID,
  name: 'Gardening',
  handle: 'gardening.test' as Handle,
}
const livePost: PostView = {
  uri,
  cid: 'bafypostone' as CID,
  rkey: 'one',
  indexedAt: '2026-10-01T00:00:00Z',
  createdAt: '2026-10-01T00:00:00Z',
  author: { did: 'did:plc:author' as DID, handle: 'author.test' as Handle },
  community,
  record: {
    $type: 'social.coves.community.post',
    author: 'did:plc:author' as DID,
    community: 'did:plc:community' as DID,
    title: 'A live post',
    content: 'A live body',
    createdAt: '2026-10-01T00:00:00Z',
  },
}

function clientWithPosts() {
  const fetchFn = vi.fn<typeof fetch>()
  const client = new CovesClient({ fetchFn, baseUrl: 'https://coves.test' })
  const getPosts = vi.spyOn(client, 'getPosts')
  return { client, getPosts, fetchFn }
}

describe('post removal re-read', () => {
  it.each([
    {
      case: 'live post',
      item: livePost,
      expected: { kind: 'live', post: livePost },
    },
    {
      case: 'moderated post with community and restore permission',
      item: {
        $type: 'social.coves.community.post.defs#moderatedPost',
        uri,
        moderation: { state: 'removed' },
        community,
        viewer: { moderation: ['restore'] },
      },
      expected: {
        kind: 'unavailable',
        reason: 'moderated',
        community: {
          did: 'did:plc:community',
          name: 'Gardening',
          handle: 'gardening.test',
        },
        moderation: ['restore'],
      },
    },
    {
      case: 'moderated post with admin and community restore permission',
      item: {
        $type: 'social.coves.community.post.defs#moderatedPost',
        uri,
        moderation: { state: 'removed' },
        community,
        viewer: { moderation: ['restore'], communityModeration: ['restore'] },
      },
      expected: {
        kind: 'unavailable',
        reason: 'moderated',
        community: {
          did: 'did:plc:community',
          name: 'Gardening',
          handle: 'gardening.test',
        },
        moderation: ['restore'],
        communityModeration: ['restore'],
      },
    },
    {
      case: 'moderated post without community or viewer',
      item: {
        $type: 'social.coves.community.post.defs#moderatedPost',
        uri,
        moderation: { state: 'removed' },
      },
      expected: { kind: 'unavailable', reason: 'moderated', moderation: [] },
    },
    {
      case: 'community-removed post',
      item: { uri, removed: true },
      expected: { kind: 'unavailable', reason: 'removed' },
    },
    {
      case: 'community-removed post with community restore permission',
      item: {
        $type: 'social.coves.community.post.defs#removedPost',
        uri,
        removed: true,
        viewer: { communityModeration: ['restore'] },
      },
      expected: {
        kind: 'unavailable',
        reason: 'removed',
        communityModeration: ['restore'],
      },
    },
    {
      case: 'blocked post',
      item: { uri, blocked: true },
      expected: { kind: 'unavailable', reason: 'blocked' },
    },
    {
      case: 'missing post',
      item: { uri, notFound: true },
      expected: { kind: 'unavailable', reason: 'notFound' },
    },
    {
      case: 'unknown future post type',
      item: { $type: 'social.coves.community.post.defs#futureThing', uri },
      expected: { kind: 'unavailable', reason: 'notFound' },
    },
  ])('B3: maps $case exactly', async ({ item, expected }) => {
    const { client, getPosts } = clientWithPosts()
    getPosts.mockResolvedValueOnce({ posts: [item as PostViewUnion] })

    expect(await createPostRefresh(client)({ kind: 'post', uri })).toEqual(
      expected,
    )
    expect(getPosts).toHaveBeenCalledWith({ uris: [uri] })
  })

  it.each([
    { case: 'empty batch response', response: { posts: [] } },
    { case: 'network failure', error: new TypeError('network') },
    {
      case: 'different returned URI',
      response: {
        posts: [
          {
            ...livePost,
            uri: 'at://did:plc:author/social.coves.community.post/other' as AtUri,
          },
        ],
      },
    },
  ])('B3: rejects $case', async ({ response, error }) => {
    const { client, getPosts } = clientWithPosts()
    if (error) getPosts.mockRejectedValueOnce(error)
    else getPosts.mockResolvedValueOnce(response as GetPostsResponse)

    await expect(
      createPostRefresh(client)({ kind: 'post', uri }),
    ).rejects.toThrow()
    expect(getPosts).toHaveBeenCalledWith({ uris: [uri] })
  })
})
