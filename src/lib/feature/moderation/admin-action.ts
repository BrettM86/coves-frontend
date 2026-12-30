import { XrpcError } from '$lib/api/coves/xrpc'
import { log } from '$lib/app/util/log'
import { isExpiredSessionError } from '$lib/app/util/session-expired-error'
import type { CovesClient } from '$lib/api/coves/client'
import type {
  AtUri,
  CID,
  ModerationMutationResult,
  ModerationReason,
  ModerationSubjectState,
} from '$lib/api/coves/types'

export const removalReasons: { value: ModerationReason; label: string }[] = [
  {
    value: 'social.coves.moderation.defs#reasonSpam',
    label: 'moderation.adminAction.reasons.spam',
  },
  {
    value: 'social.coves.moderation.defs#reasonHarassment',
    label: 'moderation.adminAction.reasons.harassment',
  },
  {
    value: 'social.coves.moderation.defs#reasonDoxing',
    label: 'moderation.adminAction.reasons.doxing',
  },
  {
    value: 'social.coves.moderation.defs#reasonIllegalContent',
    label: 'moderation.adminAction.reasons.illegalContent',
  },
  {
    value: 'social.coves.moderation.defs#reasonRuleViolation',
    label: 'moderation.adminAction.reasons.ruleViolation',
  },
  {
    value: 'social.coves.moderation.defs#reasonModeratorDiscretion',
    label: 'moderation.adminAction.reasons.moderatorDiscretion',
  },
]

export interface AdminActionSubject {
  kind: 'post' | 'comment'
  uri: AtUri
  cid?: CID
}

export type AdminActionStrongSubject = AdminActionSubject & { cid: CID }

export type AdminActionOutcomeCode =
  | 'Applied'
  | 'Unchanged'
  | 'AppliedRefreshFailed'
  | 'StateReadFailed'
  | 'SessionExpired'
  | 'ActionFailed'
  | 'NoteTooLong'
  | 'StateConflict'
  | 'ContentChanged'
  | 'Temporary'
  | 'PermissionLost'
  | 'SubjectGone'
  | 'NothingToRestore'
  | 'DecisionChanged'
  | 'EditedSinceRemoval'
  | 'RestoredStillUnavailable'
  | 'NothingToRetract'

export const adminActionCodesKeepingModalOpen: readonly AdminActionOutcomeCode[] =
  [
    'StateReadFailed',
    'ActionFailed',
    'NoteTooLong',
    'StateConflict',
    'ContentChanged',
    'Temporary',
    'PermissionLost',
    'SubjectGone',
    'NothingToRestore',
    'NothingToRetract',
    'DecisionChanged',
    'EditedSinceRemoval',
  ]

export const adminActionCodesCarryingRereadItem: readonly AdminActionOutcomeCode[] =
  ['ContentChanged', 'NothingToRestore', 'NothingToRetract', 'DecisionChanged']

export type AdminActionApi = Pick<
  CovesClient,
  'getSubjectState' | 'removeContent' | 'labelContent'
>

export type AdminActionOutcome<Item> =
  | {
      code: 'Applied' | 'Unchanged'
      item: Item
      result: ModerationMutationResult
    }
  | {
      code: 'AppliedRefreshFailed'
      state: ModerationSubjectState
      result: ModerationMutationResult
    }
  | {
      code:
        | 'StateReadFailed'
        | 'SessionExpired'
        | 'ActionFailed'
        | 'Temporary'
        | 'PermissionLost'
        | 'SubjectGone'
      errorName: string
    }
  | { code: 'NoteTooLong' }
  | { code: 'StateConflict'; state: ModerationSubjectState }
  | { code: 'ContentChanged'; item: Item; state: ModerationSubjectState }
  | { code: 'NothingToRestore'; item: Item; state: ModerationSubjectState }
  | { code: 'DecisionChanged'; item: Item; state: ModerationSubjectState }
  | { code: 'NothingToRetract'; item: Item; state: ModerationSubjectState }
  // The content no longer matches the expected (removed) version. Nothing is
  // reread: the admin reviews the current version outside this modal.
  | { code: 'EditedSinceRemoval' }
  | {
      code: 'RestoredStillUnavailable'
      result: ModerationMutationResult
      item?: Item
    }

function errorName(error: unknown): string {
  if (error instanceof XrpcError) return error.errorName
  return error instanceof Error ? error.name : 'UnknownError'
}

