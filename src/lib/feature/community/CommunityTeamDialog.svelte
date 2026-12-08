<script lang="ts" module>
  import type { DID } from '$lib/types/atproto'

  /**
   * Removing another account's moderator role, resigning one's own, or
   * offering ownership to a handle or DID (sent as given; the server resolves
   * it).
   */
  export type CommunityTeamAction =
    | { kind: 'remove'; subject: DID; label: string }
    | { kind: 'resign' }
    | { kind: 'offer'; subject: string; label: string }
</script>

<script lang="ts">
  import { coves } from '$lib/api/client.svelte'
  import { profile } from '$lib/app/state/auth.svelte'
  import { t } from '$lib/app/state/i18n'
  import {
    createCommunityModeratorRemovalSubmission,
    createCommunityOwnershipOfferSubmission,
    createCommunityResignationSubmission,
    isCommunityInviteeCode,
    type CommunityActionOutcome,
    type CommunityActionOutcomeCode,
    type CommunityInviteeCode,
  } from '$lib/feature/moderation/community-action'
  import { Button, Modal, toast } from '$lib/ui/kit'
  import type {
    CommunityInvitationOutput,
    CommunityRosterMutationOutput,
  } from '$lib/api/coves/types'
  import { untrack } from 'svelte'

  interface Props {
    open: boolean
    community: DID
    action: CommunityTeamAction
    onApplied: (
      result: CommunityRosterMutationOutput | CommunityInvitationOutput,
    ) => void
    /** The roster changed under the request; the list re-reads it. */
    onRosterChanged: () => void
    /** The viewer lost the right to change the team here. */
    onPermissionLost: () => void
    /**
     * The server refused the offer's invitee. When set, the dialog closes and
     * the form the subject was typed into shows why; otherwise the dialog
     * shows it.
     */
    onInviteeRefused?: (code: CommunityInviteeCode) => void
  }

  let {
    open = $bindable(),
    community,
    action,
    onApplied,
    onRosterChanged,
    onPermissionLost,
    onInviteeRefused,
  }: Props = $props()

  type OpenCode = Exclude<
    CommunityActionOutcomeCode,
    'Applied' | 'AlreadyApplied' | 'AppliedRefreshFailed'
  >
  type Outcome = CommunityActionOutcome<
    void,
    CommunityRosterMutationOutput | CommunityInvitationOutput
  >

  // Bound to the action this dialog opened for.
  const target = untrack(() => ({ community, action: { ...action } }))
  const account =
    target.action.kind === 'resign' ? undefined : target.action.label
  const api = coves()
  const send: {
    submit: () => Promise<Outcome>
    retry: () => Promise<Outcome>
  } = (() => {
    if (target.action.kind === 'remove') {
      const submission = createCommunityModeratorRemovalSubmission({ api })
      const form = {
        community: target.community,
        subject: target.action.subject,
      }
      return {
        submit: () => submission.submit(form),
        retry: () => submission.retry(),
      }
    }
    if (target.action.kind === 'offer') {
      const submission = createCommunityOwnershipOfferSubmission({ api })
      const form = {
        community: target.community,
        subject: target.action.subject,
      }
      return {
        submit: () => submission.submit(form),
        retry: () => submission.retry(),
      }
    }
    const submission = createCommunityResignationSubmission({ api })
    const form = { community: target.community }
    return {
      submit: () => submission.submit(form),
      retry: () => submission.retry(),
    }
  })()

  const messages: Record<OpenCode, string> = {
    ActionFailed: 'moderation.adminAction.errors.actionFailed',
    CannotRemoveOwner: 'community.team.errors.cannotRemoveOwner',
    IdempotencyConflict:
      'moderation.communityAction.errors.idempotencyConflict',
    MessageTooLong: 'moderation.adminAction.errors.actionFailed',
    OwnerMustTransfer: 'community.team.errors.ownerMustTransfer',
    PermissionLost: 'moderation.communityAction.errors.permissionLost',
    RateLimited: 'error.rate_limit_error',
    RoleNotFound: `community.team.errors.roleNotFound.${target.action.kind}`,
    SessionExpired: 'toast.sessionExpired',
    StateConflict: 'moderation.adminAction.errors.stateConflict',
    StateReadFailed: 'moderation.adminAction.errors.stateReadFailed',
    SubjectGone: 'moderation.adminAction.errors.actionFailed',
    SubjectHoldsRole: 'moderation.adminAction.errors.actionFailed',
    Temporary: 'moderation.adminAction.errors.temporary',
    // Ownership offer answers; a removal or resignation never receives them.
    AccountNotFound: 'community.team.errors.accountNotFound',
    InviteeHasRole: 'community.team.errors.inviteeHasRole.offer',
    InviteeNotModerator: 'community.team.errors.inviteeNotModerator',
    InviteeBanned: 'community.team.errors.inviteeBanned',
    // Answers of the label procedure alone; this dialog never receives them.
    ContentChanged: 'moderation.adminAction.errors.actionFailed',
    ContentChangedRefreshFailed: 'moderation.adminAction.errors.actionFailed',
    SubjectRemoved: 'moderation.adminAction.errors.actionFailed',
  }

  let errorCode = $state<OpenCode | undefined>()
  let loading = $state(false)
  let inFlight = false

  // Retry replays the request already sent, under the same key.
  const retryable = $derived(
    errorCode === 'StateReadFailed' || errorCode === 'Temporary',
  )
  // The change cannot go ahead from this dialog; only Cancel remains.
  const terminal = $derived(
    errorCode === 'PermissionLost' ||
      errorCode === 'SubjectGone' ||
      errorCode === 'CannotRemoveOwner' ||
      errorCode === 'RoleNotFound' ||
      errorCode === 'OwnerMustTransfer' ||
      (errorCode !== undefined && isCommunityInviteeCode(errorCode)),
  )

  function handleOutcome(outcome: Outcome) {
    switch (outcome.code) {
      case 'Applied':
      case 'AlreadyApplied':
      case 'AppliedRefreshFailed':
        // Resign navigates away; closing first would go Back and abort it.
        if (target.action.kind !== 'resign') open = false
        onApplied(outcome.result)
        return
      default:
        // The transport shows the banner for the current expired session.
        if (outcome.code === 'SessionExpired' && profile.sessionExpired) {
          open = false
          return
        }
        if (isCommunityInviteeCode(outcome.code) && onInviteeRefused) {
          open = false
          onInviteeRefused(outcome.code)
          return
        }
        // Back can close the dialog while the request is in flight.
        if (open) errorCode = outcome.code
        // Lost access reloads the area, which can swap in an error page.
        if (!open || outcome.code === 'PermissionLost') {
          toast({
            content: $t(messages[outcome.code], { account }),
            type: 'error',
          })
        }
        if (outcome.code === 'PermissionLost') onPermissionLost()
        if (
          outcome.code === 'StateConflict' ||
          outcome.code === 'CannotRemoveOwner' ||
          outcome.code === 'RoleNotFound' ||
          outcome.code === 'OwnerMustTransfer'
        ) {
          onRosterChanged()
        }
    }
  }

  async function run(request: () => Promise<Outcome>) {
    inFlight = true
    loading = true
    try {
      handleOutcome(await request())
    } finally {
      inFlight = false
      loading = false
    }
  }

  function confirm() {
    if (inFlight || !open || retryable || terminal) return
    errorCode = undefined
    return run(send.submit)
  }

  function retry() {
    if (inFlight || !open || !retryable) return
    return run(send.retry)
  }

  const copy = {
    remove: {
      title: 'community.team.removeDialog.title',
      confirm: 'community.team.removeDialog.confirm',
    },
    resign: {
      title: 'community.team.resignDialog.title',
      confirm: 'community.team.resignDialog.confirm',
    },
    offer: {
      title: 'community.team.offerDialog.title',
      confirm: 'community.team.offerDialog.confirm',
    },
  }[target.action.kind]
</script>

<Modal bind:open title={$t(copy.title, { account })} dismissable={!loading}>
  <div class="flex flex-col gap-4">
    {#if target.action.kind === 'offer'}
      <p class="text-sm text-slate-600 dark:text-zinc-400">
        {$t('community.team.offerDialog.body', { account })}
      </p>
    {/if}
    {#if errorCode}
      <p role="alert" class="text-sm text-red-600 dark:text-red-400">
        {$t(messages[errorCode], { account })}
      </p>
    {/if}
    <div class="flex gap-2">
      <Button
        size="lg"
        class="flex-1"
        disabled={loading}
        onclick={() => (open = false)}
      >
        {$t('common.cancel')}
      </Button>
      {#if retryable}
        <Button size="lg" class="flex-1" disabled={loading} onclick={retry}>
          {$t('moderation.adminAction.retry')}
        </Button>
      {/if}
      {#if !terminal}
        <Button
          size="lg"
          color="primary"
          class="flex-1"
          disabled={loading || retryable}
          onclick={confirm}
        >
          {$t(copy.confirm)}
        </Button>
      {/if}
    </div>
  </div>
</Modal>
