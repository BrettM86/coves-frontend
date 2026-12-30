<script lang="ts">
  import { invalidateAll } from '$app/navigation'
  import { coves } from '$lib/api/client.svelte'
  import {
    type CommentView,
    type ModerationAdminActionView,
    type ModerationContentSnapshot,
  } from '$lib/api/coves/types'
  import { locale, t } from '$lib/app/state/i18n'
  import { communityLink, userLink } from '$lib/app/util/links'
  import { log } from '$lib/app/util/log'
  import { createCommentRefresh } from '$lib/feature/comment/comment-refresh'
  import { feeds } from '$lib/feature/feeds/feed.svelte'
  import {
    openAdminAction,
    type RestoreSettledOutcome,
  } from '$lib/feature/moderation/moderation.svelte'
  import {
    createPostRefresh,
    type PostRefreshResult,
  } from '$lib/feature/post/post-refresh'
  import { Button, toast } from '$lib/ui/kit'
  import {
    Ban,
    Eye,
    EyeOff,
    Icon,
    Lock,
    RotateCcw,
    type IconSource,
  } from '$lib/ui/kit/icon'
  import type { DID } from '$lib/types/atproto'
  import { formatRelativeDate } from '$lib/ui/util/RelativeDate.svelte'
  import {
    modlogReasonTextKey,
    modlogVerbTextKey,
    modlogWithheldTextKey,
  } from './entry-text'
  import type { ModlogNames } from './names'
  import type { ModlogRestoreTarget } from './restore-target'
  import {
    modlogEntryCommunityDid,
    modlogSubjectAuthorDid,
    modlogSubjectView,
  } from './subject'

  let {
    action,
    names,
    admin,
    reversedSnapshot,
    restoreTarget,
  }: {
    action: ModerationAdminActionView['action']
    names?: ModlogNames
    admin?: Omit<ModerationAdminActionView, 'action'>
    reversedSnapshot?: ModerationContentSnapshot
    restoreTarget?: ModlogRestoreTarget
  } = $props()
  const absoluteTimeId = $props.id()
  const previewId = `${absoluteTimeId}-preview`

  const actionTints: Record<string, { icon: IconSource; class: string }> = {
    remove: {
      icon: Ban,
      class: 'bg-red-50 text-red-600 dark:bg-red-950/60 dark:text-red-400',
    },
    restore: {
      icon: RotateCcw,
      class:
        'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400',
    },
    label: {
      icon: EyeOff,
      class:
        'bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400',
    },
    'retract-label': {
      icon: Eye,
      class: 'bg-sky-50 text-sky-600 dark:bg-sky-950/60 dark:text-sky-400',
    },
  }
  const defaultTint = {
    icon: Ban,
    class: 'bg-slate-100 text-slate-600 dark:bg-zinc-800 dark:text-zinc-400',
  }

  let privateSubjectShown = $derived(
    admin !== undefined && !action.subject && !!admin.privateSubject,
  )
  let subjectRef = $derived.by(() => {
    const publicSubject = action.subject
    const privateSubject = admin?.privateSubject
    if (!publicSubject) return privateSubject
    // The public subject omits the comment's root; the admin copy of the
    // same subject may carry it.
    if (
      !publicSubject.rootUri &&
      privateSubject?.rootUri &&
      privateSubject.uri === publicSubject.uri
    ) {
      return { ...publicSubject, rootUri: privateSubject.rootUri }
    }
    return publicSubject
  })
  let snapshot = $derived(
    action.action === 'restore'
      ? reversedSnapshot
      : admin
        ? admin.contentSnapshot
        : action.contentSnapshot,
  )
  let snapshotTitle = $derived(snapshot?.title?.trim() ? snapshot.title : '')
  let snapshotText = $derived(snapshot?.text?.trim() ? snapshot.text : '')
  // Untrusted URL: shown as text, never as a link.
  let snapshotLink = $derived(snapshot?.linkUrl?.trim() ? snapshot.linkUrl : '')
  let hasPreview = $derived(!!(snapshotTitle || snapshotText || snapshotLink))
  // A restore from this row reviews the removed version it shows.
  let shownCapturedCid = $derived(
    hasPreview ? snapshot?.capturedCid : undefined,
  )
  // Collapsed on the server and on first paint; the toggle appears only once
  // the browser measures a clamped part as clipped.
  let previewExpanded = $state(false)
  let previewClipped = $state(false)
  let previewElement = $state<HTMLElement | undefined>()

  function measurePreview(): void {
    if (!previewElement || previewExpanded) return
    previewClipped = [...previewElement.querySelectorAll('.line-clamp-2')].some(
      (part) => part.scrollHeight > part.clientHeight,
    )
  }

  $effect(() => {
    void [snapshotTitle, snapshotText, snapshotLink, previewElement]
    measurePreview()
  })
  let subject = $derived(subjectRef ? modlogSubjectView(subjectRef) : undefined)
  let actorDid = $derived(admin?.actorDid ?? action.actor?.did)
  let tint = $derived(
    Object.hasOwn(actionTints, action.action)
      ? actionTints[action.action]
      : defaultTint,
  )
  let communityName = $derived(
    subject?.communityDid
      ? (names?.communityNames[subject.communityDid] ?? subject.communityDid)
      : undefined,
  )
  // Admin view only: the subject's author, named from its repo DID.
  let authorDid = $derived.by(() => {
    const authored =
      admin?.privateSubject ?? (admin ? action.subject : undefined)
    return authored ? modlogSubjectAuthorDid(authored) : undefined
  })
  let accountDid = $derived(subject?.accountDid)
  // An account subject names no record; its community is the entry's own.
  let sentenceCommunityDid = $derived(
    accountDid ? modlogEntryCommunityDid(action) : undefined,
  )
  // The whole sentence is one i18n string; split around the names so each
  // can be a link without rendering the string as HTML.
  const markers = {
    actor: '\uE000',
    account: '\uE001',
    community: '\uE002',
  } as const
  type LinePart =
    | { kind: 'text'; text: string }
    | { kind: 'actor' }
    | { kind: 'account'; did: DID }
    | { kind: 'community'; did: DID }
  let lineParts = $derived.by((): LinePart[] => {
    const sentence = $t(
      modlogVerbTextKey(
        action.action,
        subject?.kind ?? 'other',
        action.reason,
        {
          ...(action.role === undefined ? {} : { role: action.role }),
          community: sentenceCommunityDid !== undefined,
        },
      ),
      markers,
    )
    return sentence.split(/([\uE000-\uE002])/).flatMap((piece): LinePart[] => {
      if (piece === markers.actor) return [{ kind: 'actor' }]
      if (piece === markers.account) {
        return accountDid ? [{ kind: 'account', did: accountDid }] : []
      }
      if (piece === markers.community) {
        return sentenceCommunityDid
          ? [{ kind: 'community', did: sentenceCommunityDid }]
          : []
      }
      return piece ? [{ kind: 'text', text: piece }] : []
    })
  })
  // A community-scope entry with no actor is credited to its community, by
  // name only: with the name unresolved it reads as server admin, never the
  // community's raw DID.
  let creditedDid = $derived.by((): DID | undefined => {
    if (actorDid) return actorDid
    const communityDid = modlogEntryCommunityDid(action)
    return communityDid && names?.communityNames[communityDid]
      ? communityDid
      : undefined
  })
  // A community's own removal taking effect here is acted by the community.
  let actorIsCommunity = $derived(
    creditedDid !== undefined &&
      (actorDid === undefined || actorDid === action.scope.communityDid),
  )
  let actorName = $derived(
    !creditedDid
      ? $t('routes.modlog.serverAdmin')
      : actorIsCommunity
        ? (names?.communityNames[creditedDid] ?? creditedDid)
        : nameOf(creditedDid),
  )
  let reasonKey = $derived(modlogReasonTextKey(action.reason))

  function nameOf(did: string): string {
    const handle = names?.actorHandles[did]
    return handle ? `@${handle}` : did
  }

  function restoreToastKey(code: RestoreSettledOutcome<unknown>['code']) {
    switch (code) {
      case 'Applied':
        return 'applied'
      case 'Unchanged':
        return 'unchanged'
      case 'RestoredStillUnavailable':
        return 'stillUnavailable'
      case 'AppliedRefreshFailed':
        return 'refreshFailed'
      default: {
        const unhandled: never = code
        throw new Error('Unhandled restore outcome', { cause: unhandled })
      }
    }
  }

  function settleRestore(
    kind: ModlogRestoreTarget['kind'],
    code: RestoreSettledOutcome<unknown>['code'],
  ): void {
    // The post page serves its comments from this cache; drop it so a
    // revisit shows the restore.
    feeds.clear()
    toast({
      type: code === 'Applied' || code === 'Unchanged' ? 'success' : 'warning',
      content: $t(
        `moderation.adminAction.restore.${kind}.${restoreToastKey(code)}`,
      ),
    })
    // The log row does not hold the item; reload so the restore shows up.
    invalidateAll().catch((error: unknown) => {
      // The restore is already durable; the next navigation reloads the log.
      log.warn(
        '[ModlogEntry] log reload after restore failed',
        error instanceof Error ? error.name : 'UnknownError',
      )
    })
  }

  function restore(target: ModlogRestoreTarget): void {
    if (target.kind === 'post') {
      const uri = target.uri
      openAdminAction<PostRefreshResult>({
        mode: 'restore',
        subject: { kind: 'post', uri },
        expectedActionId: target.actionId,
        ...(shownCapturedCid ? { expectedCid: shownCapturedCid } : {}),
        refresh: createPostRefresh(coves()),
        subjectOf: (item) =>
          item.kind === 'live'
            ? { kind: 'post', uri: item.post.uri, cid: item.post.cid }
            : { kind: 'post', uri },
        onRefreshed: () => {},
        onSettled: (outcome) => settleRestore('post', outcome.code),
      })
      return
    }
    openAdminAction<CommentView>({
      mode: 'restore',
      subject: { kind: 'comment', uri: target.uri },
      expectedActionId: target.actionId,
      ...(shownCapturedCid ? { expectedCid: shownCapturedCid } : {}),
      // Comments are reread through their root post, never their own URI.
      refresh: createCommentRefresh(coves(), target.rootUri),
      subjectOf: (item) =>
        !item.isDeleted && item.record
          ? { kind: 'comment', uri: item.uri, cid: item.cid }
          : { kind: 'comment', uri: item.uri },
      onRefreshed: () => {},
      onSettled: (outcome) => settleRestore('comment', outcome.code),
    })
  }
