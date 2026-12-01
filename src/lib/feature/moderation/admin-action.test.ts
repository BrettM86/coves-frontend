import { beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  AtUri,
  CID,
  LabelContentInput,
  ModerationMutationResult,
  ModerationReason,
  ModerationSubjectState,
  RetractContentLabelInput,
  RestoreContentInput,
} from '$lib/api/coves/types'
import type { DID } from '$lib/types/atproto'
import type { CovesClient } from '$lib/api/coves/client'
import { XrpcError } from '$lib/api/coves/xrpc'
import {
  adminActionCodesCarryingRereadItem,
  adminActionCodesKeepingModalOpen,
  createLabelSubmission,
  createRemovalSubmission,
  createRetractSubmission,
  createRestoreSubmission,
  type AdminActionApi,
  type AdminActionStrongSubject,
  type AdminActionSubject,
  type LabelForm,
  type RetractForm,
} from './admin-action'

const logError = vi.hoisted(() => vi.fn())
const logWarn = vi.hoisted(() => vi.fn())
vi.mock('$lib/app/util/log', () => ({
  log: { error: logError, warn: logWarn },
}))

const URI = 'at://did:plc:author/social.coves.community.comment/c1' as AtUri
const CID_ON_SCREEN = 'bafy...c1' as CID
const CID_CURRENT = 'bafy...c2' as CID
const CID_NEXT = 'bafy...c3' as CID
const REASON = 'social.coves.moderation.defs#reasonSpam'
const SUBJECT: AdminActionStrongSubject = {
  kind: 'comment',
  uri: URI,
  cid: CID_ON_SCREEN,
}
const STATE: ModerationSubjectState = {
  subject: URI,
  version: 'v1',
  recordState: 'present',
  currentSubject: { uri: URI, cid: CID_CURRENT },
  moderation: { state: 'removed' },
}
const RESULT: ModerationMutationResult = { outcome: 'applied', state: STATE }
const REFRESHED_ITEM = {
  uri: URI,
  cid: CID_CURRENT,
  viewer: { moderation: [] as string[] },
}

function harness(
  state: ModerationSubjectState = STATE,
  result: ModerationMutationResult = RESULT,
) {
  const getSubjectState = vi.fn(async (_params: { subject: AtUri }) => ({
    state,
  }))
  const removeContent = vi.fn(
    async (_input: Parameters<AdminActionApi['removeContent']>[0]) => result,
  )
  const restoreContent = vi.fn(async (_input: RestoreContentInput) => result)
  const labelContent = vi.fn(async (_input: LabelContentInput) => result)
  const refresh = vi.fn(async (_subject: AdminActionSubject) => REFRESHED_ITEM)
  const api = {
    getSubjectState,
    removeContent,
    restoreContent,
    labelContent,
  } satisfies AdminActionApi & Pick<CovesClient, 'restoreContent'>
  const submission = createRemovalSubmission({ api, refresh })
  return {
    api,
    getSubjectState,
    removeContent,
    restoreContent,
    labelContent,
    refresh,
    submission,
    run: (privateNote?: string) =>
      submission.submit({
        subject: SUBJECT,
        reason: REASON,
        privateNote,
      }),
  }
}

function loggedEntries(): string[] {
  return [...logError.mock.calls, ...logWarn.mock.calls].map((argumentsList) =>
    argumentsList
      .map((argument: unknown) => {
        if (argument instanceof Error) {
          return [
            argument.name,
            argument.message,
            argument.stack,
            'errorName' in argument ? argument.errorName : undefined,
          ].join(' ')
        }
        if (typeof argument === 'string') return argument
        if (typeof argument === 'object' && argument !== null)
          return JSON.stringify(argument)
        return String(argument)
      })
      .join(' '),
  )
}

beforeEach(() => {
  logError.mockClear()
  logWarn.mockClear()
  vi.spyOn(globalThis.crypto, 'randomUUID')
    .mockReturnValueOnce('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')
    .mockReturnValueOnce('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')
})

const RESTORE_STATE: ModerationSubjectState = {
  subject: URI,
  version: 'v3',
  recordState: 'present',
  currentSubject: { uri: URI, cid: 'bafycurrent' as CID },
  moderation: { state: 'removed' },
  localRemoval: { serviceDid: 'did:web:coves.test' as DID, actionId: 'a1' },
}
const RESTORED_STATE: ModerationSubjectState = {
  ...RESTORE_STATE,
  moderation: { state: 'clear' },
}
const RESTORE_RESULT: ModerationMutationResult = {
  outcome: 'applied',
  state: RESTORED_STATE,
}
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

function restoreHarness(
  state: ModerationSubjectState = RESTORE_STATE,
  result: ModerationMutationResult = RESTORE_RESULT,
) {
  const h = harness(state, result)
  const submission = createRestoreSubmission({ api: h.api, refresh: h.refresh })
  return {
    ...h,
    submission,
    run: (subject: AdminActionSubject = { kind: 'post', uri: URI }) =>
      submission.submit({ subject, reason: REASON }),
  }
}

const POST_URI = 'at://did:plc:author/social.coves.community.postv2/p1' as AtUri
const LABEL_SUBJECT: AdminActionStrongSubject = {
  kind: 'post',
  uri: POST_URI,
  cid: 'bafy-onscreen' as CID,
}
const LABEL_STATE: ModerationSubjectState = {
  subject: POST_URI,
  version: 'v1',
  recordState: 'present',
  currentSubject: { uri: POST_URI, cid: 'bafy-current' as CID },
  moderation: { state: 'clear' },
}
const LABELLED_STATE: ModerationSubjectState = {
  ...LABEL_STATE,
  version: 'v2',
  moderation: { state: 'clear', contentLabels: [{ value: 'nsfw' }] },
}
const LABEL_ITEM = {
  uri: POST_URI,
  cid: 'bafy-current' as CID,
  viewer: { moderation: [] as string[] },
}

function labelHarness(
  result: ModerationMutationResult = {
    outcome: 'applied',
    state: LABELLED_STATE,
  },
) {
  const h = harness(LABEL_STATE)
  h.refresh.mockResolvedValue(LABEL_ITEM)
  h.labelContent.mockResolvedValue(result)
  const submission = createLabelSubmission({
    api: h.api,
    refresh: h.refresh,
  })
  return { ...h, submission }
}

describe('label submission', () => {
  it.each([
    {
      case: 'No reason',
      form: { subject: LABEL_SUBJECT } satisfies LabelForm,
      reason: undefined,
      note: undefined,
    },
    {
      case: 'Harassment + note',
      form: {
        subject: LABEL_SUBJECT,
        reason:
          'social.coves.moderation.defs#reasonHarassment' as ModerationReason,
        privateNote: '  n1  ',
      } satisfies LabelForm,
      reason: 'social.coves.moderation.defs#reasonHarassment',
      note: 'n1',
    },
  ])(
    'L-C1: $case sends the on-screen strongRef and a fresh key per submit',
    async ({ form, reason, note }) => {
      const h = labelHarness()

      await h.submission.submit(form)
      await h.submission.submit(form)

      expect(h.getSubjectState).toHaveBeenCalledWith({ subject: POST_URI })
      expect(h.labelContent).toHaveBeenCalledTimes(2)
      for (const [input] of h.labelContent.mock.calls) {
        expect(input).toEqual({
          subject: {
            uri: 'at://did:plc:author/social.coves.community.postv2/p1',
            cid: 'bafy-onscreen',
          },
          labelValue: 'nsfw',
          expectedVersion: 'v1',
          idempotencyKey: expect.stringMatching(UUID_PATTERN),
          ...(reason ? { reason } : {}),
          ...(note ? { privateNote: note } : {}),
        })
        if (!reason) expect(input).not.toHaveProperty('reason')
        if (!note) expect(input).not.toHaveProperty('privateNote')
      }
      expect(h.labelContent.mock.calls[1][0].idempotencyKey).not.toBe(
        h.labelContent.mock.calls[0][0].idempotencyKey,
      )
    },
  )

  it.each([
    {
      case: 'applied and refreshed',
      result: {
        outcome: 'applied',
        state: LABELLED_STATE,
      } as ModerationMutationResult,
      refreshFails: false,
      expected: {
        code: 'Applied',
        item: LABEL_ITEM,
        result: { outcome: 'applied', state: LABELLED_STATE },
      },
    },
    {
      case: 'unchanged and refreshed',
      result: {
        outcome: 'unchanged',
        state: LABELLED_STATE,
      } as ModerationMutationResult,
      refreshFails: false,
      expected: {
        code: 'Unchanged',
        item: LABEL_ITEM,
        result: { outcome: 'unchanged', state: LABELLED_STATE },
      },
    },
    {
      case: 'applied but refresh fails',
      result: {
        outcome: 'applied',
        state: LABELLED_STATE,
      } as ModerationMutationResult,
      refreshFails: true,
      expected: {
        code: 'AppliedRefreshFailed',
        state: LABELLED_STATE,
        result: { outcome: 'applied', state: LABELLED_STATE },
      },
    },
  ])(
    'L-C2: $case maps the mutation and reread outcome',
    async ({ result, refreshFails, expected }) => {
      const h = labelHarness(result)
      if (refreshFails)
        h.refresh.mockRejectedValueOnce(new TypeError('Failed to fetch'))

      const outcome = await h.submission.submit({ subject: LABEL_SUBJECT })

      expect(outcome).toEqual(expected)
      if (refreshFails) {
        expect(outcome).toHaveProperty('state', result.state)
      }
      expect(h.refresh).toHaveBeenCalledWith(LABEL_SUBJECT)
    },
  )
})

const RETRACT_STATE: ModerationSubjectState = {
  subject: POST_URI,
  version: 'v4',
  recordState: 'present',
  currentSubject: { uri: POST_URI, cid: 'bafy-current' as CID },
  moderation: { state: 'clear', contentLabels: [{ value: 'nsfw' }] },
  localLabels: [
    {
      value: 'spoiler',
      action: { serviceDid: 'did:web:coves.test' as DID, actionId: 'l0' },
    },
    {
      value: 'nsfw',
      action: { serviceDid: 'did:web:coves.test' as DID, actionId: 'l1' },
    },
  ],
}
const RETRACTED_STATE: ModerationSubjectState = {
  ...RETRACT_STATE,
  moderation: { state: 'clear', contentLabels: [] },
  localLabels: [],
}
const RETRACT_RESULT: ModerationMutationResult = {
  outcome: 'applied',
  state: RETRACTED_STATE,
}

