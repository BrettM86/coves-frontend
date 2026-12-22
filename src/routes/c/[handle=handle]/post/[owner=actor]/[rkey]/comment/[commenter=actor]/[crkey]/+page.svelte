<script lang="ts">
  import { coves } from '$lib/api/client.svelte'
  import { parseAtUri, type PostView } from '$lib/api/coves/types'
  import { profile } from '$lib/app/state/auth.svelte'
  import { didAtUri } from '$lib/app/util/at-uri'
  import { errorMessage } from '$lib/app/util/error'
  import { isExpiredSessionError } from '$lib/app/util/session-expired-error'
  import { log } from '$lib/app/util/log'
  import { t } from '$lib/app/state/i18n'
  import CommentProvider from '$lib/feature/comment/CommentProvider.svelte'
  import { commentLink, Post, postLink } from '$lib/feature/post'
  import { openTombstoneRestore } from '$lib/feature/post/post-restore'
  import type {
    PostRefreshResult,
    UnavailablePostResult,
  } from '$lib/feature/post/post-refresh'
  import { previewText } from '$lib/feature/richtext/preview-text'
  import PostUnavailable, {
    unavailableTitleKey,
  } from '$lib/feature/post/PostUnavailable.svelte'
  import { unavailablePosts } from '$lib/feature/post/unavailable-posts.svelte'
  import { Button, Material, Spinner, toast } from '$lib/ui/kit'
  import { LayoutList, Undo2 } from '$lib/ui/kit/icon'
  import { focusedThread } from './focused-thread'
  import type { PageData } from './$types'

  interface Props {
    data: PageData
  }

  let { data }: Props = $props()

  let post = $derived(data.data.value.post)
  let focused = $derived(data.data.value.focused)

  // As on the post page: a post removed on this page (an `unavailablePosts`
  // entry) or by the time it loaded shows its unavailable card, and the
  // focused thread is hidden until a restore brings the post back.
  let displayUnavailable = $derived.by(() => {
    const value = data.data.value
    const removed = unavailablePosts.get(value.params.postUri)
    if (removed)
      return {
        kind: removed.reason,
        community:
          removed.reason === 'moderated' ? removed.community : undefined,
        moderation:
          removed.reason === 'moderated' ? removed.moderation : undefined,
        communityModeration:
          removed.reason === 'moderated' || removed.reason === 'removed'
            ? removed.communityModeration
            : undefined,
        localState: 'localState' in removed ? removed.localState : undefined,
      }
    if (value.unavailable)
      return {
        kind: value.unavailable,
        community: value.community,
        moderation: value.moderation,
        communityModeration: value.communityModeration,
        localState: undefined,
      }
    return undefined
  })

  function restorePost(): void {
    const uri = data.data.value.params.postUri
    const onRefreshed = (
      item: PostRefreshResult | UnavailablePostResult,
    ): void => {
      // The modal outlives a same-route navigation, which reuses this page
      // for another thread; a late result must not overwrite that one.
      const value = data.data.value
      if (value.params.postUri !== uri) {
        if (item.kind === 'live' && item.post.uri === uri)
          unavailablePosts.delete(uri)
        log.warn(
          '[comment-permalink] Dropped a restore result for a post no longer shown',
        )
        return
      }
      if (item.kind === 'unavailable') unavailablePosts.set(uri, item)
      else if (item.post.uri === uri) void showRestoredThread(item.post)
    }
    openTombstoneRestore(uri, onRefreshed, displayUnavailable)
  }

  /**
   * Shows a restored post with its focused thread reloaded. A thread that
   * fails to load, or whose focused comment is gone, shows the post with the
   * failed-thread message.
   */
  async function showRestoredThread(restored: PostView): Promise<void> {
    const value = data.data.value
    const { params } = value
    let thread: Awaited<ReturnType<typeof loadFocusedThread>> | undefined
    let failure: unknown
    try {
      thread = await loadFocusedThread(params)
    } catch (err) {
      log.error('[comment-permalink] Failed to reload a restored thread', err)
      failure = err
    }
    // A navigation (or a later result) replaced the page in the meantime.
    if (data.data.value !== value) return
    unavailablePosts.delete(params.postUri)
    const comments = thread
      ? Promise.resolve(thread.comments)
      : Promise.reject(failure)
    // The page's await block owns the rejection.
    void comments.catch(() => undefined)
    data.data.value = {
      post: restored,
      comments,
      focused: thread?.focused,
      commentAuthor: thread?.commentAuthor,
      focusedWithheld: thread?.focusedWithheld,
      params,
    }
  }

  async function loadFocusedThread(params: typeof data.data.value.params) {
    const { comments } = await coves().getComments(params.comments)
    const thread = focusedThread(comments, params.commenterDid)
    if (!thread) throw new Error('Focused comment not found')
    return { comments, ...thread }
  }

  async function reloadComments(): Promise<void> {
    const value = data.data.value
    try {
      const { comments } = await coves().getComments(value.params.comments)
      // Only swap in the (already-resolved) result on success so a transient
      // failure keeps the previously loaded comment tree on screen.
      value.comments = Promise.resolve(comments)
    } catch (err) {
      log.error('[comment-permalink] Failed to reload comments', err)
      if (isExpiredSessionError(err) && profile.sessionExpired) return
      toast({ content: errorMessage(err), type: 'error' })
    }
  }