export function validatePrivateNote(
  note: string,
): { note: string } | { code: 'NoteTooLong' } {
  const trimmed = note.trim()
  if (new TextEncoder().encode(trimmed).length > 10000) {
    return { code: 'NoteTooLong' }
  }
  if (countNoteGraphemes(trimmed) > 1000) return { code: 'NoteTooLong' }
  return { note: trimmed }
}

export function countNoteGraphemes(note: string): number {
  let graphemes = 0
  for (const _segment of new Intl.Segmenter(undefined, {
    granularity: 'grapheme',
  }).segment(note.trim()))
    graphemes++
  return graphemes
}

export interface RemovalForm {
  subject: AdminActionStrongSubject
  reason: ModerationReason
  privateNote?: string
}

export interface RemovalSubmission<Item> {
  submit(form: RemovalForm): Promise<AdminActionOutcome<Item>>
  retry(): Promise<AdminActionOutcome<Item>>
}

type RemovalInput = Parameters<AdminActionApi['removeContent']>[0]
type ConflictName = 'StateConflict' | 'ContentChanged' | 'IdempotencyConflict'
type ReadFailure = {
  code: 'StateReadFailed' | 'PermissionLost' | 'SessionExpired'
  errorName: string
}

function classifyReadFailure(error: unknown, logMessage: string): ReadFailure {
  const name = errorName(error)
  if (isExpiredSessionError(error)) {
    return { code: 'SessionExpired', errorName: name }
  }
  log.error(logMessage, name)
  return {
    code:
      error instanceof XrpcError && name === 'Forbidden'
        ? 'PermissionLost'
        : 'StateReadFailed',
    errorName: name,
  }
}

async function readSubjectState(
  api: Pick<CovesClient, 'getSubjectState'>,
  subject: AdminActionSubject,
): Promise<{ state: ModerationSubjectState } | ReadFailure> {
  try {
    return await api.getSubjectState({ subject: subject.uri })
  } catch (error) {
    return classifyReadFailure(error, 'Moderation state read failed')
  }
}

type ProcedureFailure =
  | { code: ConflictName }
  | {
      code:
        | 'SessionExpired'
        | 'Temporary'
        | 'PermissionLost'
        | 'SubjectGone'
        | 'ActionFailed'
      errorName: string
    }

function classifyProcedureFailure(
  error: unknown,
  logMessage: string,
): ProcedureFailure {
  const name = errorName(error)
  if (isExpiredSessionError(error)) {
    return { code: 'SessionExpired', errorName: name }
  }
  if (
    error instanceof XrpcError &&
    (name === 'StateConflict' ||
      name === 'ContentChanged' ||
      name === 'IdempotencyConflict')
  ) {
    return { code: name }
  }
  log.error(logMessage, name)
  if (
    (error instanceof XrpcError &&
      (name === 'ModerationUnavailable' ||
        error.status === 429 ||
        error.status === 502 ||
        error.status === 503 ||
        error.status === 504)) ||
    error instanceof TypeError
  ) {
    return { code: 'Temporary', errorName: name }
  }
  if (error instanceof XrpcError && name === 'Forbidden') {
    return { code: 'PermissionLost', errorName: name }
  }
  if (error instanceof XrpcError && name === 'SubjectNotFound') {
    return { code: 'SubjectGone', errorName: name }
  }
  return { code: 'ActionFailed', errorName: name }
}

// A missing or invalid local decision calls for a fresh state and item read.
// Label retraction can reuse the same decision classification as restore.
export function isDecisionChangedError(error: unknown): boolean {
  return (
    error instanceof XrpcError &&
    (error.errorName === 'DecisionNotFound' ||
      error.errorName === 'InvalidDecision')
  )
}

async function refreshAfterMutation<Item>(
  result: ModerationMutationResult,
  subject: AdminActionSubject,
  refresh: (subject: AdminActionSubject) => Promise<Item>,
  isRestore = false,
): Promise<AdminActionOutcome<Item>> {
  // Applies to `applied` and `unchanged` alike: either way, another removal or
  // a missing record keeps the content hidden. It wins over a failed refresh.
  const stillUnavailable =
    isRestore &&
    (result.state.moderation.state === 'removed' ||
      result.state.recordState !== 'present')
  try {
    const item = await refresh(subject)
    if (stillUnavailable)
      return { code: 'RestoredStillUnavailable', result, item }
    return {
      code: result.outcome === 'applied' ? 'Applied' : 'Unchanged',
      item,
      result,
    }
  } catch (error) {
    log.error('Moderation item refresh failed', errorName(error))
    if (stillUnavailable) return { code: 'RestoredStillUnavailable', result }
    return { code: 'AppliedRefreshFailed', state: result.state, result }
  }
}

