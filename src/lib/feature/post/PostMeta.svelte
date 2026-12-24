<script lang="ts" module>
  import type { AuthorView, CommunityRef } from '$lib/api/coves/types'
  import { locale, t } from '$lib/app/state/i18n'
  import Markdown from '$lib/feature/markdown/Markdown.svelte'
  import { type View, settings } from '$lib/app/state/settings.svelte'
  import { communityAddress, communityMention } from '$lib/app/util/community'
  import { parseWebUrl } from '$lib/app/util/url'
  import Avatar from '$lib/ui/generic/Avatar.svelte'
  import { publishedToDate } from '$lib/ui/util/date'
  import { Badge, Material, modal, Popover } from '$lib/ui/kit'
  import RelativeDate, {
    formatRelativeDate,
  } from '$lib/ui/util/RelativeDate.svelte'
  import {
    Icon,
    type IconSource,
    Bookmark,
    Megaphone,
    Pencil,
    Send,
  } from '$lib/ui/kit/icon'
  import { SvelteMap } from 'svelte/reactivity'
  import CommunityLink from '../community/CommunityLink.svelte'
  import CommunitySoftwareLogo, {
    softwareLogo,
  } from '../community/CommunitySoftwareLogo.svelte'
  import UserLink from '../user/UserLink.svelte'
  import { postLink } from './helpers'

  import type { MetaTag } from './tags'

  type BadgeType = 'saved' | 'featured'
</script>

<script lang="ts">
  interface Props {
    community?: CommunityRef
    showCommunity?: boolean
    user?: AuthorView
    published?: Date
    title?: string
    /** Shows the title as written instead of as inline Markdown. */
    plainTitle?: boolean
    uri?: string
    edited?: string
    view?: View
    /** Feed-card header: square community avatar, split mention, time on the right. */
    feed?: boolean
    badges?: Record<BadgeType, boolean>
    tags?: readonly MetaTag[]
    style?: string
    titleClass?: string
    /** 1 on the post's own page, where the title is the page heading. */
    titleLevel?: 1 | 2
    extraBadges?: import('svelte').Snippet
    navigation?: import('svelte').Snippet
    postUrl?: string
  }

  let {
    community = $bindable(undefined),
    showCommunity = true,
    user,
    published,
    title,
    plainTitle = false,
    uri,
    edited,
    view = 'cozy',
    feed = false,
    badges = {
      saved: false,
      featured: false,
    },
    tags = [],
    postUrl,
    style = '',
    titleClass = '',
    titleLevel = 2,
    extraBadges,
    navigation,
  }: Props = $props()

  const badgeToData: Map<
    BadgeType,
    {
      icon: IconSource
      color: 'red-subtle' | 'yellow-subtle' | 'green-subtle'
      label: string
    }
  > = new SvelteMap([
    [
      'saved',
      {
        icon: Bookmark,
        color: 'yellow-subtle',
        label: $t('post.badges.saved'),
      },
    ],
    [
      'featured',
      {
        icon: Megaphone,
        color: 'green-subtle',
        label: $t('post.badges.featured'),
      },
    ],
  ])

  let attachedUrl = $derived(
    title && settings.posts.titleOpensUrl && postUrl
      ? parseWebUrl(postUrl)
      : null,
  )
  let permalink = $derived(
    uri && community ? postLink({ uri, community, author: user }) : undefined,
  )

  // `name@origin` split at the first `@`, so the feed header can style the
  // community name and its origin separately.
  let communityParts = $derived.by(() => {
    if (!community) return undefined
    const address = communityAddress(community)
    const at = address.indexOf('@')
    return at < 0
      ? { name: address, origin: '' }
      : { name: address.slice(0, at), origin: address.slice(at) }
  })
</script>

<!--
  @component
  This component will build two different things: a post's meta block and the title.
