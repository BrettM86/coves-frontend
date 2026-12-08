import { XrpcError } from '$lib/api/coves/xrpc'
import { log } from '$lib/app/util/log'
import { isExpiredSessionError } from '$lib/app/util/session-expired-error'
import type { CovesClient } from '$lib/api/coves/client'
import { countNoteGraphemes, validatePrivateNote } from './admin-action'
import type { DID } from '$lib/types/atproto'
import type {
  AtUri,
  CommunityBanAccountInput,
  CommunityContentMutationOutput,
  CommunityInvitationAnswerInput,
  CommunityInvitationInput,
  CommunityInvitationOutput,
  CommunityModerationState,
  CommunityRemovalCode,
  CommunityRemoveCommentInput,
  CommunityRemoveModeratorInput,
  CommunityResignModeratorInput,
  CommunityRestoreCommentInput,
  CommunityRosterMutationOutput,
  CommunityUnbanAccountInput,
  DeclineInvitationOutput,
  DismissReportsInput,
  DismissReportsOutput,
  DenyCommunityAppealInput,
  DenyCommunityAppealOutput,
  CID,
  GetCommunityStateParams,
  LabelCommunityContentInput,
  RetractCommunityContentLabelInput,
  ViewerInvitation,
} from '$lib/api/coves/types'

export type CommunityActionApi = Pick<
  CovesClient,
  | 'getCommunityState'
  | 'removeComment'
  | 'restoreComment'
  | 'removePost'
  | 'restorePost'
>

export interface CommunityActionSubject {
  kind: 'comment' | 'post'
  uri: AtUri
}

// The seven offered codes, in picker order; author-banned is not offered.
export const communityRemovalCodes: readonly CommunityRemovalCode[] = [
  'rule-violation',
  'spam',
  'off-topic',
  'illegal-content',
  'harassment',
  'doxing',
  'moderator-discretion',
]

export type CommunityActionOutcomeCode =
  | 'Applied'
  | 'AlreadyApplied'
  | 'AppliedRefreshFailed'
  | 'StateReadFailed'
  | 'SessionExpired'
  | 'StateConflict'
  | 'IdempotencyConflict'
  | 'Temporary'
  | 'RateLimited'
  | 'PermissionLost'
  | 'SubjectGone'
  | 'MessageTooLong'
  | 'SubjectHoldsRole'
  | 'CannotRemoveOwner'
  | 'RoleNotFound'
  | 'OwnerMustTransfer'
  | 'AccountNotFound'
  | 'InviteeHasRole'
  | 'InviteeNotModerator'
  | 'InviteeBanned'
  | 'ContentChanged'
  | 'ContentChangedRefreshFailed'
  | 'SubjectRemoved'
  | 'ActionFailed'

// What a community procedure answers: content actions and bans name the
// item's version and whether it was already applied; roster changes name the
// community, the account and the roster version.
export type CommunityMutationOutput =
  | CommunityContentMutationOutput
  | CommunityRosterMutationOutput
  | CommunityInvitationOutput

// Roster procedures' answers for a role the request cannot change.
type RosterRoleCode = 'CannotRemoveOwner' | 'RoleNotFound' | 'OwnerMustTransfer'

// Invitation procedures' answers for an invitee the request cannot name.
export type CommunityInviteeCode =
  'AccountNotFound' | 'InviteeHasRole' | 'InviteeNotModerator' | 'InviteeBanned'

const INVITEE_CODES: readonly CommunityInviteeCode[] = [
  'AccountNotFound',
  'InviteeHasRole',
  'InviteeNotModerator',
  'InviteeBanned',
]

export function isCommunityInviteeCode(
  code: string,
): code is CommunityInviteeCode {
  return INVITEE_CODES.some((invitee) => invitee === code)
}

export type CommunityActionOutcome<
  Item,
  Result extends CommunityMutationOutput = CommunityContentMutationOutput,
> =
  | {
      code: 'Applied' | 'AlreadyApplied'
      item: Item
      result: Result
    }
  | { code: 'AppliedRefreshFailed'; result: Result }
  | { code: 'StateConflict'; state: CommunityModerationState }
  | { code: 'IdempotencyConflict' }
  | { code: 'MessageTooLong' }
  | { code: 'SubjectHoldsRole' }
  | { code: RosterRoleCode }
  | { code: CommunityInviteeCode }
  | { code: 'PermissionLost'; errorName: string; item?: Item }
  // The subject was edited after it was opened; `item` is its current version.
  | { code: 'ContentChanged'; item: Item }
  | { code: 'ContentChangedRefreshFailed' }
  | { code: 'SubjectRemoved' }
  | {
      code:
        | 'StateReadFailed'
        | 'SessionExpired'
        | 'Temporary'
        | 'RateLimited'
        | 'SubjectGone'
        | 'ActionFailed'
      errorName: string
    }

export interface CommunityRemovalForm {
  subject: CommunityActionSubject
  code: CommunityRemovalCode
  message?: string
}

