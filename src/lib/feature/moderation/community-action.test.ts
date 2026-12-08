import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  AtUri,
  CID,
  CommunityBanAccountInput,
  CommunityContentMutationOutput,
  CommunityInvitationInput,
  CommunityInvitationOutput,
  CommunityModerationState,
  CommunityRemoveCommentInput,
  CommunityRemovePostInput,
  CommunityRestoreCommentInput,
  CommunityRestorePostInput,
  CommunityRemoveModeratorInput,
  CommunityResignModeratorInput,
  CommunityRosterMutationOutput,
  CommunityUnbanAccountInput,
  CommunityInvitationAnswerInput,
  DeclineInvitationOutput,
  DenyCommunityAppealInput,
  DenyCommunityAppealOutput,
  GetCommunityStateParams,
  LabelCommunityContentInput,
  RetractCommunityContentLabelInput,
  ListViewerInvitationsOutput,
  ViewerInvitation,
} from '$lib/api/coves/types'
import type { DID } from '$lib/types/atproto'
import { XrpcError } from '$lib/api/coves/xrpc'
import {
  countBanReasonGraphemes,
  createCommunityBanSubmission,
  createCommunityDenyAppealSubmission,
  createCommunityDismissSubmission,
  createCommunityInvitationAnswerSubmission,
  createCommunityInvitationSubmission,
  createCommunityLabelSubmission,
  createCommunityOwnershipOfferSubmission,
  createCommunityRemovalSubmission,
  createCommunityRestoreSubmission,
  createCommunityModeratorRemovalSubmission,
  createCommunityResignationSubmission,
  createCommunityRetractLabelSubmission,
  createCommunityUnbanSubmission,
  type CommunityActionApi,
  type CommunityActionOutcome,
  type CommunityActionSubject,
  type CommunityBanForm,
  type CommunityDenyAppealOutcome,
  type CommunityInvitationAnswer,
} from './community-action'

const logError = vi.hoisted(() => vi.fn())
const logWarn = vi.hoisted(() => vi.fn())
vi.mock('$lib/app/util/log', () => ({
  log: { error: logError, warn: logWarn },
}))

const URI = 'at://did:plc:author/social.coves.community.comment/c1' as AtUri
const SUBJECT: CommunityActionSubject = { kind: 'comment', uri: URI }
const POST_URI = 'at://did:plc:author/social.coves.community.post/p1' as AtUri
const POST_SUBJECT: CommunityActionSubject = { kind: 'post', uri: POST_URI }
const KEY_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const KEY_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const KEY_C = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
const STATE: CommunityModerationState = {
  community: 'did:plc:community' as DID,
  subject: URI,
  kind: 'comment',
  version: 7,
  comment: { removed: false },
}
const STATE_8: CommunityModerationState = {
  community: 'did:plc:community' as DID,
  subject: URI,
  kind: 'comment',
  version: 8,
  comment: { removed: false },
}
const RESULT: CommunityContentMutationOutput = {
  uri: URI,
  version: 8,
  actionId: 'action-1',
  alreadyApplied: false,
}
const RESULT_ALREADY: CommunityContentMutationOutput = {
  uri: URI,
  version: 7,
  alreadyApplied: true,
}
const ITEM = { uri: URI, viewer: { communityModeration: ['restore'] } }

// Fixture values that must never reach a log line.
const SECRET_DID = 'did:plc:secretmoderator'
const SECRET_MESSAGE = 'Private context for the author'

type Item = typeof ITEM

function harness() {
  const getCommunityState = vi.fn(
    async (
      _params: GetCommunityStateParams,
    ): Promise<CommunityModerationState> => STATE,
  )
  const removeComment = vi.fn(
    async (
      _input: CommunityRemoveCommentInput,
    ): Promise<CommunityContentMutationOutput> => RESULT,
  )
  const restoreComment = vi.fn(
    async (
      _input: CommunityRestoreCommentInput,
    ): Promise<CommunityContentMutationOutput> => RESULT,
  )
  const removePost = vi.fn(
    async (
      _input: CommunityRemovePostInput,
    ): Promise<CommunityContentMutationOutput> => RESULT,
  )
  const restorePost = vi.fn(
    async (
      _input: CommunityRestorePostInput,
    ): Promise<CommunityContentMutationOutput> => RESULT,
  )
  const refresh = vi.fn(
    async (_subject: CommunityActionSubject): Promise<Item> => ITEM,
  )
  const api = {
    getCommunityState,
    removeComment,
    restoreComment,
    removePost,
    restorePost,
  } satisfies CommunityActionApi
  const removal = createCommunityRemovalSubmission<Item>({ api, refresh })
  const restore = createCommunityRestoreSubmission<Item>({ api, refresh })
  return {
    getCommunityState,
    removeComment,
    restoreComment,
    removePost,
    restorePost,
    refresh,
    removal,
    restore,
    remove: (message?: string) =>
      removal.submit({ subject: SUBJECT, code: 'spam', message }),
  }
}

function firstCallOrder(mock: { mock: { invocationCallOrder: number[] } }) {
  return mock.mock.invocationCallOrder[0]
}