type StrongSubjectForm = {
  subject: AdminActionStrongSubject
  privateNote?: string
}

type PendingRetry<Form, Input> =
  | { kind: 'read'; form: Form; privateNote: string }
  | {
      kind: 'procedure'
      input: Input
      subject: AdminActionStrongSubject
    }
  | {
      kind: 'recovery'
      subject: AdminActionStrongSubject
      conflict: ConflictName
    }

function createStrongSubjectSubmission<
  Item,
  Form extends StrongSubjectForm,
  Input,
>(
  dependencies: {
    api: Pick<CovesClient, 'getSubjectState'>
    refresh: (subject: AdminActionSubject) => Promise<Item>
  },
  procedure: (input: Input) => Promise<ModerationMutationResult>,
  buildInput: (
    form: Form,
    expectedVersion: string,
    idempotencyKey: string,
    privateNote: string,
  ) => Input,
  logMessage: string,
): {
  submit(form: Form): Promise<AdminActionOutcome<Item>>
  retry(): Promise<AdminActionOutcome<Item>>
} {
  let pendingRetry: PendingRetry<Form, Input> | undefined
  let carriedState: ModerationSubjectState | undefined

  async function recoverConflict(
    subject: AdminActionStrongSubject,
    conflict: ConflictName,
  ): Promise<AdminActionOutcome<Item>> {
    pendingRetry = undefined
    const reread = await readSubjectState(dependencies.api, subject)
    if ('code' in reread) {
      if (reread.code === 'StateReadFailed') {
        pendingRetry = { kind: 'recovery', subject, conflict }
      }
      return reread
    }

    if (conflict === 'ContentChanged') {
      try {
        const item = await dependencies.refresh(subject)
        carriedState = reread.state
        return { code: 'ContentChanged', state: reread.state, item }
      } catch (error) {
        const failure = classifyReadFailure(
          error,
          'Moderation conflict item refresh failed',
        )
        if (failure.code === 'StateReadFailed') {
          pendingRetry = { kind: 'recovery', subject, conflict }
        }
        return failure
      }
    }

    carriedState = reread.state
    return { code: 'StateConflict', state: reread.state }
  }

  async function runProcedure(
    input: Input,
    subject: AdminActionStrongSubject,
  ): Promise<AdminActionOutcome<Item>> {
    pendingRetry = undefined
    let result: ModerationMutationResult
    try {
      result = await procedure(input)
    } catch (error) {
      const failure = classifyProcedureFailure(error, logMessage)
      if (!('errorName' in failure)) {
        return recoverConflict(subject, failure.code)
      }
      if (failure.code === 'Temporary') {
        pendingRetry = { kind: 'procedure', input, subject }
      }
      return failure
    }

    return refreshAfterMutation(result, subject, dependencies.refresh)
  }

  async function submitValidated(
    form: Form,
    privateNote: string,
  ): Promise<AdminActionOutcome<Item>> {
    pendingRetry = undefined
    const state =
      carriedState?.subject === form.subject.uri
        ? { state: carriedState }
        : await readSubjectState(dependencies.api, form.subject)
    carriedState = undefined
    if ('code' in state) {
      if (state.code === 'StateReadFailed') {
        pendingRetry = { kind: 'read', form, privateNote }
      }
      return state
    }

    const input = buildInput(
      form,
      state.state.version,
      crypto.randomUUID(),
      privateNote,
    )
    return runProcedure(input, form.subject)
  }

  return {
    submit(form) {
      pendingRetry = undefined
      const validated = validatePrivateNote(form.privateNote ?? '')
      if ('code' in validated) return Promise.resolve(validated)
      return submitValidated(form, validated.note)
    },
    retry() {
      if (!pendingRetry) {
        return Promise.resolve({
          code: 'ActionFailed',
          errorName: 'NothingToRetry',
        })
      }
      if (pendingRetry.kind === 'procedure') {
        return runProcedure(pendingRetry.input, pendingRetry.subject)
      }
      if (pendingRetry.kind === 'recovery') {
        return recoverConflict(pendingRetry.subject, pendingRetry.conflict)
      }
      return submitValidated(pendingRetry.form, pendingRetry.privateNote)
    },
  }
}

