<script lang="ts">
  import { goto, invalidateAll } from '$app/navigation'
  import { coves } from '$lib/api/client.svelte'
  import type {
    CommunityInvitationOutput,
    CommunityRosterMutationOutput,
    CommunityViewDetailed,
  } from '$lib/api/coves/types'
  import { XrpcError } from '$lib/api/coves/xrpc'
  import { t } from '$lib/app/state/i18n'
  import { communityLink, userLink } from '$lib/app/util/links'
  import { log } from '$lib/app/util/log'
  import { feeds } from '$lib/feature/feeds/feed.svelte'
  import { userLabel } from '$lib/feature/user/helpers'
  import { isValidDID, isValidHandle } from '$lib/types/atproto'
  import type { CommunityInviteeCode } from '$lib/feature/moderation/community-action'
  import { Button, Spinner, TextInput, toast } from '$lib/ui/kit'
  import { onMount } from 'svelte'
  import CommunityTeamDialog, {
    type CommunityTeamAction,
  } from './CommunityTeamDialog.svelte'
  import CommunityTeamInvitations from './CommunityTeamInvitations.svelte'
  import {
    communityRoleLabelKey,
    loadCommunityRoster,
    type CommunityModeratorRow,
  } from './moderators'

  interface Props {
    community: CommunityViewDetailed
    /** From getViewerAuthority; false when that read failed. */
    instanceAdmin: boolean
  }

  let { community, instanceAdmin }: Props = $props()

  type RosterState = 'loading' | 'ready' | 'unavailable'

  const canRemove = $derived(
    community.viewer?.communityModeration?.includes('remove-role') ?? false,
  )
  // Only a moderator resigns. An instance admin who holds the moderator role
  // here can resign it; one acting without a role has nothing to resign.
  const canResign = $derived(community.viewer?.role === 'moderator')
  const canInvite = $derived(
    community.viewer?.communityModeration?.includes('grant-role') ?? false,
  )
  const canOffer = $derived(
    community.viewer?.communityModeration?.includes('transfer-ownership') ??
      false,
  )
  // An instance admin may offer ownership to any account, whatever role that
  // account holds here; the server decides whether the account can take it.
  const canOfferAnyAccount = $derived(instanceAdmin && canOffer)

  let invitationsList = $state<CommunityTeamInvitations | undefined>()

  let rows = $state<CommunityModeratorRow[]>([])
  let rosterState = $state<RosterState>('loading')
  // Each load bumps this, so an older answer never overwrites a newer one.
  let generation = 0

  const ownerless = $derived(!rows.some((row) => row.role === 'owner'))

  async function load(): Promise<void> {
    const current = ++generation
    if (rosterState !== 'ready') rosterState = 'loading'
    try {
      const loaded = await loadCommunityRoster(coves(), community.did)
      if (current !== generation) return
      rows = loaded
      rosterState = 'ready'
    } catch (error) {
      if (current !== generation) return
      log.error(
        '[team] roster read failed',
        error instanceof XrpcError
          ? error.errorName
          : error instanceof Error
            ? error.name
            : 'UnknownError',
      )
      rosterState = 'unavailable'
    }
  }

  onMount(() => {
    void load()
  })

  // The open remove or resign confirmation, if any.
  // Raw, so an action keeps its identity for the comparisons below.
  let pending = $state.raw<CommunityTeamAction | undefined>()
  let dialogOpen = $state(false)

  function openDialog(action: CommunityTeamAction): void {
    pending = action
    dialogOpen = true
  }

  // The any-account offer form: what was typed, the dialog it opened, and the
  // server's refusal of the account, shown beside the input.
  let anyAccountSubject = $state('')
  let anyAccountAction = $state.raw<CommunityTeamAction | undefined>()
  let anyAccountError = $state<CommunityInviteeCode | undefined>()
  const anyAccountMessages: Record<CommunityInviteeCode, string> = {
    AccountNotFound: 'community.team.errors.accountNotFound',
    InviteeHasRole: 'community.team.errors.inviteeHasRole.offer',
    InviteeNotModerator: 'community.team.errors.inviteeNotModerator',
    InviteeBanned: 'community.team.errors.inviteeBanned',
  }

  function offerAnyAccount(event: SubmitEvent): void {
    event.preventDefault()
    const subject = anyAccountSubject.trim().replace(/^@/, '')
    if (subject === '') return
    if (!isValidDID(subject) && !isValidHandle(subject)) {
      anyAccountError = 'AccountNotFound'
      return
    }
    anyAccountError = undefined
    const action: CommunityTeamAction = {
      kind: 'offer',
      subject,
      label: subject,
    }
    anyAccountAction = action
    openDialog(action)
  }

  function applied(
    action: CommunityTeamAction,
    result: CommunityRosterMutationOutput | CommunityInvitationOutput,
  ): void {
    if (action.kind === 'offer') {
      if ('invitation' in result) invitationsList?.add(result.invitation)
      if (action === anyAccountAction) {
        anyAccountAction = undefined
        if (anyAccountSubject.trim().replace(/^@/, '') === action.subject)
          anyAccountSubject = ''
      }
      toast({
        type: 'success',
        content: $t('community.team.offered', { account: action.label }),
      })
      return
    }
    if (action.kind === 'resign') {
      // Unmounting the still-open dialog clears its history marker in place;
      // closing it would go Back and abort this navigation. The goto pushes:
      // replacing the dialog's shallow entry would keep the Team page's
      // navigation index, so Back to the Team URL would not re-render it.
      pending = undefined
      // The cached community feed still holds the pre-resign viewer.
      feeds.delete('/c/[handle=handle]')
      void goto(communityLink(community), { invalidateAll: true })
      return
    }
    // A roster read started before the removal must not restore the row.
    ++generation
    rows = rows.filter((row) => row.did !== action.subject)
    // A read that was loading or failed has no answer to show; read again.
    if (rosterState !== 'ready') void load()
    toast({
      type: 'success',
      content: $t('community.team.removed', { account: action.label }),
    })
  }

  function permissionLost(): void {
    // The cached community feed still holds the viewer's old role.
    feeds.delete('/c/[handle=handle]')
    void invalidateAll()
  }

  function rowLabel(row: CommunityModeratorRow): string {
    return userLabel({ did: row.did, handle: row.handle })
  }

  function roleLabel(role: string): string {
    const key = communityRoleLabelKey(role)
    return key ? $t(key) : role
  }
