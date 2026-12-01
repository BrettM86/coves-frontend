<script lang="ts">
  import { coves } from '$lib/api/client.svelte'
  import type { AppealQueueEntry, CommentView } from '$lib/api/coves/types'
  import { XrpcError } from '$lib/api/coves/xrpc'
  import { locale, t } from '$lib/app/state/i18n'
  import { userLink } from '$lib/app/util/links'
  import { log } from '$lib/app/util/log'
  import { createCommentRefresh } from '$lib/feature/comment/comment-refresh'
  import { feeds } from '$lib/feature/feeds/feed.svelte'
  import {
    openAdminAction,
    type AppealRetractSettledOutcome,
  } from '$lib/feature/moderation/moderation.svelte'
  import {
    createPostRefresh,
    type PostRefreshResult,
  } from '$lib/feature/post/post-refresh'
  import { Button, toast } from '$lib/ui/kit'
  import { Check, Eye, EyeOff, X } from '$lib/ui/kit/icon'
  import { formatRelativeDate } from '$lib/ui/util/RelativeDate.svelte'
  import { tick } from 'svelte'
  import {
    commentAppealPreview,
    postAppealPreview,
    type AppealPreview,
  } from './appeal-preview'

  let {
    entry,
    onResolved,
  }: {
    entry: AppealQueueEntry
    /** The appeal left the queue; `message` tells the admin why. */
    onResolved: (message?: string) => void
  } = $props()

  // A Grant's reread replaces the queued view and its queued state.
  let rereadPost = $state<PostRefreshResult>()
  let rereadComment = $state<CommentView>()
  // Only posts and comments can be granted; other kinds keep Deny alone.
  const kind = $derived(
    entry.subjectType === 'comment'
      ? 'comment'
      : entry.subjectType === 'post'
        ? 'post'
        : undefined,
  )
  const preview = $derived.by((): AppealPreview => {
    if (kind === 'post') {
      if (!rereadPost) return postAppealPreview(entry, entry.post)
      return rereadPost.kind === 'live'
        ? postAppealPreview({ ...entry, postState: undefined }, rereadPost.post)
        : postAppealPreview(
            { ...entry, postState: rereadPost.reason },
            undefined,
          )
    }
    if (kind === 'comment') {
      return rereadComment
        ? commentAppealPreview(
            { ...entry, commentState: undefined },
            rereadComment,
          )
        : commentAppealPreview(entry, entry.comment)
    }
    return { available: false }
  })

  // The appealed content carries an NSFW label: its images stay out of the
  // page until this row is revealed, whatever the blur setting.
  let revealed = $state(false)
  let confirmingDeny = $state(false)
  let denying = $state(false)
  let denyFailed = $state(false)
  let article = $state<HTMLElement>()
  // One deny intent per row: a retry after a network failure reuses the key.
  let denyKey: string | undefined

  const retractToastKeys = {
    Applied: 'applied',
    Unchanged: 'unchanged',
    AppliedRefreshFailed: 'refreshFailed',
  } as const

  function settleGrant<Item>(
    grantedKind: 'post' | 'comment',
    outcome: AppealRetractSettledOutcome<Item>,
  ): void {
    // The appealed label is no longer current: decided elsewhere.
    if (outcome.code === 'DecisionChanged') {
      onResolved($t('routes.modlog.appeals.alreadyDecided'))
      return
    }
    feeds.clear()
    toast({
      type: outcome.code === 'AppliedRefreshFailed' ? 'warning' : 'success',
      content: $t(
        `moderation.adminAction.retract.${grantedKind}.${retractToastKeys[outcome.code]}`,
      ),
    })
    onResolved()
  }

  function grant(): void {
    // A deny whose outcome is unknown may already have decided the appeal.
    if (!kind || denying || denyFailed) return
    const subject = {
      kind,
      uri: entry.subject,
      cid: entry.subjectCid,
    } as const
    if (kind === 'post') {
      openAdminAction<PostRefreshResult>({
        mode: 'retract',
        subject,
        actionId: entry.appealedActionId,
        refresh: createPostRefresh(coves()),
        subjectOf: (item) =>
          item.kind === 'live'
            ? { kind: 'post', uri: item.post.uri, cid: item.post.cid }
            : { kind: 'post', uri: entry.subject },
        onRefreshed: (item) => (rereadPost = item),
        onSettled: (outcome) => settleGrant('post', outcome),
      })
      return
    }
    const rootUri = (rereadComment ?? entry.comment)?.post.uri
    openAdminAction<CommentView | undefined>({
      mode: 'retract',
      subject,
      actionId: entry.appealedActionId,
      // Comments are reread through their root post, never their own URI.
      // Without a known root there is nothing to reread: the queued subject
      // stands.
      refresh: rootUri
        ? createCommentRefresh(coves(), rootUri)
        : () => Promise.resolve(undefined),
      subjectOf: (item) =>
        !item
          ? subject
          : !item.isDeleted && item.record
            ? { kind: 'comment', uri: item.uri, cid: item.cid }
            : { kind: 'comment', uri: item.uri },
      onRefreshed: (item) => {
        if (item) rereadComment = item
      },
      onSettled: (outcome) => settleGrant('comment', outcome),
    })
  }

  async function askToDeny(): Promise<void> {
    confirmingDeny = true
    await tick()
    article?.querySelector<HTMLElement>('[data-deny-confirm]')?.focus()
  }

  async function cancelDeny(): Promise<void> {
    confirmingDeny = false
    await tick()
    article?.querySelector<HTMLElement>('[data-deny]')?.focus()
  }

  async function deny(): Promise<void> {
    if (denying) return
    confirmingDeny = false
    denying = true
    denyFailed = false
    denyKey ??= crypto.randomUUID()
    try {
      await coves().denyAppeal({
        appealId: entry.appealId,
        idempotencyKey: denyKey,
      })
      toast({ type: 'success', content: $t('routes.modlog.appeals.denied') })
      onResolved()
    } catch (error) {
      if (
        error instanceof XrpcError &&
        (error.errorName === 'AppealAlreadyResolved' ||
          error.errorName === 'AppealNotFound')
      ) {
        onResolved($t('routes.modlog.appeals.alreadyDecided'))
        return
      }
      log.error(
        '[appeals] deny failed',
        error instanceof XrpcError
          ? error.errorName
          : error instanceof Error
            ? error.name
            : typeof error,
      )
      denyFailed = true
    } finally {
      denying = false
    }
  }
