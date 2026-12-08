import type { CID, CommentView, PostView } from '$lib/api/coves/types'
import type { DID } from '$lib/types/atproto'
import type {
  AdminActionOutcome,
  AdminActionStrongSubject,
  AdminActionSubject,
} from './admin-action'
import type {
  CommunityActionOutcome,
  CommunityActionSubject,
  CommunityActionSubmission,
  CommunityLabelForm,
  CommunityLabelSubject,
} from './community-action'

export type RemovalSettledOutcome<Item> = Extract<
  AdminActionOutcome<Item>,
  { code: 'Applied' | 'Unchanged' | 'AppliedRefreshFailed' }
>

export type LabelSettledOutcome<Item> = Extract<
  AdminActionOutcome<Item>,
  { code: 'Applied' | 'Unchanged' | 'AppliedRefreshFailed' }
>

export type RestoreSettledOutcome<Item> = Extract<
  AdminActionOutcome<Item>,
  {
    code:
      | 'Applied'
      | 'Unchanged'
      | 'AppliedRefreshFailed'
      | 'RestoredStillUnavailable'
  }
>

export type RetractSettledOutcome<Item> = Extract<
  AdminActionOutcome<Item>,
  { code: 'Applied' | 'Unchanged' | 'AppliedRefreshFailed' }
>

/**
 * An appeal's retract also settles when its label is no longer current: the
 * appeal was decided elsewhere, so the modal closes with DecisionChanged.
 */
export type AppealRetractSettledOutcome<Item> =
  | RetractSettledOutcome<Item>
  | Extract<AdminActionOutcome<Item>, { code: 'DecisionChanged' }>

interface AdminActionRequestCallbacks<Item> {
  // Absent means admin; existing callers are unchanged.
  authority?: 'admin'
  refresh: (subject: AdminActionSubject) => Promise<Item>
  onRefreshed: (item: Item) => void
}

export type AdminActionRequest<Item> = AdminActionRequestCallbacks<Item> &
  (
    | {
        mode: 'remove'
        subject: AdminActionStrongSubject
        subjectOf: (item: Item) => AdminActionStrongSubject | undefined
        onSettled: (outcome: RemovalSettledOutcome<Item>) => void
      }
    | {
        mode: 'label'
        subject: AdminActionStrongSubject
        subjectOf: (item: Item) => AdminActionStrongSubject | undefined
        onSettled: (outcome: LabelSettledOutcome<Item>) => void
      }
    | {
        mode: 'restore'
        subject: AdminActionSubject
        // A reread restore subject is always confirmable: an unavailable item
        // still has its URI, which is all a restore needs.
        subjectOf: (item: Item) => AdminActionSubject
        onSettled: (outcome: RestoreSettledOutcome<Item>) => void
        // The removal a modlog row reverses; unset restores the current one.
        expectedActionId?: string
        // The removed version a modlog row's snapshot shows; unset reviews
        // the on-screen or current version.
        expectedCid?: CID
      }
    | {
        mode: 'retract'
        // Retract runs from the URI; a deleted post can still be retracted.
        subject: AdminActionSubject
        subjectOf: (item: Item) => AdminActionSubject
        onSettled: (outcome: RetractSettledOutcome<Item>) => void
        // Unset retracts the current nsfw label.
        actionId?: undefined
      }
    | {
        mode: 'retract'
        subject: AdminActionSubject
        subjectOf: (item: Item) => AdminActionSubject
        onSettled: (outcome: AppealRetractSettledOutcome<Item>) => void
        // The label an appeal disputes.
        actionId: string
      }
  )

export type CommunitySettledOutcome<Item> = Extract<
  CommunityActionOutcome<Item>,
  { code: 'Applied' | 'AlreadyApplied' | 'AppliedRefreshFailed' }
>

type CommunityActionRequestCallbacks<Item> = {
  authority: 'community'
  refresh: (subject: CommunityActionSubject) => Promise<Item>
  onRefreshed: (item: Item) => void
  onSettled: (outcome: CommunitySettledOutcome<Item>) => void
  /** The viewer lost the authority to act; the opener reloads its area. */
  onPermissionLost?: () => void
}

/**
 * A community nsfw mark names the version the moderator reviewed (its cid).
 * After ContentChanged the dialog replaces `subject` with `subjectOf` the
 * re-read item (undefined when it is removed, deleted or unavailable) and
 * shows `textOf` it for review. A mark sent from the menu opens the dialog
 * only when it did not settle: `outcome` is that answer and `submission` the
 * one that sent it, so Retry resends the identical request.
 */
