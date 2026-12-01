<script lang="ts" generics="Item">
  import { coves } from '$lib/api/client.svelte'
  import type { ModerationReason } from '$lib/api/coves/types'
  import { profile } from '$lib/app/state/auth.svelte'
  import { t } from '$lib/app/state/i18n'
  import { Button, Modal, TextArea, toast } from '$lib/ui/kit'
  import { untrack } from 'svelte'
  import {
    adminActionCodesCarryingRereadItem,
    countNoteGraphemes,
    createLabelSubmission,
    createRemovalSubmission,
    createRetractSubmission,
    createRestoreSubmission,
    validatePrivateNote,
    type AdminActionOutcome,
    type AdminActionOutcomeCode,
    type AdminActionStrongSubject,
    type AdminActionSubject,
    type RestoreReason,
  } from './admin-action'
  import type { AdminActionRequest } from './moderation.svelte'

  type Props = { open: boolean } & AdminActionRequest<Item>

  type OpenCode = Exclude<
    AdminActionOutcomeCode,
    | 'Applied'
    | 'Unchanged'
    | 'AppliedRefreshFailed'
    | 'RestoredStillUnavailable'
  >

  const reasons: { value: ModerationReason; label: string }[] = [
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
  // Only removal accepts the Doxing and Illegal content reasons.
  const classificationReasons = reasons.filter(
    (option) =>
      option.value !== 'social.coves.moderation.defs#reasonDoxing' &&
      option.value !== 'social.coves.moderation.defs#reasonIllegalContent',
  )

  function isRestoreReason(value: ModerationReason): value is RestoreReason {
    return classificationReasons.some((option) => option.value === value)
  }

  let { open = $bindable(), ...request }: Props = $props()

  // Bound to the request this modal opened for: a late outcome never reaches
  // the callbacks of a request opened after it.
  const action = untrack(() => ({ ...request }))
  const removalSubmission = createRemovalSubmission<Item>({
    api: coves(),
    refresh: (value) => action.refresh(value),
  })
  const messages: Record<OpenCode, string> = {
    ActionFailed: 'moderation.adminAction.errors.actionFailed',
    ContentChanged: 'moderation.adminAction.errors.contentChanged',
    NoteTooLong: 'moderation.adminAction.errors.noteTooLong',
    PermissionLost: 'moderation.adminAction.errors.permissionLost',
    SessionExpired: 'toast.sessionExpired',
    StateConflict: 'moderation.adminAction.errors.stateConflict',
    StateReadFailed: 'moderation.adminAction.errors.stateReadFailed',
    SubjectGone: 'moderation.adminAction.errors.subjectGone',
    Temporary: 'moderation.adminAction.errors.temporary',
    NothingToRestore: 'moderation.adminAction.errors.nothingToRestore',
    NothingToRetract: 'moderation.adminAction.errors.nothingToRetract',
    DecisionChanged: 'moderation.adminAction.errors.decisionChanged',
    EditedSinceRemoval: `moderation.adminAction.restore.${action.subject.kind}.editedSinceRemoval`,
  }
  const restoreSubmission = createRestoreSubmission<Item>({
    api: coves(),
    refresh: (value) => action.refresh(value),
  })
  const labelSubmission = createLabelSubmission<Item>({
    api: coves(),
    refresh: (value) => action.refresh(value),
  })
  const retractSubmission = createRetractSubmission<Item>({
    api: coves(),
    refresh: (value) => action.refresh(value),
  })
  let removalSubject = $state<AdminActionStrongSubject | undefined>(
    action.mode === 'remove' ? action.subject : undefined,
  )
  let labelSubject = $state<AdminActionStrongSubject | undefined>(
    action.mode === 'label' ? action.subject : undefined,
  )
  let restoreSubject = $state<AdminActionSubject | undefined>(
    action.mode === 'restore' ? action.subject : undefined,
  )
  let retractSubject = $state<AdminActionSubject | undefined>(
    action.mode === 'retract' ? action.subject : undefined,
  )
  let reason = $state<ModerationReason | '' | undefined>(
    action.mode === 'label' || action.mode === 'retract' ? '' : undefined,
  )
  let privateNote = $state('')
  let errorCode = $state<OpenCode | undefined>()
  let loading = $state(false)
  let inFlight = false

  const noteCount = $derived(countNoteGraphemes(privateNote))
  const noteTooLong = $derived('code' in validatePrivateNote(privateNote))
  // Retry replays the form captured at the first Confirm, so the form is
  // locked while that request is pending and while Retry is offered.
  const retryable = $derived(
    errorCode === 'StateReadFailed' || errorCode === 'Temporary',
  )
  // The content left the version the admin reviewed; only Cancel remains.
  const editedSinceRemoval = $derived(errorCode === 'EditedSinceRemoval')

  function handleOutcome(outcome: AdminActionOutcome<Item>) {
    switch (outcome.code) {
      case 'Applied':
      case 'Unchanged':
      case 'AppliedRefreshFailed':
        if (open) open = false
        action.onSettled(outcome)
        return
      case 'RestoredStillUnavailable':
        if (open) open = false
        if (action.mode === 'restore') action.onSettled(outcome)
        return
      case 'StateReadFailed':
      case 'SessionExpired':
      case 'ActionFailed':
      case 'NoteTooLong':
      case 'StateConflict':
      case 'ContentChanged':
      case 'Temporary':
      case 'PermissionLost':
      case 'SubjectGone':
      case 'NothingToRestore':
      case 'NothingToRetract':
      case 'DecisionChanged':
      case 'EditedSinceRemoval':
        // An appeal's label that is no longer current: the appeal was decided
        // elsewhere, so the retract settles with nothing sent.
        if (
          outcome.code === 'DecisionChanged' &&
          action.mode === 'retract' &&
          action.actionId !== undefined
        ) {
          if (open) open = false
          action.onSettled(outcome)
          return
        }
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
        if (
          adminActionCodesCarryingRereadItem.includes(outcome.code) &&
          'item' in outcome
        ) {
          action.onRefreshed(outcome.item)
          switch (action.mode) {
            case 'remove':
              removalSubject = action.subjectOf(outcome.item)
              break
            case 'label':
              labelSubject = action.subjectOf(outcome.item)
              break
            case 'restore':
              restoreSubject = action.subjectOf(outcome.item)
              break
            case 'retract':
              retractSubject = action.subjectOf(outcome.item)
              break
            default: {
              const exhaustive: never = action
              return exhaustive
            }
          }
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
    if (inFlight || !open || noteTooLong || retryable || editedSinceRemoval)
      return
    if (action.mode !== 'label' && action.mode !== 'retract' && !reason) return
    if (action.mode === 'remove' && !removalSubject) return
    if (action.mode === 'label' && !labelSubject) return
    if (action.mode === 'retract' && !retractSubject) return
    if (
      action.mode === 'restore' &&
      (!restoreSubject || !reason || !isRestoreReason(reason))
    )
      return
    inFlight = true
    loading = true
    errorCode = undefined
    try {
      if (action.mode === 'remove' && removalSubject && reason) {
        const form = $state.snapshot({
          subject: removalSubject,
          reason,
          privateNote,
        })
        handleOutcome(await removalSubmission.submit(form))
      } else if (action.mode === 'label' && labelSubject) {
        const form = $state.snapshot({
          subject: labelSubject,
          ...(reason ? { reason } : {}),
          privateNote,
        })
        handleOutcome(await labelSubmission.submit(form))
      } else if (action.mode === 'retract' && retractSubject) {
        const form = $state.snapshot({
          subject: retractSubject,
          ...(action.actionId ? { actionId: action.actionId } : {}),
          ...(reason ? { reason } : {}),
          privateNote,
        })
        handleOutcome(await retractSubmission.submit(form))
      } else if (
        action.mode === 'restore' &&
        restoreSubject &&
        reason &&
        isRestoreReason(reason)
      ) {
        const form = $state.snapshot({
          subject: restoreSubject,
          reason,
          privateNote,
          ...(action.expectedActionId
            ? { expectedActionId: action.expectedActionId }
            : {}),
          ...(action.expectedCid ? { expectedCid: action.expectedCid } : {}),
        })
        handleOutcome(await restoreSubmission.submit(form))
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
      switch (action.mode) {
        case 'remove':
          handleOutcome(await removalSubmission.retry())
          break
        case 'label':
          handleOutcome(await labelSubmission.retry())
          break
        case 'restore':
          handleOutcome(await restoreSubmission.retry())
          break
        case 'retract':
          handleOutcome(await retractSubmission.retry())
          break
        default: {
          const exhaustive: never = action
          return exhaustive
        }
      }
    } finally {
      inFlight = false
      loading = false
    }
  }
</script>

<Modal
  bind:open
  title={$t(
    action.mode === 'restore'
      ? 'moderation.adminAction.restore.title'
      : action.mode === 'retract' || action.mode === 'label'
        ? `moderation.adminAction.${action.mode}.${action.subject.kind === 'comment' ? 'commentTitle' : 'title'}`
        : 'moderation.adminAction.title',
  )}
  dismissable={!loading}
>
  <div class="flex flex-col gap-4">
    <p class="text-sm text-slate-600 dark:text-zinc-400">
      {$t(
        action.mode === 'restore'
          ? `moderation.adminAction.restore.scope.${action.subject.kind}`
          : action.mode === 'retract' || action.mode === 'label'
            ? `moderation.adminAction.${action.mode}.scope.${action.subject.kind}`
            : `moderation.adminAction.scope.${action.subject.kind}`,
      )}
    </p>
    <fieldset class="flex flex-col gap-2">
      <legend class="text-sm font-medium text-slate-900 dark:text-zinc-100">
        {$t('moderation.adminAction.reason')}
      </legend>
      {#if action.mode === 'label' || action.mode === 'retract'}
        <label
          class="flex items-center gap-3 rounded-xl border border-slate-200 p-3 dark:border-zinc-800"
        >
          <input
            type="radio"
            name="admin-action-reason"
            value=""
            bind:group={reason}
            disabled={loading || retryable}
            class="accent-primary-900 dark:accent-primary-100"
          />
          <span class="text-sm">
            {$t('moderation.adminAction.label.noReason')}
          </span>
        </label>
      {/if}
      {#each action.mode === 'remove' ? reasons : classificationReasons as option (option.value)}
        <label
          class="flex items-center gap-3 rounded-xl border border-slate-200 p-3 dark:border-zinc-800"
        >
          <input
            type="radio"
            name="admin-action-reason"
            value={option.value}
            bind:group={reason}
            disabled={loading || retryable}
            class="accent-primary-900 dark:accent-primary-100"
          />
          <span class="text-sm">{$t(option.label)}</span>
        </label>
      {/each}
    </fieldset>
    <div class="flex flex-col gap-1">
      <TextArea
        label={$t('moderation.adminAction.privateNote')}
        rows={3}
        disabled={loading || retryable}
        bind:value={privateNote}
      />
      <span class="self-end text-xs text-slate-600 dark:text-zinc-400">
        {$t('moderation.adminAction.noteCount', {
          count: noteCount,
          max: 1000,
        })}
      </span>
    </div>
    {#if noteTooLong}
      <p role="alert" class="text-sm text-red-600 dark:text-red-400">
        {$t(messages.NoteTooLong)}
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
      <Button
        size="lg"
        color="primary"
        class="flex-1"
        disabled={loading ||
          retryable ||
          editedSinceRemoval ||
          (action.mode !== 'label' && action.mode !== 'retract' && !reason) ||
          noteTooLong ||
          !(action.mode === 'restore'
            ? restoreSubject
            : action.mode === 'retract'
              ? retractSubject
              : action.mode === 'label'
                ? labelSubject
                : removalSubject)}
        onclick={confirm}
      >
        {$t(
          action.mode === 'restore'
            ? 'moderation.adminAction.restore.confirm'
            : action.mode === 'retract'
              ? 'moderation.adminAction.retract.confirm'
              : action.mode === 'label'
                ? 'moderation.adminAction.label.confirm'
                : 'moderation.adminAction.confirm',
        )}
      </Button>
    </div>
  </div>
</Modal>