export interface CommunityRestoreForm {
  subject: CommunityActionSubject
}

export type CommunityBanDuration =
  '3d' | '7d' | '30d' | '90d' | '365d' | 'permanent'

// `item` is the post or comment the ban was opened from, re-read after the
// ban; a ban opened from the community's banned accounts list has none.
export type CommunityBanForm<
  Subject extends CommunityActionSubject | undefined = CommunityActionSubject,
> = {
  account: { did: DID; community: DID }
  item: Subject
  reason?: string
  duration: CommunityBanDuration
}

export interface CommunityActionSubmission<
  Form,
  Item,
  Result extends CommunityMutationOutput = CommunityContentMutationOutput,
> {
  submit(form: Form): Promise<CommunityActionOutcome<Item, Result>>
  retry(): Promise<CommunityActionOutcome<Item, Result>>
}

type Refresh<Item, Subject = CommunityActionSubject> = (
  subject: Subject,
) => Promise<Item>

// What a submission reads the community version of, and the post or comment
// it re-reads afterwards. For content actions both are the item itself; a ban
// reads the author's account state and re-reads the item it was opened from;
// an unban reads the account state and has no item; a roster change reads
// the community's roster state and has no item.
interface CommunityActionTarget<Subject = CommunityActionSubject> {
  state: GetCommunityStateParams
  item: Subject
}

type Failure<Item> = Exclude<
  CommunityActionOutcome<Item, CommunityMutationOutput>,
  { code: 'Applied' | 'AlreadyApplied' | 'AppliedRefreshFailed' }
>

function errorName(error: unknown): string {
  if (error instanceof XrpcError) return error.errorName
  return error instanceof Error ? error.name : 'UnknownError'
}

function isXrpcErrorNamed(error: unknown, ...names: string[]): boolean {
  return error instanceof XrpcError && names.includes(error.errorName)
}

async function permissionLost<Item, Subject>(
  name: string,
  subject: Subject,
  refresh: Refresh<Item, Subject>,
): Promise<Failure<Item>> {
  try {
    return {
      code: 'PermissionLost',
      errorName: name,
      item: await refresh(subject),
    }
  } catch (error) {
    log.error('Community moderation item refresh failed', errorName(error))
    return { code: 'PermissionLost', errorName: name }
  }
}

async function readCommunityState<Item, Subject>(
  api: Pick<CommunityActionApi, 'getCommunityState'>,
  target: CommunityActionTarget<Subject>,
  refresh: Refresh<Item, Subject>,
): Promise<{ state: CommunityModerationState } | Failure<Item>> {
  try {
    return { state: await api.getCommunityState(target.state) }
  } catch (error) {
    const name = errorName(error)
    if (isExpiredSessionError(error)) {
      return { code: 'SessionExpired', errorName: name }
    }
    log.error('Community moderation state read failed', name)
    if (isXrpcErrorNamed(error, 'Forbidden')) {
      return permissionLost(name, target.item, refresh)
    }
    // The AppView has not indexed this subject in a community (deleted or
    // de-indexed); a retry cannot succeed.
    if (isXrpcErrorNamed(error, 'InvalidSubject')) {
      return { code: 'SubjectGone', errorName: name }
    }
    return { code: 'StateReadFailed', errorName: name }
  }
}

type ProcedureFailure =
  | { code: 'StateConflict' }
  | { code: 'IdempotencyConflict' }
  | { code: 'SubjectHoldsRole' }
  | { code: RosterRoleCode }
  | { code: CommunityInviteeCode }
  | {
      code:
        | 'SessionExpired'
        | 'Temporary'
        | 'RateLimited'
        | 'PermissionLost'
        | 'SubjectGone'
        | 'ActionFailed'
      errorName: string
    }

function classifyProcedureFailure(error: unknown): ProcedureFailure {
  const name = errorName(error)
  if (isExpiredSessionError(error)) {
    return { code: 'SessionExpired', errorName: name }
  }
  if (isXrpcErrorNamed(error, 'StateConflict')) return { code: 'StateConflict' }
  if (isXrpcErrorNamed(error, 'IdempotencyConflict')) {
    return { code: 'IdempotencyConflict' }
  }
  if (isXrpcErrorNamed(error, 'SubjectHoldsRole')) {
    return { code: 'SubjectHoldsRole' }
  }
  if (isXrpcErrorNamed(error, 'CannotRemoveOwner')) {
    return { code: 'CannotRemoveOwner' }
  }
  if (isXrpcErrorNamed(error, 'RoleNotFound')) return { code: 'RoleNotFound' }
  if (isXrpcErrorNamed(error, 'OwnerMustTransfer')) {
    return { code: 'OwnerMustTransfer' }
  }
  const invitee = INVITEE_CODES.find((code) => isXrpcErrorNamed(error, code))
  if (invitee) return { code: invitee }
  log.error('Community moderation action failed', name)
  if (
    error instanceof TypeError ||
    (error instanceof XrpcError &&
      (name === 'ModerationUnavailable' ||
        error.status === 502 ||
        error.status === 503 ||
        error.status === 504))
  ) {
    return { code: 'Temporary', errorName: name }
  }
  if (
    error instanceof XrpcError &&
    (name === 'RateLimitExceeded' || error.status === 429)
  ) {
    return { code: 'RateLimited', errorName: name }
  }
  if (isXrpcErrorNamed(error, 'Forbidden')) {
    return { code: 'PermissionLost', errorName: name }
  }
  if (isXrpcErrorNamed(error, 'CommentNotFound', 'PostNotFound')) {
    return { code: 'SubjectGone', errorName: name }
  }
  return { code: 'ActionFailed', errorName: name }
}