-->
{#snippet communityAvatar(size: number, feedSize = false)}
  <Popover>
    {#snippet target(attachment)}
      <button
        {@attach attachment}
        aria-label={community && communityAddress(community)}
        class={[
          'row-span-2 shrink-0 self-center group/btn',
          'bg-slate-200 dark:bg-zinc-800 cursor-pointer',
          feedSize ? 'rounded-[8px] sm:rounded-[11px]' : 'rounded-lg mr-2',
        ]}
      >
        <!-- The feed's avatar is 24px on phones and 36px from sm up; the
             important classes beat Avatar's inline size. -->
        <Avatar
          url={community?.avatar}
          width={size}
          alt={community?.name}
          circle={false}
          class={[
            'group-hover/btn:scale-90 group-active/btn:scale-[.85] transition-transform',
            feedSize && 'size-6! sm:size-9! rounded-[8px]! sm:rounded-[11px]!',
          ]}
        />
      </button>
    {/snippet}
    {#snippet popover(open)}
      {#if open && community}
        <Material
          color="uniform"
          rounding="2xl"
          elevation="high"
          class="max-w-sm p-4"
          data-autoclose="false"
        >
          <div class="flex items-center gap-3">
            <Avatar
              url={community.avatar}
              width={48}
              alt={community.name}
              circle={false}
            />
            <div class="flex flex-col">
              <span class="font-medium text-base">{community.name}</span>
              <span class="text-xs text-slate-500 dark:text-zinc-400">
                {communityMention(community)}
              </span>
            </div>
          </div>
        </Material>
      {/if}
    {/snippet}
  </Popover>
{/snippet}

{#snippet editedButton()}
  {#if edited}
    <button
      title={$t('post.meta.lastEdited', {
        default: formatRelativeDate(
          publishedToDate(edited),
          {
            style: 'long',
          },
          $locale,
        ),
      })}
      onclick={() =>
        modal({
          title: $t('common.info'),
          body: $t('post.meta.lastEdited', {
            default: formatRelativeDate(
              publishedToDate(edited),
              {
                style: 'long',
              },
              $locale,
            ),
          }),
        })}
    >
      <Icon src={Pencil} size="14" />
    </button>
  {/if}
{/snippet}

{#snippet badgeList()}
  {#each tags as tag}
    <div
      class="hover:brightness-110 max-w-48"
      style="{tag.color ? `--tag-color: ${tag.color};` : ''} {tag.textColor
        ? `--tag-text-color: ${tag.textColor}`
        : ''}"
    >
      <Badge
        label={tag.content}
        class="max-w-full {tag.color ? 'badge-tag-color' : ''}"
      >
        {#snippet icon()}
          {#if tag.icon}
            <Icon src={tag.icon} size="14" />
          {/if}
        {/snippet}
        <span class="truncate min-w-0">{tag.content}</span>
      </Badge>
    </div>
  {/each}
  {#each Object.keys(badges)
    // filter by ones that are true
    .filter((i) => badges[i as BadgeType] == true)
    // get from predetermined map
    .map((i) => badgeToData.get(i as BadgeType))
    // remove null
    .filter((i) => i != undefined) as badge}
    <Badge label={badge.label} color={badge.color} allowIconOnly>
      {#snippet icon()}
        <Icon src={badge.icon} size="14" />{/snippet}{badge.label}
    </Badge>
  {/each}
  {@render extraBadges?.()}
{/snippet}

{#if feed}
  <header
    class="flex flex-row items-center gap-2 sm:gap-2.5 w-full min-w-0 max-w-full text-xs text-muted"
    {style}
  >
    {#if navigation}
      <div class="self-center">{@render navigation()}</div>
    {/if}
    {#if showCommunity && community}
      {@render communityAvatar(36, true)}
    {/if}
    <!-- gap-2 keeps the community and author links 24px apart centre to
         centre (WCAG 2.5.8 target spacing), including under the cozy
         card's 90% zoom from md. The author link's py-1/-my-1 grows its
         hit area to 24px without moving it. -->
    <div class="flex flex-col flex-1 min-w-0 gap-2">
      {#if showCommunity && community && communityParts}
        <CommunityLink
          {community}
          class="gap-0! text-sm sm:text-[15px] no-list-margin justify-self-start"
        >
          <span
            class={[
              'font-medium sm:font-bold text-community truncate shrink-0',
              softwareLogo(community.originSoftware)
                ? 'max-w-[calc(100%-1.33em-0.25rem)]'
                : 'max-w-full',
            ]}
          >
            !{communityParts.name}
          </span>
          {#if communityParts.origin}
            <span class="text-meta truncate min-w-0">
              {communityParts.origin}
            </span>
          {/if}
          <CommunitySoftwareLogo
            software={community.originSoftware}
            class="ml-1"
          />
        </CommunityLink>
      {/if}
      {#if user}
        <address class="contents not-italic">
          <UserLink
            {user}
            avatar={!showCommunity}
            avatarSize={24}
            class="content-metadata text-muted self-start py-1 -my-1"
          />
        </address>
      {/if}
    </div>
    <div class="flex flex-row items-center flex-wrap gap-2 *:shrink-0 badges">
      {@render badgeList()}
    </div>
    {@render editedButton()}
    {#if published}
      <RelativeDate
        date={published}
        class="shrink-0 content-metadata text-meta tabular-nums"
      />
    {/if}
  </header>
{:else}
  <header
    class={[
      'grid w-full meta',
      community ? 'grid-rows-2' : 'grid-rows-1 minimal',
      'secondary-label min-w-0 max-w-full text-muted',
    ]}
    class:compact={view == 'compact'}
    class:has-navigation={!!navigation}
    {style}
  >
    {#if navigation}
      <div class="self-center mr-2" style="grid-area: navigation;">
        {@render navigation()}
      </div>
    {/if}
    {#if showCommunity && community}
      {@render communityAvatar(view == 'compact' ? 24 : 32)}
    {/if}
    {#if showCommunity && community}
      <CommunityLink
        {community}
        style="grid-area: community;"
        class="shrink no-list-margin justify-self-start gap-1!"
      >
        <span class="font-medium text-community truncate shrink min-w-0">
          {communityMention(community)}
        </span>
        <CommunitySoftwareLogo software={community.originSoftware} />
      </CommunityLink>
    {/if}
    <!-- The margin keeps the author link 24px from the community link above,
         centre to centre (WCAG 2.5.8 target spacing). Desktop compact rows
         put the two side by side. -->
    <div
      class={[
        'flex flex-row gap-1.5 items-center min-w-0 no-list-margin',
        view == 'compact' && showCommunity && 'min-sm:mx-2',
        showCommunity &&
          community &&
          (view == 'compact' ? 'max-sm:mt-2' : 'mt-2'),
      ]}
      style="grid-area: stats;"
    >
      {#if user}
        <address class="contents not-italic">
          {#if view == 'compact' && showCommunity}
            <Icon
              src={Send}
              size="12"
              class="rotate-180 text-slate-400 dark:text-zinc-600 max-sm:hidden"
            />
          {/if}
          <UserLink
            avatarSize={20}
            {user}
            avatar={!showCommunity}
            class="shrink"
          ></UserLink>
        </address>
      {/if}
      {#if published}
        <RelativeDate date={published} class="shrink-0" />
      {/if}
      {@render editedButton()}
    </div>
    <div
      class="flex flex-row min-sm:justify-end items-center self-center flex-wrap gap-2 *:shrink-0 badges min-sm:ml-2"
      style="grid-area: badges;"
    >
      {@render badgeList()}
    </div>
  </header>
{/if}
{#if title && uri}
  {@const useAttachedUrl = attachedUrl !== null}
  <svelte:element
    this={`h${titleLevel}`}
    class={[
      'max-sm:mt-0!',
      titleClass,
      titleLevel === 1 ? 'post-title' : feed ? 'feed-title' : 'compact-title',
    ]}
    style="grid-area: title;"
  >
    <a
      href={attachedUrl?.href ?? permalink}
      data-post-permalink={useAttachedUrl ? undefined : ''}
      target={useAttachedUrl || settings.openLinksInNewTab
        ? '_blank'
        : undefined}
      rel={useAttachedUrl ? 'noopener noreferrer' : undefined}
      class="inline-block hover:underline hover:text-primary-900 dark:hover:text-primary-100 transition-colors"
    >
      {#if plainTitle}
        <span dir="auto">{title}</span>
      {:else}
        <Markdown inline noLinks source={title} />
      {/if}
    </a>
  </svelte:element>
{:else}
  <div style="grid-area: title; margin: 0;"></div>
{/if}
{#if titleLevel === 2 && permalink && (!title || attachedUrl)}
  <a
    href={permalink}
    data-post-permalink
    target={settings.openLinksInNewTab ? '_blank' : undefined}
    aria-label={title
      ? `${$t('comment.permalink.postFallback')}: ${title}`
      : undefined}
    class="sr-only focus:not-sr-only focus:absolute! top-2 start-2 z-10 rounded bg-white dark:bg-zinc-900 focus:p-2 no-list-margin"
  >
    {$t('comment.permalink.postFallback')}
  </a>
{/if}

<style>
  @reference '../../../app.css';

  .meta {
    display: grid;
    grid-template-areas:
      'avatar community badges'
      'avatar stats badges';
    gap: 0;
    grid-template-rows: auto auto auto;
    grid-template-columns: 40px minmax(0, auto);
  }

  .meta.minimal {
    grid-template-columns: 0fr;
  }

  @media screen and (max-width: 40rem) {
    .meta.compact {
      grid-template-areas:
        'avatar community'
        'avatar stats'
        'badges badges';
      gap: 0;
      grid-template-columns: 32px minmax(0, auto);
    }
    .meta.minimal {
      grid-template-columns: 0fr;
    }
  }

  @media screen and (min-width: 40rem) {
    .meta.compact {
      display: flex;
      flex-direction: row;
      align-items: center;
    }
    .meta.minimal {
      grid-template-columns: 0fr;
    }
  }

  .meta.has-navigation {
    grid-template-areas:
      'navigation avatar community badges'
      'navigation avatar stats badges';
    grid-template-columns: 52px 40px minmax(0, 1fr) auto;
  }

  .meta.has-navigation.minimal {
    grid-template-columns: 52px 0 minmax(0, 1fr) auto;
  }

  :global(.badge-tag-color) {
    background-color: var(--tag-color, #fff) !important;
    color: var(--tag-text-color, #000) !important;

    @variant dark {
      background-color: color-mix(
        in oklab,
        #222,
        var(--tag-color, #fff)
      ) !important;
      color: color-mix(
        in oklab,
        #fff 80%,
        var(--tag-text-color, #fff)
      ) !important;
    }
  }
</style>
