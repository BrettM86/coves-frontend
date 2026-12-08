<script
  lang="ts"
  generics="Item, Subject extends CommunityActionSubject | undefined"
>
  import { coves } from '$lib/api/client.svelte'
  import { profile } from '$lib/app/state/auth.svelte'
  import { userLabel } from '$lib/feature/user/helpers'
  import { t } from '$lib/app/state/i18n'
  import { Button, Modal, TextArea, toast } from '$lib/ui/kit'
  import { untrack } from 'svelte'
  import {
    COMMUNITY_BAN_REASON_LIMIT,
    communityBanDurations,
    countBanReasonGraphemes,
    createCommunityBanSubmission,
    isBanReasonTooLong,
    type CommunityActionOutcome,
    type CommunityActionOutcomeCode,
    type CommunityActionSubject,
    type CommunityBanDuration,
  } from './community-action'
  import type { CommunityBanRequest } from './moderation.svelte'

  type Props = { open: boolean } & CommunityBanRequest<Item, Subject>

  type OpenCode = Exclude<
    CommunityActionOutcomeCode,
    'Applied' | 'AlreadyApplied' | 'AppliedRefreshFailed'
  >

  let { open = $bindable(), ...request }: Props = $props()

  // Bound to the request this modal opened for: a late outcome never reaches
  // the callbacks of a request opened after it.
  const action = untrack(() => ({ ...request }))
  const submission = createCommunityBanSubmission<Item, Subject>({
    api: coves(),
    refresh: (subject) => action.refresh(subject),
  })
  const messages: Record<OpenCode, string> = {
    ActionFailed: 'moderation.adminAction.errors.actionFailed',
    IdempotencyConflict:
      'moderation.communityAction.errors.idempotencyConflict',
    MessageTooLong: 'moderation.communityAction.ban.errors.reasonTooLong',
    PermissionLost: 'moderation.communityAction.errors.permissionLost',
    RateLimited: 'moderation.communityAction.ban.errors.rateLimited',
    SessionExpired: 'toast.sessionExpired',
    StateConflict: 'moderation.adminAction.errors.stateConflict',
    StateReadFailed: 'moderation.adminAction.errors.stateReadFailed',
    // A ban's SubjectGone is the account's InvalidSubject, whatever menu
    // opened the dialog.
    SubjectGone: 'moderation.communityAction.errors.subjectGone.account',
    SubjectHoldsRole: 'moderation.communityAction.errors.subjectHoldsRole',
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
  const handle = { account: userLabel(action.account) }

  let duration = $state<CommunityBanDuration>('7d')
  let reason = $state('')
  let errorCode = $state<OpenCode | undefined>()
  let loading = $state(false)
  let inFlight = false

  const reasonCount = $derived(countBanReasonGraphemes(reason))
  const reasonTooLong = $derived(isBanReasonTooLong(reason))
  // Retry replays the request captured at the first Ban, so the form is
  // locked while Retry is offered.
  const retryable = $derived(
    errorCode === 'StateReadFailed' || errorCode === 'Temporary',
  )
  // The ban cannot go ahead from this dialog; only Cancel remains.
  const terminal = $derived(
    errorCode === 'PermissionLost' ||
      errorCode === 'SubjectGone' ||
      errorCode === 'SubjectHoldsRole',
  )
  const locked = $derived(loading || retryable || terminal)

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
      case 'ContentChanged':
      case 'ContentChangedRefreshFailed':
      case 'SubjectRemoved':
      case 'MessageTooLong':
      case 'ActionFailed':
        // The transport shows the banner only for the current expired session.
        if (outcome.code === 'SessionExpired' && profile.sessionExpired) {
          if (open) open = false
          return
        }
        if (!open) {
          toast({ content: $t(messages[outcome.code], handle), type: 'error' })
        } else {
          errorCode = outcome.code
        }
        if (outcome.code === 'PermissionLost' && outcome.item !== undefined) {
          action.onRefreshed(outcome.item)
        }
        return
      default: {
        const exhaustive: never = outcome
        return exhaustive
      }
    }
  }

  async function run(send: () => Promise<CommunityActionOutcome<Item>>) {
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
    // While Retry is offered, a fresh submit would resend the uncertain
    // request under a new idempotency key.
    if (inFlight || !open || retryable || terminal || reasonTooLong) return
    errorCode = undefined
    return run(() =>
      submission.submit({
        account: {
          did: action.account.did,
          community: action.account.community,
        },
        item: action.subject,
        reason,
        duration,
      }),
    )
  }

  function retry() {
    if (inFlight || !open || !retryable) return
    return run(() => submission.retry())
  }
</script>

<Modal
  bind:open
  title={$t('moderation.communityAction.ban.title')}
  dismissable={!loading}
>
  <div class="flex flex-col gap-4">
    <p class="text-sm text-slate-600 dark:text-zinc-400">
      {$t('moderation.communityAction.ban.account', handle)}
    </p>
    <fieldset class="flex flex-col gap-2">
      <legend
        class="mb-2 text-sm font-medium text-slate-900 dark:text-zinc-100"
      >
        {$t('moderation.communityAction.ban.duration')}
      </legend>
      <div class="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {#each communityBanDurations as option (option)}
          <label
            class="flex items-center gap-3 rounded-xl border border-slate-200 p-3 dark:border-zinc-800"
          >
            <input
              type="radio"
              name="community-ban-duration"
              value={option}
              bind:group={duration}
              disabled={locked}
              class="accent-primary-900 dark:accent-primary-100"
            />
            <span class="text-sm">
              {$t(`moderation.communityAction.ban.durations.${option}`)}
            </span>
          </label>
        {/each}
      </div>
    </fieldset>
    <div class="flex flex-col gap-1">
      <TextArea
        label={$t('moderation.communityAction.ban.reason')}
        rows={3}
        disabled={locked}
        bind:value={reason}
      />
      <div
        class="flex justify-between gap-2 text-xs text-slate-600 dark:text-zinc-400"
      >
        <span>{$t('moderation.communityAction.ban.reasonVisibility')}</span>
        <span>
          {$t('moderation.adminAction.noteCount', {
            count: reasonCount,
            max: COMMUNITY_BAN_REASON_LIMIT,
          })}
        </span>
      </div>
    </div>
    {#if reasonTooLong}
      <p role="alert" class="text-sm text-red-600 dark:text-red-400">
        {$t(messages.MessageTooLong)}
      </p>
    {:else if errorCode}
      <p role="alert" class="text-sm text-red-600 dark:text-red-400">
        {$t(messages[errorCode], handle)}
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
          color="danger"
          class="flex-1"
          disabled={loading || retryable || reasonTooLong}
          onclick={confirm}
        >
          {$t('moderation.communityAction.ban.confirm')}
        </Button>
      {/if}
    </div>
  </div>
</Modal>