// Shared by every community procedure: read the community state, build the
// input with a fresh idempotency key, send it, classify the failure and keep
// what a retry needs (the identical input after Temporary, a new read after a
// failed state read).
function createCommunitySubmission<
  Form,
  Input,
  Item,
  Subject = CommunityActionSubject,
  Result extends CommunityMutationOutput = CommunityContentMutationOutput,
>(options: {
  api: Pick<CommunityActionApi, 'getCommunityState'>
  refresh: Refresh<Item, Subject>
  target: (form: Form) => CommunityActionTarget<Subject>
  // Returns the form as it is sent (a trimmed message), or why it cannot be.
  validate: (form: Form) => { form: Form } | { code: 'MessageTooLong' }
  buildInput: (
    form: Form,
    state: CommunityModerationState,
    idempotencyKey: string,
  ) => Input
  procedure: (input: Input, subject: Subject) => Promise<Result>
  // Classifies procedure errors only this submission's procedure declares;
  // undefined leaves the error to the shared classification. An outcome
  // returned here leaves nothing to retry.
  procedureError?: (
    error: unknown,
    subject: Subject,
  ) => Promise<CommunityActionOutcome<Item, Result>> | undefined
}): CommunityActionSubmission<Form, Item, Result> {
  type Outcome = CommunityActionOutcome<Item, Result>
  type Target = CommunityActionTarget<Subject>
  type PendingRetry =
    | { kind: 'read'; form: Form }
    | { kind: 'procedure'; input: Input; target: Target }
    | { kind: 'conflict'; target: Target }

  let pendingRetry: PendingRetry | undefined
  // The conflict re-read, used once by the next submit for the same state
  // subject.
  let carriedState: CommunityModerationState | undefined

  async function rereadAfterConflict(target: Target): Promise<Outcome> {
    pendingRetry = undefined
    const reread = await readCommunityState(
      options.api,
      target,
      options.refresh,
    )
    if ('code' in reread) {
      if (reread.code === 'StateReadFailed') {
        pendingRetry = { kind: 'conflict', target }
      }
      return reread
    }
    carriedState = reread.state
    return { code: 'StateConflict', state: reread.state }
  }

  async function runProcedure(input: Input, target: Target): Promise<Outcome> {
    pendingRetry = undefined
    let result: Result
    try {
      result = await options.procedure(input, target.item)
    } catch (error) {
      const own = options.procedureError?.(error, target.item)
      if (own) return own
      const failure = classifyProcedureFailure(error)
      if (failure.code === 'StateConflict') return rereadAfterConflict(target)
      if (
        failure.code === 'IdempotencyConflict' ||
        failure.code === 'SubjectHoldsRole' ||
        failure.code === 'CannotRemoveOwner' ||
        failure.code === 'RoleNotFound' ||
        failure.code === 'OwnerMustTransfer' ||
        isCommunityInviteeCode(failure.code)
      ) {
        return failure
      }
      if (failure.code === 'PermissionLost') {
        return permissionLost(failure.errorName, target.item, options.refresh)
      }
      if (failure.code === 'Temporary') {
        pendingRetry = { kind: 'procedure', input, target }
      }
      return failure
    }

    try {
      const item = await options.refresh(target.item)
      return {
        code:
          'alreadyApplied' in result && result.alreadyApplied
            ? 'AlreadyApplied'
            : 'Applied',
        item,
        result,
      }
    } catch (error) {
      log.error('Community moderation item refresh failed', errorName(error))
      return { code: 'AppliedRefreshFailed', result }
    }
  }

  async function readThenSend(form: Form): Promise<Outcome> {
    pendingRetry = undefined
    const target = options.target(form)
    const read =
      carriedState?.subject === target.state.subject
        ? { state: carriedState }
        : await readCommunityState(options.api, target, options.refresh)
    carriedState = undefined
    if ('code' in read) {
      if (read.code === 'StateReadFailed') pendingRetry = { kind: 'read', form }
      return read
    }
    const input = options.buildInput(form, read.state, crypto.randomUUID())
    return runProcedure(input, target)
  }

  return {
    submit(form) {
      pendingRetry = undefined
      const validated = options.validate(form)
      if ('code' in validated) return Promise.resolve(validated)
      return readThenSend(validated.form)
    },
    retry() {
      if (!pendingRetry) {
        return Promise.resolve({
          code: 'ActionFailed',
          errorName: 'NothingToRetry',
        })
      }
      if (pendingRetry.kind === 'procedure') {
        return runProcedure(pendingRetry.input, pendingRetry.target)
      }
      if (pendingRetry.kind === 'conflict') {
        return rereadAfterConflict(pendingRetry.target)
      }
      return readThenSend(pendingRetry.form)
    },
  }
}