export function createRemovalSubmission<Item>(dependencies: {
  api: Pick<AdminActionApi, 'getSubjectState' | 'removeContent'>
  refresh: (subject: AdminActionSubject) => Promise<Item>
}): RemovalSubmission<Item> {
  return createStrongSubjectSubmission<Item, RemovalForm, RemovalInput>(
    dependencies,
    (input) => dependencies.api.removeContent(input),
    (form, expectedVersion, idempotencyKey, privateNote) => ({
      subject: { uri: form.subject.uri, cid: form.subject.cid },
      expectedVersion,
      idempotencyKey,
      reason: form.reason,
      ...(privateNote ? { privateNote } : {}),
    }),
    'Moderation removal failed',
  )
}

export type RestoreReason = Extract<
  ModerationReason,
  | 'social.coves.moderation.defs#reasonSpam'
  | 'social.coves.moderation.defs#reasonHarassment'
  | 'social.coves.moderation.defs#reasonRuleViolation'
  | 'social.coves.moderation.defs#reasonModeratorDiscretion'
>

export interface RestoreForm {
  subject: AdminActionSubject
  reason: RestoreReason
  privateNote?: string
  /** The removal this restore reverses; another current removal is not restored. */
  expectedActionId?: string
  /**
   * The removed version the admin reviewed (a modlog snapshot's capturedCid).
   * It is sent as the reviewed subject, and a restore stops with
   * EditedSinceRemoval when the content is no longer that version.
   */
  expectedCid?: CID
}

export interface LabelForm {
  subject: AdminActionStrongSubject
  reason?: ModerationReason
  privateNote?: string
}

export function createLabelSubmission<Item>(dependencies: {
  api: Pick<AdminActionApi, 'getSubjectState' | 'labelContent'>
  refresh: (subject: AdminActionSubject) => Promise<Item>
}): {
  submit(form: LabelForm): Promise<AdminActionOutcome<Item>>
  retry(): Promise<AdminActionOutcome<Item>>
} {
  type LabelInput = Parameters<AdminActionApi['labelContent']>[0]
  return createStrongSubjectSubmission<Item, LabelForm, LabelInput>(
    dependencies,
    (input) => dependencies.api.labelContent(input),
    (form, expectedVersion, idempotencyKey, privateNote) => ({
      subject: { uri: form.subject.uri, cid: form.subject.cid },
      labelValue: 'nsfw',
      expectedVersion,
      idempotencyKey,
      ...(form.reason ? { reason: form.reason } : {}),
      ...(privateNote ? { privateNote } : {}),
    }),
    'Moderation label failed',
  )
}

type UriSubjectForm = {
  subject: AdminActionSubject
  privateNote?: string
}

