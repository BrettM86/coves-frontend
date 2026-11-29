<script lang="ts">
  import { goto, invalidateAll } from '$app/navigation'
  import { page } from '$app/state'
  import type { PostView } from '$lib/api/coves/types'
  import { coves } from '$lib/api/client.svelte'
  import { profile } from '$lib/app/state/auth.svelte'
  import { t } from '$lib/app/state/i18n'
  import { communityLink } from '$lib/app/util/links'
  import { errorMessage } from '$lib/app/util/error'
  import { isExpiredSessionError } from '$lib/app/util/session-expired-error'
  import { log } from '$lib/app/util/log'
  import { settings } from '$lib/app/state/settings.svelte'
  import {
    isCommunityBlocked,
    isCommunityBlockPending,
    setCommunityBlocked,
  } from '$lib/feature/community/blocking.svelte'
  import {
    openAdminAction,
    report,
  } from '$lib/feature/moderation/moderation.svelte'
  import type { AdminActionStrongSubject } from '$lib/feature/moderation/admin-action'
  import type {
    LabelSettledOutcome,
    RemovalSettledOutcome,
    RetractSettledOutcome,
  } from '$lib/feature/moderation/moderation.svelte'
  import { feeds } from '$lib/feature/feeds/feed.svelte'
  import { createPostRefresh, type PostRefreshResult } from '../post-refresh'
  import { unavailablePosts } from '../unavailable-posts.svelte'
  import { encodeCrosspostDraft, postLink } from '$lib/feature/post/helpers'
  import {
    isUserBlocked,
    isUserBlockPending,
    setUserBlocked,
  } from '$lib/feature/user/blocking.svelte'
  import { action, MenuButton, MenuDivider, modal, toast } from '$lib/ui/kit'
  import {
    Ban,
    ExternalLink,
    Flag,
    Tag,
    Trash2,
    UserRoundX,
  } from '$lib/ui/kit/icon'
  interface Props {
    post: PostView
    onPostRefreshed?: (targetUri: string, refreshed: PostView) => void
  }

  let { post, onPostRefreshed }: Props = $props()

  let communityBlocked = $derived(isCommunityBlocked(post.community))
  let communityBlockPending = $derived(isCommunityBlockPending(post.community))
  let authorBlocked = $derived(isUserBlocked(post.author))
  let authorBlockPending = $derived(isUserBlockPending(post.author))
  let showBlockAccount = $derived(
    profile.current.did !== post.author.did && !authorBlocked,
  )
  let showBlockCommunity = $derived(!communityBlocked)
  let canRemove = $derived(post.viewer?.moderation?.includes('remove') ?? false)
  let canLabel = $derived(post.viewer?.moderation?.includes('label') ?? false)
  let canRetractLabel = $derived(
    post.viewer?.moderation?.includes('retract-label') ?? false,
  )

  function crosspostSource(): string {
    return new URL(postLink(post), page.url.origin).toString()
  }

  // UTF-8-safe: plain btoa() throws on characters above U+00FF (curly
  // quotes, emoji, CJK, ...) which would crash the whole actions menu.
  const crosspostParam = $derived(
    encodeCrosspostDraft({
      body: `${
        settings.crosspostOriginalLink
          ? `cross-posted from: ${crosspostSource()}`
          : ``
      }\n${
        post.record?.content
          ? '>' + post.record.content.split('\n').join('\n> ')
          : ''
      }`,
      name: post.record?.title,
    }),
  )

  let deleting = $state(false)
  let deletedPostUri: string | undefined

  async function handleDelete(): Promise<void> {
    if (deleting) return
    deleting = true
    try {
      if (deletedPostUri !== post.uri) {
        await coves().deletePost({ uri: post.uri })
        deletedPostUri = post.uri
        // Loader invalidation alone still reuses Feed's cached response.
        feeds.clear()
        toast({ content: $t('toast.deletedPost'), type: 'success' })
      }
      await goto(communityLink(post.community), {
        replaceState: true,
        invalidateAll: true,
      })
    } catch (err) {
      // Thrown errors render inside the confirmation; a 401 from the live
      // session is already covered by the recovery prompt, so close quietly.
      if (isExpiredSessionError(err) && profile.sessionExpired) return
      throw err
    } finally {
      deleting = false
    }
  }

  function confirmDelete(): void {
    modal({
      title: $t('post.actions.more.delete'),
      body: $t('post.actions.more.deletePostConfirm'),
      actions: [
        action({
          content: $t('post.actions.more.delete'),
          action: handleDelete,
          type: 'danger',
          close: true,
        }),
        action({
          content: $t('common.cancel'),
          close: true,
        }),
      ],
    })
  }

  function createOnRefreshed(target: PostView) {
    return (item: PostRefreshResult): void => {
      if (item.kind === 'live') {
        if (item.post.uri === target.uri) {
          unavailablePosts.delete(target.uri)
          onPostRefreshed?.(target.uri, item.post)
        }
      } else {
        unavailablePosts.set(target.uri, item)
      }
    }
  }

  function postSubjectOf(
    item: PostRefreshResult,
  ): AdminActionStrongSubject | undefined {
    return item.kind === 'live'
      ? { kind: 'post', uri: item.post.uri, cid: item.post.cid }
      : undefined
  }

  function removePost(): void {
    const target = post
    const onRefreshed = createOnRefreshed(target)
    const onSettled = (
      outcome: RemovalSettledOutcome<PostRefreshResult>,
    ): void => {
      if (outcome.code === 'AppliedRefreshFailed') {
        unavailablePosts.set(target.uri, {
          kind: 'unavailable',
          reason: 'moderated',
          community: target.community,
          moderation: [],
        })
      } else {
        onRefreshed(outcome.item)
      }
      feeds.clear()
      const message =
        outcome.code === 'Applied'
          ? 'applied'
          : outcome.code === 'Unchanged'
            ? 'unchanged'
            : 'refreshFailed'
      toast({
        type: outcome.code === 'AppliedRefreshFailed' ? 'warning' : 'success',
        content: $t(`moderation.adminAction.remove.post.${message}`),
      })
    }
    openAdminAction<PostRefreshResult>({
      subject: { kind: 'post', uri: target.uri, cid: target.cid },
      mode: 'remove',
      refresh: createPostRefresh(coves()),
      subjectOf: postSubjectOf,
      onRefreshed,
      onSettled,
    })
  }

  function labelPost(): void {
    const target = post
    // The modal may re-read the post (ContentChanged) before the label lands;
    // a later failed re-read must keep that edited post, not the clicked one.
    let current = target
    const writeRefreshed = createOnRefreshed(target)
    const onRefreshed = (item: PostRefreshResult): void => {
      if (item.kind === 'live' && item.post.uri === target.uri) {
        current = item.post
      }
      writeRefreshed(item)
    }
    const onSettled = (
      outcome: LabelSettledOutcome<PostRefreshResult>,
    ): void => {
      let message: 'applied' | 'unchanged' | 'refreshFailed'
      let type: 'success' | 'warning'
      switch (outcome.code) {
        case 'Applied':
          onRefreshed(outcome.item)
          message = 'applied'
          type = 'success'
          break
        case 'Unchanged':
          onRefreshed(outcome.item)
          message = 'unchanged'
          type = 'success'
          break
        case 'AppliedRefreshFailed':
          onPostRefreshed?.(target.uri, {
            ...current,
            moderation: outcome.state.moderation,
            viewer: {
              saved: current.viewer?.saved ?? false,
              ...current.viewer,
              moderation: [],
            },
          })
          message = 'refreshFailed'
          type = 'warning'
          break
        default: {
          const exhaustive: never = outcome
          return exhaustive
        }
      }
      feeds.clear()
      toast({
        type,
        content: $t(`moderation.adminAction.label.post.${message}`),
      })
    }
    openAdminAction<PostRefreshResult>({
      mode: 'label',
      subject: { kind: 'post', uri: target.uri, cid: target.cid },
      refresh: createPostRefresh(coves()),
      subjectOf: postSubjectOf,
      onRefreshed,
      onSettled,
    })
  }

  function retractPostLabel(): void {
    const target = post
    // A recovery read can replace the clicked post before a final refresh fails.
    let current = target
    const writeRefreshed = createOnRefreshed(target)
    const onRefreshed = (item: PostRefreshResult): void => {
      if (item.kind === 'live' && item.post.uri === target.uri) {
        current = item.post
      }
      writeRefreshed(item)
    }
    const onSettled = (
      outcome: RetractSettledOutcome<PostRefreshResult>,
    ): void => {
      let message: 'applied' | 'unchanged' | 'refreshFailed'
      let type: 'success' | 'warning'
      switch (outcome.code) {
        case 'Applied':
          onRefreshed(outcome.item)
          message = 'applied'
          type = 'success'
          break
        case 'Unchanged':
          onRefreshed(outcome.item)
          message = 'unchanged'
          type = 'success'
          break
        case 'AppliedRefreshFailed':
          onPostRefreshed?.(target.uri, {
            ...current,
            moderation: outcome.state.moderation,
            viewer: {
              saved: current.viewer?.saved ?? false,
              ...current.viewer,
              moderation: [],
            },
          })
          message = 'refreshFailed'
          type = 'warning'
          break
        default: {
          const exhaustive: never = outcome
          return exhaustive
        }
      }
      feeds.clear()
      toast({
        type,
        content: $t(`moderation.adminAction.retract.post.${message}`),
      })
    }
    openAdminAction<PostRefreshResult>({
      mode: 'retract',
      subject: { kind: 'post', uri: target.uri, cid: target.cid },
      refresh: createPostRefresh(coves()),
      subjectOf: (item) =>
        postSubjectOf(item) ?? { kind: 'post', uri: target.uri },
      onRefreshed,
      onSettled,
    })
  }

  async function refreshVisibleFeed(): Promise<void> {
    try {
      await invalidateAll()
    } catch (error) {
      // The block is already durable. A failed refresh should not report the
      // moderation action itself as failed; the next navigation will reload it.
      log.warn('[PostActionsMenu] blocked content refresh failed', error)
    }
  }

  async function blockCommunity(): Promise<void> {
    const outcome = await setCommunityBlocked(post.community, true, coves())
    if (outcome.kind === 'pending') return
    if (outcome.kind === 'error') {
      if (isExpiredSessionError(outcome.error) && profile.sessionExpired) return
      toast({ content: errorMessage(outcome.error), type: 'error' })
      return
    }

    toast({ content: $t('toast.blockedCommunity'), type: 'success' })
    await refreshVisibleFeed()
  }

  async function blockAuthor(): Promise<void> {
    const outcome = await setUserBlocked(post.author, true, coves())
    if (outcome.kind === 'pending') return
    if (outcome.kind === 'error') {
      if (isExpiredSessionError(outcome.error) && profile.sessionExpired) return
      toast({ content: errorMessage(outcome.error), type: 'error' })
      return
    }

    toast({ content: $t('toast.blockUser'), type: 'success' })
    await refreshVisibleFeed()
  }
