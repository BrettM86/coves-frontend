import type { CID, CommentView, PostView } from '$lib/api/coves/types'
import type {
  AdminActionOutcome,
  AdminActionStrongSubject,
  AdminActionSubject,
} from './admin-action'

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