beforeEach(() => {
  logError.mockClear()
  logWarn.mockClear()
  vi.spyOn(globalThis.crypto, 'randomUUID')
    .mockReturnValueOnce(KEY_A)
    .mockReturnValueOnce(KEY_B)
    .mockReturnValueOnce(KEY_C)
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('community removal request', () => {
  it('B2: reads the state for the subject, then sends removeComment once with the trimmed reason', async () => {
    const h = harness()

    await h.remove('  Off-topic link  ').catch(() => undefined)

    expect(h.getCommunityState.mock.calls).toEqual([[{ subject: URI }]])
    expect(h.removeComment.mock.calls).toStrictEqual([
      [
        {
          subject: URI,
          code: 'spam',
          reason: 'Off-topic link',
          expectedVersion: 7,
          idempotencyKey: KEY_A,
        },
      ],
    ])
    expect(firstCallOrder(h.getCommunityState)).toBeLessThan(
      firstCallOrder(h.removeComment),
    )
  })

  it.each([
    { label: 'absent', message: undefined },
    { label: 'empty', message: '' },
    { label: 'whitespace', message: '  \n\t ' },
  ])('B2: a $label message omits reason', async ({ message }) => {
    const h = harness()

    await h.remove(message).catch(() => undefined)

    expect(h.removeComment.mock.calls).toStrictEqual([
      [
        {
          subject: URI,
          code: 'spam',
          expectedVersion: 7,
          idempotencyKey: KEY_A,
        },
      ],
    ])
  })

  it('B2: two submits use different idempotency keys', async () => {
    const h = harness()

    await h.remove().catch(() => undefined)
    await h.remove().catch(() => undefined)

    expect(
      h.removeComment.mock.calls.map(([input]) => input.idempotencyKey),
    ).toEqual([KEY_A, KEY_B])
  })
})

describe('community post removal request', () => {
  it('B2: a post subject reads its state, then sends removePost with the trimmed reason and not removeComment', async () => {
    const h = harness()

    await h.removal
      .submit({
        subject: POST_SUBJECT,
        code: 'off-topic',
        message: '  Not about gardening  ',
      })
      .catch(() => undefined)

    expect(h.getCommunityState.mock.calls).toEqual([[{ subject: POST_URI }]])
    expect(h.removePost.mock.calls).toStrictEqual([
      [
        {
          subject: POST_URI,
          code: 'off-topic',
          reason: 'Not about gardening',
          expectedVersion: 7,
          idempotencyKey: KEY_A,
        },
      ],
    ])
    expect(h.removeComment).not.toHaveBeenCalled()
  })
})

describe('community post restore request', () => {
  it('B3: a post subject sends restorePost with exactly subject, expectedVersion and idempotencyKey', async () => {
    const h = harness()

    await h.restore.submit({ subject: POST_SUBJECT }).catch(() => undefined)

    expect(h.getCommunityState.mock.calls).toEqual([[{ subject: POST_URI }]])
    expect(h.restorePost.mock.calls).toStrictEqual([
      [{ subject: POST_URI, expectedVersion: 7, idempotencyKey: KEY_A }],
    ])
    expect(h.restoreComment).not.toHaveBeenCalled()
  })
})

describe('community restore request', () => {
  it('B3: sends restoreComment with exactly subject, expectedVersion and idempotencyKey', async () => {
    const h = harness()

    await h.restore.submit({ subject: SUBJECT }).catch(() => undefined)

    expect(h.getCommunityState.mock.calls).toEqual([[{ subject: URI }]])
    expect(h.restoreComment.mock.calls).toStrictEqual([
      [{ subject: URI, expectedVersion: 7, idempotencyKey: KEY_A }],
    ])
  })
})

describe('community action success', () => {
  it.each([
    { mode: 'remove', result: RESULT, code: 'Applied' },
    { mode: 'remove', result: RESULT_ALREADY, code: 'AlreadyApplied' },
    { mode: 'restore', result: RESULT, code: 'Applied' },
    { mode: 'restore', result: RESULT_ALREADY, code: 'AlreadyApplied' },
  ] as const)(
    'B2/B3: $mode with alreadyApplied $result.alreadyApplied resolves $code with the refreshed item',
    async ({ mode, result, code }) => {
      const h = harness()
      h.removeComment.mockResolvedValue(result)
      h.restoreComment.mockResolvedValue(result)

      const outcome =
        mode === 'remove'
          ? await h.remove('Off-topic link').catch((error: unknown) => error)
          : await h.restore
              .submit({ subject: SUBJECT })
              .catch((error: unknown) => error)

      expect(outcome).toStrictEqual({ code, item: ITEM, result })
      expect(h.refresh.mock.calls).toEqual([[SUBJECT]])
    },
  )

  it.each(['remove', 'restore'] as const)(
    'B4: %s succeeds but the refresh throws, resolving AppliedRefreshFailed with the result',
    async (mode) => {
      const h = harness()
      h.refresh.mockRejectedValue(
        new XrpcError(500, 'InternalServerError', 'boom'),
      )

      const outcome =
        mode === 'remove'
          ? await h.remove().catch((error: unknown) => error)
          : await h.restore
              .submit({ subject: SUBJECT })
              .catch((error: unknown) => error)

      expect(outcome).toStrictEqual({
        code: 'AppliedRefreshFailed',
        result: RESULT,
      })
    },
  )
})

describe('community action conflicts', () => {
  it('B5: StateConflict re-reads the state and the next submit sends the fresh version with a new key', async () => {
    const h = harness()
    h.getCommunityState.mockResolvedValueOnce(STATE).mockResolvedValue(STATE_8)
    h.removeComment.mockRejectedValueOnce(
      new XrpcError(409, 'StateConflict', 'state changed'),
    )

    const first = await h.remove().catch((error: unknown) => error)
    expect(first).toStrictEqual({ code: 'StateConflict', state: STATE_8 })

    await h.remove().catch(() => undefined)
    const second = h.removeComment.mock.calls[1]?.[0]
    expect(second?.expectedVersion).toBe(8)
    expect(second?.idempotencyKey).not.toBe(KEY_A)
    expect(h.getCommunityState).toHaveBeenCalledTimes(2)
  })

  it('B5: a change after the conflict re-read raises a second StateConflict at the next submit', async () => {
    const h = harness()
    h.getCommunityState.mockResolvedValueOnce(STATE).mockResolvedValue(STATE_8)
    h.removeComment
      .mockRejectedValueOnce(new XrpcError(409, 'StateConflict', 'changed'))
      .mockRejectedValueOnce(new XrpcError(409, 'StateConflict', 'changed'))

    await h.remove().catch(() => undefined)
    const second = await h.remove().catch((error: unknown) => error)

    expect(second).toStrictEqual({ code: 'StateConflict', state: STATE_8 })
    expect(
      h.removeComment.mock.calls.map(([input]) => input.expectedVersion),
    ).toEqual([7, 8])
    expect(h.getCommunityState).toHaveBeenCalledTimes(3)
  })

  it('B5: IdempotencyConflict resolves IdempotencyConflict and the next submit uses a new key', async () => {
    const h = harness()
    h.removeComment.mockRejectedValueOnce(
      new XrpcError(409, 'IdempotencyConflict', 'key reused'),
    )

    const first = await h.remove().catch((error: unknown) => error)
    expect(first).toStrictEqual({ code: 'IdempotencyConflict' })

    await h.remove().catch(() => undefined)
    expect(
      h.removeComment.mock.calls.map(([input]) => input.idempotencyKey),
    ).toEqual([KEY_A, KEY_B])
  })

  it('B5: a failed re-read after StateConflict is retried as a read that resolves StateConflict, without resending', async () => {
    const h = harness()
    h.getCommunityState
      .mockResolvedValueOnce(STATE)
      .mockRejectedValueOnce(
        new XrpcError(500, 'InternalServerError', 'read failed'),
      )
      .mockResolvedValueOnce(STATE_8)
    h.removeComment.mockRejectedValueOnce(
      new XrpcError(409, 'StateConflict', 'state changed'),
    )

    const first = await h.remove().catch((error: unknown) => error)
    expect(first).toStrictEqual({
      code: 'StateReadFailed',
      errorName: 'InternalServerError',
    })

    const retried = await h.removal.retry().catch((error: unknown) => error)

    expect(retried).toStrictEqual({ code: 'StateConflict', state: STATE_8 })
    expect(h.getCommunityState).toHaveBeenCalledTimes(3)
    expect(h.removeComment).toHaveBeenCalledTimes(1)
  })
})

describe('community action retry', () => {
  it('B6: an InvalidSubject state read is SubjectGone with no retry and no procedure sent', async () => {
    const h = harness()
    h.getCommunityState.mockRejectedValueOnce(
      new XrpcError(400, 'InvalidSubject', 'not indexed'),
    )

    const first = await h.remove().catch((error: unknown) => error)
    expect(first).toStrictEqual({
      code: 'SubjectGone',
      errorName: 'InvalidSubject',
    })

    const retried = await h.removal.retry().catch((error: unknown) => error)
    expect(retried).toStrictEqual({
      code: 'ActionFailed',
      errorName: 'NothingToRetry',
    })
    expect(h.getCommunityState).toHaveBeenCalledTimes(1)
    expect(h.removeComment).not.toHaveBeenCalled()
  })

  it('B6: retry after Temporary replays the identical input without reading state again', async () => {
    const h = harness()
    h.removeComment.mockRejectedValueOnce(
      new XrpcError(503, 'ModerationUnavailable', 'try later'),
    )

    const first = await h
      .remove('Off-topic link')
      .catch((error: unknown) => error)
    expect(first).toStrictEqual({
      code: 'Temporary',
      errorName: 'ModerationUnavailable',
    })

    const retried = await h.removal.retry().catch((error: unknown) => error)

    expect(retried).toStrictEqual({
      code: 'Applied',
      item: ITEM,
      result: RESULT,
    })
    const sent = {
      subject: URI,
      code: 'spam',
      reason: 'Off-topic link',
      expectedVersion: 7,
      idempotencyKey: KEY_A,
    }
    expect(h.removeComment.mock.calls).toStrictEqual([[sent], [sent]])
    expect(h.getCommunityState).toHaveBeenCalledTimes(1)
  })

  it('B6: retry after StateReadFailed reads state, then sends the procedure', async () => {
    const h = harness()
    h.getCommunityState.mockRejectedValueOnce(
      new XrpcError(500, 'InternalServerError', 'read failed'),
    )

    const first = await h.remove().catch((error: unknown) => error)
    expect(first).toStrictEqual({
      code: 'StateReadFailed',
      errorName: 'InternalServerError',
    })
    expect(h.removeComment).not.toHaveBeenCalled()

    const retried = await h.removal.retry().catch((error: unknown) => error)

    expect(retried).toStrictEqual({
      code: 'Applied',
      item: ITEM,
      result: RESULT,
    })
    expect(h.getCommunityState).toHaveBeenCalledTimes(2)
    expect(h.removeComment.mock.calls[0]?.[0]?.expectedVersion).toBe(7)
    expect(h.getCommunityState.mock.invocationCallOrder[1]).toBeLessThan(
      firstCallOrder(h.removeComment),
    )
  })
})

const MAX_MESSAGE = 'é'.repeat(1000)
const OVER_MESSAGE = 'é'.repeat(1001)

describe('community action classification', () => {
  it.each<{
    label: string
    stateError?: unknown
    procedureError?: unknown
    refreshError?: unknown
    message?: string
    expected: CommunityActionOutcome<Item>
    sent: number
  }>([
    {
      label: 'ModerationUnavailable',
      procedureError: new XrpcError(500, 'ModerationUnavailable', 'x'),
      expected: { code: 'Temporary', errorName: 'ModerationUnavailable' },
      sent: 1,
    },
    {
      label: 'status 502',
      procedureError: new XrpcError(502, 'BadGateway', 'x'),
      expected: { code: 'Temporary', errorName: 'BadGateway' },
      sent: 1,
    },
    {
      label: 'status 503',
      procedureError: new XrpcError(503, 'ServiceUnavailable', 'x'),
      expected: { code: 'Temporary', errorName: 'ServiceUnavailable' },
      sent: 1,
    },
    {
      label: 'status 504',
      procedureError: new XrpcError(504, 'GatewayTimeout', 'x'),
      expected: { code: 'Temporary', errorName: 'GatewayTimeout' },
      sent: 1,
    },
    {
      label: 'network TypeError',
      procedureError: new TypeError('Failed to fetch'),
      expected: { code: 'Temporary', errorName: 'TypeError' },
      sent: 1,
    },
    {
      label: 'RateLimitExceeded',
      procedureError: new XrpcError(400, 'RateLimitExceeded', 'x'),
      expected: { code: 'RateLimited', errorName: 'RateLimitExceeded' },
      sent: 1,
    },
    {
      label: 'status 429',
      procedureError: new XrpcError(429, 'TooManyRequests', 'x'),
      expected: { code: 'RateLimited', errorName: 'TooManyRequests' },
      sent: 1,
    },
    {
      label: 'Forbidden from the procedure',
      procedureError: new XrpcError(403, 'Forbidden', 'x'),
      expected: { code: 'PermissionLost', errorName: 'Forbidden', item: ITEM },
      sent: 1,
    },
    {
      label: 'Forbidden from the state read',
      stateError: new XrpcError(403, 'Forbidden', 'x'),
      expected: { code: 'PermissionLost', errorName: 'Forbidden', item: ITEM },
      sent: 0,
    },
    {
      label: 'Forbidden with a failing refresh',
      procedureError: new XrpcError(403, 'Forbidden', 'x'),
      refreshError: new XrpcError(500, 'InternalServerError', 'x'),
      expected: { code: 'PermissionLost', errorName: 'Forbidden' },
      sent: 1,
    },
    {
      label: 'CommentNotFound',
      procedureError: new XrpcError(404, 'CommentNotFound', 'x'),
      expected: { code: 'SubjectGone', errorName: 'CommentNotFound' },
      sent: 1,
    },
    {
      label: 'expired session from the procedure',
      procedureError: new XrpcError(401, 'AuthRequired', 'x'),
      expected: { code: 'SessionExpired', errorName: 'AuthRequired' },
      sent: 1,
    },
    {
      label: 'expired session from the state read',
      stateError: new XrpcError(401, 'AuthRequired', 'x'),
      expected: { code: 'SessionExpired', errorName: 'AuthRequired' },
      sent: 0,
    },
    {
      label: 'unknown XrpcError',
      procedureError: new XrpcError(400, 'InvalidRequest', 'x'),
      expected: { code: 'ActionFailed', errorName: 'InvalidRequest' },
      sent: 1,
    },
    {
      label: '1000 combining graphemes',
      message: MAX_MESSAGE,
      expected: { code: 'Applied', item: ITEM, result: RESULT },
      sent: 1,
    },
    {
      label: '1001 combining graphemes',
      message: OVER_MESSAGE,
      expected: { code: 'MessageTooLong' },
      sent: 0,
    },
  ])(
    'B7: $label classifies as $expected.code',
    async ({
      stateError,
      procedureError,
      refreshError,
      message,
      expected,
      sent,
    }) => {
      const h = harness()
      if (stateError) h.getCommunityState.mockRejectedValueOnce(stateError)
      if (procedureError) h.removeComment.mockRejectedValueOnce(procedureError)
      if (refreshError) h.refresh.mockRejectedValueOnce(refreshError)

      const outcome = await h.remove(message).catch((error: unknown) => error)

      expect(outcome).toStrictEqual(expected)
      expect(h.removeComment).toHaveBeenCalledTimes(sent)
      if (message !== undefined && sent > 0) {
        expect(h.removeComment.mock.calls[0]?.[0]?.reason).toBe(message)
      }
    },
  )
})

function secretError(status: number, name: string) {
  return new XrpcError(
    status,
    name,
    `${name} for ${SECRET_DID}: ${SECRET_MESSAGE}`,
  )
}

describe('community action logging', () => {
  it.each<{
    label: string
    stateError?: unknown
    procedureError?: unknown
    refreshError?: unknown
    logged: [string, string][]
  }>([
    {
      label: 'state read failure',
      stateError: secretError(500, 'InternalServerError'),
      logged: [
        ['Community moderation state read failed', 'InternalServerError'],
      ],
    },
    {
      label: 'Temporary procedure failure',
      procedureError: secretError(503, 'ModerationUnavailable'),
      logged: [['Community moderation action failed', 'ModerationUnavailable']],
    },
    {
      label: 'unknown procedure failure',
      procedureError: secretError(400, 'InvalidRequest'),
      logged: [['Community moderation action failed', 'InvalidRequest']],
    },
    {
      label: 'refresh failure after success',
      refreshError: secretError(500, 'InternalServerError'),
      logged: [
        ['Community moderation item refresh failed', 'InternalServerError'],
      ],
    },
    {
      label: 'refresh failure after Forbidden',
      procedureError: secretError(403, 'Forbidden'),
      refreshError: secretError(502, 'UpstreamFailure'),
      logged: [
        ['Community moderation action failed', 'Forbidden'],
        ['Community moderation item refresh failed', 'UpstreamFailure'],
      ],
    },
    {
      label: 'SessionExpired',
      procedureError: secretError(401, 'AuthRequired'),
      logged: [],
    },
    {
      label: 'StateConflict',
      procedureError: secretError(409, 'StateConflict'),
      logged: [],
    },
    {
      label: 'IdempotencyConflict',
      procedureError: secretError(409, 'IdempotencyConflict'),
      logged: [],
    },
  ])(
    'B8: $label logs only the literal context and error name',
    async ({ stateError, procedureError, refreshError, logged }) => {
      const consoleSpies = (
        ['error', 'warn', 'info', 'log', 'debug'] as const
      ).map((method) => vi.spyOn(console, method).mockImplementation(() => {}))
      const h = harness()
      if (stateError) h.getCommunityState.mockRejectedValueOnce(stateError)
      if (procedureError) h.removeComment.mockRejectedValueOnce(procedureError)
      if (refreshError) h.refresh.mockRejectedValueOnce(refreshError)

      const outcome = await h
        .remove(SECRET_MESSAGE)
        .catch((error: unknown) => error)

      expect(logError.mock.calls).toStrictEqual(logged)
      expect(outcome).not.toBeInstanceOf(Error)
      expect(logWarn).not.toHaveBeenCalled()
      const printed = JSON.stringify(
        consoleSpies.flatMap((spy) => spy.mock.calls),
      )
      expect(printed).not.toContain(SECRET_DID)
      expect(printed).not.toContain(SECRET_MESSAGE)
    },
  )
})

const AUTHOR = 'did:plc:author' as DID
const COMMUNITY = 'did:plc:community' as DID
const ACCOUNT_STATE: CommunityModerationState = {
  community: COMMUNITY,
  subject: AUTHOR,
  kind: 'account',
  version: 7,
}
const ACCOUNT_STATE_9: CommunityModerationState = {
  community: COMMUNITY,
  subject: AUTHOR,
  kind: 'account',
  version: 9,
}
const BAN_RESULT: CommunityContentMutationOutput = {
  uri: 'at://did:plc:community/social.coves.community.ban/ban1' as AtUri,
  version: 8,
  actionId: 'action-ban',
  alreadyApplied: false,
}
const BAN_RESULT_ALREADY: CommunityContentMutationOutput = {
  uri: 'at://did:plc:community/social.coves.community.ban/ban1' as AtUri,
  version: 7,
  alreadyApplied: true,
}
const POST_ITEM: Item = {
  uri: POST_URI,
  viewer: { communityModeration: ['remove'] },
}

function banHarness() {
  const getCommunityState = vi.fn(
    async (
      _params: GetCommunityStateParams,
    ): Promise<CommunityModerationState> => ACCOUNT_STATE,
  )
  const banAccount = vi.fn(
    async (
      _input: CommunityBanAccountInput,
    ): Promise<CommunityContentMutationOutput> => BAN_RESULT,
  )
  const refresh = vi.fn(
    async (_subject: CommunityActionSubject): Promise<Item> => POST_ITEM,
  )
  const submission = createCommunityBanSubmission<Item>({
    api: { getCommunityState, banAccount },
    refresh,
  })
  return {
    getCommunityState,
    banAccount,
    refresh,
    submission,
    ban: (overrides: Partial<CommunityBanForm> = {}) =>
      submission.submit({
        account: { did: AUTHOR, community: COMMUNITY },
        item: POST_SUBJECT,
        reason: 'Spam links',
        duration: '7d',
        ...overrides,
      }),
    sent: () => banAccount.mock.calls.map(([input]) => input),
  }
}

function expiry(input: CommunityBanAccountInput | undefined) {
  return input?.expiresAt === undefined
    ? undefined
    : new Date(input.expiresAt).toISOString()
}

describe('community ban', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-28T12:00:00.000Z'))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  describe('request', () => {
    it('B2: reads the account state, sends banAccount with a 7-day expiry from submit time and resolves Applied with the refreshed item', async () => {
      vi.setSystemTime(new Date('2026-11-28T10:00:00.000Z'))
      const h = banHarness()
      vi.setSystemTime(new Date('2026-11-28T12:00:00.000Z'))

      const outcome = await h.ban().catch((error: unknown) => error)

      expect(h.getCommunityState.mock.calls).toEqual([
        [{ subject: AUTHOR, community: COMMUNITY }],
      ])
      expect(h.sent()).toStrictEqual([
        {
          community: COMMUNITY,
          subject: AUTHOR,
          reason: 'Spam links',
          expiresAt: expect.any(String),
          expectedVersion: 7,
          idempotencyKey: KEY_A,
        },
      ])
      expect(expiry(h.sent()[0])).toBe('2026-12-05T12:00:00.000Z')
      expect(outcome).toStrictEqual({
        code: 'Applied',
        item: POST_ITEM,
        result: BAN_RESULT,
      })
      expect(h.refresh.mock.calls).toEqual([[POST_SUBJECT]])
    })

    it('B2: a second submit uses a different idempotency key', async () => {
      const h = banHarness()

      await h.ban().catch(() => undefined)
      await h.ban().catch(() => undefined)

      expect(h.sent().map((input) => input.idempotencyKey)).toEqual([
        KEY_A,
        KEY_B,
      ])
    })
  })

  describe('durations and reason', () => {
    it.each([
      { duration: '3d', expiresAt: '2026-12-01T12:00:00.000Z' },
      { duration: '30d', expiresAt: '2026-12-28T12:00:00.000Z' },
      { duration: '90d', expiresAt: '2027-02-26T12:00:00.000Z' },
      { duration: '365d', expiresAt: '2027-11-28T12:00:00.000Z' },
    ] as const)(
      'B3: $duration expires at $expiresAt',
      async ({ duration, expiresAt }) => {
        const h = banHarness()

        await h.ban({ duration }).catch(() => undefined)

        expect(h.sent()).toHaveLength(1)
        expect(expiry(h.sent()[0])).toBe(expiresAt)
      },
    )

    it('B3: permanent omits expiresAt', async () => {
      const h = banHarness()

      await h.ban({ duration: 'permanent' }).catch(() => undefined)

      expect(h.sent()).toHaveLength(1)
      expect(h.sent()[0]).not.toHaveProperty('expiresAt')
    })

    it.each([
      { label: 'empty', reason: '' },
      { label: 'whitespace', reason: '   ' },
    ])('B3: a $label reason omits reason', async ({ reason }) => {
      const h = banHarness()

      await h.ban({ reason }).catch(() => undefined)

      expect(h.sent()).toHaveLength(1)
      expect(h.sent()[0]).not.toHaveProperty('reason')
    })

    it('B3: the reason is trimmed', async () => {
      const h = banHarness()

      await h.ban({ reason: ' x ' }).catch(() => undefined)

      expect(h.sent().map((input) => input.reason)).toEqual(['x'])
    })

    it('B3: a reason under 2000 graphemes but over 20000 UTF-8 bytes resolves MessageTooLong without sending', async () => {
      const h = banHarness()
      // A ZWJ family emoji is one grapheme of 25 UTF-8 bytes.
      const reason = '👨‍👩‍👧‍👦'.repeat(1000)
      expect(countBanReasonGraphemes(reason)).toBe(1000)
      expect(new TextEncoder().encode(reason).length).toBeGreaterThan(20000)

      const outcome = await h.ban({ reason }).catch((error: unknown) => error)

      expect(outcome).toStrictEqual({ code: 'MessageTooLong' })
      expect(h.getCommunityState).not.toHaveBeenCalled()
      expect(h.sent()).toHaveLength(0)
    })
  })

  describe('outcomes', () => {
    it('B4: SubjectHoldsRole resolves SubjectHoldsRole without refreshing', async () => {
      const h = banHarness()
      h.banAccount.mockRejectedValueOnce(
        new XrpcError(400, 'SubjectHoldsRole', 'holds a role'),
      )

      const outcome = await h.ban().catch((error: unknown) => error)

      expect(outcome).toMatchObject({ code: 'SubjectHoldsRole' })
      expect(h.refresh).not.toHaveBeenCalled()
    })

    it('B4: StateConflict re-reads the account state and the next submit sends its version with a new key', async () => {
      const h = banHarness()
      h.getCommunityState
        .mockResolvedValueOnce(ACCOUNT_STATE)
        .mockResolvedValue(ACCOUNT_STATE_9)
      h.banAccount.mockRejectedValueOnce(
        new XrpcError(409, 'StateConflict', 'state changed'),
      )

      const first = await h.ban().catch((error: unknown) => error)

      expect(first).toStrictEqual({
        code: 'StateConflict',
        state: ACCOUNT_STATE_9,
      })
      expect(h.getCommunityState.mock.calls).toEqual([
        [{ subject: AUTHOR, community: COMMUNITY }],
        [{ subject: AUTHOR, community: COMMUNITY }],
      ])

      await h.ban().catch(() => undefined)

      expect(
        h.sent().map(({ expectedVersion, idempotencyKey }) => ({
          expectedVersion,
          idempotencyKey,
        })),
      ).toEqual([
        { expectedVersion: 7, idempotencyKey: KEY_A },
        { expectedVersion: 9, idempotencyKey: KEY_B },
      ])
    })

    it('B4: IdempotencyConflict resolves IdempotencyConflict and the next submit uses a new key', async () => {
      const h = banHarness()
      h.banAccount.mockRejectedValueOnce(
        new XrpcError(409, 'IdempotencyConflict', 'key reused'),
      )

      const first = await h.ban().catch((error: unknown) => error)
      expect(first).toStrictEqual({ code: 'IdempotencyConflict' })

      await h.ban().catch(() => undefined)
      expect(h.sent().map((input) => input.idempotencyKey)).toEqual([
        KEY_A,
        KEY_B,
      ])
    })

    it('B4: retry after ModerationUnavailable resends the identical input an hour later', async () => {
      const h = banHarness()
      h.banAccount.mockRejectedValueOnce(
        new XrpcError(503, 'ModerationUnavailable', 'try later'),
      )

      const first = await h.ban().catch((error: unknown) => error)
      expect(first).toStrictEqual({
        code: 'Temporary',
        errorName: 'ModerationUnavailable',
      })

      vi.setSystemTime(new Date('2026-11-28T13:00:00.000Z'))
      const retried = await h.submission
        .retry()
        .catch((error: unknown) => error)

      expect(retried).toStrictEqual({
        code: 'Applied',
        item: POST_ITEM,
        result: BAN_RESULT,
      })
      const [firstSent, retrySent] = h.sent()
      expect(retrySent).toStrictEqual(firstSent)
      expect(retrySent?.idempotencyKey).toBe(KEY_A)
      expect(expiry(retrySent)).toBe('2026-12-05T12:00:00.000Z')
      expect(h.getCommunityState).toHaveBeenCalledTimes(1)
    })

    it.each<{
      label: string
      error?: unknown
      result?: CommunityContentMutationOutput
      expected: CommunityActionOutcome<Item>
    }>([
      {
        label: 'RateLimitExceeded',
        error: new XrpcError(400, 'RateLimitExceeded', 'x'),
        expected: { code: 'RateLimited', errorName: 'RateLimitExceeded' },
      },
      {
        label: 'Forbidden',
        error: new XrpcError(403, 'Forbidden', 'x'),
        expected: {
          code: 'PermissionLost',
          errorName: 'Forbidden',
          item: POST_ITEM,
        },
      },
      {
        label: 'alreadyApplied',
        result: BAN_RESULT_ALREADY,
        expected: {
          code: 'AlreadyApplied',
          item: POST_ITEM,
          result: BAN_RESULT_ALREADY,
        },
      },
    ])(
      'B4: $label resolves $expected.code',
      async ({ error, result, expected }) => {
        const h = banHarness()
        if (error) h.banAccount.mockRejectedValueOnce(error)
        if (result) h.banAccount.mockResolvedValueOnce(result)

        const outcome = await h.ban().catch((caught: unknown) => caught)

        expect(outcome).toStrictEqual(expected)
        expect(h.refresh.mock.calls).toEqual(
          expected.code === 'RateLimited' ? [] : [[POST_SUBJECT]],
        )
      },
    )
  })
})

