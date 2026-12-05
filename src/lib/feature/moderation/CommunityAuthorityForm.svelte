<script lang="ts" generics="Item">
  import { coves } from '$lib/api/client.svelte'
  import type { CommunityRemovalCode } from '$lib/api/coves/types'
  import { profile } from '$lib/app/state/auth.svelte'
  import { t } from '$lib/app/state/i18n'
  import { Button, TextArea, toast } from '$lib/ui/kit'
  import { untrack } from 'svelte'
  import { countNoteGraphemes, validatePrivateNote } from './admin-action'
  import {
    communityRemovalCodes,
    createCommunityRemovalSubmission,
    createCommunityRestoreSubmission,
    type CommunityActionOutcome,
    type CommunityActionOutcomeCode,
  } from './community-action'
  import { communityRemovalCodeLabel } from './community-removal-code'
  import type { CommunityActionRequest } from './moderation.svelte'

  // The body of a community action dialog; the caller owns the Modal.
  // `loading` is true while a request is in flight; `locked` also while Retry
  // is offered, when the request captured at the first Confirm must not change.
  type Props = {
    open: boolean
    loading?: boolean
    locked?: boolean
  } & CommunityActionRequest<Item>

  type OpenCode = Exclude<
    CommunityActionOutcomeCode,
    'Applied' | 'AlreadyApplied' | 'AppliedRefreshFailed'
  >

  let {
    open = $bindable(),
    loading = $bindable(false),
    locked = $bindable(false),
    ...request
  }: Props = $props()

  // Bound to the request this modal opened for: a late outcome never reaches
  // the callbacks of a request opened after it.
  const action = untrack(() => ({ ...request }))
  const dependencies = {
    api: coves(),
    refresh: (value: typeof action.subject) => action.refresh(value),
  }
  const removalSubmission = createCommunityRemovalSubmission<Item>(dependencies)
  const restoreSubmission = createCommunityRestoreSubmission<Item>(dependencies)
  const messages: Record<OpenCode, string> = {
    ActionFailed: 'moderation.adminAction.errors.actionFailed',
    IdempotencyConflict:
      'moderation.communityAction.errors.idempotencyConflict',
    MessageTooLong: 'moderation.communityAction.errors.messageTooLong',
    PermissionLost: 'moderation.communityAction.errors.permissionLost',
    // The removal limit applies to removals only.
    RateLimited:
      action.mode === 'remove'
        ? 'moderation.communityAction.errors.rateLimited'
        : 'error.rate_limit_error',
    SessionExpired: 'toast.sessionExpired',
    StateConflict: 'moderation.adminAction.errors.stateConflict',
    StateReadFailed: 'moderation.adminAction.errors.stateReadFailed',
    SubjectGone: `moderation.communityAction.errors.subjectGone.${action.subject.kind}`,
    SubjectHoldsRole: 'moderation.communityAction.errors.subjectHoldsRole',
    CannotRemoveOwner: 'moderation.adminAction.errors.actionFailed',
    RoleNotFound: 'moderation.adminAction.errors.actionFailed',
    OwnerMustTransfer: 'moderation.adminAction.errors.actionFailed',
    AccountNotFound: 'moderation.adminAction.errors.actionFailed',
    InviteeHasRole: 'moderation.adminAction.errors.actionFailed',
    InviteeNotModerator: 'moderation.adminAction.errors.actionFailed',
    InviteeBanned: 'moderation.adminAction.errors.actionFailed',
    Temporary: 'moderation.adminAction.errors.temporary',
  }

  let code = $state<CommunityRemovalCode | undefined>()
  let message = $state('')
  let errorCode = $state<OpenCode | undefined>()
  let inFlight = false

  const messageCount = $derived(countNoteGraphemes(message))
  const messageTooLong = $derived(
    action.mode === 'remove' && 'code' in validatePrivateNote(message),
  )
  // Retry replays the request captured at the first Confirm, so the form is
  // locked while Retry is offered.
  const retryable = $derived(
    errorCode === 'StateReadFailed' || errorCode === 'Temporary',
  )
  $effect(() => {
    locked = loading || retryable
  })
  // The moderator can no longer act on this subject; only Cancel remains.
  const terminal = $derived(
    errorCode === 'PermissionLost' || errorCode === 'SubjectGone',
  )

  function handleOutcome(outcome: CommunityActionOutcome<Item>) {
    switch (outcome.code) {
      case 'Applied':
      case 'AlreadyApplied':
      case 'AppliedRefreshFailed':
        if (open) open = false
        action.onSettled(outcome)
        return
      case 'StateReadFailed':
      case 'SessionExpired':
      case 'StateConflict':
      case 'IdempotencyConflict':
      case 'Temporary':
      case 'RateLimited':
      case 'PermissionLost':
      case 'SubjectGone':
      case 'SubjectHoldsRole':
      case 'CannotRemoveOwner':
      case 'RoleNotFound':
      case 'OwnerMustTransfer':
      case 'AccountNotFound':
      case 'InviteeHasRole':
      case 'InviteeNotModerator':
      case 'InviteeBanned':
      case 'MessageTooLong':
      case 'ActionFailed':
        // The transport shows the banner only for the current expired session.
        if (outcome.code === 'SessionExpired' && profile.sessionExpired) {
          if (open) open = false
          return
        }
        if (!open) {
          toast({ content: $t(messages[outcome.code]), type: 'error' })
        } else {
          errorCode = outcome.code
        }
        if (outcome.code === 'PermissionLost') {
          if (outcome.item !== undefined) action.onRefreshed(outcome.item)
          action.onPermissionLost?.()
        }
        return
      default: {
        const exhaustive: never = outcome
        return exhaustive
      }
    }
  }

  async function confirm() {
    // While Retry is offered, a fresh submit would resend the uncertain
    // request under a new idempotency key.
    if (inFlight || !open || retryable || terminal || messageTooLong) return
    if (action.mode === 'remove' && !code) return
    inFlight = true
    loading = true
    errorCode = undefined
    try {
      if (action.mode === 'remove' && code) {
        handleOutcome(
          await removalSubmission.submit({
            subject: action.subject,
            code,
            message,
          }),
        )
      } else if (action.mode === 'restore') {
        handleOutcome(
          await restoreSubmission.submit({ subject: action.subject }),
        )
      }
    } finally {
      inFlight = false
      loading = false
    }
  }

  async function retry() {
    if (inFlight || !open || !retryable) return
    inFlight = true
    loading = true
    try {
      handleOutcome(
        await (action.mode === 'remove'
          ? removalSubmission.retry()
          : restoreSubmission.retry()),
      )
    } finally {
      inFlight = false
      loading = false
    }
  }