function createUriSubjectSubmission<Item, Form extends UriSubjectForm, Input>(
  dependencies: {
    api: Pick<CovesClient, 'getSubjectState'>
    refresh: (subject: AdminActionSubject) => Promise<Item>
  },
  options: {
    procedure: (input: Input) => Promise<ModerationMutationResult>
    actionId: (state: ModerationSubjectState, form: Form) => string | undefined
    expectedActionId?: (form: Form) => string | undefined
    // An expected action with no current action at all is a changed decision,
    // not nothing to do.
    expectedActionGoneIsDecisionChanged?: boolean
    expectedCid?: (form: Form) => CID | undefined
    buildInput: (
      form: Form,
      state: ModerationSubjectState,
      actionId: string,
      idempotencyKey: string,
      privateNote: string,
    ) => Input
    nothingCode: 'NothingToRestore' | 'NothingToRetract'
    logMessage: string
    isRestore: boolean
  },
): {
  submit(form: Form): Promise<AdminActionOutcome<Item>>
  retry(): Promise<AdminActionOutcome<Item>>
} {
  type RecoveryName = ConflictName | 'DecisionChanged'
  type UriSubjectRetry =
    | { kind: 'read'; form: Form; privateNote: string }
    | {
        kind: 'procedure'
        input: Input
        subject: AdminActionSubject
        expectedCid?: CID
      }
    | {
        kind: 'recovery'
        subject: AdminActionSubject
        recovery: RecoveryName
      }

  let pendingRetry: UriSubjectRetry | undefined
  let carriedState: ModerationSubjectState | undefined

  async function recover(
    subject: AdminActionSubject,
    recovery: RecoveryName,
  ): Promise<AdminActionOutcome<Item>> {
    pendingRetry = undefined
    const reread = await readSubjectState(dependencies.api, subject)
    if ('code' in reread) {
      if (reread.code === 'StateReadFailed') {
        pendingRetry = { kind: 'recovery', subject, recovery }
      }
      return reread
    }

    if (recovery === 'DecisionChanged' || recovery === 'ContentChanged') {
      try {
        const item = await dependencies.refresh(subject)
        if (recovery === 'ContentChanged') carriedState = reread.state
        return { code: recovery, state: reread.state, item }
      } catch (error) {
        const failure = classifyReadFailure(
          error,
          'Moderation conflict item refresh failed',
        )
        if (failure.code === 'StateReadFailed') {
          pendingRetry = { kind: 'recovery', subject, recovery }
        }
        return failure
      }
    }

    carriedState = reread.state
    return { code: 'StateConflict', state: reread.state }
  }

  async function runProcedure(
    input: Input,
    subject: AdminActionSubject,
    expectedCid: CID | undefined,
  ): Promise<AdminActionOutcome<Item>> {
    pendingRetry = undefined
    let result: ModerationMutationResult
    try {
      result = await options.procedure(input)
    } catch (error) {
      if (isDecisionChangedError(error)) {
        return recover(subject, 'DecisionChanged')
      }
      const failure = classifyProcedureFailure(error, options.logMessage)
      // The expected version is gone; rereading would offer the edited one.
      if (failure.code === 'ContentChanged' && expectedCid) {
        return { code: 'EditedSinceRemoval' }
      }
      if (!('errorName' in failure)) {
        return recover(subject, failure.code)
      }
      if (failure.code === 'Temporary') {
        pendingRetry = { kind: 'procedure', input, subject, expectedCid }
      }
      return failure
    }
    return refreshAfterMutation(
      result,
      subject,
      dependencies.refresh,
      options.isRestore,
    )
  }

  async function submitValidated(
    form: Form,
    privateNote: string,
  ): Promise<AdminActionOutcome<Item>> {
    pendingRetry = undefined
    const reread =
      carriedState?.subject === form.subject.uri
        ? { state: carriedState }
        : await readSubjectState(dependencies.api, form.subject)
    carriedState = undefined
    if ('code' in reread) {
      if (reread.code === 'StateReadFailed') {
        pendingRetry = { kind: 'read', form, privateNote }
      }
      return reread
    }

    const state = reread.state
    const expectedCid = options.expectedCid?.(form)
    if (
      expectedCid &&
      state.recordState === 'present' &&
      state.currentSubject?.cid !== expectedCid
    ) {
      return { code: 'EditedSinceRemoval' }
    }
    const actionId = options.actionId(state, form)
    const expectedActionId = options.expectedActionId?.(form)
    const decisionChanged =
      !!expectedActionId &&
      actionId !== expectedActionId &&
      (!!actionId || options.expectedActionGoneIsDecisionChanged === true)
    if (!actionId || decisionChanged) {
      try {
        const item = await dependencies.refresh(form.subject)
        return {
          code: decisionChanged ? 'DecisionChanged' : options.nothingCode,
          item,
          state,
        }
      } catch (error) {
        const failure = classifyReadFailure(
          error,
          'Moderation item refresh failed',
        )
        if (failure.code === 'StateReadFailed') {
          pendingRetry = { kind: 'read', form, privateNote }
        }
        return failure
      }
    }

    const input = options.buildInput(
      form,
      state,
      actionId,
      crypto.randomUUID(),
      privateNote,
    )
    return runProcedure(input, form.subject, expectedCid)
  }

  return {
    submit(form) {
      pendingRetry = undefined
      const validated = validatePrivateNote(form.privateNote ?? '')
      if ('code' in validated) return Promise.resolve(validated)
      return submitValidated(form, validated.note)
    },
    retry() {
      if (!pendingRetry) {
        return Promise.resolve({
          code: 'ActionFailed',
          errorName: 'NothingToRetry',
        })
      }
      if (pendingRetry.kind === 'procedure') {
        return runProcedure(
          pendingRetry.input,
          pendingRetry.subject,
          pendingRetry.expectedCid,
        )
      }
      if (pendingRetry.kind === 'recovery') {
        return recover(pendingRetry.subject, pendingRetry.recovery)
      }
      return submitValidated(pendingRetry.form, pendingRetry.privateNote)
    },
  }
}

