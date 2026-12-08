<script lang="ts">
  import { coves } from '$lib/api/client.svelte'
  import type { InvitationView } from '$lib/api/coves/types'
  import { XrpcError } from '$lib/api/coves/xrpc'
  import { profile } from '$lib/app/state/auth.svelte'
  import { locale, t } from '$lib/app/state/i18n'
  import { userLink } from '$lib/app/util/links'
  import { log } from '$lib/app/util/log'
  import {
    createCommunityInvitationSubmission,
    type CommunityActionOutcome,
    type CommunityActionOutcomeCode,
  } from '$lib/feature/moderation/community-action'
  import { runLookupBatches } from '$lib/feature/modlog/names'
  import { userLabel } from '$lib/feature/user/helpers'
  import { Button, Spinner, TextInput, toast } from '$lib/ui/kit'
  import {
    isValidDID,
    isValidHandle,
    usableHandle,
    type DID,
  } from '$lib/types/atproto'
  import type { CommunityInvitationOutput } from '$lib/api/coves/types'
  import { onMount } from 'svelte'
  import { communityRoleLabelKey } from './moderators'

  interface Props {
    community: DID
    /** The roster changed under an invitation; the roster re-reads it. */
    onRosterChanged: () => void
    /** The viewer lost the right to change the team here. */
    onPermissionLost: () => void
  }

  let { community, onRosterChanged, onPermissionLost }: Props = $props()

  type ListState = 'loading' | 'ready' | 'unavailable'
  type OpenCode = Exclude<
    CommunityActionOutcomeCode,
    'Applied' | 'AlreadyApplied' | 'AppliedRefreshFailed'
  >
  type Outcome = CommunityActionOutcome<void, CommunityInvitationOutput>

  let invitations = $state<InvitationView[]>([])
  let listState = $state<ListState>('loading')
  // DID → handle; a failed lookup is absent and the row shows the DID.
  let handles = $state<Record<string, string>>({})
  // Each load bumps this, so an older answer never overwrites a newer one.
  let generation = 0
  // UTC for SSR and hydration so both render the same text; local after mount.
  let mounted = $state(false)

  function errorName(error: unknown): string {
    if (error instanceof XrpcError) return error.errorName
    return error instanceof Error ? error.name : 'UnknownError'
  }

  async function lookUpHandles(page: InvitationView[]): Promise<void> {
    const api = coves()
    const missing = [...new Set(page.map((entry) => entry.subject))].filter(
      (did) => !(did in handles),
    )
    const { failed, reasons } = await runLookupBatches(
      missing.map((actor) => async () => {
        const handle = usableHandle((await api.getProfile({ actor })).handle)
        if (handle) handles[actor] = handle
      }),
    )
    if (failed > 0) {
      log.warn('[team] invitee name lookups failed; showing DIDs', undefined, {
        failed,
        total: missing.length,
        reasons: reasons.join(', '),
      })
    }
  }

  async function load(): Promise<void> {
    const current = ++generation
    if (listState !== 'ready') listState = 'loading'
    try {
      const page = await coves().listInvitations({ community })
      if (current !== generation) return
      invitations = page.invitations
      listState = 'ready'
      void lookUpHandles(page.invitations)
    } catch (error) {
      if (current !== generation) return
      log.error('[team] listInvitations failed', errorName(error))
      listState = 'unavailable'
    }
  }

  /** Shows an invitation the viewer just sent, without a re-read. */
  export function add(invitation: InvitationView): void {
    // A list read started before the invitation must not drop the row.
    ++generation
    // The backend supersedes the invitee's open invitation, and the list is
    // newest first.
    invitations = [
      invitation,
      ...invitations.filter(
        (entry) =>
          entry.id !== invitation.id && entry.subject !== invitation.subject,
      ),
    ]
    if (listState !== 'ready') void load()
    void lookUpHandles([invitation])
  }

  /** Reads the pending invitations again. */
  export function reload(): void {
    void load()
  }

  onMount(() => {
    mounted = true
    void load()
  })

  function expiry(expiresAt: string): string | undefined {
    const date = new Date(expiresAt)
    if (Number.isNaN(date.getTime())) return undefined
    return new Intl.DateTimeFormat($locale, {
      dateStyle: 'long',
      timeZone: mounted ? undefined : 'UTC',
    }).format(date)
  }

  function roleLabel(role: string): string {
    const key = communityRoleLabelKey(role)
    return key ? $t(key) : role
  }

  // The invite form. One submission keeps what a retry or the next submit
  // after a conflict needs.
  const submission = createCommunityInvitationSubmission({ api: coves() })
  const messages: Record<OpenCode, string> = {
    AccountNotFound: 'community.team.errors.accountNotFound',
    ActionFailed: 'moderation.adminAction.errors.actionFailed',
    CannotRemoveOwner: 'moderation.adminAction.errors.actionFailed',
    IdempotencyConflict:
      'moderation.communityAction.errors.idempotencyConflict',
    InviteeBanned: 'community.team.errors.inviteeBanned',
    InviteeHasRole: 'community.team.errors.inviteeHasRole.invite',
    InviteeNotModerator: 'community.team.errors.inviteeNotModerator',
    MessageTooLong: 'moderation.adminAction.errors.actionFailed',
    OwnerMustTransfer: 'moderation.adminAction.errors.actionFailed',
    PermissionLost: 'moderation.communityAction.errors.permissionLost',
    RateLimited: 'error.rate_limit_error',
    RoleNotFound: 'moderation.adminAction.errors.actionFailed',
    SessionExpired: 'toast.sessionExpired',
    StateConflict: 'moderation.adminAction.errors.stateConflict',
    StateReadFailed: 'moderation.adminAction.errors.stateReadFailed',
    SubjectGone: 'moderation.adminAction.errors.actionFailed',
    SubjectHoldsRole: 'moderation.adminAction.errors.actionFailed',
    Temporary: 'moderation.adminAction.errors.temporary',
    // Answers of the label procedure alone; this dialog never receives them.
    ContentChanged: 'moderation.adminAction.errors.actionFailed',
    ContentChangedRefreshFailed: 'moderation.adminAction.errors.actionFailed',
    SubjectRemoved: 'moderation.adminAction.errors.actionFailed',
  }

  let subject = $state('')
  let errorCode = $state<OpenCode | undefined>()
  let loading = $state(false)
  let inFlight = false

  // Retry replays the request already sent, under the same key; a new Invite
  // meanwhile could send it twice.
  const retryable = $derived(
    errorCode === 'StateReadFailed' || errorCode === 'Temporary',
  )
  const terminal = $derived(errorCode === 'PermissionLost')

  function handleOutcome(outcome: Outcome, sent: string): void {
    switch (outcome.code) {
      case 'Applied':
      case 'AlreadyApplied':
      case 'AppliedRefreshFailed':
        add(outcome.result.invitation)
        if (subject.trim().replace(/^@/, '') === sent) subject = ''
        toast({
          type: 'success',
          content: $t('community.team.invited', { account: sent }),
        })
        return
      default:
        // The transport shows the banner for the current expired session.
        if (outcome.code === 'SessionExpired' && profile.sessionExpired) return
        errorCode = outcome.code
        if (outcome.code === 'PermissionLost') {
          // Lost access reloads the area, which can swap in an error page.
          toast({ content: $t(messages[outcome.code]), type: 'error' })
          onPermissionLost()
        }
        if (outcome.code === 'StateConflict') {
          onRosterChanged()
          void load()
        }
    }
  }

  async function run(request: () => Promise<Outcome>, sent: string) {
    inFlight = true
    loading = true
    try {
      handleOutcome(await request(), sent)
    } finally {
      inFlight = false
      loading = false
    }
  }

  // The subject sent by the last submit, which Retry sends again.
  let lastSent = ''

  function submit(event: SubmitEvent): void {
    event.preventDefault()
    const sent = subject.trim().replace(/^@/, '')
    if (inFlight || retryable || terminal || sent === '') return
    if (!isValidDID(sent) && !isValidHandle(sent)) {
      errorCode = 'AccountNotFound'
      return
    }
    errorCode = undefined
    lastSent = sent
    void run(() => submission.submit({ community, subject: sent }), sent)
  }

  function retry(): void {
    if (inFlight || !retryable) return
    errorCode = undefined
    void run(() => submission.retry(), lastSent)
  }

  // Drops the failed request; the next Invite sends what the input holds,
  // under a new key.
  function cancel(): void {
    if (inFlight) return
    errorCode = undefined
  }