function contentTarget(subject: CommunityActionSubject): CommunityActionTarget {
  return { state: { subject: subject.uri }, item: subject }
}

export function createCommunityRemovalSubmission<Item>(dependencies: {
  api: Pick<
    CommunityActionApi,
    'getCommunityState' | 'removeComment' | 'removePost'
  >
  refresh: (subject: CommunityActionSubject) => Promise<Item>
}): CommunityActionSubmission<CommunityRemovalForm, Item> {
  return createCommunitySubmission<
    CommunityRemovalForm,
    CommunityRemoveCommentInput,
    Item
  >({
    api: dependencies.api,
    refresh: dependencies.refresh,
    target: (form) => contentTarget(form.subject),
    // The message reaches the author as `reason`, which has the same limits
    // as an admin private note (1000 graphemes, 10000 bytes).
    validate: (form) => {
      const validated = validatePrivateNote(form.message ?? '')
      if ('code' in validated) return { code: 'MessageTooLong' }
      return { form: { ...form, message: validated.note } }
    },
    buildInput: (form, state, idempotencyKey) => ({
      subject: form.subject.uri,
      code: form.code,
      ...(form.message ? { reason: form.message } : {}),
      expectedVersion: state.version,
      idempotencyKey,
    }),
    procedure: (input, subject) =>
      subject.kind === 'post'
        ? dependencies.api.removePost(input)
        : dependencies.api.removeComment(input),
  })
}

export function createCommunityRestoreSubmission<Item>(dependencies: {
  api: Pick<
    CommunityActionApi,
    'getCommunityState' | 'restoreComment' | 'restorePost'
  >
  refresh: (subject: CommunityActionSubject) => Promise<Item>
}): CommunityActionSubmission<CommunityRestoreForm, Item> {
  return createCommunitySubmission<
    CommunityRestoreForm,
    CommunityRestoreCommentInput,
    Item
  >({
    api: dependencies.api,
    refresh: dependencies.refresh,
    target: (form) => contentTarget(form.subject),
    validate: (form) => ({ form }),
    buildInput: (form, state, idempotencyKey) => ({
      subject: form.subject.uri,
      expectedVersion: state.version,
      idempotencyKey,
    }),
    procedure: (input, subject) =>
      subject.kind === 'post'
        ? dependencies.api.restorePost(input)
        : dependencies.api.restoreComment(input),
  })
}

export type CommunityRetractLabelForm = { subject: CommunityActionSubject }

// Retracting the community's nsfw mark names the subject URI alone (no cid),
// so it needs no hydrated post or comment to send.
export function createCommunityRetractLabelSubmission<Item>(dependencies: {
  api: Pick<CovesClient, 'getCommunityState' | 'retractCommunityContentLabel'>
  refresh: (subject: CommunityActionSubject) => Promise<Item>
}): CommunityActionSubmission<CommunityRetractLabelForm, Item> {
  return createCommunitySubmission<
    CommunityRetractLabelForm,
    RetractCommunityContentLabelInput,
    Item
  >({
    api: dependencies.api,
    refresh: dependencies.refresh,
    target: (form) => contentTarget(form.subject),
    validate: (form) => ({ form }),
    buildInput: (form, state, idempotencyKey) => ({
      subject: form.subject.uri,
      labelValue: 'nsfw',
      expectedVersion: state.version,
      idempotencyKey,
    }),
    procedure: (input) => dependencies.api.retractCommunityContentLabel(input),
  })
}

export type CommunityLabelSubject = CommunityActionSubject & { cid: CID }

export type CommunityLabelForm = { subject: CommunityLabelSubject }

