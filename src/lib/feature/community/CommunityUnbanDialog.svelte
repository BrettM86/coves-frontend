<script lang="ts">
  import { coves } from '$lib/api/client.svelte'
  import { profile } from '$lib/app/state/auth.svelte'
  import { t } from '$lib/app/state/i18n'
  import {
    createCommunityUnbanSubmission,
    type CommunityActionOutcome,
    type CommunityActionOutcomeCode,
  } from '$lib/feature/moderation/community-action'
  import type { CommunitySettledOutcome } from '$lib/feature/moderation/moderation.svelte'
  import { Button, Modal, toast } from '$lib/ui/kit'
  import type { DID } from '$lib/types/atproto'
  import { untrack } from 'svelte'

  interface Props {
    open: boolean
    account: { did: DID; community: DID }
    /** The account as shown to the moderator (`@handle` or the DID). */
    label: string
    onSettled: (outcome: CommunitySettledOutcome<void>) => void
    /** The viewer lost the right to unban here; the list reloads. */
    onPermissionLost: () => void
  }

  let {
    open = $bindable(),
    account,
    label,
    onSettled,
    onPermissionLost,
  }: Props = $props()

  type OpenCode = Exclude<
    CommunityActionOutcomeCode,
    'Applied' | 'AlreadyApplied' | 'AppliedRefreshFailed'
  >

  // Bound to the account this dialog opened for.
  const form = untrack(() => ({ account: { ...account } }))
  const submission = createCommunityUnbanSubmission({ api: coves() })
  const messages: Record<OpenCode, string> = {
    ActionFailed: 'moderation.adminAction.errors.actionFailed',
    IdempotencyConflict:
      'moderation.communityAction.errors.idempotencyConflict',
    MessageTooLong: 'moderation.adminAction.errors.actionFailed',
    PermissionLost: 'moderation.communityAction.errors.permissionLost',
    RateLimited: 'error.rate_limit_error',
    SessionExpired: 'toast.sessionExpired',
    StateConflict: 'moderation.adminAction.errors.stateConflict',
    StateReadFailed: 'moderation.adminAction.errors.stateReadFailed',
    SubjectGone: 'moderation.communityAction.errors.subjectGone.account',
    SubjectHoldsRole: 'moderation.adminAction.errors.actionFailed',
    CannotRemoveOwner: 'moderation.adminAction.errors.actionFailed',
    RoleNotFound: 'moderation.adminAction.errors.actionFailed',
    OwnerMustTransfer: 'moderation.adminAction.errors.actionFailed',
    AccountNotFound: 'moderation.adminAction.errors.actionFailed',
    InviteeHasRole: 'moderation.adminAction.errors.actionFailed',
    InviteeNotModerator: 'moderation.adminAction.errors.actionFailed',
    InviteeBanned: 'moderation.adminAction.errors.actionFailed',
    // Answers of the label procedure alone; this dialog never receives them.
    ContentChanged: 'moderation.adminAction.errors.actionFailed',
    ContentChangedRefreshFailed: 'moderation.adminAction.errors.actionFailed',
    SubjectRemoved: 'moderation.adminAction.errors.actionFailed',
    Temporary: 'moderation.adminAction.errors.temporary',
  }

  let errorCode = $state<OpenCode | undefined>()
  let loading = $state(false)
  let inFlight = false

  // Retry replays the request already sent, under the same key.
  const retryable = $derived(
    errorCode === 'StateReadFailed' || errorCode === 'Temporary',
  )
  // The unban cannot go ahead from this dialog; only Cancel remains.
  const terminal = $derived(
    errorCode === 'PermissionLost' || errorCode === 'SubjectGone',
  )

  function handleOutcome(outcome: CommunityActionOutcome<void>) {
    switch (outcome.code) {
      case 'Applied':
      case 'AlreadyApplied':
      case 'AppliedRefreshFailed':
        open = false
        onSettled(outcome)
        return
      default:
        // The transport shows the banner for the current expired session.
        if (outcome.code === 'SessionExpired' && profile.sessionExpired) {
          open = false
          return
        }
        // Back can close the dialog while the request is in flight.
        if (open) errorCode = outcome.code
        else toast({ content: $t(messages[outcome.code]), type: 'error' })
        if (outcome.code === 'PermissionLost') onPermissionLost()
    }
  }

  async function run(send: () => Promise<CommunityActionOutcome<void>>) {
    inFlight = true
    loading = true
    try {
      handleOutcome(await send())
    } finally {
      inFlight = false
      loading = false
    }
  }

  function confirm() {
    if (inFlight || !open || retryable || terminal) return
    errorCode = undefined
    return run(() => submission.submit(form))
  }

  function retry() {
    if (inFlight || !open || !retryable) return
    return run(() => submission.retry())
  }
</script>

<Modal
  bind:open
  title={$t('community.bans.unbanDialog.title', { account: label })}
  dismissable={!loading}
>
  <div class="flex flex-col gap-4">
    <p class="text-sm text-slate-600 dark:text-zinc-400">
      {$t('community.bans.unbanDialog.body', { account: label })}
    </p>
    {#if errorCode}
      <p role="alert" class="text-sm text-red-600 dark:text-red-400">
        {$t(messages[errorCode])}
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
          {$t('community.bans.unbanDialog.confirm')}
        </Button>
      {/if}
    </div>
  </div>
</Modal>
