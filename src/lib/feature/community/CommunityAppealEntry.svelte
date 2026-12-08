<script lang="ts">
  import { invalidateAll } from '$app/navigation'
  import { coves } from '$lib/api/client.svelte'
  import type {
    CommunityViewDetailed,
    ReportQueueAppealView,
    ReportQueueEntry,
  } from '$lib/api/coves/types'
  import { profile } from '$lib/app/state/auth.svelte'
  import { locale, t } from '$lib/app/state/i18n'
  import { feeds } from '$lib/feature/feeds/feed.svelte'
  import {
    createCommunityDenyAppealSubmission,
    type CommunityDenyAppealOutcome,
  } from '$lib/feature/moderation/community-action'
  import {
    openCommunityAction,
    type CommunitySettledOutcome,
  } from '$lib/feature/moderation/moderation.svelte'
  import { userLabel } from '$lib/feature/user/helpers'
  import { Button, toast } from '$lib/ui/kit'
  import { formatRelativeDate } from '$lib/ui/util/RelativeDate.svelte'
  import CommunityReportSubject from './CommunityReportSubject.svelte'

  interface Props {
    entry: ReportQueueEntry
    appeal: ReportQueueAppealView
    community: CommunityViewDetailed
    /** The appeal was granted or denied; drop it from the queue. */
    onsettled: () => void
  }

  let { entry, appeal, community, onsettled }: Props = $props()

  // The appellant is named by the subject's author label when the view shows
  // they wrote it; otherwise by DID.
  let appellant = $derived.by(() => {
    const { post, comment } = entry
    const author =
      post?.author ?? (comment && !comment.isDeleted ? comment.author : null)
    return author?.did === appeal.appellant
      ? userLabel(author)
      : appeal.appellant
  })

  let filed = $derived.by(() => {
    const date = new Date(appeal.createdAt)
    return Number.isNaN(date.getTime())
      ? undefined
      : formatRelativeDate(
          date,
          { numeric: 'always', style: 'narrow' },
          $locale,
        )
  })

  function grantSettled(
    outcome: CommunitySettledOutcome<undefined>,
    kind: 'post' | 'comment',
  ): void {
    // Feeds serve the item with its mark from this cache.
    feeds.clear()
    const base = `moderation.communityAction.retractLabel.${kind}`
    toast(
      outcome.code === 'AppliedRefreshFailed'
        ? { type: 'warning', content: $t(`${base}.refreshFailed`) }
        : {
            type: 'success',
            content: $t(
              outcome.code === 'AlreadyApplied'
                ? `${base}.alreadyApplied`
                : `community.reports.appeal.granted.${kind}`,
            ),
          },
    )
    onsettled()
  }

  // Grant retracts the community's mark by the subject URI alone, so it
  // needs no hydrated item and its refresh reads nothing.
  function grant(): void {
    // A denial in flight or one that failed may already be committed (a 500
    // can follow the commit); granting now would remove the mark while the
    // appeal stays denied.
    if (denying || denyFailed) return
    const kind = entry.subjectType === 'comment' ? 'comment' : 'post'
    openCommunityAction<undefined>({
      authority: 'community',
      mode: 'retract-label',
      subject: { kind, uri: entry.subject },
      refresh: () => Promise.resolve(undefined),
      onRefreshed: () => {},
      onSettled: (outcome) => grantSettled(outcome, kind),
      onPermissionLost: () => void invalidateAll(),
    })
  }

  const denial = createCommunityDenyAppealSubmission({ api: coves() })
  let denying = $state(false)
  let failure = $state<{ key: string; retry: boolean } | undefined>()
  // Set by any failed Deny; only a decided appeal leaves the queue.
  let denyFailed = $state(false)

  async function deny(
    attempt: () => Promise<CommunityDenyAppealOutcome>,
  ): Promise<void> {
    if (denying) return
    denying = true
    failure = undefined
    const outcome = await attempt()
    denying = false
    denyFailed = outcome.code !== 'Applied' && outcome.code !== 'AppealResolved'
    switch (outcome.code) {
      case 'Applied':
        toast({
          type: 'success',
          content: $t('community.reports.appeal.denied'),
        })
        onsettled()
        return
      case 'AppealResolved':
        toast({ content: $t('community.reports.appeal.alreadyDecided') })
        onsettled()
        return
      case 'Temporary':
        failure = {
          key: 'community.reports.appeal.errors.temporary',
          retry: true,
        }
        return
      case 'RateLimited':
        failure = { key: 'error.rate_limit_error', retry: true }
        return
      case 'PermissionLost':
        failure = {
          key: 'community.reports.appeal.errors.forbidden',
          retry: false,
        }
        void invalidateAll()
        return
      case 'SessionExpired':
        // The transport shows the banner for the current expired session.
        if (!profile.sessionExpired) {
          failure = { key: 'toast.sessionExpired', retry: false }
        }
        return
      case 'ActionFailed':
        failure = {
          key: 'moderation.adminAction.errors.actionFailed',
          retry: false,
        }
        return
      default: {
        const exhaustive: never = outcome
        return exhaustive
      }
    }
  }
</script>

<li class="flex flex-col gap-2 px-4 py-3">
  <CommunityReportSubject {entry} {community} />
  <div class="flex flex-wrap items-center gap-1.5 text-xs">
    <span
      class="rounded-full bg-amber-50 px-2 py-0.5 font-medium text-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
    >
      {$t('community.reports.appeal.badge')}
    </span>
    <span class="break-all text-slate-600 dark:text-zinc-400">
      {$t('community.reports.appeal.appellant', { appellant })}
    </span>
    {#if filed}
      <span class="text-slate-600 dark:text-zinc-400">
        · <time datetime={appeal.createdAt}>{filed}</time>
      </span>
    {/if}
  </div>
  {#if appeal.reason}
    <blockquote
      class="border-l-2 border-slate-300 pl-3 text-sm whitespace-pre-wrap break-words text-slate-700 dark:border-zinc-700 dark:text-zinc-300"
    >
      “{appeal.reason}”
    </blockquote>
  {/if}
  <div class="flex flex-wrap items-center gap-2">
    <Button
      color="secondary"
      size="md"
      disabled={denying || denyFailed}
      onclick={grant}
    >
      {$t('community.reports.appeal.grant')}
    </Button>
    <Button
      color="secondary"
      size="md"
      disabled={denying || Boolean(failure?.retry)}
      onclick={() =>
        // A pending retry must resend its own key, never a fresh one.
        !failure?.retry &&
        deny(() => denial.submit({ appealId: appeal.appealId }))}
    >
      {$t('community.reports.appeal.deny')}
    </Button>
  </div>
  {#if failure}
    <div class="flex flex-wrap items-center gap-3">
      <p role="alert" class="text-sm text-red-600 dark:text-red-400">
        {$t(failure.key)}
      </p>
      {#if failure.retry}
        <Button
          color="secondary"
          size="md"
          disabled={denying}
          onclick={() => deny(() => denial.retry())}
        >
          {$t('moderation.adminAction.retry')}
        </Button>
      {/if}
    </div>
  {/if}
</li>
