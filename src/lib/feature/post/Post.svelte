<script lang="ts">
  import type { AtUri, PostView } from '$lib/api/coves/types'
  import { type View, settings } from '$lib/app/state/settings.svelte'
  import { publishedToDate } from '$lib/ui/util/date'
  import type { ClassValue } from 'svelte/elements'
  import {
    PostActions,
    PostBody,
    PostMedia,
    PostMediaCompact,
    PostMeta,
  } from '.'
  import { gifBlobCids } from './media/gif'
  import LinkCard from './LinkCard.svelte'
  import {
    bestImageURL,
    embedImages,
    extractEmbedThumbnail,
    extractEmbedTitle,
    extractEmbedUrl,
    galleryEmbed,
    mediaType,
    postTextFallback,
  } from './helpers'
  import { imageLayout } from '$lib/feature/richtext/image-layout'
  import { previewText } from '$lib/feature/richtext/preview-text'
  import { titleDuplicatesBlueskyEmbed } from './media/bluesky-card'
  import { type MetaTag, parseTags } from './tags'
  import { isSensitivePost } from './content-labels'
  import { COMPACT_THUMBNAIL_SIZE } from './media/thumbnail'
  import { Badge, Button } from '$lib/ui/kit'
  import { Icon, Info } from '$lib/ui/kit/icon'
  import { t } from '$lib/app/state/i18n'
  import { communityDisplayName } from '$lib/feature/community/helpers'
  import { unavailablePosts } from './unavailable-posts.svelte'
  import type { PostRefreshResult, UnavailablePostResult } from './post-refresh'
  import {
    openTombstoneRestore,
    tombstoneRestoreAuthority,
  } from './post-restore'
  import PostRestoreMenu from './PostRestoreMenu.svelte'
  import CommunityRemovalNotice from './CommunityRemovalNotice.svelte'
  import LabelAttribution from '$lib/feature/moderation/LabelAttribution.svelte'

  interface Props {
    post: PostView
    expandBody?: boolean
    actions?: boolean
    hideCommunity?: boolean
    pinned?: boolean
    view?: View
    style?: string
    class?: ClassValue
    extraBadges?: import('svelte').Snippet
    navigation?: import('svelte').Snippet
    /** Load this post's image first: it is likely the largest paint. */
    priority?: boolean
    onPostRefreshed?: (targetUri: string, refreshed: PostView) => void
    /**
     * A live post restored from its menu. The post page reads its thread
     * again; without it the restore lands like any other refresh.
     */
    onPostRestored?: (targetUri: AtUri, restored: PostView) => void
  }

  let {
    post = $bindable(),
    expandBody = false,
    actions = true,
    hideCommunity = false,
    pinned = false,
    view = settings.view,
    style = '',
    class: clazz = '',
    extraBadges: additionalBadges,
    navigation,
    priority = false,
    onPostRefreshed,
    onPostRestored,
  }: Props = $props()

  let unavailable = $derived(unavailablePosts.get(post.uri))
  let unavailableDescriptionKey = $derived(
    unavailable &&
      'localState' in unavailable &&
      unavailable.localState === 'RestoredAwaitingRefresh'
      ? 'moderation.adminAction.restore.reloadToSee'
      : `post.unavailable.${unavailable?.reason}`,
  )

  function refreshPost(targetUri: string, refreshed: PostView): void {
    if (post.uri !== targetUri || refreshed.uri !== targetUri) return
    post = refreshed
    onPostRefreshed?.(targetUri, refreshed)
  }

  // The tombstone offers whichever restore the viewer holds, or a choice of
  // both authorities when both list it.
  let tombstone = $derived(
    unavailable?.reason === 'moderated' || unavailable?.reason === 'removed'
      ? unavailable
      : undefined,
  )
  let restoreAuthority = $derived(tombstoneRestoreAuthority(tombstone))

  function restorePost(): void {
    const uri = post.uri
    const onRefreshed = (
      item: PostRefreshResult | UnavailablePostResult,
    ): void => {
      if (item.kind === 'live') {
        if (item.post.uri !== uri) return
        unavailablePosts.delete(uri)
        refreshPost(uri, item.post)
      } else {
        unavailablePosts.set(uri, item)
      }
    }
    openTombstoneRestore(uri, onRefreshed, tombstone)
  }

  let tags = $derived(
    settings.parseTags
      ? parseTags(post.record?.title)
      : { tags: [] as readonly MetaTag[], title: post.record?.title },
  )
  // Home and community feeds; the detail page passes expandBody and keeps
  // the full layout.
  let feedCard = $derived(view === 'cozy' && !expandBody)
  let layout = $derived(
    imageLayout(post.embed, post.record?.content ?? '', post.record?.facets),
  )
  /** The embed minus the images placed in the body. */
  let mediaEmbed = $derived(galleryEmbed(post.embed, layout.gallery))
  let placedImages = $derived([...layout.placed.values()])
  /** On the post page the gallery follows a body that places images. */
  let galleryAfterBody = $derived(expandBody && layout.placed.size > 0)
  let type = $derived(mediaType(mediaEmbed))
  let sensitive = $derived(isSensitivePost(post))
  let nativeImage = $derived(embedImages(post.embed).length > 0)
  let previewImage = $derived(
    nativeImage ? bestImageURL(post.embed, false, 'thumb') : '',
  )
  let postUri = $derived(post.uri)
  let revealedPost = $state<string>()
  let concealed = $derived(
    sensitive && settings.nsfwBlur && revealedPost !== post.uri,
  )
  const sensitiveContentId = $props.id()
  const sensitiveBannerId = `${sensitiveContentId}-banner`
  $effect(() => {
    // Reset only when the row represents another post, not when its data refreshes.
    void postUri
    revealedPost = undefined
  })
  let embedUrl = $derived(extractEmbedUrl(post.embed))
  let embedTitle = $derived(extractEmbedTitle(post.embed))
  // A cozy post shows every external link as a link card, including URIs
  // mediaType rejects ('none'): the card renders those inert.
  let externalUri = $derived.by(() => {
    const embed = post.embed
    switch (embed?.$type) {
      case 'social.coves.embed.external':
      case 'social.coves.embed.external#view':
        return embed.external.uri?.trim() || undefined
      // The images show above; the attached link takes the link card.
      case 'social.coves.embed.imagesWithAttachment#view':
        return embed.attachment.$type ===
          'social.coves.embed.external#viewExternal'
          ? embed.attachment.uri.trim() || undefined
          : undefined
      default:
        return undefined
    }
  })
  // A plain link (not an image or a player) replaces PostLink's card in cozy
  // posts, in the feed and on the post page, with the link card below the
  // body, thumbnail included.
  let linkCard = $derived(view === 'cozy' && !!externalUri && type === 'embed')
  let hideTitle = $derived(
    !concealed &&
      settings.posts.deduplicateEmbed &&
      !!post.record?.title &&
      // Bluesky text is free-form, so the match ignores whitespace
      // differences. A link card keeps a heading that repeats the link title
      // and drops the title from the card instead.
      titleDuplicatesBlueskyEmbed(post.record.title, post.embed) &&
      view !== 'compact' &&
      type !== 'iframe',
  )

  // Coves posts may legitimately have no title. Cozy/list views render the
  // body below the meta row, but compact rows would show no text at all — so
  // fall back to a plain-text body excerpt there. Everywhere else the title
  // slot simply stays empty.
  let compactExcerpt = $derived(
    view == 'compact' && !concealed
      ? postTextFallback(
          post.record?.content &&
            previewText(post.embed, post.record.content, post.record.facets),
        )
      : undefined,
  )

  let badges = $derived({
    featured: pinned,
    saved: post.viewer?.saved ?? false,
  })