// Marking names the subject version the moderator reviewed (its cid). An
// edit since then answers ContentChanged: the current version is re-read so
// the moderator can review it and confirm again. A removed subject cannot be
// marked, and nothing is left to retry.
export function createCommunityLabelSubmission<Item>(dependencies: {
  api: Pick<CovesClient, 'getCommunityState' | 'labelCommunityContent'>
  refresh: (subject: CommunityLabelSubject) => Promise<Item>
}): CommunityActionSubmission<CommunityLabelForm, Item> {
  return createCommunitySubmission<
    CommunityLabelForm,
    LabelCommunityContentInput,
    Item,
    CommunityLabelSubject
  >({
    api: dependencies.api,
    refresh: dependencies.refresh,
    target: (form) => ({
      state: { subject: form.subject.uri },
      item: form.subject,
    }),
    validate: (form) => ({ form }),
    buildInput: (form, state, idempotencyKey) => ({
      subject: form.subject.uri,
      cid: form.subject.cid,
      labelValue: 'nsfw',
      expectedVersion: state.version,
      idempotencyKey,
    }),
    procedure: (input) => dependencies.api.labelCommunityContent(input),
    procedureError: (error, subject) => {
      if (isXrpcErrorNamed(error, 'SubjectRemoved')) {
        return Promise.resolve({ code: 'SubjectRemoved' })
      }
      if (!isXrpcErrorNamed(error, 'ContentChanged')) return undefined
      return dependencies.refresh(subject).then(
        (item) => ({ code: 'ContentChanged', item }),
        (refreshError: unknown): CommunityActionOutcome<Item> => {
          if (isExpiredSessionError(refreshError)) {
            return {
              code: 'SessionExpired',
              errorName: errorName(refreshError),
            }
          }
          log.error(
            'Community moderation item refresh failed',
            errorName(refreshError),
          )
          return { code: 'ContentChangedRefreshFailed' }
        },
      )
    },
  })
}

export const communityBanDurations: readonly CommunityBanDuration[] = [
  '3d',
  '7d',
  '30d',
  '90d',
  '365d',
  'permanent',
]

export const COMMUNITY_BAN_REASON_LIMIT = 2000

const DAY_MS = 86_400_000

const banDurationDays: Record<
  Exclude<CommunityBanDuration, 'permanent'>,
  number
> = {
  '3d': 3,
  '7d': 7,
  '30d': 30,
  '90d': 90,
  '365d': 365,
}

export function countBanReasonGraphemes(reason: string): number {
  return countNoteGraphemes(reason)
}

// banAccount caps the reason at 2000 graphemes and 20000 UTF-8 bytes.
export function isBanReasonTooLong(reason: string): boolean {
  const trimmed = reason.trim()
  return (
    new TextEncoder().encode(trimmed).length > 20000 ||
    countBanReasonGraphemes(trimmed) > COMMUNITY_BAN_REASON_LIMIT
  )
}

// The state read and the ban are for the account in the community; the post
// or comment the ban was opened from, if any, is re-read after.
export function createCommunityBanSubmission<
  Item,
  Subject extends CommunityActionSubject | undefined = CommunityActionSubject,
>(dependencies: {
  api: Pick<CovesClient, 'getCommunityState' | 'banAccount'>
  refresh: Refresh<Item, Subject>
}): CommunityActionSubmission<CommunityBanForm<Subject>, Item> {
  return createCommunitySubmission<
    CommunityBanForm<Subject>,
    CommunityBanAccountInput,
    Item,
    Subject
  >({
    api: dependencies.api,
    refresh: dependencies.refresh,
    target: (form) => ({
      state: { subject: form.account.did, community: form.account.community },
      item: form.item,
    }),
    validate: (form) => {
      const reason = form.reason?.trim() ?? ''
      if (isBanReasonTooLong(reason)) {
        return { code: 'MessageTooLong' }
      }
      return { form: { ...form, reason } }
    },
    // expiresAt is fixed when the input is built, so a retry after Temporary
    // resends the same expiry.
    buildInput: (form, state, idempotencyKey) => ({
      community: form.account.community,
      subject: form.account.did,
      ...(form.reason ? { reason: form.reason } : {}),
      ...(form.duration === 'permanent'
        ? {}
        : {
            expiresAt: new Date(
              Date.now() + banDurationDays[form.duration] * DAY_MS,
            ).toISOString(),
          }),
      expectedVersion: state.version,
      idempotencyKey,
    }),
    procedure: (input) => dependencies.api.banAccount(input),
  })
}

export type CommunityUnbanForm = { account: { did: DID; community: DID } }

// The state read and the unban are for the account; there is no post or
// comment to re-read after.
export function createCommunityUnbanSubmission(dependencies: {
  api: Pick<CovesClient, 'getCommunityState' | 'unbanAccount'>
}): CommunityActionSubmission<CommunityUnbanForm, void> {
  return createCommunitySubmission<
    CommunityUnbanForm,
    CommunityUnbanAccountInput,
    void,
    undefined
  >({
    api: dependencies.api,
    refresh: () => Promise.resolve(),
    target: (form) => ({
      state: { subject: form.account.did, community: form.account.community },
      item: undefined,
    }),
    validate: (form) => ({ form }),
    buildInput: (form, state, idempotencyKey) => ({
      community: form.account.community,
      subject: form.account.did,
      expectedVersion: state.version,
      idempotencyKey,
    }),
    procedure: (input) => dependencies.api.unbanAccount(input),
  })
}

export type CommunityModeratorRemovalForm = { community: DID; subject: DID }

// Roster changes read the community's roster state, whose subject is the
// community itself; there is no post or comment to re-read after.
function rosterTarget(community: DID): CommunityActionTarget<undefined> {
  return { state: { subject: community, community }, item: undefined }
}