</script>

{#snippet contentBox()}
  {#if hasPreview}
    <span id={previewId} bind:this={previewElement} class="flex flex-col gap-1">
      {#if snapshotTitle}
        <span
          class={[
            'font-medium break-words text-slate-900 dark:text-zinc-100',
            !previewExpanded && 'line-clamp-2',
          ]}
        >
          {snapshotTitle}
        </span>
      {/if}
      {#if snapshotText}
        <!-- Untrusted snapshot text: plain interpolation only. -->
        <span
          class={[
            'break-words whitespace-pre-wrap text-slate-900 dark:text-zinc-100',
            !previewExpanded && 'line-clamp-2',
          ]}
        >
          {snapshotText}
        </span>
      {/if}
      {#if snapshotLink}
        <span
          class={[
            'break-all text-slate-700 dark:text-zinc-300',
            !previewExpanded && 'line-clamp-2',
          ]}
        >
          {snapshotLink}
        </span>
      {/if}
    </span>
  {:else if admin && action.server}
    <span class="wrap-anywhere">{action.server.hostname}</span>
  {:else if !subject}
    <span class="text-sm italic text-slate-500 dark:text-zinc-400">
      {$t(modlogWithheldTextKey(action.reason))}
    </span>
  {/if}
  {#if subject && subject.kind !== 'account'}
    <span class="text-[13px] text-slate-500 dark:text-zinc-400">
      {#if communityName}
        <span class="font-medium text-slate-700 dark:text-zinc-300">
          {communityName}
        </span>
        ·
      {/if}
      {$t(`routes.modlog.subject.${subject.kind}`)}
      {#if authorDid}
        {$t('routes.modlog.subject.byAuthor', { author: nameOf(authorDid) })}
      {/if}
    </span>
  {/if}
{/snippet}

<svelte:window onresize={measurePreview} />

<article
  class="flex gap-3 border-b border-slate-100 py-3 dark:border-zinc-800"
  data-action-id={action.ref.actionId}
>
  <div
    class={[
      'flex size-8 shrink-0 items-center justify-center rounded-full',
      tint.class,
    ]}
  >
    <Icon src={tint.icon} size="16" aria-hidden="true" />
  </div>
  <div class="flex min-w-0 flex-1 flex-col gap-2">
    <div class="flex items-baseline gap-2 pt-1">
      <p
        class="min-w-0 flex-1 text-[15px] leading-snug text-slate-600 dark:text-zinc-400"
      >
        {#each lineParts as part, index (index)}
          {#if part.kind === 'text'}{part.text}{:else if part.kind === 'account'}<a
              href={userLink({
                did: part.did,
                handle: names?.actorHandles[part.did],
              })}
              class="font-semibold break-all hover:underline text-link"
            >
              {nameOf(part.did)}
            </a>{:else if part.kind === 'community'}<a
              href={communityLink({ did: part.did })}
              class="font-semibold break-all hover:underline text-link"
            >
              {names?.communityNames[part.did] ?? part.did}
            </a>{:else if creditedDid}<a
              href={actorIsCommunity
                ? communityLink({ did: creditedDid })
                : userLink({
                    did: creditedDid,
                    handle: names?.actorHandles[creditedDid],
                  })}
              class="font-semibold break-all hover:underline text-link"
            >
              {actorName}
            </a>{:else}<span
              class="font-semibold break-all text-slate-900 dark:text-zinc-100"
            >
              {actorName}
            </span>{/if}
        {/each}
      </p>
      <span class="relative shrink-0">
        <!-- svelte-ignore a11y_no_noninteractive_tabindex (focus exposes the absolute timestamp) -->
        <time
          datetime={action.createdAt}
          title={new Date(action.createdAt).toLocaleString()}
          tabindex="0"
          aria-describedby={absoluteTimeId}
          class="peer text-[13px] text-slate-500 dark:text-zinc-400"
        >
          {formatRelativeDate(
            new Date(action.createdAt),
            { numeric: 'always', style: 'long' },
            $locale,
          )}
        </time>
        <span
          id={absoluteTimeId}
          class="pointer-events-none absolute top-full right-0 z-10 mt-1 rounded-lg bg-slate-900 px-2 py-1 text-xs whitespace-nowrap text-white opacity-0 peer-focus-visible:opacity-100 dark:bg-zinc-100 dark:text-zinc-900"
        >
          {new Date(action.createdAt).toLocaleString()}
        </span>
      </span>
    </div>

    {#if subject?.kind === 'account' && !hasPreview}
      <!-- An account subject is named in the sentence. -->
    {:else if subject?.href}
      <a
        href={subject.href}
        class="flex flex-col gap-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-[15px] transition-colors hover:border-slate-300 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:border-zinc-700"
      >
        {@render contentBox()}
      </a>
    {:else}
      <div
        class="flex flex-col gap-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-[15px] dark:border-zinc-800 dark:bg-zinc-900"
      >
        {@render contentBox()}
      </div>
    {/if}

    {#if hasPreview && previewClipped}
      <!-- Outside the subject link, so toggling never navigates. -->
      <button
        type="button"
        aria-expanded={previewExpanded}
        aria-controls={previewId}
        class="self-start text-[13px] font-medium text-link hover:underline"
        onclick={() => (previewExpanded = !previewExpanded)}
      >
        {$t(
          previewExpanded ? 'routes.modlog.showLess' : 'routes.modlog.showMore',
        )}
      </button>
    {/if}

    {#if privateSubjectShown}
      <span
        class="inline-flex items-center gap-1.5 self-start rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700 dark:bg-zinc-800 dark:text-zinc-300"
      >
        <Icon src={EyeOff} size="12" aria-hidden="true" />
        {$t('routes.modlog.subject.private')}
      </span>
    {/if}

    {#if admin?.privateNote}
      <div
        class="flex flex-col gap-1 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 dark:border-amber-900/60 dark:bg-amber-950/40"
      >
        <span
          class="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-800 dark:text-amber-300"
        >
          <Icon src={Lock} size="12" aria-hidden="true" />
          {$t('routes.modlog.privateNote')}
        </span>
        <p
          class="text-sm break-words whitespace-pre-wrap text-amber-950 dark:text-amber-100"
        >
          {admin.privateNote}
        </p>
      </div>
    {/if}

    <div class="flex flex-wrap items-center justify-between gap-2">
      <div
        class="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-[13px] text-slate-500 dark:text-zinc-400"
      >
        {#if (action.action === 'label' || action.action === 'retract-label') && action.labelValue}
          <span
            class="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700 dark:bg-zinc-800 dark:text-zinc-300"
          >
            {action.labelValue}
          </span>
        {/if}
        {#if action.adminActing}
          <span>{$t('routes.modlog.adminActing')}</span>
        {/if}
        {#if reasonKey}
          <span
            class="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700 dark:bg-zinc-800 dark:text-zinc-300"
          >
            {$t(reasonKey)}
          </span>
        {/if}
        {#if action.reverses && action.action === 'restore'}
          <span>{$t('routes.modlog.reversesRemoval')}</span>
        {:else if action.reverses && action.action === 'retract-label'}
          <span>{$t('routes.modlog.reversesLabel')}</span>
        {/if}
      </div>
      {#if restoreTarget}
        {@const target = restoreTarget}
        <Button size="sm" icon={RotateCcw} onclick={() => restore(target)}>
          {$t('routes.modlog.restore')}
        </Button>
      {/if}
    </div>
  </div>
</article>
