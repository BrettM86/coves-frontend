<script lang="ts">
  import { goto, invalidateAll } from '$app/navigation'
  import { page } from '$app/state'
  import type { AtUri, PostView } from '$lib/api/coves/types'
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
    communityActionKey,
    openAdminAction,
    openAuthorityChoice,
    openCommunityAction,
    report,
  } from '$lib/feature/moderation/moderation.svelte'
  import type { AdminActionStrongSubject } from '$lib/feature/moderation/admin-action'
  import { markCommunityNsfw } from '$lib/feature/moderation/community-label-mark'
  import type {
    AdminActionRequest,
    CommunityBanRequest,
    CommunityContentRequest,
    CommunityLabelRequest,
    CommunitySettledOutcome,
    LabelSettledOutcome,
    RemovalSettledOutcome,
    RetractSettledOutcome,
  } from '$lib/feature/moderation/moderation.svelte'
  import { requireSignIn } from '$lib/feature/auth/sign-in-prompt.svelte'
  import { feeds } from '$lib/feature/feeds/feed.svelte'
  import { userLabel } from '$lib/feature/user/helpers'
  import { createPostRefresh, type PostRefreshResult } from '../post-refresh'
  import { communityRestoreToast } from '../post-restore'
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
    Eye,
    EyeOff,
    Trash2,
    RotateCcw,
    UserRoundMinus,
    UserRoundX,
  } from '$lib/ui/kit/icon'
  interface Props {
    post: PostView
    onPostRefreshed?: (targetUri: string, refreshed: PostView) => void
    onPostRestored?: (targetUri: AtUri, restored: PostView) => void
  }

  let { post, onPostRefreshed, onPostRestored }: Props = $props()

  // A guest sees the block and report items, which open the sign-in prompt.
  // Block state left from an earlier session does not apply to them. An
  // expired session keeps its last-known state.
  let signedIn = $derived(profile.isAuthenticated)
  let guest = $derived(!signedIn && !profile.sessionExpired)
  let communityBlockPending = $derived(
    !guest && isCommunityBlockPending(post.community),
  )
  let authorBlockPending = $derived(!guest && isUserBlockPending(post.author))
  let showBlockAccount = $derived(
    guest ||
      (profile.current.did !== post.author.did && !isUserBlocked(post.author)),
  )
  let showBlockCommunity = $derived(
    guest || !isCommunityBlocked(post.community),
  )
  let canRemove = $derived(post.viewer?.moderation?.includes('remove') ?? false)
  let canLabel = $derived(post.viewer?.moderation?.includes('label') ?? false)
  let canRetractLabel = $derived(
    post.viewer?.moderation?.includes('retract-label') ?? false,
  )
  let canCommunityRemove = $derived(
    post.viewer?.communityModeration?.includes('remove') ?? false,
  )
  let canCommunityRestore = $derived(
    post.viewer?.communityModeration?.includes('restore') ?? false,
  )
  let canBanAuthor = $derived(
    post.viewer?.communityModeration?.includes('ban-author') ?? false,
  )
  let canCommunityLabel = $derived(
    post.viewer?.communityModeration?.includes('label') ?? false,
  )
  let canCommunityRetractLabel = $derived(
    post.viewer?.communityModeration?.includes('retract-label') ?? false,
  )
  // An action listed by both authorities is one item that asks which to act as.
  let chooseRemove = $derived(canRemove && canCommunityRemove)
  let chooseLabel = $derived(canLabel && canCommunityLabel)
  let chooseRetract = $derived(canRetractLabel && canCommunityRetractLabel)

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

  function adminRemoveRequest(): AdminActionRequest<PostRefreshResult> {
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
    return {
      subject: { kind: 'post', uri: target.uri, cid: target.cid },
      mode: 'remove',
      refresh: createPostRefresh(coves()),
      subjectOf: postSubjectOf,
      onRefreshed,
      onSettled,
    }
  }

  function adminLabelRequest(): Extract<
    AdminActionRequest<PostRefreshResult>,
    { mode: 'label' }
  > {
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
    return {
      mode: 'label',
      subject: { kind: 'post', uri: target.uri, cid: target.cid },
      refresh: createPostRefresh(coves()),
      subjectOf: postSubjectOf,
      onRefreshed,
      onSettled,
    }
  }

  function adminRetractRequest(): Extract<
    AdminActionRequest<PostRefreshResult>,
    { mode: 'retract' }
  > {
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
    return {
      mode: 'retract',
      subject: { kind: 'post', uri: target.uri, cid: target.cid },
      refresh: createPostRefresh(coves()),
      subjectOf: (item) =>
        postSubjectOf(item) ?? { kind: 'post', uri: target.uri },
      onRefreshed,
      onSettled,
    }
  }

  function communityRequest<
    Mode extends 'remove' | 'restore' | 'retract-label',
  >(mode: Mode): CommunityContentRequest<PostRefreshResult, Mode> {
    const target = post
    const key = communityActionKey(mode)
    const onRefreshed = createOnRefreshed(target)
    const onSettled = (
      outcome: CommunitySettledOutcome<PostRefreshResult>,
    ): void => {
      // Feeds serve this post from their cache; drop it so a revisit shows
      // the change.
      feeds.clear()
      if (outcome.code === 'AppliedRefreshFailed') {
        if (mode === 'remove') {
          unavailablePosts.set(target.uri, {
            kind: 'unavailable',
            reason: 'removed',
          })
        } else {
          // Until a re-read, neither authority's tokens are known to apply.
          onPostRefreshed?.(target.uri, {
            ...target,
            viewer: {
              saved: target.viewer?.saved ?? false,
              ...target.viewer,
              moderation: [],
              communityModeration: [],
            },
          })
        }
        toast({
          type: 'warning',
          content: $t(`moderation.communityAction.${key}.post.refreshFailed`),
        })
        return
      }
      if (
        mode === 'restore' &&
        onPostRestored &&
        outcome.item.kind === 'live' &&
        outcome.item.post.uri === target.uri
      ) {
        unavailablePosts.delete(target.uri)
        onPostRestored(target.uri, outcome.item.post)
      } else {
        onRefreshed(outcome.item)
      }
      toast(
        mode === 'restore'
          ? communityRestoreToast(outcome)
          : {
              type: 'success',
              content: $t(
                `moderation.communityAction.${key}.post.${outcome.code === 'Applied' ? 'applied' : 'alreadyApplied'}`,
              ),
            },
      )
    }
    return {
      authority: 'community',
      mode,
      subject: { kind: 'post', uri: target.uri },
      refresh: createPostRefresh(coves()),
      onRefreshed,
      onSettled,
    }
  }

  function communityLabelRequest(): Omit<
    CommunityLabelRequest<PostRefreshResult>,
    'submission' | 'outcome'
  > {
    const target = post
    // The dialog may re-read the post (ContentChanged) before the mark lands;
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
      outcome: CommunitySettledOutcome<PostRefreshResult>,
    ): void => {
      // Feeds serve this post and its labels from their cache; drop it so a
      // revisit shows the mark.
      feeds.clear()
      if (outcome.code === 'AppliedRefreshFailed') {
        // Until a re-read, neither authority's tokens are known to apply.
        onPostRefreshed?.(target.uri, {
          ...current,
          viewer: {
            saved: current.viewer?.saved ?? false,
            ...current.viewer,
            moderation: [],
            communityModeration: [],
          },
        })
        toast({
          type: 'warning',
          content: $t('moderation.communityAction.label.post.refreshFailed'),
        })
        return
      }
      onRefreshed(outcome.item)
      toast({
        type: 'success',
        content: $t(
          `moderation.communityAction.label.post.${outcome.code === 'Applied' ? 'applied' : 'alreadyApplied'}`,
        ),
      })
    }
    return {
      authority: 'community',
      mode: 'label',
      subject: { kind: 'post', uri: target.uri, cid: target.cid },
      subjectOf: (item) =>
        item.kind === 'live'
          ? { kind: 'post', uri: item.post.uri, cid: item.post.cid }
          : undefined,
      textOf: (item) =>
        item.kind === 'live'
          ? [item.post.record?.title, item.post.record?.content]
              .filter(Boolean)
              .join('\n\n')
          : undefined,
      refresh: createPostRefresh(coves()),
      onRefreshed,
      onSettled,
    }
  }

  function banAuthorRequest(): CommunityBanRequest<PostRefreshResult> {
    const target = post
    const onRefreshed = createOnRefreshed(target)
    const handle = target.author.handle
    const account = userLabel(target.author)
    const onSettled = (
      outcome: CommunitySettledOutcome<PostRefreshResult>,
    ): void => {
      // Feeds serve this post and its viewer tokens from their cache; drop it
      // so a revisit shows the change.
      feeds.clear()
      if (outcome.code === 'AppliedRefreshFailed') {
        toast({
          type: 'warning',
          content: $t('moderation.communityAction.ban.refreshFailed', {
            account,
          }),
        })
        return
      }
      onRefreshed(outcome.item)
      toast(
        outcome.code === 'Applied'
          ? {
              type: 'success',
              content: $t('moderation.communityAction.ban.applied', {
                account,
              }),
            }
          : {
              type: 'info',
              content: $t('moderation.communityAction.ban.alreadyApplied', {
                account,
              }),
            },
      )
    }
    return {
      authority: 'community',
      mode: 'ban',
      account: {
        did: target.author.did,
        handle,
        community: target.community.did,
      },
      subject: { kind: 'post', uri: target.uri },
      refresh: createPostRefresh(coves()),
      onRefreshed,
      onSettled,
    }
  }

  function chooseRemoveAuthority(): void {
    openAuthorityChoice<PostRefreshResult>({
      authority: 'choice',
      community: post.community.did,
      admin: adminRemoveRequest(),
      communityAction: communityRequest('remove'),
    })
  }

  function chooseLabelAuthority(): void {
    openAuthorityChoice<PostRefreshResult>({
      authority: 'choice',
      community: post.community.did,
      admin: adminLabelRequest(),
      communityAction: communityLabelRequest(),
    })
  }

  function chooseRetractAuthority(): void {
    openAuthorityChoice<PostRefreshResult>({
      authority: 'choice',
      community: post.community.did,
      admin: adminRetractRequest(),
      communityAction: communityRequest('retract-label'),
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
    if (!requireSignIn()) return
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
    if (!requireSignIn()) return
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

{#if signedIn}
  <MenuButton
    href="/create/post?crosspost={crosspostParam}"
    icon={ExternalLink}
  >
    {$t('post.actions.more.crosspost')}
  </MenuButton>
{/if}
{#if signedIn && (showBlockAccount || showBlockCommunity)}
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
<MenuButton
  onclick={() => {
    if (requireSignIn()) report(post)
  }}
  icon={Flag}
>
  {$t('post.actions.more.reportPost')}
</MenuButton>
{#if signedIn}
  {#if profile.current?.did && profile.current.did === post.author.did}
    <MenuButton onclick={confirmDelete} color="danger-subtle" icon={Trash2}>
      {$t('post.actions.more.delete')}
    </MenuButton>
  {/if}
  {#if chooseRemove || chooseLabel || chooseRetract}
    <MenuDivider>{$t('moderation.menuSection.moderation')}</MenuDivider>
    {#if chooseLabel}
      <MenuButton onclick={chooseLabelAuthority} icon={EyeOff}>
        {$t('moderation.adminAction.label.menu')}
      </MenuButton>
    {/if}
    {#if chooseRetract}
      <MenuButton onclick={chooseRetractAuthority} icon={Eye}>
        {$t('moderation.adminAction.retract.menu')}
      </MenuButton>
    {/if}
    {#if chooseRemove}
      <MenuButton
        onclick={chooseRemoveAuthority}
        color="danger-subtle"
        icon={Ban}
      >
        {$t('moderation.communityAction.remove.menu')}
      </MenuButton>
    {/if}
  {/if}
  {#if (canRemove && !chooseRemove) || (canLabel && !chooseLabel) || (canRetractLabel && !chooseRetract)}
    <MenuDivider>{$t('moderation.menuSection.admin')}</MenuDivider>
    {#if canLabel && !chooseLabel}
      <MenuButton
        onclick={() => openAdminAction(adminLabelRequest())}
        icon={EyeOff}
      >
        {$t('moderation.adminAction.label.menu')}
      </MenuButton>
    {/if}
    {#if canRetractLabel && !chooseRetract}
      <MenuButton
        onclick={() => openAdminAction(adminRetractRequest())}
        icon={Eye}
      >
        {$t('moderation.adminAction.retract.menu')}
      </MenuButton>
    {/if}
    {#if canRemove && !chooseRemove}
      <MenuButton
        onclick={() => openAdminAction(adminRemoveRequest())}
        color="danger-subtle"
        icon={Ban}
      >
        {$t('moderation.adminAction.remove.menu')}
      </MenuButton>
    {/if}
  {/if}
  {#if (canCommunityRemove && !chooseRemove) || canCommunityRestore || (canCommunityLabel && !chooseLabel) || (canCommunityRetractLabel && !chooseRetract) || canBanAuthor}
    <MenuDivider>{$t('moderation.menuSection.community')}</MenuDivider>
    {#if canCommunityLabel && !chooseLabel}
      <MenuButton
        onclick={() => markCommunityNsfw(communityLabelRequest())}
        icon={EyeOff}
      >
        {$t('moderation.communityAction.label.menu')}
      </MenuButton>
    {/if}
    {#if canCommunityRetractLabel && !chooseRetract}
      <MenuButton
        onclick={() => openCommunityAction(communityRequest('retract-label'))}
        icon={Eye}
      >
        {$t('moderation.communityAction.retractLabel.menu')}
      </MenuButton>
    {/if}
    {#if canCommunityRemove && !chooseRemove}
      <MenuButton
        onclick={() => openCommunityAction(communityRequest('remove'))}
        color="danger-subtle"
        icon={Ban}
      >
        {$t('moderation.communityAction.remove.menu')}
      </MenuButton>
    {/if}
    {#if canCommunityRestore}
      <MenuButton
        onclick={() => openCommunityAction(communityRequest('restore'))}
        icon={RotateCcw}
      >
        {$t('moderation.communityAction.restore.menu')}
      </MenuButton>
    {/if}
    {#if canBanAuthor}
      <MenuButton
        onclick={() => openCommunityAction(banAuthorRequest())}
        color="danger-subtle"
        icon={UserRoundMinus}
      >
        {$t('moderation.communityAction.ban.menu')}
      </MenuButton>
    {/if}
  {/if}
{/if}
