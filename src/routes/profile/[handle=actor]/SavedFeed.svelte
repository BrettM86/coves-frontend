<script lang="ts">
  import { page } from '$app/state'
  import { untrack } from 'svelte'
  import { SvelteMap } from 'svelte/reactivity'
  import { coves } from '$lib/api/client.svelte'
  import { nextSaveRevision } from '$lib/api/coves/save-read'
  import type {
    GetSavedResponse,
    LikesFilter,
    SavedItem,
  } from '$lib/api/coves/types'
  import { XrpcError } from '$lib/api/coves/xrpc'
  import { profile } from '$lib/app/state/auth.svelte'
  import { t } from '$lib/app/state/i18n'
  import { settings } from '$lib/app/state/settings.svelte'
  import { loginUrl } from '$lib/app/util/login-url'
  import SensitiveCommentContent from '$lib/feature/comment/SensitiveCommentContent.svelte'
  import { isCommunityBlocked } from '$lib/feature/community/blocking.svelte'
  import { Post } from '$lib/feature/post'
  import { isSensitivePost } from '$lib/feature/post/content-labels'
  import { unavailablePosts } from '$lib/feature/post/unavailable-posts.svelte'
  import SaveButton from '$lib/feature/saves/SaveButton.svelte'
  import { saves } from '$lib/feature/saves/saves.svelte'
  import { isUserBlocked } from '$lib/feature/user/blocking.svelte'
  import Placeholder from '$lib/ui/info/Placeholder.svelte'
  import { Button, Spinner } from '$lib/ui/kit'
  import { Bookmark, Icon, Info } from '$lib/ui/kit/icon'
  import LikedCommentRow from './LikedCommentRow.svelte'

  let { filter }: { filter: LikesFilter } = $props()
  let items = $state<SavedItem[]>([])
  const pending = $derived(
    saves.pending.filter(
      ({ view }) =>
        filter === 'all' ||
        (filter === 'comments' ? 'comment' in view : 'post' in view),
    ),
  )
  const visible = $derived.by(() => {
    if (status === 'failed' || status === 'unsupported') return []
    const indexed = items.filter((item) => saves.visible(item))
    const subjects = new Set(indexed.map((item) => item.subject))
    return [
      ...pending.filter((item) => !subjects.has(item.subject)),
      ...indexed,
    ]
  })
  let cursor = $state<string>()
  let status = $state<GetSavedResponse['syncState'] | 'unsupported'>()
  let partialImport = $state(false)
  let retryable = $state(false)
  let loading = $state(false)
  let generation = 0
  let readySince: number | undefined
  let libraryEmpty = $state(false)
  const delays = [400, 1000, 2000]
  // Initial imports can span multiple backend discovery cycles.
  const importDelays = [1000, 2000, 4000, 8000, 15_000, 30_000, 30_000, 30_000]
  let retry: ReturnType<typeof setTimeout> | undefined

  $effect.pre(() => {
    const session = saves.session
    const selected = filter
    if (session && !saves.needsLogin) untrack(() => void load(selected))
    else {
      items = []
      cursor = undefined
      status = undefined
      loading = false
    }
    return () => {
      generation++
      clearTimeout(retry)
    }
  })

  async function load(
    selected: LikesFilter,
    after?: string,
    attempt = 0,
    previous = after ? items : [],
  ) {
    clearTimeout(retry)
    const session = saves.session
    const request = ++generation
    const current = () =>
      request === generation &&
      session === saves.session &&
      !saves.needsLogin &&
      selected === filter
    loading = attempt === 0
    if (!after && !attempt) {
      items = []
      cursor = undefined
      status = undefined
      libraryEmpty = false
    }
    try {
      const started = nextSaveRevision()
      const result = await coves().getSaved({
        filter: selected,
        cursor: after,
        limit: 20,
      })
      if (!current()) return
      if (!after) readySince = selected === 'all' ? started : undefined
      // A filtered miss doesn't tell us whether the library itself is empty.
      let progress = result
      if (
        !after &&
        !pending.length &&
        !result.cursor &&
        !result.items.length &&
        result.syncState === 'ready' &&
        selected !== 'all'
      ) {
        const probe = nextSaveRevision()
        progress = await coves().getSaved({ limit: 1 })
        if (!current()) return
        if (progress.syncState === 'ready' || progress.syncState === 'delayed')
          saves.accept(progress.items, probe)
        if (!progress.items.length && !progress.cursor) readySince = probe
      }
      status = progress.syncState
      partialImport =
        status === 'ready' && progress.reason === 'invalid-records'
      if (status !== 'ready') readySince = undefined
      retryable = progress.retryable ?? status === 'failed'
      let delay: number | undefined
      if (status === 'ready' || status === 'delayed') {
        saves.accept(result.items, started)
        const rows = new SvelteMap(previous.map((item) => [item.subject, item]))
        for (const item of result.items) rows.set(item.subject, item)
        items = [...rows.values()]
        cursor = result.cursor
        if (!cursor && readySince !== undefined) {
          saves.finishAll(readySince)
          libraryEmpty = items.length === 0 && !saves.pending.length
        }
        // Repeat only the current page, never the write. A ready index may
        // still predate the confirmation; that isn't a sync warning.
        const behind =
          status === 'delayed' ||
          (!after &&
            (pending.length || (readySince && saves.pending.length))) ||
          result.items.some((item) => !saves.visible(item))
        if (behind) delay = delays[attempt]
      } else {
        // A new import invalidates every indexed page, not the active
        // session's own confirmed writes. Restart polling from page one.
        items = []
        cursor = undefined
        if (status === 'syncing') delay = importDelays[attempt]
      }
      if (delay !== undefined) {
        const importing = status === 'syncing'
        if (importing || status === 'delayed') status = undefined
        retry = setTimeout(() => {
          if (!current()) return
          if (importing) void load(selected, undefined, attempt + 1)
          else void load(selected, after, attempt + 1, previous)
        }, delay)
      }
    } catch (error) {
      if (!current()) return
      saves.reject(error)
      const code = error instanceof XrpcError ? error.errorName : undefined
      if (after && code === 'InvalidCursor') return load(selected)
      items = []
      cursor = undefined
      status = code === 'UnsupportedProvider' ? 'unsupported' : 'failed'
      retryable = status === 'failed'
    } finally {
      if (current()) loading = false
    }
  }

  function available({ view, subject }: SavedItem) {
    if (
      view.$type === 'social.coves.actor.getSaved#unavailableItem' ||
      saves.state(subject).unavailable
    )
      return false
    const post = 'root' in view ? view.root : view.post
    if (
      !post?.record ||
      unavailablePosts.has(post.uri) ||
      post.moderation?.state === 'removed' ||
      post.communityRemoval ||
      isUserBlocked(post.author) ||
      isCommunityBlocked(post.community)
    )
      return false
    if ('comment' in view) {
      const { comment } = view
      return (
        comment.uri === subject &&
        comment.post.uri === post.uri &&
        comment.record &&
        comment.author &&
        !comment.isDeleted &&
        comment.moderation?.state !== 'removed' &&
        !isUserBlocked(comment.author)
      )
    }
    return post.uri === subject
  }
