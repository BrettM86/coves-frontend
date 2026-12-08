import { describe, expect, it } from 'vitest'
import type { ModerationView } from '$lib/api/coves/types'
import type { DID } from '$lib/types/atproto'
import {
  communityHosting,
  communityLabelSourceDid,
  type CommunityHosting,
} from './community-label-source'

describe('communityHosting', () => {
  it.each<[string | undefined, string | null, CommunityHosting]>([
    ['coves.test', 'coves.test', 'local'],
    [' Coves.Test ', 'coves.test', 'local'],
    ['lemmy.world', 'coves.test', 'remote'],
    [undefined, 'coves.test', 'unknown'],
    ['', 'coves.test', 'unknown'],
    ['coves.test', null, 'unknown'],
  ])(
    'origin %j with local domain %j is %s',
    (origin, localDomain, expected) => {
      expect(communityHosting(origin, localDomain)).toBe(expected)
    },
  )
})

describe('communityLabelSourceDid', () => {
  const instanceSource = {
    authorityDid: 'did:web:coves.test' as DID,
    scope: { kind: 'instance' },
  }

  it.each<[string, ModerationView | undefined, DID | undefined]>([
    [
      "the community source's communityDid",
      {
        state: 'clear',
        contentLabels: [
          {
            value: 'nsfw',
            sources: [
              {
                authorityDid: 'did:plc:community' as DID,
                scope: {
                  kind: 'community',
                  communityDid: 'did:plc:community' as DID,
                },
              },
            ],
          },
        ],
      },
      'did:plc:community' as DID,
    ],
    [
      'scope.communityDid, not authorityDid, when they differ',
      {
        state: 'clear',
        contentLabels: [
          {
            value: 'nsfw',
            sources: [
              {
                authorityDid: 'did:plc:authority' as DID,
                scope: {
                  kind: 'community',
                  communityDid: 'did:plc:scoped' as DID,
                },
              },
            ],
          },
        ],
      },
      'did:plc:scoped' as DID,
    ],
    [
      'the community source after an instance source',
      {
        state: 'clear',
        contentLabels: [
          {
            value: 'nsfw',
            sources: [
              instanceSource,
              {
                authorityDid: 'did:plc:community' as DID,
                scope: {
                  kind: 'community',
                  communityDid: 'did:plc:community' as DID,
                },
              },
            ],
          },
        ],
      },
      'did:plc:community' as DID,
    ],
    [
      'undefined when the community source has no communityDid',
      {
        state: 'clear',
        contentLabels: [
          {
            value: 'nsfw',
            sources: [
              {
                authorityDid: 'did:plc:community' as DID,
                scope: { kind: 'community' },
              },
            ],
          },
        ],
      },
      undefined,
    ],
    [
      'undefined with only an instance source',
      {
        state: 'clear',
        contentLabels: [{ value: 'nsfw', sources: [instanceSource] }],
      },
      undefined,
    ],
    [
      'undefined for a community source on a non-nsfw label',
      {
        state: 'clear',
        contentLabels: [
          {
            value: 'spoiler',
            sources: [
              {
                authorityDid: 'did:plc:community' as DID,
                scope: {
                  kind: 'community',
                  communityDid: 'did:plc:community' as DID,
                },
              },
            ],
          },
        ],
      },
      undefined,
    ],
    ['undefined without moderation', undefined, undefined],
  ])('returns %s', (_case, moderation, expected) => {
    expect(communityLabelSourceDid({ moderation })).toBe(expected)
  })

  // The AppView's JSON is not validated; malformed shapes yield undefined.
  it.each<[string, unknown]>([
    ['contentLabels is not an array', { state: 'clear', contentLabels: {} }],
    ['a label is null', { state: 'clear', contentLabels: [null] }],
    [
      'sources is not an array',
      { state: 'clear', contentLabels: [{ value: 'nsfw', sources: 'x' }] },
    ],
    [
      'a source has no scope',
      {
        state: 'clear',
        contentLabels: [
          { value: 'nsfw', sources: [{ authorityDid: 'did:plc:community' }] },
        ],
      },
    ],
    [
      'communityDid is not a string',
      {
        state: 'clear',
        contentLabels: [
          {
            value: 'nsfw',
            sources: [
              {
                authorityDid: 'did:plc:community',
                scope: { kind: 'community', communityDid: 42 },
              },
            ],
          },
        ],
      },
    ],
  ])('returns undefined when %s', (_case, moderation) => {
    expect(
      communityLabelSourceDid({ moderation: moderation as ModerationView }),
    ).toBeUndefined()
  })
})