function retractHarness(
  state: ModerationSubjectState = RETRACT_STATE,
  result: ModerationMutationResult = RETRACT_RESULT,
) {
  const h = harness(state, result)
  h.refresh.mockResolvedValue(LABEL_ITEM)
  const retractContentLabel = vi.fn(
    async (_input: RetractContentLabelInput) => result,
  )
  const submission = createRetractSubmission({
    api: { getSubjectState: h.getSubjectState, retractContentLabel },
    refresh: h.refresh,
  })
  return {
    ...h,
    retractContentLabel,
    submission,
    run: (form: RetractForm = { subject: LABEL_SUBJECT }) =>
      submission.submit(form),
  }
}

describe('retract submission', () => {
  it.each([
    {
      case: 'on-screen, present',
      subject: LABEL_SUBJECT as AdminActionSubject,
      state: RETRACT_STATE,
      reviewedSubject: { uri: POST_URI, cid: 'bafy-onscreen' },
      reason: undefined,
      note: undefined,
    },
    {
      case: 'URI-only, present',
      subject: { kind: 'post', uri: POST_URI } as AdminActionSubject,
      state: RETRACT_STATE,
      reviewedSubject: { uri: POST_URI, cid: 'bafy-current' },
      reason: undefined,
      note: undefined,
    },
    {
      case: 'deleted',
      subject: LABEL_SUBJECT as AdminActionSubject,
      state: { ...RETRACT_STATE, recordState: 'deleted' },
      reviewedSubject: undefined,
      reason: undefined,
      note: undefined,
    },
    {
      case: 'unavailable',
      subject: LABEL_SUBJECT as AdminActionSubject,
      state: { ...RETRACT_STATE, recordState: 'unavailable' },
      reviewedSubject: undefined,
      reason: undefined,
      note: undefined,
    },
    {
      case: 'Harassment + note',
      subject: LABEL_SUBJECT as AdminActionSubject,
      state: RETRACT_STATE,
      reviewedSubject: { uri: POST_URI, cid: 'bafy-onscreen' },
      reason:
        'social.coves.moderation.defs#reasonHarassment' as ModerationReason,
      note: '  n1  ',
    },
  ])(
    'X-C1: $case sends the nsfw action and reviewed subject',
    async ({ subject, state, reviewedSubject, reason, note }) => {
      const h = retractHarness(state)
      await h.run({
        subject,
        ...(reason ? { reason } : {}),
        ...(note ? { privateNote: note } : {}),
      })

      expect(h.getSubjectState).toHaveBeenCalledWith({ subject: POST_URI })
      expect(h.retractContentLabel).toHaveBeenCalledWith({
        actionId: 'l1',
        expectedVersion: 'v4',
        idempotencyKey: expect.stringMatching(UUID_PATTERN),
        ...(reviewedSubject ? { reviewedSubject } : {}),
        ...(reason
          ? { reason: 'social.coves.moderation.defs#reasonHarassment' }
          : {}),
        ...(note ? { privateNote: 'n1' } : {}),
      })
      const input = h.retractContentLabel.mock.calls[0]?.[0]
      if (!reviewedSubject) expect(input).not.toHaveProperty('reviewedSubject')
      if (!reason) expect(input).not.toHaveProperty('reason')
      if (!note) expect(input).not.toHaveProperty('privateNote')
    },
  )

  it('X-C1: separate submits through one submission use different idempotency keys', async () => {
    const h = retractHarness()
    await h.run()
    await h.run()
    expect(h.retractContentLabel).toHaveBeenCalledTimes(2)
    expect(h.retractContentLabel.mock.calls[0][0].idempotencyKey).toMatch(
      UUID_PATTERN,
    )
    expect(h.retractContentLabel.mock.calls[1][0].idempotencyKey).toMatch(
      UUID_PATTERN,
    )
    expect(h.retractContentLabel.mock.calls[1][0].idempotencyKey).not.toBe(
      h.retractContentLabel.mock.calls[0][0].idempotencyKey,
    )
  })

  it('D-Grant: a given actionId is retracted even when an earlier nsfw label has another', async () => {
    // The first nsfw localLabel is l1; the appeal names l9, also present.
    const h = retractHarness({
      ...RETRACT_STATE,
      localLabels: [
        ...(RETRACT_STATE.localLabels ?? []),
        {
          value: 'nsfw',
          action: { serviceDid: 'did:web:coves.test' as DID, actionId: 'l9' },
        },
      ],
    })
    await h.run({ subject: LABEL_SUBJECT, actionId: 'l9' })

    expect(h.retractContentLabel).toHaveBeenCalledWith({
      actionId: 'l9',
      expectedVersion: 'v4',
      idempotencyKey: expect.stringMatching(UUID_PATTERN),
      reviewedSubject: { uri: POST_URI, cid: 'bafy-onscreen' },
    })
  })

  it.each([
    { case: 'the nsfw label is now another (l1)', state: RETRACT_STATE },
    {
      case: 'no nsfw label is left',
      state: {
        ...RETRACT_STATE,
        localLabels: [
          {
            value: 'spoiler',
            action: { serviceDid: 'did:web:coves.test' as DID, actionId: 'l0' },
          },
        ],
      } satisfies ModerationSubjectState,
    },
  ])(
    'F1: a given actionId absent from the reread nsfw labels ($case) sends nothing and settles as DecisionChanged',
    async ({ state }) => {
      const h = retractHarness(state)
      expect(await h.run({ subject: LABEL_SUBJECT, actionId: 'l9' })).toEqual({
        code: 'DecisionChanged',
        item: LABEL_ITEM,
        state,
      })
      expect(h.retractContentLabel).not.toHaveBeenCalled()
    },
  )

  it.each([
    {
      case: 'localLabels absent',
      state: {
        subject: POST_URI,
        version: 'v4',
        recordState: 'present',
        currentSubject: { uri: POST_URI, cid: 'bafy-current' as CID },
        moderation: { state: 'clear', contentLabels: [{ value: 'nsfw' }] },
      } satisfies ModerationSubjectState,
    },
    {
      case: 'only spoiler',
      state: {
        ...RETRACT_STATE,
        localLabels: [
          {
            value: 'spoiler',
            action: { serviceDid: 'did:web:coves.test' as DID, actionId: 'l0' },
          },
        ],
      } satisfies ModerationSubjectState,
    },
  ])('X-C2: $case rereads without a retraction', async ({ state }) => {
    const h = retractHarness(state)
    expect(await h.run()).toEqual({
      code: 'NothingToRetract',
      item: LABEL_ITEM,
      state,
    })
    expect(h.refresh).toHaveBeenCalledWith(LABEL_SUBJECT)
    expect(h.retractContentLabel).not.toHaveBeenCalled()
  })

  it.each(['DecisionNotFound', 'InvalidDecision'])(
    'X-C3: %s rereads state and item as DecisionChanged',
    async (errorName) => {
      const h = retractHarness()
      const rereadState: ModerationSubjectState = {
        ...RETRACT_STATE,
        version: 'v5',
      }
      h.getSubjectState
        .mockResolvedValueOnce({ state: RETRACT_STATE })
        .mockResolvedValueOnce({ state: rereadState })
      h.retractContentLabel.mockRejectedValueOnce(
        new XrpcError(400, errorName, 'Decision changed'),
      )
      expect(await h.run()).toEqual({
        code: 'DecisionChanged',
        item: LABEL_ITEM,
        state: rereadState,
      })
      expect(h.getSubjectState).toHaveBeenCalledTimes(2)
      expect(h.refresh).toHaveBeenCalledWith(LABEL_SUBJECT)
    },
  )

  it('X-C3: ContentChanged rereads state and item', async () => {
    const h = retractHarness()
    const rereadState: ModerationSubjectState = {
      ...RETRACT_STATE,
      version: 'v5',
    }
    h.getSubjectState
      .mockResolvedValueOnce({ state: RETRACT_STATE })
      .mockResolvedValueOnce({ state: rereadState })
    h.retractContentLabel.mockRejectedValueOnce(
      new XrpcError(409, 'ContentChanged', 'Content changed'),
    )
    expect(await h.run()).toEqual({
      code: 'ContentChanged',
      item: LABEL_ITEM,
      state: rereadState,
    })
    expect(h.getSubjectState).toHaveBeenCalledTimes(2)
    expect(h.refresh).toHaveBeenCalledWith(LABEL_SUBJECT)
  })

  it('X-C3: 503 retries the identical retraction input', async () => {
    const h = retractHarness()
    h.retractContentLabel.mockRejectedValueOnce(
      new XrpcError(503, 'ModerationUnavailable', 'Unavailable'),
    )
    expect(await h.run()).toEqual({
      code: 'Temporary',
      errorName: 'ModerationUnavailable',
    })
    const input = h.retractContentLabel.mock.calls[0][0]
    expect(input.idempotencyKey).toMatch(UUID_PATTERN)
    expect(await h.submission.retry()).toEqual({
      code: 'Applied',
      item: LABEL_ITEM,
      result: RETRACT_RESULT,
    })
    expect(h.retractContentLabel.mock.calls[1][0]).toEqual(input)
    expect(h.getSubjectState).toHaveBeenCalledTimes(1)
  })

  it.each([
    {
      case: 'applied',
      result: RETRACT_RESULT,
      refreshFails: false,
      code: 'Applied',
    },
    {
      case: 'unchanged',
      result: { outcome: 'unchanged', state: RETRACTED_STATE },
      refreshFails: false,
      code: 'Unchanged',
    },
    {
      case: 'refresh failure',
      result: RETRACT_RESULT,
      refreshFails: true,
      code: 'AppliedRefreshFailed',
    },
    {
      case: 'deleted and refreshed',
      result: {
        outcome: 'applied',
        state: { ...RETRACTED_STATE, recordState: 'deleted' },
      },
      refreshFails: false,
      code: 'Applied',
    },
    {
      case: 'deleted with refresh failure',
      result: {
        outcome: 'applied',
        state: { ...RETRACTED_STATE, recordState: 'deleted' },
      },
      refreshFails: true,
      code: 'AppliedRefreshFailed',
    },
  ])(
    'X-C4: $case maps the mutation and reread outcome',
    async ({ result, refreshFails, code }) => {
      const h = retractHarness(
        RETRACT_STATE,
        result as ModerationMutationResult,
      )
      if (refreshFails)
        h.refresh.mockRejectedValueOnce(new TypeError('Failed to fetch'))
      expect(await h.run()).toEqual(
        refreshFails
          ? { code: 'AppliedRefreshFailed', state: result.state, result }
          : { code, item: LABEL_ITEM, result },
      )
      expect(h.refresh).toHaveBeenCalledWith(LABEL_SUBJECT)
    },
  )
})