</script>

<svelte:head>
  {#if displayUnavailable}
    <title>
      {$t(
        unavailableTitleKey(
          displayUnavailable.kind,
          displayUnavailable.localState,
        ),
      )}
    </title>
  {:else if post}
    {@const description =
      (post.record?.content &&
        previewText(post.embed, post.record.content, post.record.facets).slice(
          0,
          200,
        )) ??
      ''}
    <title>
      {post.record?.title ?? $t('comment.permalink.postFallback')} · {$t(
        'comment.permalink.title',
      )}
    </title>
    <meta name="description" content={description} />
    <meta
      property="og:title"
      content={post.record?.title ?? $t('comment.permalink.postFallback')}
    />
    <meta property="og:description" content={description} />
    {#if focused && !data.data.value.focusedWithheld && post.moderation?.state !== 'removed'}
      <meta name="at:canonical" content={focused.uri} />
      <meta name="at:author" content={didAtUri(parseAtUri(focused.uri).did)} />
      <meta name="at:alternate" content={post.uri} />
    {/if}
  {/if}
</svelte:head>

<div class="flex flex-col gap-4 w-full max-w-full">
  {#if displayUnavailable}
    <PostUnavailable
      kind={displayUnavailable.kind}
      community={displayUnavailable.community}
      moderation={displayUnavailable.moderation}
      communityModeration={displayUnavailable.communityModeration}
      localState={displayUnavailable.localState}
      onRestore={restorePost}
    />
  {:else if post && data.data.value.post}
    <!-- Both names narrow: `post` for reading, the path for `bind:post`. -->
    <!-- Compact post header for context; the title links back to the post page. -->
    <Material padding="none" rounding="2xl" class="overflow-hidden">
      <Post {post} actions={true} view="compact" class="px-4 sm:px-6" />
    </Material>

    <!-- Single-thread banner: explicit text + real links, not just color. -->
    {#if focused}
      <Material
        padding="sm"
        rounding="xl"
        color="info"
        class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2"
      >
        <p class="text-sm font-medium px-1.5">
          {$t('comment.permalink.single')}
        </p>
        <div class="flex flex-wrap items-center gap-2">
          <Button
            href="{postLink(post)}#comment-{encodeURIComponent(focused.rkey)}"
            rounding="pill"
            color="secondary"
            icon={LayoutList}
          >
            {$t('comment.permalink.allComments')}
          </Button>
          {#if focused.parentUri}
            <Button
              href={commentLink(post, focused.parentUri)}
              rounding="pill"
              color="secondary"
              icon={Undo2}
            >
              {$t('comment.permalink.context')}
            </Button>
          {/if}
        </div>
      </Material>
    {/if}

    <!-- The focused comment's subtree, rooted at the focused comment. -->
    <section
      class="flex flex-col gap-2 has-[li[id^=comment-]]:pb-[50dvh]"
      aria-label={$t('routes.post.commentCount')}
    >
      {#await data.data.value.comments}
        <div
          class="flex justify-center py-8"
          role="status"
          aria-label={$t('comment.permalink.loading')}
        >
          <Spinner width={24} />
        </div>
      {:then comments}
        <CommentProvider
          bind:post={data.data.value.post}
          {comments}
          sort={data.data.value.params.comments.sort}
          onupdate={reloadComments}
        />
      {:catch}
        <p class="text-sm text-red-500 py-4 text-center">
          {$t('comment.permalink.failed')}
        </p>
      {/await}
    </section>
  {/if}
</div>
