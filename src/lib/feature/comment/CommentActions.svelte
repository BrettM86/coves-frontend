<script lang="ts">
  import type {
    CommentView,
    ModerationView,
    PostView,
  } from '$lib/api/coves/types'
  import { coves } from '$lib/api/client.svelte'
  import { profile } from '$lib/app/state/auth.svelte'
  import { isExpiredSessionError } from '$lib/app/util/session-expired-error'
  import { t } from '$lib/app/state/i18n'
  import { settings } from '$lib/app/state/settings.svelte'
  import {
    communityActionKey,
    openAdminAction,
    openAuthorityChoice,
    openCommunityAction,
    report,
  } from '$lib/feature/moderation/moderation.svelte'
  import { markCommunityNsfw } from '$lib/feature/moderation/community-label-mark'
  import type {
    AdminActionRequest,
    CommunityBanRequest,
    CommunityContentRequest,
    CommunityLabelRequest,
    CommunitySettledOutcome,
    LabelSettledOutcome,
    RemovalSettledOutcome,
    RestoreSettledOutcome,
  } from '$lib/feature/moderation/moderation.svelte'
  import { requireSignIn } from '$lib/feature/auth/sign-in-prompt.svelte'
  import SaveButton from '$lib/feature/saves/SaveButton.svelte'
  import { renderedSaveSession } from '$lib/feature/saves/saves.svelte'
  import { feeds } from '$lib/feature/feeds/feed.svelte'
  import { userLabel } from '$lib/feature/user/helpers'
  import { commentLink, type PostLinkRef } from '$lib/feature/post'
  import type { DID } from '$lib/types/atproto'
  import {
    action,
    Button,
    Menu,
    MenuButton,
    MenuDivider,
    modal,
    toast,
  } from '$lib/ui/kit'
  import {
    CornerUpLeft,
    Ellipsis,
    Icon,
    Flag,
    Share,
    Pencil,
    Eye,
    EyeOff,
    Ban,
    Trash2,
    RotateCcw,
    UserRoundMinus,
  } from '$lib/ui/kit/icon'
  import {
    deletedContentPlaceholder,
    normalizeCommentView,
    type NormalizedCommentView,
  } from './comments.svelte'
  import { createCommentRefresh } from './comment-refresh'
  import { rereadWhileCommunityRecordLags } from '$lib/feature/moderation/community-record-catch-up'
  import {
    EMPTY_COMMENT_STATS,
    EMPTY_COMMENT_VIEWER,
    VoteButton,
  } from '$lib/feature/vote'

  interface Props {
    comment: CommentView
    /**
     * Post the comment belongs to, supplying the community and owner segments
     * of the permalink. When absent there is no addressable comment URL, so
     * the share action is hidden.
     */
    post?: PostLinkRef | PostView
    card?: boolean
    summary?: import('svelte').Snippet
    replying?: boolean
    disabled?: boolean
    onedit?: (comment: CommentView) => void
  }

  let {
    comment = $bindable(),
    post,
    card = false,
    summary,
    replying = $bindable(false),
    disabled = false,
    onedit,
  }: Props = $props()

  let shareUrl = $derived(
    post ? commentLink(post, comment.uri, comment.author) : undefined,
  )
  // A threaded menu may first open after the account changed.
  const viewerSession = renderedSaveSession() ?? null
  const root = $derived(post && 'cid' in post ? post : undefined)

  async function share() {
    if (!shareUrl) return
    try {
      const url = new URL(shareUrl, location.origin).toString()
      if (navigator.share) {
        await navigator.share({ url })
      } else {
        await navigator.clipboard.writeText(url)
        toast({ content: $t('toast.copied'), type: 'success' })
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return
      toast({
        content: err instanceof Error ? err.message : String(err),
        type: 'error',
      })
    }
  }

  let canRemove = $derived(
    comment.viewer?.moderation?.includes('remove') ?? false,
  )
  let canRestore = $derived(
    comment.viewer?.moderation?.includes('restore') ?? false,
  )
  let canLabel = $derived(
    comment.viewer?.moderation?.includes('label') ?? false,
  )
  let canRetractLabel = $derived(
    comment.viewer?.moderation?.includes('retract-label') ?? false,
  )
  let canCommunityRemove = $derived(
    comment.viewer?.communityModeration?.includes('remove') ?? false,
  )
  let canCommunityRestore = $derived(
    comment.viewer?.communityModeration?.includes('restore') ?? false,
  )
  let canBanAuthor = $derived(
    !!comment.author &&
      (comment.viewer?.communityModeration?.includes('ban-author') ?? false),
  )
  let canCommunityLabel = $derived(
    comment.viewer?.communityModeration?.includes('label') ?? false,
  )
  let canCommunityRetractLabel = $derived(
    comment.viewer?.communityModeration?.includes('retract-label') ?? false,
  )
  // An action both authorities list is one menu item that asks which to act as.
  let chooseRemove = $derived(canRemove && canCommunityRemove)
  let chooseRestore = $derived(canRestore && canCommunityRestore)
  let chooseLabel = $derived(canLabel && canCommunityLabel)
  let chooseRetract = $derived(canRetractLabel && canCommunityRetractLabel)
  let showModerationSection = $derived(
    chooseRemove || chooseRestore || chooseLabel || chooseRetract,
  )
  let showAdminSection = $derived(
    (canRemove && !chooseRemove) ||
      (canRestore && !chooseRestore) ||
      (canLabel && !chooseLabel) ||
      (canRetractLabel && !chooseRetract),
  )
  let showCommunitySection = $derived(
    (canCommunityRemove && !chooseRemove) ||
      (canCommunityRestore && !chooseRestore) ||
      (canCommunityLabel && !chooseLabel) ||
      (canCommunityRetractLabel && !chooseRetract) ||
      canBanAuthor,
  )

  async function deleteComment(): Promise<void> {
    if (!profile.current?.jwt) {
      // The recovery prompt already says this while the session is expired.
      if (profile.sessionExpired) return
      throw new Error($t('toast.sessionExpired'))
    }
    // Refresh can remove this bound tree slot while the request is pending.
    const target = comment
    try {
      await coves().deleteComment({ uri: target.uri })
    } catch (err) {
      // Thrown errors render inside the confirmation; a 401 from the live
      // session is already covered by the recovery prompt, so close quietly.
      if (isExpiredSessionError(err) && profile.sessionExpired) return
      throw err
    }
    target.isDeleted = true
    target.deletionReason = 'author'
    if (target.record) {
      target.record.content = deletedContentPlaceholder(target)
    }
  }

  function confirmDelete(): void {
    modal({
      title: $t('post.actions.more.delete'),
      body: $t('post.actions.more.deleteCommentConfirm'),
      actions: [
        action({
          content: $t('post.actions.more.delete'),
          action: deleteComment,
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

  function refreshedComment(target: CommentView): (item: CommentView) => void {
    return (item: CommentView): void => {
      if (comment.uri === target.uri && item.uri === target.uri) {
        comment = normalizeCommentView(item)
      }
    }
  }

  // The removed placeholder shown when the re-read after a removal failed.
  function locallyRemoved(
    target: CommentView,
    moderation: ModerationView,
    viewer: CommentView['viewer'],
  ): CommentView {
    return {
      ...target,
      record: null,
      embed: undefined,
      isDeleted: true,
      deletionReason: 'moderator',
      moderation,
      viewer,
    }
  }

  // The "reload to see it" row shown when the re-read after a restore failed.
  function locallyRestored(
    target: CommentView,
    moderation: ModerationView | undefined,
    viewer: CommentView['viewer'],
  ): NormalizedCommentView {
    // The tombstone's author is the real DID; drop it until a re-read.
    return {
      ...normalizeCommentView(target),
      author: undefined,
      localState: 'RestoredAwaitingRefresh',
      moderation,
      viewer,
    }
  }

  function adminRemoveRequest(): AdminActionRequest<CommentView> {
    const target = comment
    const onRefreshed = refreshedComment(target)
    const onSettled = (outcome: RemovalSettledOutcome<CommentView>): void => {
      // The post page serves its comments from this cache; drop it so a
      // revisit shows the removal.
      feeds.clear()
      if (outcome.code === 'AppliedRefreshFailed') {
        onRefreshed(
          locallyRemoved(target, outcome.state.moderation, {
            ...target.viewer,
            moderation: [],
          }),
        )
      } else {
        onRefreshed(outcome.item)
      }
      const message =
        outcome.code === 'Applied'
          ? 'applied'
          : outcome.code === 'Unchanged'
            ? 'unchanged'
            : 'refreshFailed'
      toast({
        type: outcome.code === 'AppliedRefreshFailed' ? 'warning' : 'success',
        content: $t(`moderation.adminAction.remove.comment.${message}`),
      })
    }
    return {
      subject: { kind: 'comment', uri: target.uri, cid: target.cid },
      mode: 'remove',
      refresh: createCommentRefresh(coves(), target.post.uri),
      subjectOf: (item: CommentView) => ({
        kind: 'comment',
        uri: item.uri,
        cid: item.cid,
      }),
      onRefreshed,
      onSettled,
    }
  }

  // A re-read placeholder still removed by the community: the admin restore
  // result reports `clear` even then, so only the re-read can tell.
  function stillRemovedByCommunity(item: CommentView): boolean {
    return (
      item.isDeleted === true &&
      item.deletionReason === 'moderator' &&
      (item.viewer?.communityModeration?.includes('restore') ?? false)
    )
  }

  function adminLabelRequest(
    mode: 'label' | 'retract',
  ): AdminActionRequest<CommentView> {
    const target = comment
    const onRefreshed = refreshedComment(target)
    // Label and retract settle with the same outcomes.
    const onSettled = (outcome: LabelSettledOutcome<CommentView>): void => {
      // The post page serves its comments from this cache; drop it so a
      // revisit shows the label change.
      feeds.clear()
      if (outcome.code === 'AppliedRefreshFailed') {
        // Base on the current row: a mid-modal re-read may have replaced it.
        onRefreshed({
          ...comment,
          moderation: outcome.state.moderation,
          viewer: { ...comment.viewer, moderation: [] },
        })
      } else {
        onRefreshed(outcome.item)
      }
      const message =
        outcome.code === 'Applied'
          ? 'applied'
          : outcome.code === 'Unchanged'
            ? 'unchanged'
            : 'refreshFailed'
      toast({
        type: outcome.code === 'AppliedRefreshFailed' ? 'warning' : 'success',
        content: $t(`moderation.adminAction.${mode}.comment.${message}`),
      })
    }
    const request = {
      subject: {
        kind: 'comment' as const,
        uri: target.uri,
        cid: target.cid,
      },
      refresh: createCommentRefresh(coves(), target.post.uri),
      onRefreshed,
      onSettled,
    }
    const subjectOf = (item: CommentView) => ({
      kind: 'comment' as const,
      uri: item.uri,
      cid: item.cid,
    })
    return mode === 'label'
      ? {
          mode: 'label',
          ...request,
          // A deleted comment has no version left to label.
          subjectOf: (item: CommentView) =>
            !item.isDeleted && item.record ? subjectOf(item) : undefined,
        }
      : { mode: 'retract', ...request, subjectOf }
  }

  function adminRestoreRequest(): AdminActionRequest<CommentView> {
    const target = comment
    const onRefreshed = refreshedComment(target)
    const onSettled = (outcome: RestoreSettledOutcome<CommentView>): void => {
      // The post page serves its comments from this cache; drop it so a
      // revisit shows the restore.
      feeds.clear()
      switch (outcome.code) {
        case 'Applied':
        case 'Unchanged':
          onRefreshed(outcome.item)
          if (outcome.item.isDeleted) {
            toast({
              type: 'warning',
              content: $t(
                stillRemovedByCommunity(outcome.item)
                  ? 'moderation.authorityChoice.stillRemoved.byCommunity'
                  : 'moderation.adminAction.restore.comment.stillUnavailable',
              ),
            })
            break
          }
          toast({
            type: 'success',
            content: $t(
              `moderation.adminAction.restore.comment.${outcome.code === 'Applied' ? 'applied' : 'unchanged'}`,
            ),
          })
          break
        case 'RestoredStillUnavailable':
          // Without a re-read, rebuild the placeholder from the server state,
          // based on the current row (a mid-modal re-read may have replaced
          // the pre-modal target) so no stale removal text survives. A
          // deleted record reads as an author deletion even if a removal
          // also applies, since the record itself is gone.
          onRefreshed(
            outcome.item ?? {
              ...comment,
              record: null,
              embed: undefined,
              isDeleted: true,
              deletionReason:
                outcome.result.state.recordState === 'deleted'
                  ? 'author'
                  : 'moderator',
              moderation: outcome.result.state.moderation,
              viewer: { ...comment.viewer, moderation: [] },
            },
          )
          toast({
            type: 'warning',
            content: $t(
              outcome.item && stillRemovedByCommunity(outcome.item)
                ? 'moderation.authorityChoice.stillRemoved.byCommunity'
                : 'moderation.adminAction.restore.comment.stillUnavailable',
            ),
          })
          break
        case 'AppliedRefreshFailed':
          if (comment.uri === target.uri) {
            comment = locallyRestored(target, outcome.state.moderation, {
              ...target.viewer,
              moderation: [],
            })
          }
          toast({
            type: 'warning',
            content: $t('moderation.adminAction.restore.comment.refreshFailed'),
          })
          break
        default: {
          const unhandled: never = outcome
          throw new Error('Unhandled restore outcome', { cause: unhandled })
        }
      }
    }
    return {
      mode: 'restore',
      subject: { kind: 'comment', uri: target.uri },
      // An instance restore deletes a hosted community's removal record in an
      // outbox attempted just after it returns (a failed attempt waits for the
      // two-minute sweep); re-read briefly in case the first attempt lands.
      refresh: rereadWhileCommunityRecordLags(
        createCommentRefresh(coves(), target.post.uri),
        stillRemovedByCommunity,
      ),
      subjectOf: (item: CommentView) =>
        !item.isDeleted && item.record
          ? { kind: 'comment', uri: item.uri, cid: item.cid }
          : { kind: 'comment', uri: item.uri },
      onRefreshed,
      onSettled,
    }
  }

  function communityRequest<
    Mode extends 'remove' | 'restore' | 'retract-label',
  >(mode: Mode): CommunityContentRequest<CommentView, Mode> {
    const target = comment
    const key = communityActionKey(mode)
    const onRefreshed = refreshedComment(target)
    // Until a re-read, neither authority's tokens are known to still apply.
    const viewer = { ...target.viewer, moderation: [], communityModeration: [] }
    const onSettled = (outcome: CommunitySettledOutcome<CommentView>): void => {
      // The post page serves its comments from this cache; drop it so a
      // revisit shows the change.
      feeds.clear()
      if (outcome.code !== 'AppliedRefreshFailed') {
        onRefreshed(outcome.item)
      } else if (mode === 'remove') {
        onRefreshed(locallyRemoved(target, { state: 'removed' }, viewer))
      } else if (mode === 'retract-label') {
        // Base on the current row, whose viewer may have changed (a vote)
        // while the dialog was open; its labels and tokens are stale until a
        // re-read.
        onRefreshed({
          ...comment,
          viewer: {
            ...comment.viewer,
            moderation: [],
            communityModeration: [],
          },
        })
      } else if (comment.uri === target.uri) {
        comment = locallyRestored(target, target.moderation, viewer)
      }
      if (
        mode === 'restore' &&
        outcome.code !== 'AppliedRefreshFailed' &&
        outcome.item.isDeleted
      ) {
        // The re-read says why: an admin removal lists the admin restore.
        toast({
          type: 'warning',
          content: $t(
            outcome.item.deletionReason === 'moderator' &&
              outcome.item.viewer?.moderation?.includes('restore')
              ? 'moderation.authorityChoice.stillRemoved.byAdmin'
              : 'moderation.adminAction.restore.comment.stillUnavailable',
          ),
        })
        return
      }
      const message =
        outcome.code === 'Applied'
          ? 'applied'
          : outcome.code === 'AlreadyApplied'
            ? 'alreadyApplied'
            : 'refreshFailed'
      toast({
        type: outcome.code === 'AppliedRefreshFailed' ? 'warning' : 'success',
        content: $t(`moderation.communityAction.${key}.comment.${message}`),
      })
    }
    return {
      authority: 'community',
      mode,
      subject: { kind: 'comment', uri: target.uri },
      refresh: createCommentRefresh(coves(), target.post.uri),
      onRefreshed,
      onSettled,
    }
  }

  function communityLabelRequest(): Omit<
    CommunityLabelRequest<CommentView>,
    'submission' | 'outcome'
  > {
    const target = comment
    const onRefreshed = refreshedComment(target)
    const onSettled = (outcome: CommunitySettledOutcome<CommentView>): void => {
      // The post page serves its comments and their labels from this cache;
      // drop it so a revisit shows the mark.
      feeds.clear()
      if (outcome.code === 'AppliedRefreshFailed') {
        // Until a re-read, neither authority's tokens are known to apply.
        onRefreshed({
          ...comment,
          viewer: {
            ...comment.viewer,
            moderation: [],
            communityModeration: [],
          },
        })
        toast({
          type: 'warning',
          content: $t('moderation.communityAction.label.comment.refreshFailed'),
        })
        return
      }
      onRefreshed(outcome.item)
      toast({
        type: 'success',
        content: $t(
          `moderation.communityAction.label.comment.${outcome.code === 'Applied' ? 'applied' : 'alreadyApplied'}`,
        ),
      })
    }
    // A removed or deleted comment has no version left to mark.
    const live = (item: CommentView): boolean =>
      !item.isDeleted && !!item.record
    return {
      authority: 'community',
      mode: 'label',
      subject: { kind: 'comment', uri: target.uri, cid: target.cid },
      subjectOf: (item) =>
        live(item)
          ? { kind: 'comment', uri: item.uri, cid: item.cid }
          : undefined,
      textOf: (item) => (live(item) ? item.record?.content : undefined),
      refresh: createCommentRefresh(coves(), target.post.uri),
      onRefreshed,
      onSettled,
    }
  }

  // The ban is in the post's community, which only the post names.
  function banAuthorRequest(): CommunityBanRequest<CommentView> | undefined {
    const target = comment
    const author = target.author
    if (!author || !post) return undefined
    const onRefreshed = refreshedComment(target)
    const handle = author.handle
    const account = userLabel(author)
    const onSettled = (outcome: CommunitySettledOutcome<CommentView>): void => {
      // The post page serves its comments and their viewer tokens from this
      // cache; drop it so a revisit shows the change.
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
        did: author.did,
        handle,
        community: post.community.did as DID,
      },
      subject: { kind: 'comment', uri: target.uri },
      refresh: createCommentRefresh(coves(), target.post.uri),
      onRefreshed,
      onSettled,
    }
  }

  function banAuthor(): void {
    const request = banAuthorRequest()
    if (request) openCommunityAction(request)
  }

  function chooseAuthority(
    mode: 'remove' | 'restore' | 'label' | 'retract',
  ): void {
    openAuthorityChoice({
      authority: 'choice',
      // The role lookup needs the community; without the post it is unknown.
      ...(post ? { community: post.community.did as DID } : {}),
      ...(mode === 'remove'
        ? {
            admin: adminRemoveRequest(),
            communityAction: communityRequest('remove'),
          }
        : mode === 'restore'
          ? {
              admin: adminRestoreRequest(),
              communityAction: communityRequest('restore'),
            }
          : mode === 'label'
            ? {
                admin: adminLabelRequest('label'),
                communityAction: communityLabelRequest(),
              }
            : {
                admin: adminLabelRequest('retract'),
                communityAction: communityRequest('retract-label'),
              }),
    })
  }
</script>

<div
  class={[
    'flex flex-wrap items-center gap-1 w-full text-muted',
    settings.posts.reverseActions && 'flex-row-reverse',
  ]}
>
  <!-- A deleted or removed comment takes no votes and no replies. -->
  {#if summary}
    {@render summary()}
  {:else if !comment.isDeleted}
    <VoteButton
      uri={comment.uri}
      cid={comment.cid}
      bind:stats={comment.stats}
      bind:viewer={comment.viewer}
      emptyStats={EMPTY_COMMENT_STATS}
      emptyViewer={EMPTY_COMMENT_VIEWER}
      variant="comment"
    />
    <!-- After the votes, as the post action bar puts comments. -->
    <Button
      color="tertiary"
      rounding="lg"
      size="sm"
      class="text-muted gap-1! px-2!"
      onclick={() => {
        if (requireSignIn()) replying = !replying
      }}
      disabled={disabled || profile.sessionExpired}
      icon={CornerUpLeft}
    >
      {$t('comment.reply')}
    </Button>
  {/if}
  <div
    class={[
      'flex shrink-0 items-center',
      settings.posts.reverseActions ? 'me-auto' : 'ms-auto',
    ]}
  >
    {@render moreMenu()}
    {#if !comment.isDeleted}
      {#if shareUrl}
        <Button
          title={$t('post.actions.more.share')}
          onclick={share}
          color="tertiary"
          rounding="lg"
          size="custom"
          class="size-9 text-muted"
        >
          <Icon src={Share} size="18" />
        </Button>
      {/if}
      <SaveButton
        subject={comment.uri}
        viewer={comment.viewer}
        {comment}
        post={root}
        {viewerSession}
      />
    {/if}
  </div>
</div>

{#snippet moreMenu()}
  <Menu placement="bottom-end">
    {#snippet target(attachment)}
      <Button
        {@attach attachment}
        title={$t('comment.actions.label')}
        color="tertiary"
        rounding="lg"
        size="custom"
        class="size-9 text-muted"
      >
        <Icon src={Ellipsis} size="18" />
      </Button>
    {/snippet}
    {#if !card && shareUrl}
      <MenuButton onclick={share} icon={Share}>
        {$t('post.actions.more.share')}
      </MenuButton>
    {/if}
    {#if !card && !comment.isDeleted}
      <SaveButton
        menu
        subject={comment.uri}
        viewer={comment.viewer}
        {comment}
        post={root}
        {viewerSession}
      />
    {/if}
    {#if summary && shareUrl}
      <MenuButton href={shareUrl} icon={CornerUpLeft}>
        {$t('comment.permalink.context')}
      </MenuButton>
    {/if}
    {#if !summary && profile.current?.jwt}
      <!-- `author` is absent on deleted-comment tombstones, so `?.` keeps
           the identity check from throwing (and correctly hides edit/delete
           for tombstones — there is no author to match). -->
      {#if profile.current?.did && profile.current.did === comment.author?.did}
        <MenuButton
          disabled={comment.isDeleted}
          onclick={() => onedit?.(comment)}
          icon={Pencil}
        >
          {$t('post.actions.more.edit')}
        </MenuButton>
      {/if}
      {#if profile.current?.did && profile.current.did === comment.author?.did}
        <MenuButton
          disabled={comment.isDeleted}
          color="danger-subtle"
          onclick={confirmDelete}
          icon={Trash2}
        >
          {$t('post.actions.more.delete')}
        </MenuButton>
      {/if}
    {/if}
    <MenuDivider>{$t('moderation.menuSection.report')}</MenuDivider>
    <MenuButton
      onclick={() => {
        if (requireSignIn()) report(comment)
      }}
      icon={Flag}
    >
      {$t('moderation.report')}
    </MenuButton>
    {#if !summary && profile.current?.jwt}
      {#if showModerationSection}
        <MenuDivider>{$t('moderation.menuSection.moderation')}</MenuDivider>
        {#if chooseLabel}
          <MenuButton onclick={() => chooseAuthority('label')} icon={EyeOff}>
            {$t('moderation.adminAction.label.menu')}
          </MenuButton>
        {/if}
        {#if chooseRetract}
          <MenuButton onclick={() => chooseAuthority('retract')} icon={Eye}>
            {$t('moderation.adminAction.retract.menu')}
          </MenuButton>
        {/if}
        {#if chooseRemove}
          <MenuButton
            onclick={() => chooseAuthority('remove')}
            color="danger-subtle"
            icon={Ban}
          >
            {$t('moderation.communityAction.remove.menu')}
          </MenuButton>
        {/if}
        {#if chooseRestore}
          <MenuButton
            onclick={() => chooseAuthority('restore')}
            icon={RotateCcw}
          >
            {$t('moderation.communityAction.restore.menu')}
          </MenuButton>
        {/if}
      {/if}
      {#if showAdminSection}
        <MenuDivider>{$t('moderation.menuSection.admin')}</MenuDivider>
        {#if canLabel && !chooseLabel}
          <MenuButton
            onclick={() => openAdminAction(adminLabelRequest('label'))}
            icon={EyeOff}
          >
            {$t('moderation.adminAction.label.menu')}
          </MenuButton>
        {/if}
        {#if canRetractLabel && !chooseRetract}
          <MenuButton
            onclick={() => openAdminAction(adminLabelRequest('retract'))}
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
        {#if canRestore && !chooseRestore}
          <MenuButton
            onclick={() => openAdminAction(adminRestoreRequest())}
            icon={RotateCcw}
          >
            {$t('moderation.adminAction.restore.menu')}
          </MenuButton>
        {/if}
      {/if}
      {#if showCommunitySection}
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
            onclick={() =>
              openCommunityAction(communityRequest('retract-label'))}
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
        {#if canCommunityRestore && !chooseRestore}
          <MenuButton
            onclick={() => openCommunityAction(communityRequest('restore'))}
            icon={RotateCcw}
          >
            {$t('moderation.communityAction.restore.menu')}
          </MenuButton>
        {/if}
        {#if canBanAuthor}
          <!-- Without the post the community, and so the ban, is unknown. -->
          <MenuButton
            onclick={banAuthor}
            color="danger-subtle"
            icon={UserRoundMinus}
            disabled={!post}
          >
            {$t('moderation.communityAction.ban.menu')}
          </MenuButton>
        {/if}
      {/if}
    {/if}
  </Menu>
{/snippet}
