import { describe, expect, it, vi } from 'vitest'
import type {
  AtUri,
  CID,
  CommentView,
  GetCommentsParams,
  GetCommentsResponse,
  ModerationMutationResult,
  PostView,
} from '$lib/api/coves/types'
import { XrpcError } from '$lib/api/coves/xrpc'
import type { DID, Handle } from '$lib/types/atproto'
import {
  createRemovalSubmission,
  type AdminActionApi,
} from '$lib/feature/moderation/admin-action'
import { createCommentRefresh } from './comment-refresh'

const postUri =
  'at://did:plc:postauthor/social.coves.community.post/root' as AtUri
const commentUri =
  'at://did:plc:commentauthor/social.coves.community.comment/target-rkey' as AtUri
const commentCid = 'bafycommenttarget' as CID
const post: PostView = {
  uri: postUri,
  cid: 'bafypostroot' as CID,
  rkey: 'root',
  indexedAt: '2026-10-01T00:00:00Z',
  createdAt: '2026-10-01T00:00:00Z',
  author: {
    did: 'did:plc:postauthor' as DID,
    handle: 'postauthor.test' as Handle,
  },
  community: { did: 'did:plc:community' as DID, name: 'community' },
}
const comment: CommentView = {
  uri: commentUri,
  cid: commentCid,
  createdAt: '2026-10-02T00:00:00Z',
  indexedAt: '2026-10-02T00:00:00Z',
  author: {
    did: 'did:plc:commentauthor' as DID,
    handle: 'commentauthor.test' as Handle,
  },
  post: { uri: postUri, cid: 'bafypostroot' as CID },
  parent: { uri: postUri, cid: 'bafypostroot' as CID },
  record: {
    $type: 'social.coves.community.comment',
    content: 'A comment to remove',
    reply: {
      root: { uri: postUri, cid: 'bafypostroot' as CID },
      parent: { uri: postUri, cid: 'bafypostroot' as CID },
    },
    createdAt: '2026-10-02T00:00:00Z',
  },
  stats: { upvotes: 0, downvotes: 0, score: 0, replyCount: 0 },
}
const subject = { kind: 'comment' as const, uri: commentUri, cid: commentCid }

describe('comment refresh', () => {
  it('B4: reads the target rkey beneath its root post and returns the top-level comment', async () => {
    const getComments = vi.fn(
      async (_params: GetCommentsParams): Promise<GetCommentsResponse> => ({
        post,
        comments: [{ comment }],
      }),
    )

    const refreshed = await createCommentRefresh(
      { getComments },
      postUri,
    )({
      kind: 'comment',
      uri: commentUri,
    })

    expect(getComments).toHaveBeenCalledWith(
      expect.objectContaining({
        post: postUri,
        parentRkey: 'target-rkey',
        depth: 0,
      }),
    )
    expect(refreshed).toBe(comment)
  })

  it('B4: rejects when the scoped response contains no comment', async () => {
    const getComments = vi.fn(
      async (_params: GetCommentsParams): Promise<GetCommentsResponse> => ({
        post,
        comments: [],
      }),
    )

    await expect(
      createCommentRefresh(
        { getComments },
        postUri,
      )({
        kind: 'comment',
        uri: commentUri,
      }),
    ).rejects.toMatchObject({ name: 'EmptyResponse' })
  })

  it('B4: rejects when the scoped response returns a different comment sharing the rkey', async () => {
    const impostor: CommentView = {
      ...comment,
      uri: 'at://did:plc:impostor/social.coves.community.comment/target-rkey' as AtUri,
      author: {
        did: 'did:plc:impostor' as DID,
        handle: 'impostor.test' as Handle,
      },
    }
    const getComments = vi.fn(
      async (_params: GetCommentsParams): Promise<GetCommentsResponse> => ({
        post,
        comments: [{ comment: impostor }],
      }),
    )

    await expect(
      createCommentRefresh(
        { getComments },
        postUri,
      )({
        kind: 'comment',
        uri: commentUri,
      }),
    ).rejects.toMatchObject({ name: 'UriMismatch' })
  })

  it('B5: ParentNotFound on the post-mutation reread is AppliedRefreshFailed without resending removal', async () => {
    const state = {
      subject: commentUri,
      version: 'v1',
      recordState: 'present' as const,
      currentSubject: { uri: commentUri, cid: commentCid },
      moderation: { state: 'removed' as const },
    }
    const result: ModerationMutationResult = { outcome: 'applied', state }
    const getSubjectState = vi.fn(async (_params: { subject: AtUri }) => ({
      state,
    }))
    const removeContent = vi.fn(
      async (_input: Parameters<AdminActionApi['removeContent']>[0]) => result,
    )
    const getComments = vi.fn(
      async (_params: GetCommentsParams): Promise<GetCommentsResponse> => {
        throw new XrpcError(404, 'ParentNotFound', 'Comment parent not found')
      },
    )
    const api = { getSubjectState, removeContent, getComments }

    const outcome = await createRemovalSubmission({
      api,
      refresh: createCommentRefresh(api, postUri),
    }).submit({
      subject,
      reason: 'social.coves.moderation.defs#reasonSpam',
    })

    expect(outcome.code).toBe('AppliedRefreshFailed')
    expect(removeContent).toHaveBeenCalledTimes(1)
  })
})