const UNBAN_RESULT: CommunityContentMutationOutput = {
  uri: 'at://did:plc:community/social.coves.community.ban/ban1' as AtUri,
  version: 8,
  actionId: 'action-unban',
  alreadyApplied: false,
}
const UNBAN_RESULT_ALREADY: CommunityContentMutationOutput = {
  uri: 'at://did:plc:community/social.coves.community.ban/ban1' as AtUri,
  version: 7,
  alreadyApplied: true,
}

function unbanHarness() {
  const getCommunityState = vi.fn(
    async (
      _params: GetCommunityStateParams,
    ): Promise<CommunityModerationState> => ACCOUNT_STATE,
  )
  const unbanAccount = vi.fn(
    async (
      _input: CommunityUnbanAccountInput,
    ): Promise<CommunityContentMutationOutput> => UNBAN_RESULT,
  )
  const submission = createCommunityUnbanSubmission({
    api: { getCommunityState, unbanAccount },
  })
  return {
    getCommunityState,
    unbanAccount,
    submission,
    unban: () =>
      submission.submit({ account: { did: AUTHOR, community: COMMUNITY } }),
    sent: () => unbanAccount.mock.calls.map(([input]) => input),
  }
}

describe('community unban', () => {
  describe('request', () => {
    it.each([
      { label: 'a fresh unban', result: UNBAN_RESULT, code: 'Applied' },
      {
        label: 'an account that was not banned',
        result: UNBAN_RESULT_ALREADY,
        code: 'AlreadyApplied',
      },
    ])(
      'U5a: $label reads the account state, sends unbanAccount with its version and a fresh key, and resolves $code',
      async ({ result, code }) => {
        const h = unbanHarness()
        h.unbanAccount.mockResolvedValueOnce(result)

        const outcome = await h.unban().catch((error: unknown) => error)

        expect(h.getCommunityState.mock.calls).toEqual([
          [{ subject: AUTHOR, community: COMMUNITY }],
        ])
        expect(h.sent()).toStrictEqual([
          {
            community: COMMUNITY,
            subject: AUTHOR,
            expectedVersion: 7,
            idempotencyKey: KEY_A,
          },
        ])
        expect(outcome).toMatchObject({ code, result })
      },
    )
  })

  describe('recovery', () => {
    it('U5a: retry after ModerationUnavailable resends the identical input', async () => {
      const h = unbanHarness()
      h.unbanAccount.mockRejectedValueOnce(
        new XrpcError(503, 'ModerationUnavailable', 'try later'),
      )

      const first = await h.unban().catch((error: unknown) => error)
      expect(first).toStrictEqual({
        code: 'Temporary',
        errorName: 'ModerationUnavailable',
      })

      const retried = await h.submission
        .retry()
        .catch((error: unknown) => error)

      expect(retried).toMatchObject({ code: 'Applied', result: UNBAN_RESULT })
      expect(h.sent()).toStrictEqual([
        {
          community: COMMUNITY,
          subject: AUTHOR,
          expectedVersion: 7,
          idempotencyKey: KEY_A,
        },
        {
          community: COMMUNITY,
          subject: AUTHOR,
          expectedVersion: 7,
          idempotencyKey: KEY_A,
        },
      ])
    })

    it('U5a: after StateConflict the next submit re-reads the state and sends its version with a new key', async () => {
      const h = unbanHarness()
      h.getCommunityState
        .mockResolvedValueOnce(ACCOUNT_STATE)
        .mockResolvedValue(ACCOUNT_STATE_9)
      h.unbanAccount.mockRejectedValueOnce(
        new XrpcError(409, 'StateConflict', 'state changed'),
      )

      const first = await h.unban().catch((error: unknown) => error)
      expect(first).toMatchObject({ code: 'StateConflict' })

      await h.unban().catch(() => undefined)

      expect(
        h.sent().map(({ expectedVersion, idempotencyKey }) => ({
          expectedVersion,
          idempotencyKey,
        })),
      ).toEqual([
        { expectedVersion: 7, idempotencyKey: KEY_A },
        { expectedVersion: 9, idempotencyKey: KEY_B },
      ])
    })

    it('U5a: after IdempotencyConflict the next submit uses a new key', async () => {
      const h = unbanHarness()
      h.unbanAccount.mockRejectedValueOnce(
        new XrpcError(409, 'IdempotencyConflict', 'key reused'),
      )

      const first = await h.unban().catch((error: unknown) => error)
      expect(first).toStrictEqual({ code: 'IdempotencyConflict' })

      await h.unban().catch(() => undefined)

      expect(h.sent().map((input) => input.idempotencyKey)).toEqual([
        KEY_A,
        KEY_B,
      ])
    })
  })
})