export function createCommunityModeratorRemovalSubmission(dependencies: {
  api: Pick<CovesClient, 'getCommunityState' | 'removeModerator'>
}): CommunityActionSubmission<
  CommunityModeratorRemovalForm,
  void,
  CommunityRosterMutationOutput
> {
  return createCommunitySubmission<
    CommunityModeratorRemovalForm,
    CommunityRemoveModeratorInput,
    void,
    undefined,
    CommunityRosterMutationOutput
  >({
    api: dependencies.api,
    refresh: () => Promise.resolve(),
    target: (form) => rosterTarget(form.community),
    validate: (form) => ({ form }),
    buildInput: (form, state, idempotencyKey) => ({
      community: form.community,
      subject: form.subject,
      expectedVersion: state.version,
      idempotencyKey,
    }),
    procedure: (input) => dependencies.api.removeModerator(input),
  })
}

export type CommunityResignationForm = { community: DID }

export function createCommunityResignationSubmission(dependencies: {
  api: Pick<CovesClient, 'getCommunityState' | 'resignModerator'>
}): CommunityActionSubmission<
  CommunityResignationForm,
  void,
  CommunityRosterMutationOutput
> {
  return createCommunitySubmission<
    CommunityResignationForm,
    CommunityResignModeratorInput,
    void,
    undefined,
    CommunityRosterMutationOutput
  >({
    api: dependencies.api,
    refresh: () => Promise.resolve(),
    target: (form) => rosterTarget(form.community),
    validate: (form) => ({ form }),
    buildInput: (form, state, idempotencyKey) => ({
      community: form.community,
      expectedVersion: state.version,
      idempotencyKey,
    }),
    procedure: (input) => dependencies.api.resignModerator(input),
  })
}

export type CommunityInvitationForm = { community: DID; subject: string }

// Invitations and ownership offers are roster changes: the server resolves
// the typed handle or DID, so the subject is sent as given.
function createCommunityInvitationProcedureSubmission(options: {
  api: Pick<CovesClient, 'getCommunityState'>
  procedure: (
    input: CommunityInvitationInput,
  ) => Promise<CommunityInvitationOutput>
}): CommunityActionSubmission<
  CommunityInvitationForm,
  void,
  CommunityInvitationOutput
> {
  return createCommunitySubmission<
    CommunityInvitationForm,
    CommunityInvitationInput,
    void,
    undefined,
    CommunityInvitationOutput
  >({
    api: options.api,
    refresh: () => Promise.resolve(),
    target: (form) => rosterTarget(form.community),
    validate: (form) => ({ form }),
    buildInput: (form, state, idempotencyKey) => ({
      community: form.community,
      subject: form.subject,
      expectedVersion: state.version,
      idempotencyKey,
    }),
    procedure: options.procedure,
  })
}

export function createCommunityInvitationSubmission(dependencies: {
  api: Pick<CovesClient, 'getCommunityState' | 'inviteModerator'>
}): CommunityActionSubmission<
  CommunityInvitationForm,
  void,
  CommunityInvitationOutput
> {
  return createCommunityInvitationProcedureSubmission({
    api: dependencies.api,
    procedure: (input) => dependencies.api.inviteModerator(input),
  })
}

export function createCommunityOwnershipOfferSubmission(dependencies: {
  api: Pick<CovesClient, 'getCommunityState' | 'offerOwnership'>
}): CommunityActionSubmission<
  CommunityInvitationForm,
  void,
  CommunityInvitationOutput
> {
  return createCommunityInvitationProcedureSubmission({
    api: dependencies.api,
    procedure: (input) => dependencies.api.offerOwnership(input),
  })
}

export type CommunityInvitationAnswer = 'accept' | 'decline'

export type CommunityInvitationAnswerForm = { invitation: string }

export type CommunityInvitationCode =
  | 'InvitationNotFound'
  | 'InvitationLapsed'
  | 'InvitationNotOpen'
  | 'InvitationStale'

export type CommunityInvitationAnswerOutcome =
  | {
      code: 'Applied'
      result: CommunityRosterMutationOutput | DeclineInvitationOutput
    }
  | { code: 'InvitationNotPending' }
  | { code: CommunityInvitationCode }
  | { code: CommunityInviteeCode }
  | { code: 'StateConflict' }
  | { code: 'IdempotencyConflict' }
  | {
      code:
        | 'Temporary'
        | 'RateLimited'
        | 'SessionExpired'
        | 'PermissionLost'
        | 'StateReadFailed'
        | 'ActionFailed'
      errorName: string
    }

export interface CommunityInvitationAnswerSubmission {
  submit(
    form: CommunityInvitationAnswerForm,
  ): Promise<CommunityInvitationAnswerOutcome>
  retry(): Promise<CommunityInvitationAnswerOutcome>
}

const INVITATION_CODES: readonly CommunityInvitationCode[] = [
  'InvitationNotFound',
  'InvitationLapsed',
  'InvitationNotOpen',
  'InvitationStale',
]

type InvitationAnswerFailure = Exclude<
  CommunityInvitationAnswerOutcome,
  { code: 'Applied' | 'InvitationNotPending' | 'StateReadFailed' }