</script>

<!--
  @component
  This is the sole component for displaying posts.
  It adapts to all kinds of form factors for different contexts, such as feeds, full post view, and crosspost list.
-->
<article
  class={[
    'relative group/post',
    settings.leftAlign && 'left-align',
    view == 'compact' && 'py-3 list-type compact',
    view == 'cozy' && 'py-5 flex flex-col',
    // The link card tightens its padding against the card's width.
    view == 'cozy' && ['@container', feedCard ? 'gap-2.5' : 'gap-2'],
    clazz,
  ]}
  id={post.uri}
  {style}
>
  {#if unavailable}
    <!-- One full-width child, so the compact grid never auto-places the text
         into its narrow media column. -->
    <div class="flex items-start gap-2 px-2" style="grid-column: 1 / -1;">
      <div
        class="flex min-w-0 flex-1 flex-col gap-1 text-sm text-slate-500 dark:text-zinc-400"
      >
        <p>{$t(unavailableDescriptionKey)}</p>
        {#if unavailable.reason === 'moderated' && unavailable.community}
          <p>
            {$t('post.unavailable.community', {
              default: communityDisplayName(unavailable.community),
            })}
          </p>
        {/if}
      </div>
      {#if restoreAuthority}
        <PostRestoreMenu onRestore={restorePost} />
      {/if}
    </div>
  {:else}
    <PostMeta
      {navigation}
      feed={view === 'cozy'}
      titleLevel={expandBody ? 1 : 2}
      community={post.community}
      showCommunity={!hideCommunity}
      user={post.author}
      published={publishedToDate(post.createdAt)}
      {badges}
      uri={post.uri}
      title={hideTitle
        ? undefined
        : tags.title || post.record?.title || compactExcerpt}
      style="grid-area: meta;"
      edited={post.editedAt}
      tags={tags.tags}
      postUrl={embedUrl}
      {view}
    >
      {#snippet extraBadges()}
        {#if sensitive}
          <Badge color="red-subtle">{$t('post.badges.nsfw')}</Badge>
        {/if}
        {@render additionalBadges?.()}
      {/snippet}
    </PostMeta>
    {#if sensitive}
      <!-- The attribution stays visible whatever the blur setting, so the
           author can always reach Appeal. -->
      <div style="grid-area: sensitive;" class="flex flex-col gap-1">
        {#if settings.nsfwBlur}
          <Button
            id={sensitiveBannerId}
            color="none"
            size="custom"
            shadow="none"
            alignment="left"
            class="my-2 w-full min-h-16 px-4 py-4 gap-3 bg-slate-100 hover:bg-slate-200 dark:bg-zinc-900 dark:hover:bg-zinc-800 text-slate-700 dark:text-zinc-300 transition-colors"
            aria-label={$t(
              concealed ? 'post.sensitive.show' : 'post.sensitive.hide',
            )}
            aria-expanded={!concealed}
            aria-controls={sensitiveContentId}
            onclick={() => (revealedPost = concealed ? post.uri : undefined)}
          >
            <Icon src={Info} size="20" class="shrink-0" />
            <span>{$t('post.sensitive.label')}</span>
            <span class="ms-auto shrink-0 text-slate-900 dark:text-zinc-100">
              {$t(
                concealed
                  ? 'post.sensitive.showAction'
                  : 'post.sensitive.hideAction',
              )}
            </span>
          </Button>
        {/if}
        <LabelAttribution content={post} />
      </div>
    {/if}
    {#if post.communityRemoval}
      <!-- Outside the sensitive wrapper: the author sees why even while concealed. -->
      <CommunityRemovalNotice
        removal={post.communityRemoval}
        style="grid-area: removal;"
      />
    {/if}
    <div id={sensitiveContentId} class="contents">
      {#if concealed && nativeImage}
        <Button
          color="none"
          size="custom"
          shadow="none"
          alignment="center"
          rounding="2xl"
          style="grid-area: {view === 'compact' ? 'media' : 'embed'};"
          class={[
            'relative isolate overflow-hidden border border-slate-200 dark:border-zinc-700 bg-slate-200 dark:bg-zinc-900',
            view === 'compact'
              ? [COMPACT_THUMBNAIL_SIZE, settings.leftAlign ? 'me-3' : 'ms-3']
              : 'w-full',
          ]}
          aria-label={$t('post.sensitive.show')}
          aria-expanded={false}
          aria-controls={sensitiveContentId}
          onclick={() => {
            revealedPost = post.uri
            document
              .getElementById(sensitiveBannerId)
              ?.focus({ preventScroll: true })
          }}
        >
          {#if previewImage}
            <img
              src={previewImage}
              alt=""
              aria-hidden="true"
              loading="lazy"
              class="absolute inset-0 h-full w-full object-cover pointer-events-none"
              style="filter: blur(32px); transform: scale(1.2);"
            />
            {#if view !== 'compact'}
              <img
                src={previewImage}
                alt=""
                aria-hidden="true"
                loading="lazy"
                width={512}
                height={300}
                class="max-w-full max-h-[60vh] object-contain mx-auto pointer-events-none"
                style="filter: blur(32px);"
              />
            {/if}
          {/if}
          <span
            class={[
              'absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-10 flex w-max max-w-[calc(100%_-_1rem)] items-center gap-3 rounded-xl bg-black/75 text-white border border-white/20 font-medium pointer-events-none',
              view === 'compact'
                ? 'px-1 py-2 text-xs flex-col gap-1'
                : 'px-4 py-3 text-base',
            ]}
          >
            <Icon src={Info} size="20" class="shrink-0" />
            <span>{$t('post.sensitive.label')}</span>
            <span>
              {$t('post.sensitive.showAction')}
            </span>
          </span>
        </Button>
      {:else if !concealed}
        {#snippet media()}
          <div
            style="grid-area:embed;"
            class={{
              contents: view === 'cozy' && !nativeImage,
              // No display override: it would turn the gallery grid to block.
              '[&>*]:w-full': view === 'cozy' && nativeImage && !feedCard,
            }}
          >
            {#if !linkCard}
              <PostMedia
                embed={mediaEmbed}
                {view}
                {type}
                {priority}
                {placedImages}
                gifs={gifBlobCids(post.record?.embed)}
                feed={feedCard}
              />
            {/if}
          </div>
        {/snippet}
        {#key embedUrl}
          {#if !galleryAfterBody}{@render media()}{/if}
          {#if view == 'compact'}
            <PostMediaCompact
              embed={mediaEmbed}
              {type}
              class="{settings.leftAlign
                ? 'mr-3'
                : 'ml-3'} shrink no-list-margin"
              style="grid-area: media;"
              {view}
            />
          {/if}
        {/key}
        {#if post.record?.content && feedCard}
          <div
            class="px-3 py-2.5 rounded-[12px] bg-inset-surface border-[0.5px] border-inset-border"
          >
            <PostBody
              element="section"
              collapsible={false}
              body={post.record.content}
              facets={post.record.facets}
              embed={post.embed}
              inlineImages={false}
              class="feed-body-preview line-clamp-5 max-h-[5lh]! text-[15px] leading-[1.45] text-slate-900! dark:text-zinc-100! [&_p]:whitespace-pre-line"
            />
          </div>
        {:else if post.record?.content && view != 'compact'}
          <PostBody
            element="section"
            collapsible={!expandBody}
            body={post.record.content}
            facets={post.record.facets}
            embed={post.embed}
            inlineImages={expandBody}
            style="grid-area: body"
            class={[
              'relative',
              // The post page's body reads in the feed preview's ink.
              expandBody && 'text-slate-900! dark:text-zinc-100!',
            ]}
          />
        {/if}
        {#if view === 'cozy' && externalUri}
          <LinkCard
            uri={externalUri}
            title={embedTitle !== post.record?.title ? embedTitle : undefined}
            thumbnail={linkCard ? extractEmbedThumbnail(mediaEmbed) : undefined}
          />
        {/if}
        {#if galleryAfterBody}
          {#key embedUrl}{@render media()}{/key}
        {/if}
      {/if}
    </div>
    {#if actions}
      <PostActions
        bind:post
        style="grid-area: actions;"
        onPostRefreshed={refreshPost}
        {onPostRestored}
      />
    {/if}
  {/if}
</article>

<style>
  /* Feed-card body preview. Markdown's paragraph leading and block gaps are
     sized for reading a full post; the preview reads like plain text, where
     the blank line between paragraphs takes one line. line-clamp-5 counts
     line boxes, not those margins, so max-h-[5lh] caps the box at five
     lines; it is important to beat PostBody's max-h-full. The ink colour is
     important to beat PostBody's muted text colour. */
  /* Every block keeps the same line height and no vertical padding (a quote's
     own 4px padding pushed later lines off the grid and the cap cut one in
     half), and blocks inside a quote are spaced like top-level ones: the
     quote's own gap-2 would add 8px on top of the 1lh margin. */
  :global(.feed-body-preview *) {
    line-height: 1.45;
  }

  :global(.feed-body-preview :is(blockquote, pre)) {
    padding-block: 0;
  }

  :global(.feed-body-preview blockquote) {
    gap: 0;
  }

  :global(.feed-body-preview > * > :not(:last-child)),
  :global(.feed-body-preview blockquote > :not(:last-child)) {
    margin-block-end: 1lh;
  }

  .list-type {
    display: grid;
    grid-template-areas: 'meta media' 'title media' 'sensitive media' 'removal media' 'body media' 'embed embed' 'actions actions';
    grid-template-columns: minmax(0, 1fr) auto;
    width: 100%;
    height: 100%;
  }

  /* Swap media/item positions */
  .list-type.left-align {
    grid-template-areas: 'media meta' 'media title' 'media sensitive' 'media removal' 'media body' 'embed embed' 'actions actions';
    grid-template-columns: auto minmax(0, 1fr);
  }

  /* Has media on the right for all of them */
  @media (min-width: 480px) {
    .list-type.compact {
      grid-template-areas: 'meta media' 'title media' 'sensitive media' 'removal media' 'body media' 'embed media' 'actions media';
    }
  }

  /* Swap above again */
  @media (min-width: 480px) {
    .list-type.compact.left-align {
      grid-template-areas: 'media meta' 'media title' 'media sensitive' 'media removal' 'media body' 'media embed' 'media actions';
    }
  }

  :global(.compact > *:not(.no-list-margin):not(:first-child)) {
    margin-top: 0.3rem;
  }

  :global(.list-type:not(.compact) > *:not(.no-list-margin):not(:first-child)) {
    margin-top: 0.5rem;
  }
</style>
