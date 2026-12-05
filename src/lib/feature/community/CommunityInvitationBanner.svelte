<script lang="ts">
  import { invalidateAll } from '$app/navigation'
  import { coves } from '$lib/api/client.svelte'
  import type { CommunityViewerInvitation } from '$lib/api/coves/types'
  import { XrpcError } from '$lib/api/coves/xrpc'
  import { profile } from '$lib/app/state/auth.svelte'
  import { locale, t } from '$lib/app/state/i18n'
  import { log } from '$lib/app/util/log'
  import { feeds } from '$lib/feature/feeds/feed.svelte'
  import {
    createCommunityInvitationAnswerSubmission,
    type CommunityInvitationAnswer,
    type CommunityInvitationAnswerOutcome,
  } from '$lib/feature/moderation/community-action'
  import { Button, toast } from '$lib/ui/kit'
  import { Icon, Mail } from '$lib/ui/kit/icon'
  import type { DID } from '$lib/types/atproto'
  import { onMount } from 'svelte'
  import type { ClassValue } from 'svelte/elements'

  interface Props {
    community: DID
    /** The viewer's open invitation, as `community.get` serves it. */
    invitation?: CommunityViewerInvitation
    /** The page was opened from an invitation notification. */
    marker?: boolean
    class?: ClassValue
  }

  let {
    community,
    invitation,
    marker = false,
    class: clazz = '',
  }: Props = $props()

  type FailureCode = Exclude<
    CommunityInvitationAnswerOutcome['code'],
    'Applied'
  >
  // Answers that close the invitation: the banner gives way to the message.
  // PermissionLost is `Forbidden`: the community is not hosted here or is
  // removed, and the answer must not be sent again.
  type ClosedCode =
    | 'InvitationNotFound'
    | 'InvitationLapsed'
    | 'InvitationNotOpen'
    | 'InvitationStale'
    | 'InvitationNotPending'
    | 'PermissionLost'
  type OpenCode = Exclude<FailureCode, ClosedCode>

  const closedMessages: Record<ClosedCode, string> = {
    InvitationNotFound: 'community.invitation.errors.notFound',
    InvitationLapsed: 'community.invitation.errors.lapsed',
    InvitationNotOpen: 'community.invitation.errors.notOpen',
    InvitationStale: 'community.invitation.errors.stale',
    InvitationNotPending: 'community.invitation.noLongerOpen',
    PermissionLost: 'community.invitation.noLongerOpen',
  }
  const openMessages: Record<OpenCode, string> = {
    AccountNotFound: 'moderation.adminAction.errors.actionFailed',
    ActionFailed: 'moderation.adminAction.errors.actionFailed',
    IdempotencyConflict:
      'moderation.communityAction.errors.idempotencyConflict',
    InviteeBanned: 'community.banNotice.title',
    InviteeHasRole: 'community.invitation.errors.inviteeHasRole',
    InviteeNotModerator: 'community.invitation.errors.inviteeNotModerator',
    RateLimited: 'error.rate_limit_error',
    SessionExpired: 'toast.sessionExpired',
    StateConflict: 'moderation.adminAction.errors.stateConflict',
    StateReadFailed: 'moderation.adminAction.errors.stateReadFailed',
    Temporary: 'moderation.adminAction.errors.temporary',
  }

  function isClosedCode(code: FailureCode): code is ClosedCode {
    return code in closedMessages
  }

  // One submission per answer keeps what its retry, or the next press after a
  // conflict, needs.
  const submissions: Record<
    CommunityInvitationAnswer,
    ReturnType<typeof createCommunityInvitationAnswerSubmission>
  > = {
    accept: createCommunityInvitationAnswerSubmission({
      api: coves(),
      answer: 'accept',
    }),
    decline: createCommunityInvitationAnswerSubmission({
      api: coves(),
      answer: 'decline',
    }),
  }

  // The invitation answered here, per community: the reload that follows
  // drops `invitation`, and the marker must not then say it is no longer open.
  let answered = $state<Record<string, string>>({})
  // The invitation an answer closed, and the message that replaces it until a
  // newer invitation arrives.
  let closed = $state<
    { community: DID; invitation: string; message: string } | undefined
  >()
  // A failure the banner shows under its buttons, for the invitation it hit.
  let failure = $state<
    { community: DID; invitation: string; code: OpenCode } | undefined
  >()
  let loading = $state(false)
  // The answer Retry sends again.
  let lastAnswer: CommunityInvitationAnswer = 'accept'

  // UTC for SSR and hydration so both render the same text; local after mount.
  let mounted = $state(false)
  onMount(() => {
    mounted = true
  })

  const expiry = $derived.by(() => {
    if (!invitation) return undefined
    const date = new Date(invitation.expiresAt)
    if (Number.isNaN(date.getTime())) return undefined
    return new Intl.DateTimeFormat($locale, {
      dateStyle: 'long',
      timeZone: mounted ? undefined : 'UTC',
    }).format(date)
  })

  const closedMessage = $derived(
    closed?.community === community &&
      (invitation === undefined || closed.invitation === invitation.id)
      ? closed.message
      : undefined,
  )
  const showBanner = $derived(
    !closedMessage &&
      invitation !== undefined &&
      answered[community] !== invitation.id,
  )
  const showNoLongerOpen = $derived(
    !closedMessage && marker && !invitation && !(community in answered),
  )
  const currentFailure = $derived(
    failure &&
      failure.community === community &&
      failure.invitation === invitation?.id
      ? failure.code
      : undefined,
  )
  const retryable = $derived(
    currentFailure === 'Temporary' || currentFailure === 'StateReadFailed',
  )
  const isOwnerOffer = $derived(invitation?.role === 'owner')

  function errorName(error: unknown): string {
    if (error instanceof XrpcError) return error.errorName
    return error instanceof Error ? error.name : 'UnknownError'
  }

  async function reloadCommunity(): Promise<void> {
    // `invalidateAll` alone would reuse the cached community feed.
    feeds.delete('/c/[handle=handle]')
    try {
      await invalidateAll()
    } catch (error) {
      log.error('[invitation] community reload failed', errorName(error))
    }
  }

  async function run(
    answer: CommunityInvitationAnswer,
    request: () => Promise<CommunityInvitationAnswerOutcome>,
  ): Promise<void> {
    if (loading || !invitation) return
    const answeredCommunity = community
    const answeredInvitation = invitation
    loading = true
    failure = undefined
    lastAnswer = answer
    let outcome: CommunityInvitationAnswerOutcome
    try {
      outcome = await request()
    } catch (error) {
      const name = errorName(error)
      log.error('[invitation] answer failed', name)
      outcome = { code: 'ActionFailed', errorName: name }
    } finally {
      loading = false
    }
    if (outcome.code === 'Applied') {
      answered[answeredCommunity] = answeredInvitation.id
      toast({
        type: 'success',
        content: $t(
          answer === 'decline'
            ? 'community.invitation.declined'
            : answeredInvitation.role === 'owner'
              ? 'community.invitation.accepted.owner'
              : 'community.invitation.accepted.moderator',
        ),
      })
      await reloadCommunity()
      return
    }
    if (isClosedCode(outcome.code)) {
      closed = {
        community: answeredCommunity,
        invitation: answeredInvitation.id,
        message: closedMessages[outcome.code],
      }
      // Back from a post would otherwise restore the closed invitation.
      if (outcome.code === 'PermissionLost') await reloadCommunity()
      else feeds.delete('/c/[handle=handle]')
      return
    }
    // The transport shows the banner for the current expired session.
    if (outcome.code === 'SessionExpired' && profile.sessionExpired) return
    failure = {
      community: answeredCommunity,
      invitation: answeredInvitation.id,
      code: outcome.code,
    }
  }

  function press(answer: CommunityInvitationAnswer): void {
    if (!invitation || retryable) return
    const id = invitation.id
    void run(answer, () => submissions[answer].submit({ invitation: id }))
  }

  // Drops the failed request; the next press reads the invitation again and
  // sends under a new key.
  function cancel(): void {
    if (loading) return
    failure = undefined
  }

  function retry(): void {
    if (!retryable) return
    void run(lastAnswer, () => submissions[lastAnswer].retry())
  }