>

// The shared procedure classifier, after the invitation's own answers. Roster
// and content codes cannot answer an invitation; they surface as ActionFailed.
function classifyInvitationAnswerFailure(
  error: unknown,
): InvitationAnswerFailure {
  const invitation = INVITATION_CODES.find((code) =>
    isXrpcErrorNamed(error, code),
  )
  if (invitation) return { code: invitation }
  const failure = classifyProcedureFailure(error)
  if ('errorName' in failure) {
    const { code, errorName: name } = failure
    return {
      code: code === 'SubjectGone' ? 'ActionFailed' : code,
      errorName: name,
    }
  }
  if (
    failure.code === 'StateConflict' ||
    failure.code === 'IdempotencyConflict' ||
    isCommunityInviteeCode(failure.code)
  ) {
    return { code: failure.code }
  }
  log.error('Community moderation action failed', failure.code)
  return { code: 'ActionFailed', errorName: failure.code }
}

// Answering reads the viewer's open invitations (not the community state) for
// the roster version, sends the answer with a fresh idempotency key, and keeps
// what a retry needs: the identical input after Temporary, a new read after a
// failed read.
export function createCommunityInvitationAnswerSubmission(deps: {
  api: Pick<
    CovesClient,
    'listViewerInvitations' | 'acceptInvitation' | 'declineInvitation'
  >
  answer: CommunityInvitationAnswer
}): CommunityInvitationAnswerSubmission {
  type Outcome = CommunityInvitationAnswerOutcome
  type PendingRetry =
    | { kind: 'read'; form: CommunityInvitationAnswerForm }
    | { kind: 'procedure'; input: CommunityInvitationAnswerInput }
    | { kind: 'conflict'; invitation: string }

  let pendingRetry: PendingRetry | undefined
  // The conflict re-read, used once by the next submit, and only when that
  // submit answers the invitation that conflicted.
  let carriedInvitations:
    { invitation: string; invitations: ViewerInvitation[] } | undefined

  function procedure(
    input: CommunityInvitationAnswerInput,
  ): Promise<CommunityRosterMutationOutput | DeclineInvitationOutput> {
    return deps.answer === 'accept'
      ? deps.api.acceptInvitation(input)
      : deps.api.declineInvitation(input)
  }

  async function readInvitations(): Promise<
    | { invitations: ViewerInvitation[] }
    | { code: 'SessionExpired' | 'StateReadFailed'; errorName: string }
  > {
    let read: { invitations: unknown }
    try {
      read = await deps.api.listViewerInvitations()
    } catch (error) {
      const name = errorName(error)
      if (isExpiredSessionError(error)) {
        return { code: 'SessionExpired', errorName: name }
      }
      log.error('Community invitation read failed', name)
      return { code: 'StateReadFailed', errorName: name }
    }
    if (!Array.isArray(read.invitations)) {
      log.error('Community invitation read failed', 'InvalidResponse')
      return { code: 'StateReadFailed', errorName: 'InvalidResponse' }
    }
    return { invitations: read.invitations }
  }

  async function rereadAfterConflict(invitation: string): Promise<Outcome> {
    pendingRetry = undefined
    const reread = await readInvitations()
    if ('code' in reread) {
      if (reread.code === 'StateReadFailed') {
        pendingRetry = { kind: 'conflict', invitation }
      }
      return reread
    }
    carriedInvitations = { invitation, invitations: reread.invitations }
    return { code: 'StateConflict' }
  }

  async function runProcedure(
    input: CommunityInvitationAnswerInput,
  ): Promise<Outcome> {
    pendingRetry = undefined
    try {
      return { code: 'Applied', result: await procedure(input) }
    } catch (error) {
      const failure = classifyInvitationAnswerFailure(error)
      if (failure.code === 'StateConflict') {
        return rereadAfterConflict(input.invitation)
      }
      if (failure.code === 'Temporary') {
        pendingRetry = { kind: 'procedure', input }
      }
      return failure
    }
  }

  async function readThenSend(
    form: CommunityInvitationAnswerForm,
  ): Promise<Outcome> {
    pendingRetry = undefined
    const read =
      carriedInvitations?.invitation === form.invitation
        ? { invitations: carriedInvitations.invitations }
        : await readInvitations()
    carriedInvitations = undefined
    if ('code' in read) {
      if (read.code === 'StateReadFailed') pendingRetry = { kind: 'read', form }
      return read
    }
    const pending = read.invitations.find(
      (item) => item.invitation.id === form.invitation,
    )
    if (!pending) return { code: 'InvitationNotPending' }
    return runProcedure({
      invitation: form.invitation,
      expectedVersion: pending.rosterVersion,
      idempotencyKey: crypto.randomUUID(),
    })
  }

  return {
    submit(form) {
      return readThenSend(form)
    },
    retry() {
      if (!pendingRetry) {
        return Promise.resolve({
          code: 'ActionFailed',
          errorName: 'NothingToRetry',
        })
      }
      if (pendingRetry.kind === 'procedure') {
        return runProcedure(pendingRetry.input)
      }
      if (pendingRetry.kind === 'conflict') {
        return rereadAfterConflict(pendingRetry.invitation)
      }
      return readThenSend(pendingRetry.form)
    },
  }
}