function reviewedSubject(
  subject: AdminActionSubject,
  state: ModerationSubjectState,
  expectedCid?: CID,
) {
  if (state.recordState !== 'present') return undefined
  const cid = expectedCid ?? subject.cid
  return cid ? { uri: subject.uri, cid } : state.currentSubject
}

export function createRestoreSubmission<Item>(dependencies: {
  api: Pick<CovesClient, 'getSubjectState' | 'restoreContent'>
  refresh: (subject: AdminActionSubject) => Promise<Item>
}): {
  submit(form: RestoreForm): Promise<AdminActionOutcome<Item>>
  retry(): Promise<AdminActionOutcome<Item>>
} {
  type RestoreInput = Parameters<typeof dependencies.api.restoreContent>[0]
  return createUriSubjectSubmission<Item, RestoreForm, RestoreInput>(
    dependencies,
    {
      procedure: (input) => dependencies.api.restoreContent(input),
      actionId: (state) => state.localRemoval?.actionId,
      expectedActionId: (form) => form.expectedActionId,
      expectedCid: (form) => form.expectedCid,
      buildInput: (form, state, actionId, idempotencyKey, privateNote) => {
        const reviewed = reviewedSubject(form.subject, state, form.expectedCid)
        return {
          actionId,
          expectedVersion: state.version,
          idempotencyKey,
          reason: form.reason,
          ...(reviewed ? { reviewedSubject: reviewed } : {}),
          ...(privateNote ? { privateNote } : {}),
        }
      },
      nothingCode: 'NothingToRestore',
      logMessage: 'Moderation restore failed',
      isRestore: true,
    },
  )
}

export interface RetractForm {
  subject: AdminActionSubject
  actionId?: string
  reason?: ModerationReason
  privateNote?: string
}

export function createRetractSubmission<Item>(dependencies: {
  api: Pick<CovesClient, 'getSubjectState' | 'retractContentLabel'>
  refresh: (subject: AdminActionSubject) => Promise<Item>
}): {
  submit(form: RetractForm): Promise<AdminActionOutcome<Item>>
  retry(): Promise<AdminActionOutcome<Item>>
} {
  type RetractInput = Parameters<typeof dependencies.api.retractContentLabel>[0]
  return createUriSubjectSubmission<Item, RetractForm, RetractInput>(
    dependencies,
    {
      procedure: (input) => dependencies.api.retractContentLabel(input),
      // An appeal names the label it disputes; retract exactly that one, and
      // only while it is still current. Once it is gone the appeal was decided
      // elsewhere, so nothing is sent.
      actionId: (state, form) =>
        state.localLabels?.find(
          (label) =>
            label.value === 'nsfw' &&
            (!form.actionId || label.action.actionId === form.actionId),
        )?.action.actionId,
      expectedActionId: (form) => form.actionId,
      expectedActionGoneIsDecisionChanged: true,
      buildInput: (form, state, actionId, idempotencyKey, privateNote) => ({
        actionId,
        expectedVersion: state.version,
        idempotencyKey,
        ...(form.reason ? { reason: form.reason } : {}),
        ...(reviewedSubject(form.subject, state)
          ? { reviewedSubject: reviewedSubject(form.subject, state) }
          : {}),
        ...(privateNote ? { privateNote } : {}),
      }),
      nothingCode: 'NothingToRetract',
      logMessage: 'Moderation label retraction failed',
      isRestore: false,
    },
  )
}

/** The i18n key of the admin action dialog title for `mode`. */
export function adminActionTitle(
  mode: 'remove' | 'label' | 'restore' | 'retract',
  kind: 'post' | 'comment',
): string {
  switch (mode) {
    case 'restore':
      return 'moderation.adminAction.restore.title'
    case 'retract':
    case 'label':
      return `moderation.adminAction.${mode}.${kind === 'comment' ? 'commentTitle' : 'title'}`
    case 'remove':
      return 'moderation.adminAction.title'
  }
}