const BOB = 'did:plc:bob' as DID
const VIEWER = 'did:plc:viewer' as DID
const ROSTER_STATE: CommunityModerationState = {
  community: COMMUNITY,
  subject: COMMUNITY,
  kind: 'roster',
  version: 7,
  roster: {
    owner: { did: 'did:plc:alice' as DID },
    moderators: [{ did: BOB }, { did: VIEWER }],
  },
}
const ROSTER_STATE_8: CommunityModerationState = {
  community: COMMUNITY,
  subject: COMMUNITY,
  kind: 'roster',
  version: 8,
  roster: {
    owner: { did: 'did:plc:alice' as DID },
    moderators: [{ did: BOB }, { did: VIEWER }],
  },
}
const REMOVAL_RESULT: CommunityRosterMutationOutput = {
  community: COMMUNITY,
  subject: BOB,
  version: 8,
}
const RESIGNATION_RESULT: CommunityRosterMutationOutput = {
  community: COMMUNITY,
  subject: VIEWER,
  version: 8,
}

function moderatorRemovalHarness() {
  const getCommunityState = vi.fn(
    async (
      _params: GetCommunityStateParams,
    ): Promise<CommunityModerationState> => ROSTER_STATE,
  )
  const removeModerator = vi.fn(
    async (
      _input: CommunityRemoveModeratorInput,
    ): Promise<CommunityRosterMutationOutput> => REMOVAL_RESULT,
  )
  const submission = createCommunityModeratorRemovalSubmission({
    api: { getCommunityState, removeModerator },
  })
  return {
    getCommunityState,
    removeModerator,
    submission,
    remove: () => submission.submit({ community: COMMUNITY, subject: BOB }),
    sent: () => removeModerator.mock.calls.map(([input]) => input),
  }
}

function resignationHarness() {
  const getCommunityState = vi.fn(
    async (
      _params: GetCommunityStateParams,
    ): Promise<CommunityModerationState> => ROSTER_STATE,
  )
  const resignModerator = vi.fn(
    async (
      _input: CommunityResignModeratorInput,
    ): Promise<CommunityRosterMutationOutput> => RESIGNATION_RESULT,
  )
  const submission = createCommunityResignationSubmission({
    api: { getCommunityState, resignModerator },
  })
  return {
    getCommunityState,
    resignModerator,
    submission,
    resign: () => submission.submit({ community: COMMUNITY }),
    sent: () => resignModerator.mock.calls.map(([input]) => input),
  }
}