export type CommunityLabelRequest<Item> =
  CommunityActionRequestCallbacks<Item> & {
    mode: 'label'
    subject: CommunityLabelSubject
    subjectOf: (item: Item) => CommunityLabelSubject | undefined
    textOf: (item: Item) => string | undefined
    submission?: CommunityActionSubmission<CommunityLabelForm, Item>
    outcome?: CommunityActionOutcome<Item>
  }

/** A community action on a post or comment that names it by URI alone. */
export type CommunityContentRequest<
  Item,
  Mode extends 'remove' | 'restore' | 'retract-label' =
    'remove' | 'restore' | 'retract-label',
> = CommunityActionRequestCallbacks<Item> & {
  mode: Mode
  subject: CommunityActionSubject
}

export type CommunityActionRequest<Item> =
  CommunityContentRequest<Item> | CommunityLabelRequest<Item>

/** The en.json group under `moderation.communityAction` for a content mode. */
export function communityActionKey(
  mode: CommunityActionRequest<unknown>['mode'],
): 'remove' | 'restore' | 'retractLabel' | 'label' {
  return mode === 'retract-label' ? 'retractLabel' : mode
}

/**
 * A community ban of an account. Opened from a post's or comment's menu,
 * `subject` is the item, re-read after the ban, and `account` is the author
 * and the item's community. Opened from the community's banned accounts list,
 * `subject` is undefined and nothing is re-read.
 */
export type CommunityBanRequest<
  Item,
  Subject extends CommunityActionSubject | undefined = CommunityActionSubject,
> = {
  authority: 'community'
  mode: 'ban'
  account: { did: DID; handle: string; community: DID }
  subject: Subject
  refresh: (subject: Subject) => Promise<Item>
  onRefreshed: (item: Item) => void
  onSettled: (outcome: CommunitySettledOutcome<Item>) => void
}

/**
 * One action the viewer may take under both authorities: the modal asks which
 * one to act as. `community` is the item's community DID, for the role lookup.
 * The menus pair admin remove with community remove, label with label, and
 * retract with retract-label.
 */
export type AuthorityChoiceRequest<Item> = {
  authority: 'choice'
  community?: DID
  admin: AdminActionRequest<Item>
  communityAction: CommunityActionRequest<Item>
}

export type ModerationActionRequest<Item> =
  | AdminActionRequest<Item>
  | CommunityActionRequest<Item>
  | CommunityBanRequest<Item, any>
  | AuthorityChoiceRequest<Item>

/**
 * Moderation modal state. Invariant: when `open` is true, the associated
 * item/user is always defined (enforced by the helper functions below).
 *
 * A discriminated union ({ open: false } | { open: true; item: T }) would
 * be more type-safe but complicates $state() reactivity in Svelte 5 and
 * would require refactoring all modal consumers. The current approach is
 * safe given that only the helper functions below mutate this state.
 */
interface Modals {
  reporting: {
    open: boolean
    item: PostView | CommentView | undefined
  }
  adminAction: {
    open: boolean
    request: AdminActionRequest<any> | undefined
  }
  // Also holds authority choice requests, which may act as the community.
  communityAction: {
    open: boolean
    request:
      | CommunityActionRequest<any>
      | CommunityBanRequest<any, any>
      | AuthorityChoiceRequest<any>
      | undefined
  }
}

export const modals: Modals = $state({
  reporting: {
    open: false,
    item: undefined,
  },
  adminAction: {
    open: false,
    request: undefined,
  },
  communityAction: {
    open: false,
    request: undefined,
  },
})

export function report(item: PostView | CommentView) {
  modals.reporting = { open: true, item }
}

export function openAdminAction<Item>(request: AdminActionRequest<Item>) {
  modals.adminAction = { open: true, request }
}

/** Closes the admin action modal only while `request` is still the current one. */
export function closeAdminAction(request: AdminActionRequest<any>) {
  if (modals.adminAction.request !== request) return
  modals.adminAction = { open: false, request: undefined }
}

export function openCommunityAction<
  Item,
  Subject extends CommunityActionSubject | undefined = CommunityActionSubject,
>(
  request: CommunityActionRequest<Item> | CommunityBanRequest<Item, Subject>,
): void {
  modals.communityAction = { open: true, request }
}

/** Closes the community action modal only while `request` is still the current one. */
export function closeCommunityAction(
  request:
    | CommunityActionRequest<any>
    | CommunityBanRequest<any, any>
    | AuthorityChoiceRequest<any>,
): void {
  if (modals.communityAction.request !== request) return
  modals.communityAction = { open: false, request: undefined }
}

/** Opens the modal that asks which authority to act as for `request`. */
export function openAuthorityChoice<Item>(
  request: AuthorityChoiceRequest<Item>,
): void {
  modals.communityAction = { open: true, request }
}