</script>

<section class="flex flex-col gap-3">
  <!-- One container for the input, its buttons and its error. -->
  <form class="flex flex-wrap items-end gap-x-2 gap-y-1.5" onsubmit={submit}>
    <TextInput
      class="min-w-0 flex-1"
      label={$t('community.team.invite.label')}
      autocomplete="off"
      spellcheck="false"
      readonly={loading || retryable}
      bind:value={subject}
    />
    <Button
      submit
      color="secondary"
      size="md"
      disabled={loading || retryable || terminal}
    >
      {$t('community.team.invite.submit')}
    </Button>
    {#if retryable}
      <Button color="secondary" size="md" disabled={loading} onclick={cancel}>
        {$t('common.cancel')}
      </Button>
      <Button color="secondary" size="md" disabled={loading} onclick={retry}>
        {$t('moderation.adminAction.retry')}
      </Button>
    {/if}
    {#if errorCode}
      <p role="alert" class="w-full text-sm text-red-600 dark:text-red-400">
        {$t(messages[errorCode])}
      </p>
    {/if}
  </form>

  <h2 class="text-sm font-medium text-slate-900 dark:text-zinc-100">
    {$t('community.team.invitations.title')}
  </h2>
  {#if listState === 'loading' && invitations.length === 0}
    <div
      class="grid place-items-center py-4"
      role="status"
      aria-label={$t('aria.loading')}
    >
      <Spinner width={20} />
    </div>
  {:else}
    {#if listState === 'unavailable'}
      <p role="alert" class="text-sm text-slate-600 dark:text-zinc-400">
        {$t('community.team.invitations.unavailable')}
      </p>
    {/if}
    {#if invitations.length === 0}
      {#if listState === 'ready'}
        <p class="text-sm text-slate-600 dark:text-zinc-400">
          {$t('community.team.invitations.empty')}
        </p>
      {/if}
    {:else}
      <ul
        class="flex flex-col divide-y divide-slate-200 rounded-xl border border-slate-200 dark:divide-zinc-800 dark:border-zinc-800"
      >
        {#each invitations as invitation (invitation.id)}
          {@const date = expiry(invitation.expiresAt)}
          <li
            class="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
          >
            <div class="flex min-w-0 flex-col gap-0.5">
              <a
                href={userLink({
                  did: invitation.subject,
                  handle: handles[invitation.subject],
                })}
                class="min-w-0 truncate font-medium text-slate-900 hover:underline dark:text-zinc-100"
              >
                {userLabel({
                  did: invitation.subject,
                  handle: handles[invitation.subject],
                })}
              </a>
              {#if date}
                <p class="text-sm text-slate-600 dark:text-zinc-400">
                  {$t('community.team.invitations.expires', { date })}
                </p>
              {/if}
            </div>
            <span
              class="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600 dark:bg-zinc-800 dark:text-zinc-400"
            >
              {roleLabel(invitation.role)}
            </span>
          </li>
        {/each}
      </ul>
    {/if}
  {/if}
</section>