describe('community moderator removal', () => {
  it('N1: reads the roster state, sends removeModerator with its version and a fresh key, and resolves Applied', async () => {
    const h = moderatorRemovalHarness()

    const outcome = await h.remove().catch((error: unknown) => error)

    expect(outcome).toMatchObject({ code: 'Applied', result: REMOVAL_RESULT })
    expect(h.getCommunityState.mock.calls).toEqual([
      [{ subject: COMMUNITY, community: COMMUNITY }],
    ])
    expect(h.sent()).toStrictEqual([
      {
        community: COMMUNITY,
        subject: BOB,
        expectedVersion: 7,
        idempotencyKey: KEY_A,
      },
    ])
  })

  it('N4: after StateConflict the outcome carries the re-read state and the next submit sends its version with a new key', async () => {
    const h = moderatorRemovalHarness()
    h.getCommunityState
      .mockResolvedValueOnce(ROSTER_STATE)
      .mockResolvedValue(ROSTER_STATE_8)
    h.removeModerator.mockRejectedValueOnce(
      new XrpcError(409, 'StateConflict', 'state changed'),
    )

    const first = await h.remove().catch((error: unknown) => error)
    expect(first).toStrictEqual({
      code: 'StateConflict',
      state: ROSTER_STATE_8,
    })

    await h.remove().catch(() => undefined)

    expect(
      h.sent().map(({ expectedVersion, idempotencyKey }) => ({
        expectedVersion,
        idempotencyKey,
      })),
    ).toEqual([
      { expectedVersion: 7, idempotencyKey: KEY_A },
      { expectedVersion: 8, idempotencyKey: KEY_B },
    ])
  })

  it('N4: after IdempotencyConflict the next submit uses a new key', async () => {
    const h = moderatorRemovalHarness()
    h.removeModerator.mockRejectedValueOnce(
      new XrpcError(409, 'IdempotencyConflict', 'key reused'),
    )

    const first = await h.remove().catch((error: unknown) => error)
    expect(first).toStrictEqual({ code: 'IdempotencyConflict' })

    await h.remove().catch(() => undefined)

    expect(h.sent().map((input) => input.idempotencyKey)).toEqual([
      KEY_A,
      KEY_B,
    ])
  })

  it('N4: retry after ModerationUnavailable resends the identical input', async () => {
    const h = moderatorRemovalHarness()
    h.removeModerator.mockRejectedValueOnce(
      new XrpcError(503, 'ModerationUnavailable', 'try later'),
    )

    const first = await h.remove().catch((error: unknown) => error)
    expect(first).toStrictEqual({
      code: 'Temporary',
      errorName: 'ModerationUnavailable',
    })

    const retried = await h.submission.retry().catch((error: unknown) => error)

    expect(retried).toMatchObject({ code: 'Applied', result: REMOVAL_RESULT })
    expect(h.sent()).toStrictEqual([
      {
        community: COMMUNITY,
        subject: BOB,
        expectedVersion: 7,
        idempotencyKey: KEY_A,
      },
      {
        community: COMMUNITY,
        subject: BOB,
        expectedVersion: 7,
        idempotencyKey: KEY_A,
      },
    ])
  })
})

describe('community resignation', () => {
  it('N2: reads the roster state, sends resignModerator with its version and a fresh key, and resolves Applied', async () => {
    const h = resignationHarness()

    const outcome = await h.resign().catch((error: unknown) => error)

    expect(outcome).toMatchObject({
      code: 'Applied',
      result: RESIGNATION_RESULT,
    })
    expect(h.getCommunityState.mock.calls).toEqual([
      [{ subject: COMMUNITY, community: COMMUNITY }],
    ])
    expect(h.sent()).toStrictEqual([
      { community: COMMUNITY, expectedVersion: 7, idempotencyKey: KEY_A },
    ])
  })

  it('N4: after StateConflict the outcome carries the re-read state and the next submit sends its version with a new key', async () => {
    const h = resignationHarness()
    h.getCommunityState
      .mockResolvedValueOnce(ROSTER_STATE)
      .mockResolvedValue(ROSTER_STATE_8)
    h.resignModerator.mockRejectedValueOnce(
      new XrpcError(409, 'StateConflict', 'state changed'),
    )

    const first = await h.resign().catch((error: unknown) => error)
    expect(first).toStrictEqual({
      code: 'StateConflict',
      state: ROSTER_STATE_8,
    })

    await h.resign().catch(() => undefined)

    expect(h.sent()).toStrictEqual([
      { community: COMMUNITY, expectedVersion: 7, idempotencyKey: KEY_A },
      { community: COMMUNITY, expectedVersion: 8, idempotencyKey: KEY_B },
    ])
  })

  it('N4: retry after ModerationUnavailable resends the identical input', async () => {
    const h = resignationHarness()
    h.resignModerator.mockRejectedValueOnce(
      new XrpcError(503, 'ModerationUnavailable', 'try later'),
    )

    const first = await h.resign().catch((error: unknown) => error)
    expect(first).toStrictEqual({
      code: 'Temporary',
      errorName: 'ModerationUnavailable',
    })

    const retried = await h.submission.retry().catch((error: unknown) => error)

    expect(retried).toMatchObject({
      code: 'Applied',
      result: RESIGNATION_RESULT,
    })
    expect(h.sent()).toStrictEqual([
      { community: COMMUNITY, expectedVersion: 7, idempotencyKey: KEY_A },
      { community: COMMUNITY, expectedVersion: 7, idempotencyKey: KEY_A },
    ])
  })
})

describe('community roster role errors', () => {
  it.each([
    {
      label: 'removeModerator CannotRemoveOwner',
      action: 'remove',
      error: new XrpcError(400, 'CannotRemoveOwner', 'owner'),
      code: 'CannotRemoveOwner',
    },
    {
      label: 'removeModerator RoleNotFound',
      action: 'remove',
      error: new XrpcError(400, 'RoleNotFound', 'no role'),
      code: 'RoleNotFound',
    },
    {
      label: 'resignModerator OwnerMustTransfer',
      action: 'resign',
      error: new XrpcError(400, 'OwnerMustTransfer', 'owner'),
      code: 'OwnerMustTransfer',
    },
    {
      label: 'resignModerator RoleNotFound',
      action: 'resign',
      error: new XrpcError(400, 'RoleNotFound', 'no role'),
      code: 'RoleNotFound',
    },
  ] as const)(
    'N3: $label resolves $code without logging an error',
    async ({ action, error, code }) => {
      let outcome: unknown
      if (action === 'remove') {
        const h = moderatorRemovalHarness()
        h.removeModerator.mockRejectedValueOnce(error)
        outcome = await h.remove().catch((caught: unknown) => caught)
      } else {
        const h = resignationHarness()
        h.resignModerator.mockRejectedValueOnce(error)
        outcome = await h.resign().catch((caught: unknown) => caught)
      }

      expect(outcome).toMatchObject({ code })
      expect(logError.mock.calls).toEqual([])
    },
  )
})

const DAVE = 'did:plc:dave' as DID
const INVITATION_RESULT: CommunityInvitationOutput = {
  invitation: {
    id: 'invitation-1',
    community: COMMUNITY,
    subject: DAVE,
    role: 'moderator',
    inviter: 'did:plc:alice' as DID,
    createdAt: '2026-11-28T12:00:00.000Z',
    expiresAt: '2026-12-05T12:00:00.000Z',
  },
  version: 8,
}
const OFFER_RESULT: CommunityInvitationOutput = {
  invitation: {
    id: 'invitation-2',
    community: COMMUNITY,
    subject: BOB,
    role: 'owner',
    inviter: 'did:plc:alice' as DID,
    createdAt: '2026-11-28T12:00:00.000Z',
    expiresAt: '2026-12-05T12:00:00.000Z',
  },
  version: 8,
}

function invitationHarness() {
  const getCommunityState = vi.fn(
    async (
      _params: GetCommunityStateParams,
    ): Promise<CommunityModerationState> => ROSTER_STATE,
  )
  const inviteModerator = vi.fn(
    async (
      _input: CommunityInvitationInput,
    ): Promise<CommunityInvitationOutput> => INVITATION_RESULT,
  )
  const submission = createCommunityInvitationSubmission({
    api: { getCommunityState, inviteModerator },
  })
  return {
    getCommunityState,
    inviteModerator,
    submission,
    invite: () =>
      submission.submit({ community: COMMUNITY, subject: 'dave.test' }),
    sent: () => inviteModerator.mock.calls.map(([input]) => input),
  }
}

const OTHER_VIEWER_INVITATION: ViewerInvitation = {
  invitation: {
    id: 'inv-other',
    community: 'did:plc:othercommunity' as DID,
    subject: DAVE,
    role: 'moderator',
    inviter: 'did:plc:carol' as DID,
    createdAt: '2026-11-27T12:00:00.000Z',
    expiresAt: '2026-12-04T12:00:00.000Z',
  },
  rosterVersion: 3,
}

function targetViewerInvitation(rosterVersion: number): ViewerInvitation {
  return {
    invitation: {
      id: 'inv-1',
      community: COMMUNITY,
      subject: DAVE,
      role: 'moderator',
      inviter: 'did:plc:alice' as DID,
      createdAt: '2026-11-28T12:00:00.000Z',
      expiresAt: '2026-12-05T12:00:00.000Z',
    },
    rosterVersion,
  }
}

const ACCEPT_RESULT: CommunityRosterMutationOutput = {
  community: COMMUNITY,
  subject: DAVE,
  version: 8,
}
const DECLINE_RESULT: DeclineInvitationOutput = { invitation: 'inv-1' }

function invitationAnswerHarness(answer: CommunityInvitationAnswer) {
  const listViewerInvitations = vi.fn(
    async (): Promise<ListViewerInvitationsOutput> => ({
      invitations: [OTHER_VIEWER_INVITATION, targetViewerInvitation(7)],
    }),
  )
  const acceptInvitation = vi.fn(
    async (
      _input: CommunityInvitationAnswerInput,
    ): Promise<CommunityRosterMutationOutput> => ACCEPT_RESULT,
  )
  const declineInvitation = vi.fn(
    async (
      _input: CommunityInvitationAnswerInput,
    ): Promise<DeclineInvitationOutput> => DECLINE_RESULT,
  )
  const submission = createCommunityInvitationAnswerSubmission({
    api: { listViewerInvitations, acceptInvitation, declineInvitation },
    answer,
  })
  const procedure = answer === 'accept' ? acceptInvitation : declineInvitation
  return {
    listViewerInvitations,
    acceptInvitation,
    declineInvitation,
    procedure,
    result: answer === 'accept' ? ACCEPT_RESULT : DECLINE_RESULT,
    submission,
    answer: () => submission.submit({ invitation: 'inv-1' }),
    sent: () => procedure.mock.calls.map(([input]) => input),
  }
}

function ownershipOfferHarness() {
  const getCommunityState = vi.fn(
    async (
      _params: GetCommunityStateParams,
    ): Promise<CommunityModerationState> => ROSTER_STATE,
  )
  const offerOwnership = vi.fn(
    async (
      _input: CommunityInvitationInput,
    ): Promise<CommunityInvitationOutput> => OFFER_RESULT,
  )
  const submission = createCommunityOwnershipOfferSubmission({
    api: { getCommunityState, offerOwnership },
  })
  return {
    getCommunityState,
    offerOwnership,
    submission,
    offer: () => submission.submit({ community: COMMUNITY, subject: BOB }),
    sent: () => offerOwnership.mock.calls.map(([input]) => input),
  }
}