</script>

{#if closedMessage || showNoLongerOpen}
  <p
    role="status"
    class={[
      'rounded-xl border border-slate-200 px-4 py-3 text-sm text-slate-700',
      'dark:border-zinc-800 dark:text-zinc-300',
      clazz,
    ]}
  >
    {$t(closedMessage ?? 'community.invitation.noLongerOpen')}
  </p>
{:else if showBanner && invitation}
  <div
    data-testid="community-invitation-banner"
    class={[
      'flex gap-3 rounded-xl px-4 py-3 text-sm',
      'bg-primary-900/5 text-slate-700 dark:bg-primary-100/5 dark:text-zinc-300',
      'border border-slate-200 dark:border-zinc-800',
      clazz,
    ]}
  >
    <Icon
      src={Mail}
      size="18"
      class="mt-0.5 shrink-0 text-primary-900 dark:text-primary-100"
    />
    <div class="flex min-w-0 flex-1 flex-col gap-2">
      <div class="flex flex-col gap-1">
        <p class="font-medium text-slate-900 dark:text-zinc-100">
          {$t(
            isOwnerOffer
              ? 'community.invitation.owner'
              : 'community.invitation.moderator',
          )}
        </p>
        {#if isOwnerOffer}
          <p>{$t('community.invitation.ownerDetail')}</p>
        {/if}
        {#if expiry}
          <p class="text-slate-600 dark:text-zinc-400">
            {$t('community.team.invitations.expires', { date: expiry })}
          </p>
        {/if}
      </div>
      <div class="flex flex-wrap gap-2">
        <Button
          color="primary"
          size="sm"
          disabled={loading || retryable}
          onclick={() => press('accept')}
        >
          {$t('community.invitation.accept')}
        </Button>
        <Button
          color="secondary"
          size="sm"
          disabled={loading || retryable}
          onclick={() => press('decline')}
        >
          {$t('community.invitation.decline')}
        </Button>
        {#if retryable}
          <Button
            color="secondary"
            size="sm"
            disabled={loading}
            onclick={retry}
          >
            {$t('moderation.adminAction.retry')}
          </Button>
          <Button
            color="secondary"
            size="sm"
            disabled={loading}
            onclick={cancel}
          >
            {$t('common.cancel')}
          </Button>
        {/if}
      </div>
      {#if currentFailure}
        <p role="alert" class="text-red-600 dark:text-red-400">
          {$t(openMessages[currentFailure])}
        </p>
      {/if}
    </div>
  </div>
{/if}