describe('restore submission', () => {
  it.each([
    { case: 'trimmed note', note: '  note  ', expectedNote: 'note' },
    { case: 'whitespace-only note', note: '  \t  ', expectedNote: undefined },
    {
      case: '1001 graphemes',
      note: 'a'.repeat(1001),
      expectedNote: undefined,
      tooLong: true,
    },
  ])(
    'R-C7: $case validates the restore private note',
    async ({ note, expectedNote, tooLong }) => {
      const h = restoreHarness()
      const subject: AdminActionSubject = { kind: 'comment', uri: URI }

      const outcome = await h.submission.submit({
        subject,
        reason: REASON,
        privateNote: note,
      })

      if (tooLong) {
        expect(outcome).toEqual({ code: 'NoteTooLong' })
        expect(h.getSubjectState).not.toHaveBeenCalled()
        expect(h.restoreContent).not.toHaveBeenCalled()
      } else {
        expect(outcome).toEqual({
          code: 'Applied',
          item: REFRESHED_ITEM,
          result: RESTORE_RESULT,
        })
        expect(h.getSubjectState).toHaveBeenCalledWith({ subject: URI })
        expect(h.restoreContent).toHaveBeenCalledTimes(1)
        const input = h.restoreContent.mock.calls[0][0]
        if (expectedNote)
          expect(input).toHaveProperty('privateNote', expectedNote)
        else expect('privateNote' in input).toBe(false)
      }
    },
  )

  it.each([
    {
      case: 'URI-only present post',
      subject: { kind: 'post', uri: URI } as AdminActionSubject,
      state: RESTORE_STATE,
      reviewedSubject: { uri: URI, cid: 'bafycurrent' as CID },
      secondSubmit: true,
    },
    {
      case: 'on-screen comment CID',
      subject: {
        kind: 'comment',
        uri: URI,
        cid: 'bafyscreen' as CID,
      } as AdminActionSubject,
      state: RESTORE_STATE,
      reviewedSubject: { uri: URI, cid: 'bafyscreen' as CID },
      secondSubmit: false,
    },
    {
      case: 'deleted record with on-screen CID',
      subject: {
        kind: 'post',
        uri: URI,
        cid: 'bafyscreen' as CID,
      } as AdminActionSubject,
      state: { ...RESTORE_STATE, recordState: 'deleted' },
      reviewedSubject: undefined,
      secondSubmit: false,
    },
    {
      case: 'unavailable record with on-screen CID',
      subject: {
        kind: 'post',
        uri: URI,
        cid: 'bafyscreen' as CID,
      } as AdminActionSubject,
      state: { ...RESTORE_STATE, recordState: 'unavailable' },
      reviewedSubject: undefined,
      secondSubmit: false,
    },
  ])(
    'R-C1: maps $case to the complete restore input',
    async ({ subject, state, reviewedSubject, secondSubmit }) => {
      const h = restoreHarness(state)

      expect(await h.run(subject)).toEqual({
        code: 'Applied',
        item: REFRESHED_ITEM,
        result: RESTORE_RESULT,
      })
      expect(h.getSubjectState).toHaveBeenCalledWith({ subject: URI })
      expect(h.restoreContent).toHaveBeenCalledTimes(1)
      const input = h.restoreContent.mock.calls[0][0]
      expect(input).toEqual({
        actionId: 'a1',
        expectedVersion: 'v3',
        idempotencyKey: expect.stringMatching(UUID_PATTERN),
        reason: 'social.coves.moderation.defs#reasonSpam',
        ...(reviewedSubject ? { reviewedSubject } : {}),
      })
      if (!reviewedSubject) expect('reviewedSubject' in input).toBe(false)

      if (secondSubmit) {
        expect(await h.run(subject)).toEqual({
          code: 'Applied',
          item: REFRESHED_ITEM,
          result: RESTORE_RESULT,
        })
        expect(h.getSubjectState).toHaveBeenCalledTimes(2)
        expect(h.restoreContent).toHaveBeenCalledTimes(2)
        expect(h.restoreContent.mock.calls[1][0]).toEqual({
          actionId: 'a1',
          expectedVersion: 'v3',
          idempotencyKey: expect.stringMatching(UUID_PATTERN),
          reason: 'social.coves.moderation.defs#reasonSpam',
          reviewedSubject: { uri: URI, cid: 'bafycurrent' },
        })
        expect(h.restoreContent.mock.calls[1][0].idempotencyKey).not.toBe(
          input.idempotencyKey,
        )
      }
    },
  )

  it('R-C2: a state without local removal rereads the item and sends no restore', async () => {
    const state: ModerationSubjectState = {
      ...STATE,
      version: 'v3',
    }
    const h = restoreHarness(state)
    const subject: AdminActionSubject = { kind: 'post', uri: URI }

    expect(await h.run(subject)).toEqual({
      code: 'NothingToRestore',
      item: REFRESHED_ITEM,
      state,
    })
    expect(h.getSubjectState).toHaveBeenCalledWith({ subject: URI })
    expect(h.refresh).toHaveBeenCalledWith(subject)
    expect(h.restoreContent).not.toHaveBeenCalled()
  })

  it('R-C9: a removal other than the expected one rereads the item as DecisionChanged and sends no restore', async () => {
    const state: ModerationSubjectState = {
      ...RESTORE_STATE,
      localRemoval: { serviceDid: 'did:web:coves.test' as DID, actionId: 'b2' },
    }
    const h = restoreHarness(state)
    const subject: AdminActionSubject = { kind: 'post', uri: URI }

    expect(
      await h.submission.submit({
        subject,
        reason: REASON,
        expectedActionId: 'a1',
      }),
    ).toEqual({ code: 'DecisionChanged', item: REFRESHED_ITEM, state })
    expect(h.refresh).toHaveBeenCalledWith(subject)
    expect(h.restoreContent).not.toHaveBeenCalled()
  })

  it('R-C9: the expected removal still in place is restored', async () => {
    const h = restoreHarness()

    expect(
      await h.submission.submit({
        subject: { kind: 'post', uri: URI },
        reason: REASON,
        expectedActionId: 'a1',
      }),
    ).toEqual({
      code: 'Applied',
      item: REFRESHED_ITEM,
      result: RESTORE_RESULT,
    })
    expect(h.restoreContent).toHaveBeenCalledWith(
      expect.objectContaining({ actionId: 'a1' }),
    )
  })

  describe('R-C10: expected CID from a modlog snapshot', () => {
    const CAPTURED = 'bafycurrent' as CID
    const POST_SUBJECT: AdminActionSubject = { kind: 'post', uri: URI }

    it('reviews the captured version, not currentSubject', async () => {
      const h = restoreHarness()

      expect(
        await h.submission.submit({
          subject: POST_SUBJECT,
          reason: REASON,
          expectedActionId: 'a1',
          expectedCid: CAPTURED,
        }),
      ).toEqual({
        code: 'Applied',
        item: REFRESHED_ITEM,
        result: RESTORE_RESULT,
      })
      expect(h.restoreContent).toHaveBeenCalledWith({
        actionId: 'a1',
        expectedVersion: 'v3',
        idempotencyKey: expect.stringMatching(UUID_PATTERN),
        reason: REASON,
        reviewedSubject: { uri: URI, cid: CAPTURED },
      })
    })

    it('a current version other than the captured one sends nothing', async () => {
      const state: ModerationSubjectState = {
        ...RESTORE_STATE,
        currentSubject: { uri: URI, cid: 'bafyedited' as CID },
      }
      const h = restoreHarness(state)

      expect(
        await h.submission.submit({
          subject: POST_SUBJECT,
          reason: REASON,
          expectedCid: CAPTURED,
        }),
      ).toEqual({ code: 'EditedSinceRemoval' })
      expect(h.restoreContent).not.toHaveBeenCalled()
      expect(h.refresh).not.toHaveBeenCalled()
    })

    it('a present record without currentSubject sends nothing', async () => {
      const { currentSubject: _omitted, ...state } = RESTORE_STATE
      const h = restoreHarness(state)

      expect(
        await h.submission.submit({
          subject: POST_SUBJECT,
          reason: REASON,
          expectedCid: CAPTURED,
        }),
      ).toEqual({ code: 'EditedSinceRemoval' })
      expect(h.restoreContent).not.toHaveBeenCalled()
    })

    it('ContentChanged from the server does not reread a new version', async () => {
      const h = restoreHarness()
      h.restoreContent.mockRejectedValueOnce(
        new XrpcError(409, 'ContentChanged', 'Content changed'),
      )

      expect(
        await h.submission.submit({
          subject: POST_SUBJECT,
          reason: REASON,
          expectedCid: CAPTURED,
        }),
      ).toEqual({ code: 'EditedSinceRemoval' })
      expect(h.getSubjectState).toHaveBeenCalledTimes(1)
      expect(h.refresh).not.toHaveBeenCalled()
      expect(await h.submission.retry()).toEqual({
        code: 'ActionFailed',
        errorName: 'NothingToRetry',
      })
      expect(h.restoreContent).toHaveBeenCalledTimes(1)
    })

    it('a Temporary retry keeps the captured version', async () => {
      const h = restoreHarness()
      h.restoreContent
        .mockRejectedValueOnce(
          new XrpcError(503, 'ModerationUnavailable', 'Unavailable'),
        )
        .mockRejectedValueOnce(
          new XrpcError(409, 'ContentChanged', 'Content changed'),
        )

      expect(
        await h.submission.submit({
          subject: POST_SUBJECT,
          reason: REASON,
          expectedCid: CAPTURED,
        }),
      ).toEqual({ code: 'Temporary', errorName: 'ModerationUnavailable' })
      expect(await h.submission.retry()).toEqual({
        code: 'EditedSinceRemoval',
      })
      expect(h.restoreContent.mock.calls[1][0]).toEqual(
        h.restoreContent.mock.calls[0][0],
      )
      expect(h.refresh).not.toHaveBeenCalled()
    })

    it('a deleted record restores as today, without a reviewed subject', async () => {
      const { currentSubject: _omitted, ...rest } = RESTORE_STATE
      const state: ModerationSubjectState = { ...rest, recordState: 'deleted' }
      const h = restoreHarness(state)

      expect(
        await h.submission.submit({
          subject: POST_SUBJECT,
          reason: REASON,
          expectedCid: CAPTURED,
        }),
      ).toEqual({
        code: 'Applied',
        item: REFRESHED_ITEM,
        result: RESTORE_RESULT,
      })
      expect('reviewedSubject' in h.restoreContent.mock.calls[0][0]).toBe(false)
    })

    it('without expectedCid, ContentChanged still rereads the new version', async () => {
      const h = restoreHarness()
      h.restoreContent.mockRejectedValueOnce(
        new XrpcError(409, 'ContentChanged', 'Content changed'),
      )

      expect(await h.run(POST_SUBJECT)).toEqual({
        code: 'ContentChanged',
        item: REFRESHED_ITEM,
        state: RESTORE_STATE,
      })
      expect(h.refresh).toHaveBeenCalledWith(POST_SUBJECT)
    })
  })

  it('R-C2: a failed item reread retries NothingToRestore without a procedure', async () => {
    const state: ModerationSubjectState = { ...STATE, version: 'v3' }
    const h = restoreHarness(state)
    const subject: AdminActionSubject = { kind: 'post', uri: URI }
    h.refresh.mockRejectedValueOnce(new TypeError('Failed to fetch'))

    expect(await h.run(subject)).toEqual({
      code: 'StateReadFailed',
      errorName: 'TypeError',
    })
    expect(h.restoreContent).not.toHaveBeenCalled()
    expect(await h.submission.retry()).toEqual({
      code: 'NothingToRestore',
      item: REFRESHED_ITEM,
      state,
    })
    expect(h.getSubjectState).toHaveBeenCalledTimes(2)
    expect(h.refresh).toHaveBeenCalledTimes(2)
    expect(h.refresh).toHaveBeenCalledWith(subject)
    expect(h.restoreContent).not.toHaveBeenCalled()
  })

  it.each(['DecisionNotFound', 'InvalidDecision'])(
    'R-C3: %s rereads state and item as DecisionChanged',
    async (errorName) => {
      const h = restoreHarness()
      const subject: AdminActionSubject = { kind: 'post', uri: URI }
      const rereadState: ModerationSubjectState = {
        ...RESTORE_STATE,
        version: 'v4',
      }
      h.getSubjectState
        .mockResolvedValueOnce({ state: RESTORE_STATE })
        .mockResolvedValueOnce({ state: rereadState })
      h.restoreContent.mockRejectedValueOnce(
        new XrpcError(400, errorName, 'Decision changed'),
      )

      expect(await h.run(subject)).toEqual({
        code: 'DecisionChanged',
        state: rereadState,
        item: REFRESHED_ITEM,
      })
      expect(h.getSubjectState).toHaveBeenCalledTimes(2)
      expect(h.getSubjectState).toHaveBeenNthCalledWith(1, { subject: URI })
      expect(h.getSubjectState).toHaveBeenNthCalledWith(2, { subject: URI })
      expect(h.restoreContent).toHaveBeenCalledTimes(1)
      expect(h.refresh).toHaveBeenCalledWith(subject)
    },
  )

  it('R-C3: a failed DecisionChanged state reread retries without resending restore', async () => {
    const h = restoreHarness()
    const subject: AdminActionSubject = { kind: 'post', uri: URI }
    const rereadState: ModerationSubjectState = {
      ...RESTORE_STATE,
      version: 'v4',
    }
    h.getSubjectState
      .mockResolvedValueOnce({ state: RESTORE_STATE })
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce({ state: rereadState })
    h.restoreContent.mockRejectedValueOnce(
      new XrpcError(400, 'DecisionNotFound', 'Decision changed'),
    )

    expect(await h.run(subject)).toEqual({
      code: 'StateReadFailed',
      errorName: 'TypeError',
    })
    expect(h.restoreContent).toHaveBeenCalledTimes(1)
    expect(await h.submission.retry()).toEqual({
      code: 'DecisionChanged',
      state: rereadState,
      item: REFRESHED_ITEM,
    })
    expect(h.getSubjectState).toHaveBeenCalledTimes(3)
    expect(h.refresh).toHaveBeenCalledWith(subject)
    expect(h.restoreContent).toHaveBeenCalledTimes(1)
  })

  it.each([
    {
      case: 'applied and still removed',
      result: { outcome: 'applied', state: RESTORE_STATE },
      refreshFails: false,
      expected: {
        code: 'RestoredStillUnavailable',
        result: { outcome: 'applied', state: RESTORE_STATE },
        item: REFRESHED_ITEM,
      },
    },
    {
      case: 'applied and deleted',
      result: {
        outcome: 'applied',
        state: { ...RESTORED_STATE, recordState: 'deleted' },
      },
      refreshFails: false,
      expected: {
        code: 'RestoredStillUnavailable',
        result: {
          outcome: 'applied',
          state: { ...RESTORED_STATE, recordState: 'deleted' },
        },
        item: REFRESHED_ITEM,
      },
    },
    {
      case: 'applied and unavailable',
      result: {
        outcome: 'applied',
        state: { ...RESTORED_STATE, recordState: 'unavailable' },
      },
      refreshFails: false,
      expected: {
        code: 'RestoredStillUnavailable',
        result: {
          outcome: 'applied',
          state: { ...RESTORED_STATE, recordState: 'unavailable' },
        },
        item: REFRESHED_ITEM,
      },
    },
    {
      case: 'applied and still removed with refresh failure',
      result: { outcome: 'applied', state: RESTORE_STATE },
      refreshFails: true,
      expected: {
        code: 'RestoredStillUnavailable',
        result: { outcome: 'applied', state: RESTORE_STATE },
      },
    },
    {
      case: 'applied and clear with refresh failure',
      result: RESTORE_RESULT,
      refreshFails: true,
      expected: {
        code: 'AppliedRefreshFailed',
        state: RESTORED_STATE,
        result: RESTORE_RESULT,
      },
    },
    {
      case: 'applied and clear with item',
      result: RESTORE_RESULT,
      refreshFails: false,
      expected: {
        code: 'Applied',
        item: REFRESHED_ITEM,
        result: RESTORE_RESULT,
      },
    },
    {
      case: 'unchanged and still removed',
      result: { outcome: 'unchanged', state: RESTORE_STATE },
      refreshFails: false,
      expected: {
        code: 'RestoredStillUnavailable',
        result: { outcome: 'unchanged', state: RESTORE_STATE },
        item: REFRESHED_ITEM,
      },
    },
    {
      case: 'unchanged and deleted',
      result: {
        outcome: 'unchanged',
        state: { ...RESTORED_STATE, recordState: 'deleted' },
      },
      refreshFails: false,
      expected: {
        code: 'RestoredStillUnavailable',
        result: {
          outcome: 'unchanged',
          state: { ...RESTORED_STATE, recordState: 'deleted' },
        },
        item: REFRESHED_ITEM,
      },
    },
    {
      case: 'unchanged and still removed with refresh failure',
      result: { outcome: 'unchanged', state: RESTORE_STATE },
      refreshFails: true,
      expected: {
        code: 'RestoredStillUnavailable',
        result: { outcome: 'unchanged', state: RESTORE_STATE },
      },
    },
    {
      case: 'unchanged and clear with item',
      result: { outcome: 'unchanged', state: RESTORED_STATE },
      refreshFails: false,
      expected: {
        code: 'Unchanged',
        item: REFRESHED_ITEM,
        result: { outcome: 'unchanged', state: RESTORED_STATE },
      },
    },
  ])(
    'R-C4: classifies $case from the mutation result and item reread',
    async ({ result, refreshFails, expected }) => {
      const h = restoreHarness(RESTORE_STATE, result)
      if (refreshFails)
        h.refresh.mockRejectedValueOnce(new TypeError('Failed to fetch'))

      const outcome = await h.run()

      expect(outcome).toEqual(expected)
      if (expected.code === 'RestoredStillUnavailable' && refreshFails)
        expect('item' in outcome).toBe(false)
      expect(h.getSubjectState).toHaveBeenCalledWith({ subject: URI })
      expect(h.restoreContent).toHaveBeenCalledTimes(1)
      expect(h.refresh).toHaveBeenCalledWith({ kind: 'post', uri: URI })
    },
  )

  it.each([
    {
      case: 'StateConflict 409',
      error: new XrpcError(409, 'StateConflict', 'Version changed'),
      expected: {
        code: 'StateConflict',
        state: { ...RESTORE_STATE, version: 'v4' },
      },
      replay: false,
    },
    {
      case: '503',
      error: new XrpcError(503, 'ModerationUnavailable', 'Service unavailable'),
      expected: { code: 'Temporary', errorName: 'ModerationUnavailable' },
      replay: true,
    },
  ])(
    'R-C6: $case follows shared recovery and retry rules',
    async ({ error, expected, replay }) => {
      const h = restoreHarness()
      const rereadState: ModerationSubjectState = {
        ...RESTORE_STATE,
        version: 'v4',
      }
      h.getSubjectState
        .mockResolvedValueOnce({ state: RESTORE_STATE })
        .mockResolvedValueOnce({ state: rereadState })
      h.restoreContent.mockRejectedValueOnce(error)

      expect(await h.run()).toEqual(expected)
      expect(h.getSubjectState).toHaveBeenCalledTimes(replay ? 1 : 2)
      expect(h.restoreContent).toHaveBeenCalledTimes(1)
      if (replay) {
        const firstInput = h.restoreContent.mock.calls[0][0]
        expect(firstInput).toEqual({
          actionId: 'a1',
          expectedVersion: 'v3',
          idempotencyKey: expect.stringMatching(UUID_PATTERN),
          reason: 'social.coves.moderation.defs#reasonSpam',
          reviewedSubject: { uri: URI, cid: 'bafycurrent' },
        })
        expect(await h.submission.retry()).toEqual({
          code: 'Applied',
          item: REFRESHED_ITEM,
          result: RESTORE_RESULT,
        })
        expect(h.getSubjectState).toHaveBeenCalledTimes(1)
        expect(h.restoreContent).toHaveBeenCalledTimes(2)
        expect(h.restoreContent.mock.calls[1][0]).toEqual(firstInput)
        expect(h.restoreContent.mock.calls[1][0].idempotencyKey).toBe(
          firstInput.idempotencyKey,
        )
      }
    },
  )

  it('R-C8: ContentChanged refreshes the item and confirms its new on-screen CID with the carried version', async () => {
    const h = restoreHarness()
    const subject: AdminActionSubject = {
      kind: 'comment',
      uri: URI,
      cid: 'bafyscreen' as CID,
    }
    const rereadState: ModerationSubjectState = {
      ...RESTORE_STATE,
      version: 'v4',
    }
    const rereadItem = { ...REFRESHED_ITEM, cid: 'bafyrefreshed' as CID }
    h.getSubjectState
      .mockResolvedValueOnce({ state: RESTORE_STATE })
      .mockResolvedValueOnce({ state: rereadState })
      .mockResolvedValueOnce({ state: { ...RESTORE_STATE, version: 'v5' } })
    h.restoreContent.mockRejectedValueOnce(
      new XrpcError(409, 'ContentChanged', 'Content changed'),
    )
    h.refresh.mockResolvedValueOnce(rereadItem)

    expect(await h.run(subject)).toEqual({
      code: 'ContentChanged',
      state: rereadState,
      item: rereadItem,
    })
    expect(h.getSubjectState).toHaveBeenCalledTimes(2)
    expect(h.getSubjectState).toHaveBeenNthCalledWith(1, { subject: URI })
    expect(h.getSubjectState).toHaveBeenNthCalledWith(2, { subject: URI })
    expect(h.refresh).toHaveBeenCalledTimes(1)
    expect(h.refresh).toHaveBeenCalledWith(subject)
    expect(h.restoreContent).toHaveBeenNthCalledWith(1, {
      actionId: 'a1',
      expectedVersion: 'v3',
      idempotencyKey: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      reason: 'social.coves.moderation.defs#reasonSpam',
      reviewedSubject: { uri: URI, cid: 'bafyscreen' },
    })

    expect(
      await h.run({ kind: 'comment', uri: URI, cid: 'bafyrefreshed' as CID }),
    ).toEqual({ code: 'Applied', item: REFRESHED_ITEM, result: RESTORE_RESULT })
    expect(h.getSubjectState).toHaveBeenCalledTimes(2)
    expect(h.restoreContent).toHaveBeenCalledTimes(2)
    expect(h.restoreContent).toHaveBeenNthCalledWith(2, {
      actionId: 'a1',
      expectedVersion: 'v4',
      idempotencyKey: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      reason: 'social.coves.moderation.defs#reasonSpam',
      reviewedSubject: { uri: URI, cid: 'bafyrefreshed' },
    })
  })

  it('R-C6: a failed initial state read retries the restore read', async () => {
    const h = restoreHarness()
    h.getSubjectState.mockRejectedValueOnce(new TypeError('Failed to fetch'))

    expect(await h.run()).toEqual({
      code: 'StateReadFailed',
      errorName: 'TypeError',
    })
    expect(h.restoreContent).not.toHaveBeenCalled()
    expect(await h.submission.retry()).toEqual({
      code: 'Applied',
      item: REFRESHED_ITEM,
      result: RESTORE_RESULT,
    })
    expect(h.getSubjectState).toHaveBeenCalledTimes(2)
    expect(h.restoreContent).toHaveBeenCalledTimes(1)
    expect(h.restoreContent.mock.calls[0][0]).toHaveProperty(
      'expectedVersion',
      'v3',
    )
  })

  it('R-C6: a Forbidden initial state read is PermissionLost with nothing to retry', async () => {
    const h = restoreHarness()
    h.getSubjectState.mockRejectedValueOnce(
      new XrpcError(403, 'Forbidden', 'Not an admin'),
    )

    expect(await h.run()).toEqual({
      code: 'PermissionLost',
      errorName: 'Forbidden',
    })
    expect(await h.submission.retry()).toEqual({
      code: 'ActionFailed',
      errorName: 'NothingToRetry',
    })
    expect(h.getSubjectState).toHaveBeenCalledTimes(1)
    expect(h.restoreContent).not.toHaveBeenCalled()
  })

  it.each(['StateConflict', 'IdempotencyConflict'])(
    'R-C6: after %s the next submit sends the reread version without another state read',
    async (errorName) => {
      const h = restoreHarness()
      const rereadState: ModerationSubjectState = {
        ...RESTORE_STATE,
        version: 'v4',
      }
      h.getSubjectState
        .mockResolvedValueOnce({ state: RESTORE_STATE })
        .mockResolvedValueOnce({ state: rereadState })
      h.restoreContent.mockRejectedValueOnce(
        new XrpcError(409, errorName, 'Conflict'),
      )

      expect(await h.run()).toEqual({
        code: 'StateConflict',
        state: rereadState,
      })
      expect(h.getSubjectState).toHaveBeenCalledTimes(2)

      expect(await h.run()).toEqual({
        code: 'Applied',
        item: REFRESHED_ITEM,
        result: RESTORE_RESULT,
      })
      expect(h.getSubjectState).toHaveBeenCalledTimes(2)
      expect(h.restoreContent).toHaveBeenCalledTimes(2)
      expect(h.restoreContent.mock.calls[0][0]).toHaveProperty(
        'expectedVersion',
        'v3',
      )
      expect(h.restoreContent.mock.calls[1][0]).toHaveProperty(
        'expectedVersion',
        'v4',
      )
    },
  )

  it('R-C3: a failed DecisionChanged item refresh retries the recovery without resending restore', async () => {
    const h = restoreHarness()
    const subject: AdminActionSubject = { kind: 'post', uri: URI }
    const rereadState: ModerationSubjectState = {
      ...RESTORE_STATE,
      version: 'v4',
    }
    h.getSubjectState
      .mockResolvedValueOnce({ state: RESTORE_STATE })
      .mockResolvedValueOnce({ state: rereadState })
      .mockResolvedValueOnce({ state: rereadState })
    h.restoreContent.mockRejectedValueOnce(
      new XrpcError(400, 'DecisionNotFound', 'Decision changed'),
    )
    h.refresh.mockRejectedValueOnce(new TypeError('Failed to fetch'))

    expect(await h.run(subject)).toEqual({
      code: 'StateReadFailed',
      errorName: 'TypeError',
    })
    expect(await h.submission.retry()).toEqual({
      code: 'DecisionChanged',
      state: rereadState,
      item: REFRESHED_ITEM,
    })
    expect(h.getSubjectState).toHaveBeenCalledTimes(3)
    expect(h.refresh).toHaveBeenCalledTimes(2)
    expect(h.refresh).toHaveBeenCalledWith(subject)
    expect(h.restoreContent).toHaveBeenCalledTimes(1)
  })
})