describe('community moderator invitation', () => {
  it('N1: reads the roster state, sends inviteModerator with the typed subject, its version and a fresh key, and resolves Applied with the invitation', async () => {
    const h = invitationHarness()

    const outcome = await h.invite().catch((error: unknown) => error)

    expect(outcome).toMatchObject({
      code: 'Applied',
      result: INVITATION_RESULT,
    })
    expect(h.getCommunityState.mock.calls).toEqual([
      [{ subject: COMMUNITY, community: COMMUNITY }],
    ])
    expect(h.sent()).toStrictEqual([
      {
        community: COMMUNITY,
        subject: 'dave.test',
        expectedVersion: 7,
        idempotencyKey: KEY_A,
      },
    ])
  })

  it('N4: after StateConflict the outcome carries the re-read state and the next submit sends its version with a new key', async () => {
    const h = invitationHarness()
    h.getCommunityState
      .mockResolvedValueOnce(ROSTER_STATE)
      .mockResolvedValue(ROSTER_STATE_8)
    h.inviteModerator.mockRejectedValueOnce(
      new XrpcError(409, 'StateConflict', 'state changed'),
    )

    const first = await h.invite().catch((error: unknown) => error)
    expect(first).toStrictEqual({
      code: 'StateConflict',
      state: ROSTER_STATE_8,
    })

    await h.invite().catch(() => undefined)

    expect(
      h.sent().map(({ expectedVersion, idempotencyKey }) => ({
        expectedVersion,
        idempotencyKey,
      })),
    ).toEqual([
      { expectedVersion: 7, idempotencyKey: KEY_A },
      { expectedVersion: 8, idempotencyKey: KEY_B },
    ])
  })

  it('N4: after IdempotencyConflict the next submit uses a new key', async () => {
    const h = invitationHarness()
    h.inviteModerator.mockRejectedValueOnce(
      new XrpcError(409, 'IdempotencyConflict', 'key reused'),
    )

    const first = await h.invite().catch((error: unknown) => error)
    expect(first).toStrictEqual({ code: 'IdempotencyConflict' })

    await h.invite().catch(() => undefined)

    expect(h.sent().map((input) => input.idempotencyKey)).toEqual([
      KEY_A,
      KEY_B,
    ])
  })
})

describe('community ownership offer', () => {
  it('N2: reads the roster state, sends offerOwnership with its version and a fresh key, and resolves Applied with the invitation', async () => {
    const h = ownershipOfferHarness()

    const outcome = await h.offer().catch((error: unknown) => error)

    expect(outcome).toMatchObject({ code: 'Applied', result: OFFER_RESULT })
    expect(h.getCommunityState.mock.calls).toEqual([
      [{ subject: COMMUNITY, community: COMMUNITY }],
    ])
    expect(h.sent()).toStrictEqual([
      {
        community: COMMUNITY,
        subject: BOB,
        expectedVersion: 7,
        idempotencyKey: KEY_A,
      },
    ])
  })

  it('N4: retry after ModerationUnavailable resends the identical input', async () => {
    const h = ownershipOfferHarness()
    h.offerOwnership.mockRejectedValueOnce(
      new XrpcError(503, 'ModerationUnavailable', 'try later'),
    )

    const first = await h.offer().catch((error: unknown) => error)
    expect(first).toStrictEqual({
      code: 'Temporary',
      errorName: 'ModerationUnavailable',
    })

    const retried = await h.submission.retry().catch((error: unknown) => error)

    expect(retried).toMatchObject({ code: 'Applied', result: OFFER_RESULT })
    expect(h.sent()).toStrictEqual([
      {
        community: COMMUNITY,
        subject: BOB,
        expectedVersion: 7,
        idempotencyKey: KEY_A,
      },
      {
        community: COMMUNITY,
        subject: BOB,
        expectedVersion: 7,
        idempotencyKey: KEY_A,
      },
    ])
  })
})

describe('community invitee errors', () => {
  it.each([
    {
      label: 'inviteModerator AccountNotFound',
      action: 'invite',
      error: new XrpcError(404, 'AccountNotFound', 'no account'),
      code: 'AccountNotFound',
    },
    {
      label: 'inviteModerator InviteeHasRole',
      action: 'invite',
      error: new XrpcError(400, 'InviteeHasRole', 'has role'),
      code: 'InviteeHasRole',
    },
    {
      label: 'inviteModerator InviteeBanned',
      action: 'invite',
      error: new XrpcError(400, 'InviteeBanned', 'banned'),
      code: 'InviteeBanned',
    },
    {
      label: 'offerOwnership InviteeNotModerator',
      action: 'offer',
      error: new XrpcError(400, 'InviteeNotModerator', 'not a moderator'),
      code: 'InviteeNotModerator',
    },
    {
      label: 'offerOwnership InviteeHasRole',
      action: 'offer',
      error: new XrpcError(400, 'InviteeHasRole', 'already owner'),
      code: 'InviteeHasRole',
    },
  ] as const)(
    'N3: $label resolves $code without logging an error or re-reading the state',
    async ({ action, error, code }) => {
      let outcome: unknown
      let stateReads: unknown[]
      if (action === 'invite') {
        const h = invitationHarness()
        h.inviteModerator.mockRejectedValueOnce(error)
        outcome = await h.invite().catch((caught: unknown) => caught)
        stateReads = h.getCommunityState.mock.calls
      } else {
        const h = ownershipOfferHarness()
        h.offerOwnership.mockRejectedValueOnce(error)
        outcome = await h.offer().catch((caught: unknown) => caught)
        stateReads = h.getCommunityState.mock.calls
      }

      expect(outcome).toMatchObject({ code })
      expect(logError.mock.calls).toEqual([])
      expect(stateReads).toEqual([
        [{ subject: COMMUNITY, community: COMMUNITY }],
      ])
    },
  )
})

describe('community invitation answer', () => {
  it.each(['accept', 'decline'] as const)(
    'B2: %s reads listViewerInvitations, sends the matching invitation with its rosterVersion and a fresh key, and resolves Applied with the result',
    async (answer) => {
      const h = invitationAnswerHarness(answer)

      const outcome = await h.answer().catch((error: unknown) => error)
      await h.answer().catch(() => undefined)

      expect(outcome).toStrictEqual({ code: 'Applied', result: h.result })
      expect(h.sent()).toStrictEqual([
        { invitation: 'inv-1', expectedVersion: 7, idempotencyKey: KEY_A },
        { invitation: 'inv-1', expectedVersion: 7, idempotencyKey: KEY_B },
      ])
    },
  )

  it.each(['accept', 'decline'] as const)(
    'B3: %s resolves InvitationNotPending and sends no procedure when listViewerInvitations lacks the invitation',
    async (answer) => {
      const h = invitationAnswerHarness(answer)
      h.listViewerInvitations.mockResolvedValue({
        invitations: [OTHER_VIEWER_INVITATION],
      })

      const outcome = await h.answer().catch((error: unknown) => error)

      expect(outcome).toStrictEqual({ code: 'InvitationNotPending' })
      expect(h.acceptInvitation.mock.calls).toEqual([])
      expect(h.declineInvitation.mock.calls).toEqual([])
    },
  )

  it.each([
    { answer: 'accept', status: 404, code: 'InvitationNotFound' },
    { answer: 'accept', status: 400, code: 'InvitationLapsed' },
    { answer: 'accept', status: 400, code: 'InvitationNotOpen' },
    { answer: 'accept', status: 400, code: 'InvitationStale' },
    { answer: 'accept', status: 400, code: 'InviteeHasRole' },
    { answer: 'accept', status: 400, code: 'InviteeNotModerator' },
    { answer: 'accept', status: 400, code: 'InviteeBanned' },
    { answer: 'decline', status: 404, code: 'InvitationNotFound' },
    { answer: 'decline', status: 400, code: 'InvitationLapsed' },
    { answer: 'decline', status: 400, code: 'InvitationNotOpen' },
  ] as const)(
    'B4: $answer answered $code resolves $code without logging',
    async ({ answer, status, code }) => {
      const h = invitationAnswerHarness(answer)
      h.procedure.mockRejectedValueOnce(secretError(status, code))

      const outcome = await h.answer().catch((error: unknown) => error)

      expect(outcome).toStrictEqual({ code })
      expect(logError.mock.calls).toEqual([])
      expect(logWarn.mock.calls).toEqual([])
    },
  )

  it.each(['accept', 'decline'] as const)(
    'B5: %s after StateConflict re-reads listViewerInvitations and the next submit sends the re-read rosterVersion with a new key',
    async (answer) => {
      const h = invitationAnswerHarness(answer)
      h.listViewerInvitations
        .mockResolvedValueOnce({
          invitations: [OTHER_VIEWER_INVITATION, targetViewerInvitation(7)],
        })
        .mockResolvedValue({
          invitations: [OTHER_VIEWER_INVITATION, targetViewerInvitation(9)],
        })
      h.procedure.mockRejectedValueOnce(
        new XrpcError(409, 'StateConflict', 'state changed'),
      )

      const first = await h.answer().catch((error: unknown) => error)

      expect(first).toStrictEqual({ code: 'StateConflict' })
      expect(h.listViewerInvitations.mock.calls).toEqual([[], []])

      await h.answer().catch(() => undefined)

      expect(h.sent()).toStrictEqual([
        { invitation: 'inv-1', expectedVersion: 7, idempotencyKey: KEY_A },
        { invitation: 'inv-1', expectedVersion: 9, idempotencyKey: KEY_B },
      ])
    },
  )

  it.each(['accept', 'decline'] as const)(
    'B6: %s after ModerationUnavailable resolves Temporary and retry resends the same input and resolves Applied',
    async (answer) => {
      const h = invitationAnswerHarness(answer)
      h.procedure.mockRejectedValueOnce(
        new XrpcError(503, 'ModerationUnavailable', 'try later'),
      )

      const first = await h.answer().catch((error: unknown) => error)
      expect(first).toStrictEqual({
        code: 'Temporary',
        errorName: 'ModerationUnavailable',
      })

      const retried = await h.submission
        .retry()
        .catch((error: unknown) => error)

      expect(retried).toStrictEqual({ code: 'Applied', result: h.result })
      expect(h.sent()).toStrictEqual([
        { invitation: 'inv-1', expectedVersion: 7, idempotencyKey: KEY_A },
        { invitation: 'inv-1', expectedVersion: 7, idempotencyKey: KEY_A },
      ])
    },
  )

  it.each(['accept', 'decline'] as const)(
    'B5: %s after StateConflict on one invitation reads listViewerInvitations again when the next submit answers a different invitation',
    async (answer) => {
      const h = invitationAnswerHarness(answer)
      h.listViewerInvitations
        .mockResolvedValueOnce({
          invitations: [OTHER_VIEWER_INVITATION, targetViewerInvitation(7)],
        })
        .mockResolvedValueOnce({ invitations: [targetViewerInvitation(9)] })
        .mockResolvedValue({
          invitations: [OTHER_VIEWER_INVITATION, targetViewerInvitation(9)],
        })
      h.procedure.mockRejectedValueOnce(
        new XrpcError(409, 'StateConflict', 'state changed'),
      )

      const first = await h.answer().catch((error: unknown) => error)
      expect(first).toStrictEqual({ code: 'StateConflict' })

      const other = await h.submission
        .submit({ invitation: 'inv-other' })
        .catch((error: unknown) => error)

      expect(other).toStrictEqual({ code: 'Applied', result: h.result })
      expect(h.listViewerInvitations).toHaveBeenCalledTimes(3)
      expect(h.sent()).toStrictEqual([
        { invitation: 'inv-1', expectedVersion: 7, idempotencyKey: KEY_A },
        { invitation: 'inv-other', expectedVersion: 3, idempotencyKey: KEY_B },
      ])
    },
  )

  it.each(['accept', 'decline'] as const)(
    'B6: %s retry after StateReadFailed reads listViewerInvitations, then sends the answer',
    async (answer) => {
      const h = invitationAnswerHarness(answer)
      h.listViewerInvitations.mockRejectedValueOnce(
        new XrpcError(500, 'InternalServerError', 'read failed'),
      )

      const first = await h.answer().catch((error: unknown) => error)
      expect(first).toStrictEqual({
        code: 'StateReadFailed',
        errorName: 'InternalServerError',
      })
      expect(h.sent()).toEqual([])

      const retried = await h.submission
        .retry()
        .catch((error: unknown) => error)

      expect(retried).toStrictEqual({ code: 'Applied', result: h.result })
      expect(h.listViewerInvitations).toHaveBeenCalledTimes(2)
      expect(h.sent()).toStrictEqual([
        { invitation: 'inv-1', expectedVersion: 7, idempotencyKey: KEY_A },
      ])
    },
  )

  it.each(['accept', 'decline'] as const)(
    'B5: %s a failed re-read after StateConflict is retried as a read that resolves StateConflict, without resending',
    async (answer) => {
      const h = invitationAnswerHarness(answer)
      h.listViewerInvitations
        .mockResolvedValueOnce({
          invitations: [OTHER_VIEWER_INVITATION, targetViewerInvitation(7)],
        })
        .mockRejectedValueOnce(
          new XrpcError(500, 'InternalServerError', 'read failed'),
        )
        .mockResolvedValue({
          invitations: [OTHER_VIEWER_INVITATION, targetViewerInvitation(9)],
        })
      h.procedure.mockRejectedValueOnce(
        new XrpcError(409, 'StateConflict', 'state changed'),
      )

      const first = await h.answer().catch((error: unknown) => error)
      expect(first).toStrictEqual({
        code: 'StateReadFailed',
        errorName: 'InternalServerError',
      })

      const retried = await h.submission
        .retry()
        .catch((error: unknown) => error)

      expect(retried).toStrictEqual({ code: 'StateConflict' })
      expect(h.listViewerInvitations).toHaveBeenCalledTimes(3)
      expect(h.sent()).toHaveLength(1)

      await h.answer().catch(() => undefined)

      expect(h.listViewerInvitations).toHaveBeenCalledTimes(3)
      expect(h.sent()[1]).toStrictEqual({
        invitation: 'inv-1',
        expectedVersion: 9,
        idempotencyKey: KEY_B,
      })
    },
  )

  it.each(['accept', 'decline'] as const)(
    'B6: %s a malformed listViewerInvitations response resolves StateReadFailed, sends nothing and is retried as a read',
    async (answer) => {
      const h = invitationAnswerHarness(answer)
      // A system-boundary response missing its invitations array.
      const malformed: unknown = { invitations: null }
      h.listViewerInvitations.mockResolvedValueOnce(
        malformed as ListViewerInvitationsOutput,
      )

      const first = await h.answer().catch((error: unknown) => error)
      expect(first).toStrictEqual({
        code: 'StateReadFailed',
        errorName: 'InvalidResponse',
      })
      expect(h.sent()).toEqual([])

      const retried = await h.submission
        .retry()
        .catch((error: unknown) => error)

      expect(retried).toStrictEqual({ code: 'Applied', result: h.result })
      expect(h.listViewerInvitations).toHaveBeenCalledTimes(2)
    },
  )
})

