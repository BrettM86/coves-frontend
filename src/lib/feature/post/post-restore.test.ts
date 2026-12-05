import { describe, expect, it, vi } from 'vitest'
import type { AtUri, CID, PostView } from '$lib/api/coves/types'
import type { DID, Handle } from '$lib/types/atproto'
import type { PostRefreshResult } from './post-refresh'

vi.mock('$app/environment', () => ({
  browser: false,
  building: false,
  dev: true,
  version: 'test',
}))
vi.mock('$env/dynamic/public', () => ({ env: {} }))

const { communityRestoreToast } = await import('./post-restore')

const post: PostView = {
  uri: 'at://did:plc:author/social.coves.community.post/one' as AtUri,
  cid: 'bafypostone' as CID,
  rkey: 'one',
  indexedAt: '2026-10-01T00:00:00Z',
  createdAt: '2026-10-01T00:00:00Z',
  author: { did: 'did:plc:author' as DID, handle: 'author.test' as Handle },
  community: { did: 'did:plc:community' as DID, name: 'Community' },
}

const stillUnavailable = 'Post restored, but it is still unavailable.'

describe('communityRestoreToast', () => {
  it.each([
    {
      name: 'an admin removal still in force',
      item: {
        kind: 'unavailable',
        reason: 'moderated',
        moderation: ['restore'],
      },
      expected: {
        type: 'warning',
        content:
          'Restored to the community, but it is still removed by a Coves admin.',
      },
    },
    {
      name: 'the community removal still in force',
      item: { kind: 'unavailable', reason: 'removed' },
      expected: { type: 'warning', content: stillUnavailable },
    },
    {
      name: 'a post not found',
      item: { kind: 'unavailable', reason: 'notFound' },
      expected: { type: 'warning', content: stillUnavailable },
    },
    {
      name: 'a blocked post',
      item: { kind: 'unavailable', reason: 'blocked' },
      expected: { type: 'warning', content: stillUnavailable },
    },
    {
      name: 'a live post',
      item: { kind: 'live', post },
      expected: { type: 'success', content: 'Post restored to the community.' },
    },
  ] satisfies {
    name: string
    item: PostRefreshResult
    expected: { type: string; content: string }
  }[])(
    'names the authority only from the re-read: $name',
    ({ item, expected }) => {
      expect(
        communityRestoreToast({
          code: 'Applied',
          item,
          result: { uri: post.uri, version: 5, alreadyApplied: false },
        }),
      ).toEqual(expected)
    },
  )
})
