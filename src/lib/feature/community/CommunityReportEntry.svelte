<script lang="ts">
  import { invalidateAll } from '$app/navigation'
  import { coves } from '$lib/api/client.svelte'
  import type {
    CommentView,
    CommunityViewDetailed,
    ReportQueueEntry,
  } from '$lib/api/coves/types'
  import { profile } from '$lib/app/state/auth.svelte'
  import { locale, t } from '$lib/app/state/i18n'
  import { createCommentRefresh } from '$lib/feature/comment/comment-refresh'
  import { feeds } from '$lib/feature/feeds/feed.svelte'
  import {
    createCommunityDismissSubmission,
    type CommunityDismissOutcome,
  } from '$lib/feature/moderation/community-action'
  import {
    openCommunityAction,
    type CommunitySettledOutcome,
  } from '$lib/feature/moderation/moderation.svelte'
  import {
    createPostRefresh,
    type PostRefreshResult,
  } from '$lib/feature/post/post-refresh'
  import { Button, toast } from '$lib/ui/kit'
  import { formatRelativeDate } from '$lib/ui/util/RelativeDate.svelte'
  import CommunityReportSubject from './CommunityReportSubject.svelte'

  interface Props {
    entry: ReportQueueEntry
    community: CommunityViewDetailed
    /** The entry was removed or its reports dismissed; drop it from the queue. */
    onsettled: () => void
  }

  let { entry, community, onsettled }: Props = $props()

  const knownReasons = ['doxing', 'harassment', 'other', 'spam']
  let reasonLabels = $derived([
    ...new Set(
      entry.reasons.map((reason) =>
        knownReasons.includes(reason)
          ? $t(`moderation.reportModal.reasons.${reason}.label`)
          : $t('moderation.communityAction.codes.other'),
      ),
    ),
  ])

  let lastReported = $derived.by(() => {
    const date = new Date(entry.lastReportedAt)
    return Number.isNaN(date.getTime())
      ? undefined
      : formatRelativeDate(
          date,
          { numeric: 'always', style: 'narrow' },
          $locale,
        )
  })

  // listReports serves no viewer.communityModeration; only the community's
  // owner, moderators and instance admins with community actions reach this
  // queue, and the backend authorizes the removal.
  let canRemove = $derived(
    Boolean(entry.post || (entry.comment && !entry.comment.isDeleted)),
  )

  function removalSettled(
    kind: 'post' | 'comment',
    outcome: { code: CommunitySettledOutcome<unknown>['code'] },
  ): void {
    // The post page and feeds serve the removed item from this cache.
    feeds.clear()
    toast({
      type: 'success',
      content: $t(
        `moderation.communityAction.remove.${kind}.${outcome.code === 'AlreadyApplied' ? 'alreadyApplied' : 'applied'}`,
      ),
    })
    onsettled()
  }

  // Always the community removal: the queue never offers the admin authority.
  function remove(): void {
    const { post, comment } = entry
    if (post) {
      openCommunityAction<PostRefreshResult>({
        authority: 'community',
        mode: 'remove',
        subject: { kind: 'post', uri: post.uri },
        refresh: createPostRefresh(coves()),
        onRefreshed: () => {},
        onSettled: (outcome) => removalSettled('post', outcome),
        onPermissionLost: () => void invalidateAll(),
      })
    } else if (comment) {
      openCommunityAction<CommentView>({
        authority: 'community',
        mode: 'remove',
        subject: { kind: 'comment', uri: comment.uri },
        refresh: createCommentRefresh(coves(), comment.post.uri),
        onRefreshed: () => {},
        onSettled: (outcome) => removalSettled('comment', outcome),
        onPermissionLost: () => void invalidateAll(),
      })
    }
  }

  const dismissal = createCommunityDismissSubmission({ api: coves() })
  let dismissing = $state(false)
  let failure = $state<{ key: string; retry: boolean } | undefined>()

  async function dismiss(
    attempt: () => Promise<CommunityDismissOutcome>,
  ): Promise<void> {
    if (dismissing) return
    dismissing = true
    failure = undefined
    const outcome = await attempt()
    dismissing = false
    switch (outcome.code) {
      case 'Applied':
        toast({ type: 'success', content: $t('community.reports.dismissed') })
        onsettled()
        return
      case 'Temporary':
        failure = { key: 'community.reports.errors.temporary', retry: true }
        return
      case 'IdempotencyConflict':
        failure = {
          key: 'community.reports.errors.idempotencyConflict',
          retry: false,
        }
        return
      case 'PermissionLost':
        failure = { key: 'community.reports.errors.forbidden', retry: false }
        void invalidateAll()
        return
      case 'SessionExpired':
        // The transport shows the banner for the current expired session.
        if (!profile.sessionExpired) {
          failure = { key: 'toast.sessionExpired', retry: false }
        }
        return
      case 'RateLimited':
        failure = { key: 'error.rate_limit_error', retry: false }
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
    {#each reasonLabels as label (label)}
      <span
        class="rounded-full bg-red-50 px-2 py-0.5 font-medium text-red-700 dark:bg-red-950/40 dark:text-red-300"
      >
        {label}
      </span>
    {/each}
    <span class="text-slate-600 dark:text-zinc-400">
      {$t('community.reports.count', { count: entry.reportCount })}
    </span>
    {#if lastReported}
      <span class="text-slate-600 dark:text-zinc-400">
        · {$t('community.reports.lastReported')}
        <time datetime={entry.lastReportedAt}>{lastReported}</time>
      </span>
    {/if}
  </div>
  <div class="flex flex-wrap items-center gap-2">
    {#if canRemove}
      <Button color="secondary" size="md" onclick={remove}>
        {$t('community.reports.remove')}
      </Button>
    {/if}
    <Button
      color="secondary"
      size="md"
      disabled={dismissing || Boolean(failure?.retry)}
      onclick={() =>
        // A pending retry must resend its own key, never a fresh one.
        !failure?.retry &&
        dismiss(() =>
          dismissal.submit({
            community: community.did,
            subject: entry.subject,
          }),
        )}
    >
      {$t('community.reports.dismiss')}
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
          disabled={dismissing}
          onclick={() => dismiss(() => dismissal.retry())}
        >
          {$t('moderation.adminAction.retry')}
        </Button>
      {/if}
    </div>
  {/if}
</li>