</script>

<div class="flex flex-col gap-4">
  {#if canOfferAnyAccount}
    <!-- One container for the input, its buttons and its error. -->
    <form
      class="flex flex-wrap items-end gap-x-2 gap-y-1.5"
      onsubmit={offerAnyAccount}
    >
      <TextInput
        class="min-w-0 flex-1"
        label={$t('community.team.offerAccount.label')}
        placeholder={$t('community.team.offerAccount.placeholder')}
        autocomplete="off"
        spellcheck="false"
        bind:value={anyAccountSubject}
      />
      <Button submit color="secondary" size="md">
        {$t('community.team.offerAccount.submit')}
      </Button>
      {#if anyAccountError}
        <p role="alert" class="w-full text-sm text-red-600 dark:text-red-400">
          {$t(anyAccountMessages[anyAccountError])}
        </p>
      {/if}
    </form>
  {/if}

  {#if canResign}
    <div class="flex justify-end">
      <Button
        color="secondary"
        size="md"
        onclick={() => openDialog({ kind: 'resign' })}
      >
        {$t('community.team.resign')}
      </Button>
    </div>
  {/if}

  {#if rosterState === 'loading'}
    <div
      class="grid place-items-center py-8"
      role="status"
      aria-label={$t('aria.loading')}
    >
      <Spinner width={24} />
    </div>
  {:else if rosterState === 'unavailable'}
    <div class="flex flex-wrap items-center gap-3">
      <p role="alert" class="text-sm text-slate-600 dark:text-zinc-400">
        {$t('community.team.unavailable')}
      </p>
      <Button color="secondary" size="md" onclick={() => load()}>
        {$t('moderation.adminAction.retry')}
      </Button>
    </div>
  {:else}
    {#if ownerless}
      <p role="note" class="text-sm text-slate-600 dark:text-zinc-400">
        {$t('community.team.ownerless')}
      </p>
    {/if}
    {#if rows.length > 0}
      <ul
        class="flex flex-col divide-y divide-slate-200 rounded-xl border border-slate-200 dark:divide-zinc-800 dark:border-zinc-800"
      >
        {#each rows as row (row.did)}
          <li
            class="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
          >
            <div class="flex min-w-0 flex-col gap-0.5">
              <a
                href={userLink({ did: row.did, handle: row.handle })}
                class="min-w-0 truncate font-medium text-slate-900 hover:underline dark:text-zinc-100"
              >
                {row.handle ?? row.did}
              </a>
              {#if row.displayName}
                <p class="truncate text-sm text-slate-600 dark:text-zinc-400">
                  {row.displayName}
                </p>
              {/if}
            </div>
            <div class="flex shrink-0 items-center gap-2">
              <span
                class={[
                  'rounded-full px-2 py-0.5 text-xs font-medium',
                  row.role === 'owner'
                    ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300'
                    : 'bg-slate-100 text-slate-600 dark:bg-zinc-800 dark:text-zinc-400',
                ]}
              >
                {roleLabel(row.role)}
              </span>
              {#if canOffer && row.role !== 'owner'}
                <Button
                  color="secondary"
                  size="md"
                  onclick={() =>
                    openDialog({
                      kind: 'offer',
                      subject: row.did,
                      label: rowLabel(row),
                    })}
                >
                  {$t('community.team.offer')}
                </Button>
              {/if}
              {#if canRemove && row.role !== 'owner'}
                <Button
                  color="secondary"
                  size="md"
                  onclick={() =>
                    openDialog({
                      kind: 'remove',
                      subject: row.did,
                      label: rowLabel(row),
                    })}
                >
                  {$t('community.team.remove')}
                </Button>
              {/if}
            </div>
          </li>
        {/each}
      </ul>
    {/if}
  {/if}

  {#if canInvite}
    <CommunityTeamInvitations
      bind:this={invitationsList}
      community={community.did}
      onRosterChanged={() => void load()}
      onPermissionLost={permissionLost}
    />
  {/if}
</div>

<!-- Keyed by identity: a dialog closed by Back keeps its own action, so a
     late settle reports its account and cannot close a newer dialog. -->
{#each pending ? [pending] : [] as action (action)}
  <CommunityTeamDialog
    bind:open={
      () => pending === action && dialogOpen,
      (value) => {
        if (!value && pending === action) dialogOpen = false
      }
    }
    community={community.did}
    {action}
    onApplied={(result) => applied(action, result)}
    onRosterChanged={() => void load()}
    onPermissionLost={permissionLost}
    onInviteeRefused={action === anyAccountAction
      ? (code) => (anyAccountError = code)
      : undefined}
  />
{/each}
