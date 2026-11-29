import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AtUri, ModerationSubjectRef } from '$lib/api/coves/types'
import { log } from '$lib/app/util/log'
import type { DID } from '$lib/types/atproto'
import { modlogSubjectView } from './subject'

describe('modlog subject view', () => {
  it.each([
    {
      description: 'postv2 with a community',
      subject: {
        uri: 'at://did:plc:a/social.coves.community.postv2/r1' as AtUri,
        communityDid: 'did:plc:c' as DID,
      },
      expected: {
        kind: 'post',
        communityDid: 'did:plc:c',
        href: '/c/did%3Aplc%3Ac/post/did%3Aplc%3Aa/r1',
      },
    },
    {
      description: 'legacy post with a community',
      subject: {
        uri: 'at://did:plc:c/social.coves.community.post/r2' as AtUri,
        communityDid: 'did:plc:c' as DID,
      },
      expected: {
        kind: 'post',
        communityDid: 'did:plc:c',
        href: '/c/did%3Aplc%3Ac/post/did%3Aplc%3Ac/r2',
      },
    },
    {
      description: 'comment with a community',
      subject: {
        uri: 'at://did:plc:a/social.coves.community.comment/r3' as AtUri,
        communityDid: 'did:plc:c' as DID,
      },
      expected: { kind: 'comment', communityDid: 'did:plc:c' },
    },
    {
      description: 'other collection with a community',
      subject: {
        uri: 'at://did:plc:a/social.coves.community.other/r4' as AtUri,
        communityDid: 'did:plc:c' as DID,
      },
      expected: { kind: 'other', communityDid: 'did:plc:c' },
    },
    {
      description: 'postv2 without a community',
      subject: {
        uri: 'at://did:plc:a/social.coves.community.postv2/r5' as AtUri,
      },
      expected: { kind: 'post' },
    },
  ] satisfies {
    description: string
    subject: ModerationSubjectRef
    expected: { kind: string; communityDid?: string; href?: string }
  }[])('M12-B1: $description', ({ subject, expected }) => {
    expect(modlogSubjectView(subject)).toEqual(expected)
  })

  it.each([
    {
      id: 'C17-S1',
      description: 'comment with a community and a postv2 root',
      subject: {
        uri: 'at://did:plc:u/social.coves.community.comment/c1' as AtUri,
        communityDid: 'did:plc:c' as DID,
        rootUri: 'at://did:plc:a/social.coves.community.postv2/r1' as AtUri,
      },
      expected: {
        kind: 'comment',
        communityDid: 'did:plc:c',
        href: '/c/did%3Aplc%3Ac/post/did%3Aplc%3Aa/r1',
      },
    },
    {
      id: 'C17-S1',
      description: 'comment with a community and a legacy post root',
      subject: {
        uri: 'at://did:plc:u/social.coves.community.comment/c1' as AtUri,
        communityDid: 'did:plc:c' as DID,
        rootUri: 'at://did:plc:a/social.coves.community.post/r1' as AtUri,
      },
      expected: {
        kind: 'comment',
        communityDid: 'did:plc:c',
        href: '/c/did%3Aplc%3Ac/post/did%3Aplc%3Aa/r1',
      },
    },
    {
      id: 'C17-S2',
      description: 'comment with a root but no community',
      subject: {
        uri: 'at://did:plc:u/social.coves.community.comment/c1' as AtUri,
        rootUri: 'at://did:plc:a/social.coves.community.postv2/r1' as AtUri,
      },
      expected: { kind: 'comment' },
    },
  ] satisfies {
    id: string
    description: string
    subject: ModerationSubjectRef
    expected: { kind: string; communityDid?: string; href?: string }
  }[])('$id: $description', ({ subject, expected }) => {
    expect(modlogSubjectView(subject)).toEqual(expected)
  })

  describe('unusable comment root URI', () => {
    afterEach(() => {
      vi.restoreAllMocks()
    })

    function loggedErrors(value: unknown): Error[] {
      if (value instanceof Error) return [value]
      if (Array.isArray(value)) return value.flatMap(loggedErrors)
      if (value !== null && typeof value === 'object') {
        return Object.values(value).flatMap(loggedErrors)
      }
      return []
    }

    it.each([
      {
        description: 'unparseable root',
        rootUri: 'not-a-uri' as AtUri,
      },
      {
        description: 'root in the comment collection',
        rootUri: 'at://did:plc:a/social.coves.community.comment/r9' as AtUri,
      },
    ])(
      'C17-S3: $description leaves the comment unlinked and logs no URI',
      ({ rootUri }) => {
        const warn = vi.spyOn(log, 'warn').mockImplementation(() => undefined)
        const subject: ModerationSubjectRef = {
          uri: 'at://did:plc:u/social.coves.community.comment/c1' as AtUri,
          communityDid: 'did:plc:c' as DID,
          rootUri,
        }
        expect(modlogSubjectView(subject)).toEqual({
          kind: 'comment',
          communityDid: 'did:plc:c',
        })
        expect(warn).toHaveBeenCalledOnce()
        const logged = JSON.stringify(warn.mock.calls)
        expect(logged).not.toContain(rootUri)
        expect(logged).not.toContain('did:plc:a')
        expect(loggedErrors(warn.mock.calls)).toEqual([])
      },
    )
  })

  describe('unparseable subject URI', () => {
    afterEach(() => {
      vi.restoreAllMocks()
    })

    it.each([
      {
        description: 'authority-only URI with a community',
        subject: {
          uri: 'at://did:plc:a' as AtUri,
          communityDid: 'did:plc:c' as DID,
        },
        expected: { kind: 'other', communityDid: 'did:plc:c' },
        errorName: 'Error',
      },
      {
        description: 'collection-only URI with a community',
        subject: {
          uri: 'at://did:plc:a/social.coves.community.postv2' as AtUri,
          communityDid: 'did:plc:c' as DID,
        },
        expected: { kind: 'other', communityDid: 'did:plc:c' },
        errorName: 'Error',
      },
      {
        description: 'collection-only URI without a community',
        subject: {
          uri: 'at://did:plc:a/social.coves.community.postv2' as AtUri,
        },
        expected: { kind: 'other' },
        errorName: 'Error',
      },
      {
        description: 'missing URI with a community',
        subject: {
          communityDid: 'did:plc:c' as DID,
        } as unknown as ModerationSubjectRef,
        expected: { kind: 'other', communityDid: 'did:plc:c' },
        errorName: 'TypeError',
      },
    ] satisfies {
      description: string
      subject: ModerationSubjectRef
      expected: { kind: string; communityDid?: string }
      errorName: string
    }[])(
      'M12-B1: $description falls back to other without a link',
      ({ subject, expected, errorName }) => {
        const warn = vi.spyOn(log, 'warn').mockImplementation(() => undefined)
        expect(modlogSubjectView(subject)).toEqual(expected)
        expect(warn).toHaveBeenCalledOnce()
        // The subject may be an admin-only privateSubject: its URI carries
        // the author's DID, so only the error name may reach the logs.
        expect(warn).toHaveBeenCalledWith(
          '[modlog] unparseable subject URI',
          errorName,
        )
        const logged = warn.mock.calls[0].map((arg) =>
          arg instanceof Error
            ? `${arg.name} ${arg.message} ${arg.stack ?? ''}`
            : typeof arg === 'string'
              ? arg
              : JSON.stringify(arg),
        )
        for (const text of logged) {
          if (subject.uri) expect(text).not.toContain(subject.uri)
          expect(text).not.toContain('did:plc:a')
        }
      },
    )
  })
})