</script>

<div class="flex flex-col gap-4">
  <p class="text-sm text-slate-600 dark:text-zinc-400">
    {$t(
      `moderation.communityAction.${action.mode}.scope.${action.subject.kind}`,
    )}
  </p>
  {#if action.mode === 'remove'}
    <fieldset class="flex flex-col gap-2">
      <legend class="text-sm font-medium text-slate-900 dark:text-zinc-100">
        {$t('moderation.adminAction.reason')}
      </legend>
      {#each communityRemovalCodes as option (option)}
        <label
          class="flex items-center gap-3 rounded-xl border border-slate-200 p-3 dark:border-zinc-800"
        >
          <input
            type="radio"
            name="community-action-code"
            value={option}
            bind:group={code}
            disabled={loading || retryable || terminal}
            class="accent-primary-900 dark:accent-primary-100"
          />
          <span class="text-sm">{$t(communityRemovalCodeLabel(option))}</span>
        </label>
      {/each}
    </fieldset>
    <div class="flex flex-col gap-1">
      <TextArea
        label={$t('moderation.communityAction.message')}
        rows={3}
        disabled={loading || retryable || terminal}
        bind:value={message}
      />
      <div
        class="flex justify-between gap-2 text-xs text-slate-600 dark:text-zinc-400"
      >
        <span>{$t('moderation.communityAction.messageVisibility')}</span>
        <span>
          {$t('moderation.adminAction.noteCount', {
            count: messageCount,
            max: 1000,
          })}
        </span>
      </div>
    </div>
  {/if}
  {#if messageTooLong}
    <p role="alert" class="text-sm text-red-600 dark:text-red-400">
      {$t(messages.MessageTooLong)}
    </p>
  {:else if errorCode}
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
        disabled={loading ||
          retryable ||
          messageTooLong ||
          (action.mode === 'remove' && !code)}
        onclick={confirm}
      >
        {$t(`moderation.communityAction.${action.mode}.confirm`)}
      </Button>
    {/if}
  </div>
</div>