describe('community report dismissal', () => {
  it.each([
    { status: 409, name: 'StateConflict' },
    { status: 400, name: 'SubjectHoldsRole' },
    { status: 400, name: 'CannotRemoveOwner' },
    { status: 404, name: 'RoleNotFound' },
    { status: 400, name: 'OwnerMustTransfer' },
    { status: 404, name: 'AccountNotFound' },
    { status: 400, name: 'InviteeHasRole' },
  ] as const)(
    'B1: an undeclared $name answer resolves ActionFailed and logs only its name',
    async ({ status, name }) => {
      const dismissReports = vi.fn(async () => {
        throw secretError(status, name)
      })
      const submission = createCommunityDismissSubmission({
        api: { dismissReports },
      })

      const outcome = await submission.submit({
        community: 'did:plc:community' as DID,
        subject: URI,
      })

      expect(outcome).toStrictEqual({ code: 'ActionFailed', errorName: name })
      expect(logError.mock.calls).toEqual([
        ['Community report dismissal failed', name],
      ])
    },
  )

  it('B2: an unknown failure resolves ActionFailed and is logged once', async () => {
    const dismissReports = vi.fn(async () => {
      throw secretError(500, 'InternalServerError')
    })
    const submission = createCommunityDismissSubmission({
      api: { dismissReports },
    })

    const outcome = await submission.submit({
      community: 'did:plc:community' as DID,
      subject: URI,
    })

    expect(outcome).toStrictEqual({
      code: 'ActionFailed',
      errorName: 'InternalServerError',
    })
    expect(logError.mock.calls).toEqual([
      ['Community moderation action failed', 'InternalServerError'],
    ])
  })
})

// The community label retraction shares the content harness's state read,
// result and refreshed item.
function retractLabelHarness() {
  const h = harness()
  const retractCommunityContentLabel = vi.fn(
    async (
      _input: RetractCommunityContentLabelInput,
    ): Promise<CommunityContentMutationOutput> => RESULT,
  )
  const retractLabel = createCommunityRetractLabelSubmission<Item>({
    api: {
      getCommunityState: h.getCommunityState,
      retractCommunityContentLabel,
    },
    refresh: h.refresh,
  })
  return { ...h, retractCommunityContentLabel, retractLabel }
}

describe('community label retraction', () => {
  it.each([
    { result: RESULT, code: 'Applied' },
    { result: RESULT_ALREADY, code: 'AlreadyApplied' },
  ] as const)(
    'B1: reads the subject state, sends exactly subject, labelValue, expectedVersion and key, and alreadyApplied $result.alreadyApplied resolves $code with the refreshed item',
    async ({ result, code }) => {
      const h = retractLabelHarness()
      h.retractCommunityContentLabel.mockResolvedValue(result)

      const outcome = await h.retractLabel
        .submit({ subject: SUBJECT })
        .catch((error: unknown) => error)

      expect(h.getCommunityState.mock.calls).toEqual([[{ subject: URI }]])
      expect(h.retractCommunityContentLabel.mock.calls).toStrictEqual([
        [
          {
            subject: URI,
            labelValue: 'nsfw',
            expectedVersion: 7,
            idempotencyKey: KEY_A,
          },
        ],
      ])
      expect(outcome).toStrictEqual({ code, item: ITEM, result })
      expect(h.refresh.mock.calls).toEqual([[SUBJECT]])
    },
  )

  it('B2: the retraction succeeds but the refresh fails with 503, resolving AppliedRefreshFailed with the result', async () => {
    const h = retractLabelHarness()
    h.refresh.mockRejectedValue(
      new XrpcError(503, 'ServiceUnavailable', 'refresh failed'),
    )

    const outcome = await h.retractLabel
      .submit({ subject: SUBJECT })
      .catch((error: unknown) => error)

    expect(outcome).toStrictEqual({
      code: 'AppliedRefreshFailed',
      result: RESULT,
    })
  })

  it.each<{
    label: string
    stateError?: unknown
    retractError: unknown
    first: CommunityActionOutcome<Item>
    sentAfterFirst: number
    next: 'retry' | 'submit'
    sent: { expectedVersion: number; idempotencyKey: string }[]
    reads: number
    second: CommunityActionOutcome<Item>
  }>([
    {
      label:
        'after Temporary, retry resends the identical input with the same key without reading state again',
      retractError: new XrpcError(503, 'ModerationUnavailable', 'try later'),
      first: { code: 'Temporary', errorName: 'ModerationUnavailable' },
      sentAfterFirst: 1,
      next: 'retry',
      sent: [
        { expectedVersion: 7, idempotencyKey: KEY_A },
        { expectedVersion: 7, idempotencyKey: KEY_A },
      ],
      reads: 1,
      second: { code: 'Applied', item: ITEM, result: RESULT },
    },
    {
      label: 'after StateReadFailed, retry reads state first and then sends',
      stateError: new XrpcError(500, 'InternalServerError', 'read failed'),
      retractError: undefined,
      first: { code: 'StateReadFailed', errorName: 'InternalServerError' },
      sentAfterFirst: 0,
      next: 'retry',
      sent: [{ expectedVersion: 7, idempotencyKey: KEY_A }],
      reads: 2,
      second: { code: 'Applied', item: ITEM, result: RESULT },
    },
    {
      label:
        'after StateConflict, the outcome carries the re-read state and the next submit sends its version with a new key',
      retractError: new XrpcError(409, 'StateConflict', 'state changed'),
      first: { code: 'StateConflict', state: STATE_8 },
      sentAfterFirst: 1,
      next: 'submit',
      sent: [
        { expectedVersion: 7, idempotencyKey: KEY_A },
        { expectedVersion: 8, idempotencyKey: KEY_B },
      ],
      reads: 2,
      second: { code: 'Applied', item: ITEM, result: RESULT },
    },
  ])(
    'B3: $label',
    async ({
      stateError,
      retractError,
      first,
      sentAfterFirst,
      next,
      sent,
      reads,
      second,
    }) => {
      const h = retractLabelHarness()
      if (stateError) {
        h.getCommunityState.mockRejectedValueOnce(stateError)
      } else {
        h.getCommunityState
          .mockResolvedValueOnce(STATE)
          .mockResolvedValue(STATE_8)
      }
      if (retractError) {
        h.retractCommunityContentLabel.mockRejectedValueOnce(retractError)
      }

      const firstOutcome = await h.retractLabel
        .submit({ subject: SUBJECT })
        .catch((error: unknown) => error)
      expect(firstOutcome).toStrictEqual(first)
      expect(h.retractCommunityContentLabel).toHaveBeenCalledTimes(
        sentAfterFirst,
      )

      const secondOutcome = await (
        next === 'retry'
          ? h.retractLabel.retry()
          : h.retractLabel.submit({ subject: SUBJECT })
      ).catch((error: unknown) => error)

      expect(secondOutcome).toStrictEqual(second)
      expect(h.retractCommunityContentLabel.mock.calls).toStrictEqual(
        sent.map((fields) => [{ subject: URI, labelValue: 'nsfw', ...fields }]),
      )
      expect(h.getCommunityState).toHaveBeenCalledTimes(reads)
      expect(
        h.getCommunityState.mock.invocationCallOrder[reads - 1],
      ).toBeLessThan(
        h.retractCommunityContentLabel.mock.invocationCallOrder[
          sent.length - 1
        ] ?? 0,
      )
    },
  )

  it.each([
    {
      subject: POST_SUBJECT,
      error: new XrpcError(404, 'PostNotFound', 'x'),
      expected: { code: 'SubjectGone', errorName: 'PostNotFound' },
    },
    {
      subject: SUBJECT,
      error: new XrpcError(400, 'UnsupportedLabel', 'x'),
      expected: { code: 'ActionFailed', errorName: 'UnsupportedLabel' },
    },
    {
      subject: SUBJECT,
      error: new XrpcError(400, 'InvalidRequest', 'x'),
      expected: { code: 'ActionFailed', errorName: 'InvalidRequest' },
    },
  ] as const)(
    'B4: a $error.errorName answer resolves $expected.code',
    async ({ subject, error, expected }) => {
      const h = retractLabelHarness()
      h.retractCommunityContentLabel.mockRejectedValueOnce(error)

      const outcome = await h.retractLabel
        .submit({ subject })
        .catch((caught: unknown) => caught)

      expect(outcome).toStrictEqual(expected)
      expect(h.retractCommunityContentLabel).toHaveBeenCalledTimes(1)
    },
  )
})