</script>

{#if profile.isAuthenticated}
  <MenuButton
    href="/create/post?crosspost={crosspostParam}"
    icon={ExternalLink}
  >
    {$t('post.actions.more.crosspost')}
  </MenuButton>
  {#if showBlockAccount || showBlockCommunity}
    <MenuDivider>{$t('moderation.menuSection.hide')}</MenuDivider>
  {/if}
  {#if showBlockAccount}
    <MenuButton
      onclick={blockAuthor}
      icon={UserRoundX}
      disabled={authorBlockPending}
      loading={authorBlockPending}
    >
      {$t('post.actions.more.blockAccount')}
    </MenuButton>
  {/if}
  {#if showBlockCommunity}
    <MenuButton
      onclick={blockCommunity}
      icon={Ban}
      disabled={communityBlockPending}
      loading={communityBlockPending}
    >
      {$t('post.actions.more.blockCommunity')}
    </MenuButton>
  {/if}
  <MenuDivider>{$t('moderation.menuSection.report')}</MenuDivider>
  <MenuButton onclick={() => report(post)} icon={Flag}>
    {$t('post.actions.more.reportPost')}
  </MenuButton>
  {#if profile.current?.did && profile.current.did === post.author.did}
    <MenuButton onclick={confirmDelete} color="danger-subtle" icon={Trash2}>
      {$t('post.actions.more.delete')}
    </MenuButton>
  {/if}
  {#if canRemove || canLabel || canRetractLabel}
    <MenuDivider>{$t('moderation.menuSection.admin')}</MenuDivider>
    {#if canLabel}
      <MenuButton onclick={labelPost} icon={Tag}>
        {$t('moderation.adminAction.label.menu')}
      </MenuButton>
    {/if}
    {#if canRetractLabel}
      <MenuButton onclick={retractPostLabel} icon={Tag}>
        {$t('moderation.adminAction.retract.menu')}
      </MenuButton>
    {/if}
    {#if canRemove}
      <MenuButton onclick={removePost} color="danger-subtle" icon={Trash2}>
        {$t('moderation.adminAction.remove.menu')}
      </MenuButton>
    {/if}
  {/if}
{/if}
