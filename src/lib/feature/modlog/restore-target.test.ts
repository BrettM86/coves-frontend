import { describe, expect, it } from 'vitest'
import type {
  AtUri,
  ModerationAdminActionView,
  ModerationSubjectRef,
} from '$lib/api/coves/types'
import type { DID } from '$lib/types/atproto'
import { modlogRestoreTarget } from './restore-target'

const postUri = 'at://did:plc:author/social.coves.community.postv2/p1' as AtUri
const commentUri =
  'at://did:plc:author/social.coves.community.comment/c1' as AtUri
const rootUri = 'at://did:plc:op/social.coves.community.postv2/root1' as AtUri

function adminEntry(
  actionId: string,
  action: string,
  subjects: {
    subject?: ModerationSubjectRef
    privateSubject?: ModerationSubjectRef
  },
  reverses?: { serviceDid: string; actionId: string },
): ModerationAdminActionView {
  return {
    action: {
      ref: { serviceDid: 'did:web:coves.test' as DID, actionId },
      action,
      authorityDid: 'did:web:coves.test' as DID,
      scope: { kind: 'instance' },
      origin: 'local',
      createdAt: '2026-10-12T12:00:00Z',
      ...(subjects.subject ? { subject: subjects.subject } : {}),
      ...(reverses
        ? {
            reverses: {
              serviceDid: reverses.serviceDid as DID,
              actionId: reverses.actionId,
            },
          }
        : {}),
    },
    ...(subjects.privateSubject
      ? { privateSubject: subjects.privateSubject }
      : {}),
  }
}

describe('modlogRestoreTarget', () => {
  it.each([
    {
      name: 'a post removal with a public subject',
      subjects: { subject: { uri: postUri } },
      expected: { kind: 'post', uri: postUri, actionId: 'r1' },
    },
    {
      name: 'a post removal hidden from the public log',
      subjects: { privateSubject: { uri: postUri } },
      expected: { kind: 'post', uri: postUri, actionId: 'r1' },
    },
    {
      name: 'a comment removal with its root on the private subject',
      subjects: { privateSubject: { uri: commentUri, rootUri } },
      expected: { kind: 'comment', uri: commentUri, rootUri, actionId: 'r1' },
    },
    {
      name: 'a comment removal with its root only on the public subject',
      subjects: {
        subject: { uri: commentUri, rootUri },
        privateSubject: { uri: commentUri },
      },
      expected: { kind: 'comment', uri: commentUri, rootUri, actionId: 'r1' },
    },
  ])('U5: $name is restorable', ({ subjects, expected }) => {
    const removal = adminEntry('r1', 'remove', subjects)

    expect(modlogRestoreTarget(removal, [removal])).toEqual(expected)
  })

  it('U5: the private subject wins over the public subject', () => {
    const privatePost =
      'at://did:plc:author/social.coves.community.postv2/private1' as AtUri
    const removal = adminEntry('r1', 'remove', {
      subject: { uri: postUri },
      privateSubject: { uri: privatePost },
    })

    expect(modlogRestoreTarget(removal, [removal])).toEqual({
      kind: 'post',
      uri: privatePost,
      actionId: 'r1',
    })
  })

  it('U5: a removal reversed by a restore on the page has no target while an unreversed one does', () => {
    const reversed = adminEntry('r1', 'remove', { subject: { uri: postUri } })
    const eligible = adminEntry('r2', 'remove', { subject: { uri: postUri } })
    const restore = adminEntry(
      'rs1',
      'restore',
      { subject: { uri: postUri } },
      { serviceDid: 'did:web:coves.test', actionId: 'r1' },
    )
    const page = [restore, reversed, eligible]

    expect(modlogRestoreTarget(reversed, page)).toBeUndefined()
    expect(modlogRestoreTarget(eligible, page)).toEqual({
      kind: 'post',
      uri: postUri,
      actionId: 'r2',
    })
  })

  it('U5: a restore reversing the same action ID at another service does not hide Restore', () => {
    const removal = adminEntry('r1', 'remove', { subject: { uri: postUri } })
    const otherServiceRestore = adminEntry(
      'rs1',
      'restore',
      { subject: { uri: postUri } },
      { serviceDid: 'did:web:other.test', actionId: 'r1' },
    )

    expect(
      modlogRestoreTarget(removal, [otherServiceRestore, removal]),
    ).toEqual({ kind: 'post', uri: postUri, actionId: 'r1' })
  })

  it.each([
    { name: 'restore', action: 'restore', subject: { uri: postUri } },
    { name: 'label', action: 'label', subject: { uri: postUri } },
    {
      name: 'retract-label',
      action: 'retract-label',
      subject: { uri: postUri },
    },
    {
      name: 'removal of a non-post, non-comment record',
      action: 'remove',
      subject: {
        uri: 'at://did:plc:author/social.coves.actor.profile/self' as AtUri,
      },
    },
    {
      name: 'comment removal with no root URI',
      action: 'remove',
      subject: { uri: commentUri },
    },
    { name: 'removal with no subject', action: 'remove', subject: undefined },
  ])(
    'U5: $name has no target while a post removal on the same page does',
    ({ action, subject }) => {
      const ineligible = adminEntry('x1', action, {
        privateSubject: subject,
      })
      const removal = adminEntry('r1', 'remove', { subject: { uri: postUri } })
      const page = [ineligible, removal]

      expect(modlogRestoreTarget(removal, page)).toEqual({
        kind: 'post',
        uri: postUri,
        actionId: 'r1',
      })
      expect(modlogRestoreTarget(ineligible, page)).toBeUndefined()
    },
  )

  it('B8: an admin removal of an account has no restore target', () => {
    const accountRemoval = adminEntry('b1', 'remove', {
      privateSubject: { uri: 'at://did:plc:spam' as AtUri },
    })

    expect(
      modlogRestoreTarget(accountRemoval, [accountRemoval]),
    ).toBeUndefined()
  })
})