const CID_1 = 'bafyreicid1' as CID
const CID_2 = 'bafyreicid2' as CID
const ITEM_CID_2 = {
  uri: URI,
  cid: CID_2,
  viewer: { communityModeration: ['remove', 'ban-author', 'label'] },
}

// A label submission over the shared fake api, with a refresh that returns
// ITEM after a mark and can be pointed at the edited item.
function labelHarness() {
  const h = harness()
  const labelCommunityContent = vi.fn(
    async (
      _input: LabelCommunityContentInput,
    ): Promise<CommunityContentMutationOutput> => RESULT,
  )
  const refresh = vi.fn(
    async (
      _subject: CommunityActionSubject,
    ): Promise<Item | typeof ITEM_CID_2> => ITEM,
  )
  const label = createCommunityLabelSubmission<Item | typeof ITEM_CID_2>({
    api: {
      getCommunityState: h.getCommunityState,
      labelCommunityContent,
    },
    refresh,
  })
  return { ...h, refresh, labelCommunityContent, label }
}

describe('community label submission', () => {
  it.each([
    {
      subject: { kind: 'post', uri: POST_URI, cid: CID_1 },
      result: RESULT,
      code: 'Applied',
    },
    {
      subject: { kind: 'post', uri: POST_URI, cid: CID_1 },
      result: RESULT_ALREADY,
      code: 'AlreadyApplied',
    },
    {
      subject: { kind: 'comment', uri: URI, cid: CID_1 },
      result: RESULT,
      code: 'Applied',
    },
  ] as const)(
    'B1: a $subject.kind subject reads its state, sends exactly subject, cid, labelValue, expectedVersion and key, and alreadyApplied $result.alreadyApplied resolves $code with the re-read item',
    async ({ subject, result, code }) => {
      const h = labelHarness()
      h.labelCommunityContent.mockResolvedValue(result)

      const outcome = await h.label
        .submit({ subject })
        .catch((error: unknown) => error)

      expect(h.getCommunityState.mock.calls).toEqual([
        [{ subject: subject.uri }],
      ])
      expect(h.labelCommunityContent.mock.calls).toStrictEqual([
        [
          {
            subject: subject.uri,
            cid: CID_1,
            labelValue: 'nsfw',
            expectedVersion: 7,
            idempotencyKey: KEY_A,
          },
        ],
      ])
      expect(outcome).toStrictEqual({ code, item: ITEM, result })
    },
  )

  it.each<{
    label: string
    error: unknown
    refreshError?: unknown
    expected: unknown
  }>([
    {
      label: 'ContentChanged re-reads the item and carries it',
      error: new XrpcError(409, 'ContentChanged', 'x'),
      expected: { code: 'ContentChanged', item: ITEM_CID_2 },
    },
    {
      label:
        'ContentChanged with a failing re-read resolves ContentChangedRefreshFailed',
      error: new XrpcError(409, 'ContentChanged', 'x'),
      refreshError: new XrpcError(503, 'ServiceUnavailable', 'x'),
      expected: { code: 'ContentChangedRefreshFailed' },
    },
    {
      label:
        'ContentChanged with an expired session on the re-read resolves SessionExpired',
      error: new XrpcError(409, 'ContentChanged', 'x'),
      refreshError: new XrpcError(401, 'AuthRequired', 'x'),
      expected: { code: 'SessionExpired', errorName: 'AuthRequired' },
    },
    {
      label: 'SubjectRemoved resolves SubjectRemoved',
      error: new XrpcError(409, 'SubjectRemoved', 'x'),
      expected: { code: 'SubjectRemoved' },
    },
    {
      label: 'UnsupportedLabel resolves ActionFailed',
      error: new XrpcError(400, 'UnsupportedLabel', 'x'),
      expected: { code: 'ActionFailed', errorName: 'UnsupportedLabel' },
    },
    {
      label: 'InvalidRequest resolves ActionFailed',
      error: new XrpcError(400, 'InvalidRequest', 'x'),
      expected: { code: 'ActionFailed', errorName: 'InvalidRequest' },
    },
    {
      label: 'PostNotFound resolves SubjectGone',
      error: new XrpcError(404, 'PostNotFound', 'x'),
      expected: { code: 'SubjectGone', errorName: 'PostNotFound' },
    },
    {
      label: 'RateLimitExceeded resolves RateLimited',
      error: new XrpcError(429, 'RateLimitExceeded', 'x'),
      expected: { code: 'RateLimited', errorName: 'RateLimitExceeded' },
    },
  ])('B2: $label', async ({ error, refreshError, expected }) => {
    const h = labelHarness()
    h.labelCommunityContent.mockRejectedValueOnce(error)
    if (refreshError) {
      h.refresh.mockRejectedValue(refreshError)
    } else {
      h.refresh.mockResolvedValue(ITEM_CID_2)
    }

    const outcome = await h.label
      .submit({ subject: { kind: 'post', uri: POST_URI, cid: CID_1 } })
      .catch((caught: unknown) => caught)

    expect(outcome).toStrictEqual(expected)
  })

  it('B2: after SubjectRemoved there is nothing to retry and nothing further is sent', async () => {
    const h = labelHarness()
    h.labelCommunityContent.mockRejectedValueOnce(
      new XrpcError(409, 'SubjectRemoved', 'x'),
    )

    await h.label
      .submit({ subject: { kind: 'post', uri: POST_URI, cid: CID_1 } })
      .catch((error: unknown) => error)
    const retried = await h.label.retry().catch((error: unknown) => error)

    expect(retried).toStrictEqual({
      code: 'ActionFailed',
      errorName: 'NothingToRetry',
    })
    expect(h.labelCommunityContent).toHaveBeenCalledTimes(1)
  })
})

const DENY_RESULT: DenyCommunityAppealOutput = {
  appealId: '42',
  status: 'resolved',
  outcome: 'denied',
  resolvedAt: '2026-12-01T12:00:00.000Z',
}

describe('community appeal denial', () => {
  it.each<{
    label: string
    error?: unknown
    expected: CommunityDenyAppealOutcome
    // Calls to denyCommunityAppeal after retry(); absent when retry is not exercised.
    afterRetry?: number
  }>([
    {
      label: 'success',
      expected: { code: 'Applied', result: DENY_RESULT },
    },
    {
      label: 'AppealNotFound',
      error: new XrpcError(404, 'AppealNotFound', 'x'),
      expected: { code: 'AppealResolved', errorName: 'AppealNotFound' },
    },
    {
      label: 'AppealAlreadyResolved',
      error: new XrpcError(409, 'AppealAlreadyResolved', 'x'),
      expected: { code: 'AppealResolved', errorName: 'AppealAlreadyResolved' },
    },
    {
      label: 'ModerationUnavailable',
      error: new XrpcError(503, 'ModerationUnavailable', 'x'),
      expected: { code: 'Temporary', errorName: 'ModerationUnavailable' },
      afterRetry: 2,
    },
    {
      // denyAppeal has no limiter of its own: a 429 is rejected before the
      // handler, so the key is unused and Retry resends it.
      label: '429 RateLimitExceeded',
      error: new XrpcError(429, 'RateLimitExceeded', 'x'),
      expected: { code: 'RateLimited', errorName: 'RateLimitExceeded' },
      afterRetry: 2,
    },
    {
      // Undeclared by denyAppeal; the next Deny press mints a fresh key.
      label: 'IdempotencyConflict',
      error: new XrpcError(409, 'IdempotencyConflict', 'x'),
      expected: { code: 'ActionFailed', errorName: 'IdempotencyConflict' },
      afterRetry: 1,
    },
    {
      label: 'Forbidden',
      error: new XrpcError(403, 'Forbidden', 'x'),
      expected: { code: 'PermissionLost', errorName: 'Forbidden' },
    },
    {
      label: '401 AuthRequired',
      error: new XrpcError(401, 'AuthRequired', 'x'),
      expected: { code: 'SessionExpired', errorName: 'AuthRequired' },
    },
    {
      label: 'InvalidRequest',
      error: new XrpcError(400, 'InvalidRequest', 'x'),
      expected: { code: 'ActionFailed', errorName: 'InvalidRequest' },
      afterRetry: 1,
    },
  ])(
    'B5: $label resolves $expected.code',
    async ({ error, expected, afterRetry }) => {
      const denyCommunityAppeal = vi.fn(
        async (
          _input: DenyCommunityAppealInput,
        ): Promise<DenyCommunityAppealOutput> => DENY_RESULT,
      )
      if (error) denyCommunityAppeal.mockRejectedValueOnce(error)
      const submission = createCommunityDenyAppealSubmission({
        api: { denyCommunityAppeal },
      })

      const outcome = await submission
        .submit({ appealId: '42' })
        .catch((caught: unknown) => caught)

      expect(outcome).toStrictEqual(expected)
      const sent = { appealId: '42', idempotencyKey: KEY_A }
      expect(denyCommunityAppeal.mock.calls).toStrictEqual([[sent]])
      if (afterRetry !== undefined) {
        await submission.retry().catch(() => undefined)
        expect(denyCommunityAppeal.mock.calls).toStrictEqual(
          Array.from({ length: afterRetry }, () => [sent]),
        )
      }
    },
  )
})