export type CommunityDismissForm = Omit<DismissReportsInput, 'idempotencyKey'>

export type CommunityDismissOutcome =
  | { code: 'Applied'; result: DismissReportsOutput }
  | { code: 'IdempotencyConflict' }
  | {
      code:
        | 'SessionExpired'
        | 'Temporary'
        | 'RateLimited'
        | 'PermissionLost'
        | 'ActionFailed'
      errorName: string
    }

export interface CommunityDismissSubmission {
  submit(form: CommunityDismissForm): Promise<CommunityDismissOutcome>
  // Resends the input that failed with Temporary, with its key.
  retry(): Promise<CommunityDismissOutcome>
}

// Dismissing reports names no version, so there is no state read: each submit
// sends a fresh idempotency key, and a retry after Temporary sends the same
// input again.
export function createCommunityDismissSubmission(dependencies: {
  api: Pick<CovesClient, 'dismissReports'>
}): CommunityDismissSubmission {
  let pending: DismissReportsInput | undefined

  async function send(
    input: DismissReportsInput,
  ): Promise<CommunityDismissOutcome> {
    pending = undefined
    try {
      return {
        code: 'Applied',
        result: await dependencies.api.dismissReports(input),
      }
    } catch (error) {
      const failure = classifyProcedureFailure(error)
      const { code } = failure
      const name = errorName(error)
      if (code === 'IdempotencyConflict') return { code }
      if (code === 'Temporary') pending = input
      if (
        code === 'Temporary' ||
        code === 'SessionExpired' ||
        code === 'RateLimited' ||
        code === 'PermissionLost'
      ) {
        return { code, errorName: name }
      }
      // The classifier returns the roster and conflict codes before it logs;
      // dismissReports declares none of them.
      if (!('errorName' in failure)) {
        log.error('Community report dismissal failed', name)
      }
      return { code: 'ActionFailed', errorName: name }
    }
  }

  return {
    submit: (form) => send({ ...form, idempotencyKey: crypto.randomUUID() }),
    retry: () =>
      pending
        ? send(pending)
        : Promise.resolve({
            code: 'ActionFailed',
            errorName: 'NothingToRetry',
          }),
  }
}

export type CommunityDenyAppealOutcome =
  | { code: 'Applied'; result: DenyCommunityAppealOutput }
  | {
      code:
        | 'AppealResolved'
        | 'Temporary'
        | 'RateLimited'
        | 'PermissionLost'
        | 'SessionExpired'
        | 'ActionFailed'
      errorName: string
    }

export interface CommunityDenyAppealSubmission {
  submit(form: { appealId: string }): Promise<CommunityDenyAppealOutcome>
  retry(): Promise<CommunityDenyAppealOutcome>
}

// Denying an appeal names no version, so there is no state read: each submit
// sends a fresh idempotency key, and a retry after Temporary or RateLimited
// sends the same input again.
export function createCommunityDenyAppealSubmission(dependencies: {
  api: Pick<CovesClient, 'denyCommunityAppeal'>
}): CommunityDenyAppealSubmission {
  let pending: DenyCommunityAppealInput | undefined

  async function send(
    input: DenyCommunityAppealInput,
  ): Promise<CommunityDenyAppealOutcome> {
    pending = undefined
    try {
      return {
        code: 'Applied',
        result: await dependencies.api.denyCommunityAppeal(input),
      }
    } catch (error) {
      const name = errorName(error)
      // Another moderator decided the appeal first, or it is gone.
      if (isXrpcErrorNamed(error, 'AppealNotFound', 'AppealAlreadyResolved')) {
        return { code: 'AppealResolved', errorName: name }
      }
      const failure = classifyProcedureFailure(error)
      const code = failure.code
      // denyAppeal has no limiter of its own, so a 429 is rejected before the
      // handler and its key is unused: Retry resends it.
      if (code === 'Temporary' || code === 'RateLimited') pending = input
      if (
        code === 'Temporary' ||
        code === 'RateLimited' ||
        code === 'SessionExpired' ||
        code === 'PermissionLost'
      ) {
        return { code, errorName: name }
      }
      // The classifier returns the roster and conflict codes before it logs;
      // denyAppeal declares none of them.
      if (!('errorName' in failure)) {
        log.error('Community appeal denial failed', name)
      }
      return { code: 'ActionFailed', errorName: name }
    }
  }

  return {
    submit: (form) => send({ ...form, idempotencyKey: crypto.randomUUID() }),
    retry: () =>
      pending
        ? send(pending)
        : Promise.resolve({
            code: 'ActionFailed',
            errorName: 'NothingToRetry',
          }),
  }
}