describe('submitRemoval', () => {
  it('B4: returns the refreshed item with its empty viewer moderation after applying removal', async () => {
    const h = harness()
    const outcome = await h.run()

    expect(h.removeContent).toHaveBeenCalledTimes(1)
    expect(h.refresh).toHaveBeenCalledTimes(1)
    expect(h.refresh).toHaveBeenCalledWith(SUBJECT)
    expect(h.removeContent.mock.invocationCallOrder[0]).toBeLessThan(
      h.refresh.mock.invocationCallOrder[0],
    )
    expect(outcome).toEqual({
      code: 'Applied',
      result: RESULT,
      item: { uri: URI, cid: CID_CURRENT, viewer: { moderation: [] } },
    })
    if (outcome.code === 'Applied') expect(outcome.item).toBe(REFRESHED_ITEM)
  })

  it('B1: re-reads state and uses each current version and a new UUID with the on-screen CID', async () => {
    const h = harness()
    h.getSubjectState
      .mockResolvedValueOnce({ state: STATE })
      .mockResolvedValueOnce({
        state: {
          ...STATE,
          version: 'v2',
          currentSubject: { uri: URI, cid: CID_NEXT },
        },
      })

    await h.run('  ')
    await h.run('  ')

    expect(h.getSubjectState).toHaveBeenCalledTimes(2)
    expect(h.getSubjectState).toHaveBeenNthCalledWith(1, { subject: URI })
    expect(h.getSubjectState).toHaveBeenNthCalledWith(2, { subject: URI })
    expect(h.removeContent).toHaveBeenCalledTimes(2)
    expect(h.removeContent).toHaveBeenNthCalledWith(1, {
      subject: { uri: URI, cid: CID_ON_SCREEN },
      expectedVersion: 'v1',
      reason: 'social.coves.moderation.defs#reasonSpam',
      idempotencyKey: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    })
    expect(h.removeContent).toHaveBeenNthCalledWith(2, {
      subject: { uri: URI, cid: CID_ON_SCREEN },
      expectedVersion: 'v2',
      reason: 'social.coves.moderation.defs#reasonSpam',
      idempotencyKey: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    })
    expect(h.getSubjectState.mock.invocationCallOrder[0]).toBeLessThan(
      h.removeContent.mock.invocationCallOrder[0],
    )
    expect(h.getSubjectState.mock.invocationCallOrder[1]).toBeLessThan(
      h.removeContent.mock.invocationCallOrder[1],
    )
    expect(globalThis.crypto.randomUUID).toHaveBeenCalledTimes(2)
  })

  it.each([
    {
      case: 'a different current CID',
      currentSubject: { uri: URI, cid: CID_CURRENT },
    },
    { case: 'no current subject', currentSubject: undefined },
  ])(
    'B2: sends the on-screen CID when state has $case',
    async ({ currentSubject }) => {
      const h = harness({
        subject: URI,
        version: 'v1',
        recordState: 'present',
        ...(currentSubject ? { currentSubject } : {}),
        moderation: { state: 'clear' },
      })

      await h.run()

      expect(h.removeContent).toHaveBeenCalledWith(
        expect.objectContaining({
          subject: { uri: URI, cid: CID_ON_SCREEN },
          expectedVersion: 'v1',
        }),
      )
    },
  )

  it('B3: trims a non-empty private note', async () => {
    const h = harness()

    await h.run('  needs review  ')

    expect(h.removeContent).toHaveBeenCalledWith(
      expect.objectContaining({ privateNote: 'needs review' }),
    )
  })

  it('B3: omits the privateNote key for whitespace-only notes', async () => {
    const h = harness()

    await h.run('  \t  ')

    expect(h.removeContent).toHaveBeenCalledTimes(1)
    expect(h.removeContent.mock.calls[0][0]).not.toHaveProperty('privateNote')
  })

  it('B5: returns Unchanged with the refreshed item', async () => {
    const h = harness(STATE, { outcome: 'unchanged', state: STATE })

    const outcome = await h.run()

    expect(h.refresh).toHaveBeenCalledWith(SUBJECT)
    expect(outcome).toEqual({
      code: 'Unchanged',
      result: { outcome: 'unchanged', state: STATE },
      item: REFRESHED_ITEM,
    })
    if (outcome.code === 'Unchanged') expect(outcome.item).toBe(REFRESHED_ITEM)
  })

  it.each([
    { mutationOutcome: 'applied', failure: 'network', errorName: 'TypeError' },
    { mutationOutcome: 'applied', failure: '401', errorName: 'AuthRequired' },
    {
      mutationOutcome: 'unchanged',
      failure: 'network',
      errorName: 'TypeError',
    },
    { mutationOutcome: 'unchanged', failure: '401', errorName: 'AuthRequired' },
  ] as const)(
    'B6: $mutationOutcome followed by refresh $failure remains AppliedRefreshFailed',
    async ({ mutationOutcome, failure, errorName }) => {
      const preMutationState: ModerationSubjectState = {
        ...STATE,
        version: 'v1',
        moderation: { state: 'clear' },
      }
      const result: ModerationMutationResult = {
        outcome: mutationOutcome,
        state: { ...STATE, version: 'v2', moderation: { state: 'removed' } },
      }
      const h = harness(preMutationState, result)
      h.refresh.mockRejectedValueOnce(
        failure === 'network'
          ? new TypeError('Failed to fetch')
          : new XrpcError(401, 'AuthRequired', `Refresh failed for ${URI}`),
      )

      const outcome = await h.run('secret note text')

      expect(outcome).toEqual({
        code: 'AppliedRefreshFailed',
        state: result.state,
        result,
      })
      if (outcome.code === 'AppliedRefreshFailed')
        expect(outcome.state).toBe(result.state)
      expect(h.removeContent).toHaveBeenCalledTimes(1)
      const entries = loggedEntries()
      expect(entries).toHaveLength(1)
      expect(entries.join(' ')).toContain(errorName)
      expect(entries.join(' ')).not.toContain(URI)
      expect(entries.join(' ')).not.toContain(REASON)
      expect(entries.join(' ')).not.toContain('secret note text')
    },
  )

  it.each([
    {
      failure: 'service unavailable',
      error: new XrpcError(503, 'ModerationUnavailable', `Failed for ${URI}`),
      errorName: 'ModerationUnavailable',
    },
    {
      failure: 'network',
      error: new TypeError('Failed to fetch'),
      errorName: 'TypeError',
    },
  ])(
    'B7: state read $failure stops before mutation',
    async ({ error, errorName }) => {
      const h = harness()
      h.getSubjectState.mockRejectedValueOnce(error)

      const outcome = await h.run('secret note text')

      expect(outcome).toEqual({ code: 'StateReadFailed', errorName })
      expect(h.removeContent).not.toHaveBeenCalled()
      expect(h.refresh).not.toHaveBeenCalled()
      const entries = loggedEntries()
      expect(entries).toHaveLength(1)
      expect(entries.join(' ')).toContain(errorName)
      expect(entries.join(' ')).not.toContain(URI)
      expect(entries.join(' ')).not.toContain(REASON)
      expect(entries.join(' ')).not.toContain('secret note text')
    },
  )

  it.each(['getSubjectState', 'removeContent'] as const)(
    'B8: 401 from %s returns SessionExpired without logging',
    async (failureAt) => {
      const h = harness()
      const error = new XrpcError(401, 'AuthRequired', `Failed for ${URI}`)
      h[failureAt].mockRejectedValueOnce(error)

      const outcome = await h.run('secret note text')

      expect(outcome).toEqual({
        code: 'SessionExpired',
        errorName: 'AuthRequired',
      })
      expect(h.getSubjectState).toHaveBeenCalledTimes(1)
      expect(h.removeContent).toHaveBeenCalledTimes(
        failureAt === 'removeContent' ? 1 : 0,
      )
      expect(h.refresh).not.toHaveBeenCalled()
      expect(loggedEntries()).toHaveLength(0)
    },
  )

  it('B9: a display subject does not qualify as a strong removal subject', () => {
    const subject: AdminActionSubject = { kind: 'post', uri: URI }
    const h = harness()
    const invalidSubmission = () =>
      h.submission.submit({
        // @ts-expect-error A subject without a CID cannot be submitted for removal.
        subject,
        reason: REASON,
      })

    expect(invalidSubmission).toBeTypeOf('function')
  })

  it.each([
    'InvalidRequest',
    'InvalidSubject',
    'UnsupportedReason',
    'UnsupportedLabel',
    'BrandNewError',
  ])('B10: %s from removeContent fails safely', async (errorName) => {
    const h = harness()
    h.removeContent.mockRejectedValueOnce(
      new XrpcError(400, errorName, `Failed to remove ${URI}`),
    )

    const outcome = await h.run('secret note text')

    expect(outcome).toEqual({ code: 'ActionFailed', errorName })
    expect(h.removeContent).toHaveBeenCalledTimes(1)
    expect(h.refresh).not.toHaveBeenCalled()
    const entries = loggedEntries()
    expect(entries).toHaveLength(1)
    expect(entries.join(' ')).toContain(errorName)
    expect(entries.join(' ')).not.toContain(URI)
    expect(entries.join(' ')).not.toContain(REASON)
    expect(entries.join(' ')).not.toContain('secret note text')
  })
})