</script>

<article
  bind:this={article}
  class="flex flex-col gap-2 border-b border-slate-100 py-3 dark:border-zinc-800"
  data-appeal-id={entry.appealId}
>
  <div class="flex items-baseline gap-2 pt-1 text-[15px]">
    <span
      class="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700 dark:bg-zinc-800 dark:text-zinc-300"
    >
      {$t(`routes.modlog.subject.${kind ?? 'other'}`)}
    </span>
    {#if preview.available}
      <a
        href={userLink(preview.author)}
        class="min-w-0 flex-1 truncate text-slate-600 hover:underline dark:text-zinc-400"
      >
        {$t('routes.modlog.subject.byAuthor', {
          author: preview.author.handle ?? preview.author.did,
        })}
      </a>
    {:else}
      <span class="flex-1"></span>
    {/if}
    <time
      datetime={entry.firstReportedAt}
      title={new Date(entry.firstReportedAt).toLocaleString()}
      class="shrink-0 text-[13px] text-slate-500 dark:text-zinc-400"
    >
      {formatRelativeDate(
        new Date(entry.firstReportedAt),
        { numeric: 'always', style: 'long' },
        $locale,
      )}
    </time>
  </div>

  {#if preview.available}
    <a
      href={preview.href}
      class="flex flex-col gap-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-[15px] transition-colors hover:border-slate-300 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:border-zinc-700"
    >
      <!-- Untrusted text: plain interpolation only. -->
      <span
        class="line-clamp-3 break-words whitespace-pre-wrap text-slate-900 dark:text-zinc-100"
      >
        {preview.text}
      </span>
    </a>
    {#if preview.images.length > 0}
      {#if revealed}
        <div class="flex flex-wrap gap-2">
          {#each preview.images as image, index (index)}
            <img
              src={image.url}
              alt={image.alt}
              loading="lazy"
              class="size-24 rounded-lg object-cover"
            />
          {/each}
        </div>
      {/if}
      <Button
        size="sm"
        color="secondary"
        class="self-start"
        icon={revealed ? EyeOff : Eye}
        aria-expanded={revealed}
        onclick={() => (revealed = !revealed)}
      >
        {$t(revealed ? 'post.sensitive.hide' : 'post.sensitive.show')}
      </Button>
    {/if}
  {:else}
    <div
      class="flex flex-col gap-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-[15px] dark:border-zinc-800 dark:bg-zinc-900"
    >
      <span class="text-sm text-slate-500 italic dark:text-zinc-400">
        {$t('routes.modlog.appeals.unavailable')}
      </span>
      {#if preview.href}
        <a
          href={preview.href}
          class="text-sm break-all text-blue-600 hover:underline dark:text-blue-400"
        >
          {entry.subject}
        </a>
      {:else}
        <span class="text-sm break-all text-slate-600 dark:text-zinc-400">
          {entry.subject}
        </span>
      {/if}
    </div>
  {/if}

  <p
    class={[
      'text-sm break-words whitespace-pre-wrap',
      entry.appealReason
        ? 'text-slate-700 dark:text-zinc-300'
        : 'text-slate-500 italic dark:text-zinc-400',
    ]}
  >
    {entry.appealReason || $t('routes.modlog.appeals.noReason')}
  </p>

  {#if denyFailed}
    <div
      class="flex flex-wrap items-center gap-2 text-sm text-red-600 dark:text-red-400"
      role="alert"
    >
      {$t('routes.modlog.appeals.denyFailed')}
      <Button size="sm" onclick={deny} disabled={denying}>
        {$t('routes.modlog.retry')}
      </Button>
    </div>
  {/if}

  {#if confirmingDeny}
    <div
      class="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-zinc-800"
    >
      <span class="flex-1 text-slate-700 dark:text-zinc-300">
        {$t('routes.modlog.appeals.denyQuestion')}
      </span>
      <Button size="sm" color="secondary" onclick={cancelDeny}>
        {$t('common.cancel')}
      </Button>
      <Button size="sm" color="danger" data-deny-confirm onclick={deny}>
        {$t('routes.modlog.appeals.denyConfirm')}
      </Button>
    </div>
  {:else}
    <div class="flex flex-wrap items-center gap-2">
      {#if kind}
        <Button
          size="sm"
          icon={Check}
          disabled={denying || denyFailed}
          onclick={grant}
        >
          {$t('routes.modlog.appeals.grant')}
        </Button>
      {/if}
      <Button
        size="sm"
        icon={X}
        loading={denying}
        disabled={denying}
        data-deny
        onclick={askToDeny}
      >
        {$t('routes.modlog.appeals.deny')}
      </Button>
    </div>
  {/if}
</article>