</script>

{#if !profile.isAuthenticated || profile.sessionExpired || saves.needsLogin}
  <div class="text-center py-6 space-y-3">
    <p role="status">
      {saves.needsLogin
        ? 'Sign in again with the same account to access your saves.'
        : 'Sign in to view your private saves.'}
    </p>
    <Button href={loginUrl(page.url)}>
      {saves.needsLogin ? 'Sign in again' : 'Sign in'}
    </Button>
  </div>
{:else}
  {#if status === 'ready' && partialImport && !saves.importNoticeDismissed}
    <div
      class="mb-4 flex items-center gap-3 rounded-lg bg-recessed px-3 text-sm"
    >
      <Icon src={Info} size="18" class="shrink-0 text-muted" />
      <p role="status" class="py-3">Some saves couldn’t be imported.</p>
      <button
        type="button"
        class="ms-auto min-h-11 cursor-pointer rounded-sm px-1 font-medium underline underline-offset-4 hover:no-underline focus-visible:outline-2"
        onclick={saves.dismissImportNotice}
      >
        Dismiss
      </button>
    </div>
  {/if}
  <div
    role="status"
    class={status === 'ready'
      ? 'empty:hidden'
      : 'text-center text-meta py-4 empty:hidden'}
  >
    {#if status === 'unsupported'}Your account provider doesn’t support private
      saves yet.
    {:else if status === 'delayed'}Updating saves… Some changes may take longer
      to appear.
    {:else if status === 'failed'}Could not sync saves.
    {:else if status === 'ready' && !loading && !cursor && !visible.length}
      {@const empty = libraryEmpty || filter === 'all'}
      {#if partialImport}
        <Placeholder
          icon={Bookmark}
          title={empty ? 'No saves to show' : `No saved ${filter} to show`}
        />
      {:else}
        <Placeholder
          icon={Bookmark}
          title={empty ? 'No saves yet' : `No saved ${filter}`}
          description={empty
            ? 'Save a post or comment to find it here.'
            : `You haven't saved any ${filter} yet.`}
        />
      {/if}
    {/if}
  </div>
  {#if !loading && (status === 'delayed' || (status === 'failed' && retryable))}
    <Button class="mx-auto" onclick={() => load(filter)}>
      {retryable ? 'Retry' : 'Refresh'}
    </Button>
  {/if}
  <ul class="flex flex-col list-none divide-y divide-card-border">
    {#each visible as item, index (item.subject)}
      {#if !available(item)}
        <li class="flex items-center justify-between py-3 text-meta">
          Item unavailable
          <SaveButton
            subject={item.subject}
            viewer={{ saved: true, saveVersion: item.saveVersion }}
          />
        </li>
      {:else if item.view.$type === 'social.coves.actor.getSaved#savedPost'}
        <li class="relative post-container" data-post-uri={item.subject}>
          <Post
            priority={index === 0}
            view={settings.view}
            bind:post={item.view.post}
            class={[settings.view === 'cozy' && 'md:[zoom:0.9]']}
          />
        </li>
      {:else if item.view.$type === 'social.coves.actor.getSaved#savedComment'}
        <li>
          <SensitiveCommentContent
            comment={item.view.comment}
            sensitive={isSensitivePost(item.view.root) &&
              !isSensitivePost(item.view.comment)}
          >
            <ul><LikedCommentRow bind:item={item.view} /></ul>
          </SensitiveCommentContent>
        </li>
      {/if}
    {/each}
  </ul>
  {#if status === 'syncing'}
    <Button class="mx-auto my-4" onclick={() => load(filter)}>Refresh</Button>
  {:else if ((loading || !status) && !visible.length) || (loading && cursor)}
    <div class="grid h-32 place-items-center">
      <Spinner width={24} label={$t('aria.loading')} />
    </div>
  {:else if cursor}
    <Button class="mx-auto my-4" onclick={() => load(filter, cursor)}>
      Load more
    </Button>
  {/if}
{/if}
