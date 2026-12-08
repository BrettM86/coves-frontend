import { coves } from '$lib/api/client.svelte'
import { profile } from '$lib/app/state/auth.svelte'
import { t } from '$lib/app/state/i18n'
import { log } from '$lib/app/util/log'
import { toast } from '$lib/ui/kit/toast/toasts'
import type { AtUri } from '$lib/api/coves/types'
import {
  createCommunityLabelSubmission,
  type CommunityActionOutcomeCode,
} from './community-action'
import {
  modals,
  openCommunityAction,
  type CommunityLabelRequest,
} from './moderation.svelte'

type RefusalCode = Exclude<
  CommunityActionOutcomeCode,
  'Applied' | 'AlreadyApplied' | 'AppliedRefreshFailed'
>

const ACTION_FAILED = 'moderation.adminAction.errors.actionFailed'

// The label dialog's messages, for a refusal shown while another dialog is open.
const refusalMessages: Record<Exclude<RefusalCode, 'SubjectGone'>, string> = {
  ActionFailed: ACTION_FAILED,
  IdempotencyConflict: 'moderation.communityAction.errors.idempotencyConflict',
  MessageTooLong: 'moderation.communityAction.errors.messageTooLong',
  PermissionLost: 'moderation.communityAction.errors.permissionLost',
  RateLimited: 'moderation.communityAction.label.errors.rateLimited',
  SessionExpired: 'toast.sessionExpired',
  StateConflict: 'moderation.adminAction.errors.stateConflict',
  StateReadFailed: 'moderation.adminAction.errors.stateReadFailed',
  SubjectHoldsRole: 'moderation.communityAction.errors.subjectHoldsRole',
  CannotRemoveOwner: ACTION_FAILED,
  RoleNotFound: ACTION_FAILED,
  OwnerMustTransfer: ACTION_FAILED,
  AccountNotFound: ACTION_FAILED,
  InviteeHasRole: ACTION_FAILED,
  InviteeNotModerator: ACTION_FAILED,
  InviteeBanned: ACTION_FAILED,
  ContentChanged: 'moderation.communityAction.label.errors.contentChanged',
  ContentChangedRefreshFailed:
    'moderation.communityAction.label.errors.contentChangedRefreshFailed',
  SubjectRemoved: 'moderation.communityAction.label.errors.subjectRemoved',
  Temporary: 'moderation.adminAction.errors.temporary',
}

// Subjects with a mark in flight; a second tap on one is ignored.
const pendingMarks = new Set<AtUri>()

/**
 * Marks the item NSFW for its community in one tap, with no dialog. A mark
 * that settles goes to `onSettled`; any other answer opens the label dialog
 * on that answer and the same submission, so Retry resends the identical
 * request and a ContentChanged shows the edited version for review. When a
 * community or authority-choice dialog was opened meanwhile, the answer is a
 * toast instead, so that dialog is kept.
 */
export async function markCommunityNsfw<Item>(
  request: Omit<CommunityLabelRequest<Item>, 'submission' | 'outcome'>,
): Promise<void> {
  const uri = request.subject.uri
  if (pendingMarks.has(uri)) return
  pendingMarks.add(uri)
  try {
    const submission = createCommunityLabelSubmission<Item>({
      api: coves(),
      refresh: (subject) => request.refresh(subject),
    })
    const outcome = await submission.submit({ subject: request.subject })
    switch (outcome.code) {
      case 'Applied':
      case 'AlreadyApplied':
      case 'AppliedRefreshFailed':
        request.onSettled(outcome)
        return
      default: {
        // The transport shows the banner only for the current expired session.
        if (outcome.code === 'SessionExpired' && profile.sessionExpired) return
        if (!modals.communityAction.open) {
          openCommunityAction<Item>({ ...request, submission, outcome })
          return
        }
        let shown: RefusalCode = outcome.code
        if (outcome.code === 'ContentChanged') {
          request.onRefreshed(outcome.item)
          if (!request.subjectOf(outcome.item)) shown = 'SubjectRemoved'
        }
        if (outcome.code === 'PermissionLost') {
          if (outcome.item !== undefined) request.onRefreshed(outcome.item)
          request.onPermissionLost?.()
        }
        const key =
          shown === 'SubjectGone'
            ? `moderation.communityAction.errors.subjectGone.${request.subject.kind}`
            : refusalMessages[shown]
        toast({ content: t.get(key), type: 'error' })
      }
    }
  } catch (error) {
    const errorName = error instanceof Error ? error.name : typeof error
    log.error(`[markCommunityNsfw] mark failed: ${errorName}`)
    toast({ content: t.get(ACTION_FAILED), type: 'error' })
  } finally {
    pendingMarks.delete(uri)
  }
}