describe('removal submission validation and conflict recovery', () => {
  it('B11: rejects a trimmed note of 1001 graphemes before any request', async () => {
    const h = harness()

    const outcome = await h.run(`  ${'a'.repeat(1001)}  `)

    expect(outcome).toEqual({ code: 'NoteTooLong' })
    expect(h.getSubjectState).not.toHaveBeenCalled()
    expect(h.removeContent).not.toHaveBeenCalled()
  })

  it('B11: sends exactly 1000 trimmed ASCII graphemes', async () => {
    const h = harness()

    await h.run(`  ${'a'.repeat(1000)}  `)

    expect(h.removeContent).toHaveBeenCalledWith(
      expect.objectContaining({ privateNote: 'a'.repeat(1000) }),
    )
  })

  it.each([
    { case: '800 family emojis (20000 bytes)', note: '👨‍👩‍👧‍👦'.repeat(800) },
    {
      case: '400 family emojis plus a (10001 bytes)',
      note: `${'👨‍👩‍👧‍👦'.repeat(400)}a`,
    },
  ])('B12: rejects $case before any request', async ({ note }) => {
    const h = harness()

    const outcome = await h.run(note)

    expect(outcome).toEqual({ code: 'NoteTooLong' })
    expect(h.getSubjectState).not.toHaveBeenCalled()
    expect(h.removeContent).not.toHaveBeenCalled()
  })

  it('B12: sends 400 family emojis (exactly 10000 bytes)', async () => {
    const h = harness()

    await h.run('👨‍👩‍👧‍👦'.repeat(400))

    expect(h.removeContent).toHaveBeenCalledWith(
      expect.objectContaining({ privateNote: '👨‍👩‍👧‍👦'.repeat(400) }),
    )
  })

  it('B13: StateConflict carries the reread version for one confirm, then reads again', async () => {
    const h = harness()
    const rereadState: ModerationSubjectState = { ...STATE, version: 'v2' }
    const laterState: ModerationSubjectState = { ...STATE, version: 'v3' }
    h.getSubjectState
      .mockResolvedValueOnce({ state: STATE })
      .mockResolvedValueOnce({ state: rereadState })
      .mockResolvedValueOnce({ state: laterState })
    h.removeContent.mockRejectedValueOnce(
      new XrpcError(409, 'StateConflict', 'Version changed'),
    )
    vi.mocked(globalThis.crypto.randomUUID).mockReturnValueOnce(
      'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    )

    const conflict = await h.run()
    expect(conflict).toEqual({ code: 'StateConflict', state: rereadState })
    expect(h.getSubjectState).toHaveBeenCalledTimes(2)

    const confirmed = await h.run()
    expect(confirmed).toEqual({
      code: 'Applied',
      result: RESULT,
      item: REFRESHED_ITEM,
    })
    expect(h.getSubjectState).toHaveBeenCalledTimes(2)
    expect(h.removeContent).toHaveBeenNthCalledWith(2, {
      subject: { uri: URI, cid: CID_ON_SCREEN },
      expectedVersion: 'v2',
      reason: REASON,
      idempotencyKey: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    })

    await h.run()
    expect(h.getSubjectState).toHaveBeenCalledTimes(3)
    expect(h.removeContent).toHaveBeenNthCalledWith(3, {
      subject: { uri: URI, cid: CID_ON_SCREEN },
      expectedVersion: 'v3',
      reason: REASON,
      idempotencyKey: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    })
    expect(h.removeContent.mock.calls[0][0].idempotencyKey).toBe(
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    )
  })

  it('B14: ContentChanged returns the reread item and confirms its on-screen CID with the carried version', async () => {
    const h = harness()
    const rereadState: ModerationSubjectState = { ...STATE, version: 'v2' }
    const rereadItem = { ...REFRESHED_ITEM, cid: CID_NEXT }
    h.getSubjectState
      .mockResolvedValueOnce({ state: STATE })
      .mockResolvedValueOnce({ state: rereadState })
      .mockResolvedValueOnce({ state: { ...STATE, version: 'v3' } })
    h.removeContent.mockRejectedValueOnce(
      new XrpcError(409, 'ContentChanged', 'Content changed'),
    )
    h.refresh.mockResolvedValueOnce(rereadItem)

    const conflict = await h.run()

    expect(conflict).toEqual({
      code: 'ContentChanged',
      item: rereadItem,
      state: rereadState,
    })
    expect(h.getSubjectState).toHaveBeenCalledTimes(2)
    expect(h.refresh).toHaveBeenCalledTimes(1)
    expect(h.refresh).toHaveBeenCalledWith(SUBJECT)

    const confirmed = await h.submission.submit({
      subject: { ...SUBJECT, cid: CID_NEXT },
      reason: REASON,
    })

    expect(confirmed.code).toBe('Applied')
    expect(h.getSubjectState).toHaveBeenCalledTimes(2)
    expect(h.removeContent).toHaveBeenNthCalledWith(2, {
      subject: { uri: URI, cid: CID_NEXT },
      expectedVersion: 'v2',
      reason: REASON,
      idempotencyKey: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    })
    expect(h.removeContent.mock.calls[0][0].idempotencyKey).toBe(
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    )
  })

  it('B18: IdempotencyConflict rereads state and confirms with a fresh key', async () => {
    const h = harness()
    const rereadState: ModerationSubjectState = { ...STATE, version: 'v2' }
    h.getSubjectState
      .mockResolvedValueOnce({ state: STATE })
      .mockResolvedValueOnce({ state: rereadState })
      .mockResolvedValueOnce({ state: { ...STATE, version: 'v3' } })
    h.removeContent.mockRejectedValueOnce(
      new XrpcError(409, 'IdempotencyConflict', 'Key conflict'),
    )

    const conflict = await h.run()

    expect(conflict).toEqual({ code: 'StateConflict', state: rereadState })
    expect(h.getSubjectState).toHaveBeenCalledTimes(2)

    await h.run()

    expect(h.getSubjectState).toHaveBeenCalledTimes(2)
    expect(h.removeContent).toHaveBeenNthCalledWith(2, {
      subject: { uri: URI, cid: CID_ON_SCREEN },
      expectedVersion: 'v2',
      reason: REASON,
      idempotencyKey: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    })
    expect(h.removeContent.mock.calls[0][0].idempotencyKey).toBe(
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    )
  })

  describe.each([
    { conflictName: 'StateConflict', outcomeCode: 'StateConflict' },
    { conflictName: 'ContentChanged', outcomeCode: 'ContentChanged' },
    { conflictName: 'IdempotencyConflict', outcomeCode: 'StateConflict' },
  ])('B21: $conflictName recovery read', ({ conflictName, outcomeCode }) => {
    it.each([
      {
        failure: '503',
        error: new XrpcError(503, 'ModerationUnavailable', 'Read unavailable'),
        failedOutcome: {
          code: 'StateReadFailed',
          errorName: 'ModerationUnavailable',
        },
      },
      {
        failure: 'Forbidden',
        error: new XrpcError(403, 'Forbidden', 'Access denied'),
        failedOutcome: { code: 'PermissionLost', errorName: 'Forbidden' },
      },
      {
        failure: '401',
        error: new XrpcError(401, 'AuthRequired', 'Session expired'),
        failedOutcome: { code: 'SessionExpired', errorName: 'AuthRequired' },
      },
    ])(
      '$failure resolves without sending another procedure',
      async ({ error, failedOutcome }) => {
        const h = harness()
        const rereadState: ModerationSubjectState = { ...STATE, version: 'v2' }
        const rereadItem = { ...REFRESHED_ITEM, cid: CID_NEXT }
        h.getSubjectState
          .mockResolvedValueOnce({ state: STATE })
          .mockRejectedValueOnce(error)
          .mockResolvedValueOnce({ state: rereadState })
        h.removeContent.mockRejectedValueOnce(
          new XrpcError(409, conflictName, 'Conflict'),
        )
        h.refresh.mockResolvedValueOnce(rereadItem)

        const failure = await h.run()

        expect(failure).toEqual(failedOutcome)
        expect(h.removeContent).toHaveBeenCalledTimes(1)
        expect(h.refresh).not.toHaveBeenCalled()

        if (failedOutcome.code !== 'StateReadFailed') return

        const recovered = await h.submission.retry()

        expect(recovered).toEqual(
          outcomeCode === 'ContentChanged'
            ? { code: 'ContentChanged', state: rereadState, item: rereadItem }
            : { code: 'StateConflict', state: rereadState },
        )
        expect(h.getSubjectState).toHaveBeenCalledTimes(3)
        expect(h.refresh).toHaveBeenCalledTimes(
          conflictName === 'ContentChanged' ? 1 : 0,
        )
        expect(h.removeContent).toHaveBeenCalledTimes(1)
      },
    )
  })

  it('B21: ContentChanged refresh failure retries the reread and item without another procedure', async () => {
    const h = harness()
    const rereadState: ModerationSubjectState = { ...STATE, version: 'v2' }
    const retriedState: ModerationSubjectState = { ...STATE, version: 'v3' }
    const rereadItem = { ...REFRESHED_ITEM, cid: CID_NEXT }
    h.getSubjectState
      .mockResolvedValueOnce({ state: STATE })
      .mockResolvedValueOnce({ state: rereadState })
      .mockResolvedValueOnce({ state: retriedState })
    h.removeContent.mockRejectedValueOnce(
      new XrpcError(409, 'ContentChanged', 'Content changed'),
    )
    h.refresh
      .mockRejectedValueOnce(
        new XrpcError(503, 'ModerationUnavailable', 'Refresh unavailable'),
      )
      .mockResolvedValueOnce(rereadItem)

    const failure = await h.run()

    expect(failure).toEqual({
      code: 'StateReadFailed',
      errorName: 'ModerationUnavailable',
    })
    expect(h.removeContent).toHaveBeenCalledTimes(1)
    expect(loggedEntries()).toEqual([
      'Moderation conflict item refresh failed ModerationUnavailable',
    ])

    const recovered = await h.submission.retry()

    expect(recovered).toEqual({
      code: 'ContentChanged',
      item: rereadItem,
      state: retriedState,
    })
    expect(h.getSubjectState).toHaveBeenCalledTimes(3)
    expect(h.refresh).toHaveBeenCalledTimes(2)
    expect(h.removeContent).toHaveBeenCalledTimes(1)
  })

  it('B15: repeated state-read failures retry the read and then submit the last form', async () => {
    const h = harness()
    h.getSubjectState
      .mockRejectedValueOnce(
        new XrpcError(503, 'ModerationUnavailable', 'Read unavailable'),
      )
      .mockRejectedValueOnce(
        new XrpcError(503, 'ModerationUnavailable', 'Read unavailable'),
      )
      .mockResolvedValueOnce({ state: { ...STATE, version: 'v2' } })

    expect(await h.run('  private context  ')).toEqual({
      code: 'StateReadFailed',
      errorName: 'ModerationUnavailable',
    })
    expect(h.removeContent).not.toHaveBeenCalled()

    expect(await h.submission.retry()).toEqual({
      code: 'StateReadFailed',
      errorName: 'ModerationUnavailable',
    })
    expect(h.removeContent).not.toHaveBeenCalled()

    expect(await h.submission.retry()).toEqual({
      code: 'Applied',
      result: RESULT,
      item: REFRESHED_ITEM,
    })
    expect(h.getSubjectState).toHaveBeenCalledTimes(3)
    expect(h.removeContent).toHaveBeenCalledTimes(1)
    expect(h.removeContent).toHaveBeenCalledWith({
      subject: { uri: URI, cid: CID_ON_SCREEN },
      reason: 'social.coves.moderation.defs#reasonSpam',
      privateNote: 'private context',
      expectedVersion: 'v2',
      idempotencyKey: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    })
  })

  it.each([
    {
      failure: 'ModerationUnavailable 503',
      error: new XrpcError(503, 'ModerationUnavailable', 'Service unavailable'),
      errorName: 'ModerationUnavailable',
    },
    {
      failure: 'network TypeError',
      error: new TypeError('Failed to fetch'),
      errorName: 'TypeError',
    },
  ])(
    'B16/B17: $failure retries the identical removal input through repeated failures',
    async ({ error, errorName }) => {
      const h = harness()
      h.removeContent.mockRejectedValueOnce(error).mockRejectedValueOnce(error)

      expect(await h.run('  private context  ')).toEqual({
        code: 'Temporary',
        errorName,
      })
      expect(h.removeContent).toHaveBeenCalledWith({
        subject: { uri: URI, cid: CID_ON_SCREEN },
        reason: 'social.coves.moderation.defs#reasonSpam',
        privateNote: 'private context',
        expectedVersion: 'v1',
        idempotencyKey: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      })
      const firstInput = structuredClone(h.removeContent.mock.calls[0][0])

      expect(await h.submission.retry()).toEqual({
        code: 'Temporary',
        errorName,
      })
      expect(await h.submission.retry()).toEqual({
        code: 'Applied',
        result: RESULT,
        item: REFRESHED_ITEM,
      })
      expect(h.getSubjectState).toHaveBeenCalledTimes(1)
      expect(h.removeContent).toHaveBeenCalledTimes(3)
      expect(h.removeContent.mock.calls[1][0]).toEqual(firstInput)
      expect(h.removeContent.mock.calls[2][0]).toEqual(firstInput)
    },
  )

  it.each([
    { failure: '502 Bad Gateway', status: 502, errorName: 'Bad Gateway' },
    {
      failure: '504 Gateway Timeout',
      status: 504,
      errorName: 'Gateway Timeout',
    },
    { failure: '503 UnknownError', status: 503, errorName: 'UnknownError' },
    {
      failure: '429 RateLimitExceeded',
      status: 429,
      errorName: 'RateLimitExceeded',
    },
  ])(
    'B16: $failure from removeContent is Temporary and retries the same key',
    async ({ status, errorName }) => {
      const h = harness()
      h.removeContent.mockRejectedValueOnce(
        new XrpcError(status, errorName, 'Upstream failure'),
      )

      expect(await h.run()).toEqual({ code: 'Temporary', errorName })
      expect(await h.submission.retry()).toEqual({
        code: 'Applied',
        result: RESULT,
        item: REFRESHED_ITEM,
      })
      expect(h.getSubjectState).toHaveBeenCalledTimes(1)
      expect(h.removeContent).toHaveBeenCalledTimes(2)
      expect(h.removeContent.mock.calls[1][0]).toEqual(
        h.removeContent.mock.calls[0][0],
      )
      expect(h.removeContent.mock.calls[1][0].idempotencyKey).toBe(
        'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      )
    },
  )

  it('B10: 500 InternalServerError from removeContent stays ActionFailed', async () => {
    const h = harness()
    h.removeContent.mockRejectedValueOnce(
      new XrpcError(500, 'InternalServerError', 'Server error'),
    )

    expect(await h.run()).toEqual({
      code: 'ActionFailed',
      errorName: 'InternalServerError',
    })
  })

  it('B13: a conflict on one subject does not carry its version to another subject', async () => {
    const h = harness()
    const otherUri =
      'at://did:plc:author/social.coves.community.comment/c2' as AtUri
    const otherSubject: AdminActionStrongSubject = {
      kind: 'comment',
      uri: otherUri,
      cid: CID_NEXT,
    }
    h.getSubjectState
      .mockResolvedValueOnce({ state: STATE })
      .mockResolvedValueOnce({ state: { ...STATE, version: 'v2' } })
      .mockResolvedValueOnce({
        state: { ...STATE, subject: otherUri, version: 'v7' },
      })
    h.removeContent.mockRejectedValueOnce(
      new XrpcError(409, 'StateConflict', 'Version changed'),
    )

    expect((await h.run()).code).toBe('StateConflict')
    await h.submission.submit({ subject: otherSubject, reason: REASON })

    expect(h.getSubjectState).toHaveBeenCalledTimes(3)
    expect(h.getSubjectState).toHaveBeenNthCalledWith(3, { subject: otherUri })
    expect(h.removeContent).toHaveBeenNthCalledWith(2, {
      subject: { uri: otherUri, cid: CID_NEXT },
      expectedVersion: 'v7',
      reason: REASON,
      idempotencyKey: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    })
  })

  it.each([
    {
      failure: '401',
      error: new XrpcError(401, 'AuthRequired', 'Session expired'),
      failedOutcome: { code: 'SessionExpired', errorName: 'AuthRequired' },
    },
    {
      failure: 'Forbidden',
      error: new XrpcError(403, 'Forbidden', 'Access denied'),
      failedOutcome: { code: 'PermissionLost', errorName: 'Forbidden' },
    },
  ])(
    'B21: ContentChanged item refresh $failure is terminal and leaves nothing to retry',
    async ({ error, failedOutcome }) => {
      const h = harness()
      h.getSubjectState
        .mockResolvedValueOnce({ state: STATE })
        .mockResolvedValueOnce({ state: { ...STATE, version: 'v2' } })
      h.removeContent.mockRejectedValueOnce(
        new XrpcError(409, 'ContentChanged', 'Content changed'),
      )
      h.refresh.mockRejectedValueOnce(error)

      expect(await h.run()).toEqual(failedOutcome)
      expect(await h.submission.retry()).toEqual({
        code: 'ActionFailed',
        errorName: 'NothingToRetry',
      })
      expect(h.getSubjectState).toHaveBeenCalledTimes(2)
      expect(h.refresh).toHaveBeenCalledTimes(1)
      expect(h.removeContent).toHaveBeenCalledTimes(1)
    },
  )

  it.each([
    {
      terminal: 'ActionFailed after a Temporary retry',
      expectedCode: 'ActionFailed',
      arrange: (h: ReturnType<typeof harness>) => {
        h.removeContent
          .mockRejectedValueOnce(
            new XrpcError(503, 'ModerationUnavailable', 'Unavailable'),
          )
          .mockRejectedValueOnce(
            new XrpcError(400, 'InvalidRequest', 'Bad request'),
          )
        return h.run().then(() => h.submission.retry())
      },
    },
    {
      terminal: 'PermissionLost from removeContent',
      expectedCode: 'PermissionLost',
      arrange: (h: ReturnType<typeof harness>) => {
        h.removeContent.mockRejectedValueOnce(
          new XrpcError(403, 'Forbidden', 'Access denied'),
        )
        return h.run()
      },
    },
    {
      terminal: 'PermissionLost from a conflict recovery read',
      expectedCode: 'PermissionLost',
      arrange: (h: ReturnType<typeof harness>) => {
        h.getSubjectState
          .mockResolvedValueOnce({ state: STATE })
          .mockRejectedValueOnce(
            new XrpcError(403, 'Forbidden', 'Access denied'),
          )
        h.removeContent.mockRejectedValueOnce(
          new XrpcError(409, 'StateConflict', 'Version changed'),
        )
        return h.run()
      },
    },
    {
      terminal: 'SubjectGone',
      expectedCode: 'SubjectGone',
      arrange: (h: ReturnType<typeof harness>) => {
        h.removeContent.mockRejectedValueOnce(
          new XrpcError(404, 'SubjectNotFound', 'Subject gone'),
        )
        return h.run()
      },
    },
    {
      terminal: 'Applied',
      expectedCode: 'Applied',
      arrange: (h: ReturnType<typeof harness>) => h.run(),
    },
  ])(
    'B23: retry after $terminal sends nothing',
    async ({ arrange, expectedCode }) => {
      const h = harness()
      expect((await arrange(h)).code).toBe(expectedCode)
      const reads = h.getSubjectState.mock.calls.length
      const procedures = h.removeContent.mock.calls.length
      const refreshes = h.refresh.mock.calls.length

      expect(await h.submission.retry()).toEqual({
        code: 'ActionFailed',
        errorName: 'NothingToRetry',
      })
      expect(h.getSubjectState).toHaveBeenCalledTimes(reads)
      expect(h.removeContent).toHaveBeenCalledTimes(procedures)
      expect(h.refresh).toHaveBeenCalledTimes(refreshes)
    },
  )

  it('B17: a fresh submit after Temporary reads state and uses the new form and key', async () => {
    const h = harness()
    h.getSubjectState
      .mockResolvedValueOnce({ state: STATE })
      .mockResolvedValueOnce({ state: { ...STATE, version: 'v2' } })
    h.removeContent.mockRejectedValueOnce(
      new XrpcError(503, 'ModerationUnavailable', 'Service unavailable'),
    )

    expect(await h.run('  private context  ')).toEqual({
      code: 'Temporary',
      errorName: 'ModerationUnavailable',
    })
    expect(
      await h.submission.submit({
        subject: SUBJECT,
        reason: 'social.coves.moderation.defs#reasonHarassment',
        privateNote: '  revised context  ',
      }),
    ).toEqual({ code: 'Applied', result: RESULT, item: REFRESHED_ITEM })

    expect(h.getSubjectState).toHaveBeenCalledTimes(2)
    expect(h.removeContent).toHaveBeenCalledTimes(2)
    expect(h.removeContent).toHaveBeenNthCalledWith(1, {
      subject: { uri: URI, cid: CID_ON_SCREEN },
      reason: 'social.coves.moderation.defs#reasonSpam',
      privateNote: 'private context',
      expectedVersion: 'v1',
      idempotencyKey: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    })
    expect(h.removeContent).toHaveBeenNthCalledWith(2, {
      subject: { uri: URI, cid: CID_ON_SCREEN },
      reason: 'social.coves.moderation.defs#reasonHarassment',
      privateNote: 'revised context',
      expectedVersion: 'v2',
      idempotencyKey: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    })
  })

  it.each(['getSubjectState', 'removeContent'] as const)(
    'B19: Forbidden from %s returns PermissionLost without further requests',
    async (failureAt) => {
      const h = harness()
      h[failureAt].mockRejectedValueOnce(
        new XrpcError(403, 'Forbidden', 'Access denied'),
      )

      expect(await h.run()).toEqual({
        code: 'PermissionLost',
        errorName: 'Forbidden',
      })
      expect(h.getSubjectState).toHaveBeenCalledTimes(1)
      expect(h.removeContent).toHaveBeenCalledTimes(
        failureAt === 'removeContent' ? 1 : 0,
      )
      expect(h.refresh).not.toHaveBeenCalled()
    },
  )

  it('B20: SubjectNotFound from removeContent returns SubjectGone', async () => {
    const h = harness()
    h.removeContent.mockRejectedValueOnce(
      new XrpcError(404, 'SubjectNotFound', 'Subject gone'),
    )

    expect(await h.run()).toEqual({
      code: 'SubjectGone',
      errorName: 'SubjectNotFound',
    })
    expect(h.refresh).not.toHaveBeenCalled()
  })

  it('B22: modal-open and reread-item code lists have exactly their contract members', () => {
    expect([...adminActionCodesKeepingModalOpen].sort()).toEqual([
      'ActionFailed',
      'ContentChanged',
      'DecisionChanged',
      'EditedSinceRemoval',
      'NoteTooLong',
      'NothingToRestore',
      'NothingToRetract',
      'PermissionLost',
      'StateConflict',
      'StateReadFailed',
      'SubjectGone',
      'Temporary',
    ])
    expect([...adminActionCodesCarryingRereadItem].sort()).toEqual([
      'ContentChanged',
      'DecisionChanged',
      'NothingToRestore',
      'NothingToRetract',
    ])
    expect(adminActionCodesKeepingModalOpen).not.toContain(
      'RestoredStillUnavailable',
    )
    expect(adminActionCodesCarryingRereadItem).not.toContain(
      'RestoredStillUnavailable',
    )
  })
})
