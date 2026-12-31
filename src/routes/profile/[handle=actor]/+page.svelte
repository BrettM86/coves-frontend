<script lang="ts">
  import { profile as authProfile } from '$lib/app/state/auth.svelte'
  import { t } from '$lib/app/state/i18n'
  import { didAtUri } from '$lib/app/util/at-uri'
  import { userLink } from '$lib/app/util/links'
  import { classifySwipe } from '$lib/app/util/swipe'
  import PostFeed from '$lib/feature/post/feed/PostFeed.svelte'
  import Placeholder from '$lib/ui/info/Placeholder.svelte'
  import { Pageination } from '$lib/ui/layout'
  import { Button } from '$lib/ui/kit'
  import {
    Bookmark,
    SlidersHorizontal,
    Heart,
    Icon,
    LayoutGrid,
    MessageSquare,
    CircleAlert,
  } from '$lib/ui/kit/icon'
  import { type PageData } from './$types'
  import LikedFeed from './LikedFeed.svelte'
  import SavedFeed from './SavedFeed.svelte'
  import ProfileComment from './ProfileComment.svelte'
  import ProfileHeader from './ProfileHeader.svelte'
  import type { LikesFilter, ProfileTab } from './tabs'

  interface Props {
    data: PageData
    inline?: boolean
  }

  let { data, inline = false }: Props = $props()

  const publicTabs = [
    { tab: 'posts', label: 'content.posts', icon: LayoutGrid },
    { tab: 'comments', label: 'content.comments', icon: MessageSquare },
  ] as const satisfies { tab: ProfileTab; label: string; icon: unknown }[]
  const privateTabs = [
    { tab: 'likes', label: 'content.likes', icon: Heart },
    { tab: 'saves', label: 'Saves', icon: Bookmark },
  ] as const

  const filters = [
    { filter: 'all', label: 'content.all' },
    { filter: 'posts', label: 'content.posts' },
    { filter: 'comments', label: 'content.comments' },
  ] as const satisfies { filter: LikesFilter; label: string }[]
  const likesEmptyStates: Record<
    LikesFilter,
    { title: string; description: string }
  > = {
    all: {
      title: 'No likes',
      description: "You haven't liked any posts or comments yet.",
    },
    posts: {
      title: 'No liked posts',
      description: "You haven't liked any posts yet.",
    },
    comments: {
      title: 'No liked comments',
      description: "You haven't liked any comments yet.",
    },
  }

  let owner = $derived(
    data.data.value && authProfile.current?.did === data.data.value.profile.did,
  )
  let tabs = $derived(owner ? [...publicTabs, ...privateTabs] : publicTabs)
  let strip = $state<HTMLElement>()
  let stripWidth = $state(0)
  let menu = $state<HTMLElement>()
  const menuId = $props.id()
  let likes = $state<LikesFilter>('all')
  let saves = $state<LikesFilter>('all')
  let active = $derived(data.data.value?.tab)
  let selectedFilter = $derived.by(() => {
    const value = data.data.value
    if (value?.tab === 'likes') return value.likesFilter
    if (value?.tab === 'saves') return value.savesFilter
  })
  $effect(() => {
    if (!owner) likes = saves = 'all'
    else if (active === 'likes') likes = selectedFilter ?? 'all'
    else if (active === 'saves') saves = selectedFilter ?? 'all'
  })

  function filterQuery(
    tab: ProfileTab,
    filter = tab === 'likes' ? likes : tab === 'saves' ? saves : 'all',
  ) {
    return filter === 'all' ? '' : `&${tab}=${filter}`
  }

  // Center the whole group (including the filter) without moving the page.
  $effect(() => {
    if (!strip || !active || !stripWidth) return
    const group = strip.querySelector<HTMLElement>(`[data-tab="${active}"]`)
    if (group)
      strip.scrollLeft = group.offsetLeft - (stripWidth - group.offsetWidth) / 2
  })

  function positionMenu(
    event: MouseEvent & { currentTarget: HTMLButtonElement },
  ) {
    if (!menu) return
    const rect = event.currentTarget.getBoundingClientRect()
    menu.style.left = `${Math.max(8, Math.min(innerWidth - 168, rect.right - 160))}px`
    menu.style.top = `${Math.min(innerHeight - 160, rect.bottom)}px`
  }

  let start: { touch: Touch; time: number } | undefined
  function touchStart(event: TouchEvent) {
    start = undefined
    if (
      inline ||
      (window.visualViewport?.scale ?? 1) > 1 ||
      event.touches.length !== 1 ||
      !(event.target instanceof Element)
    )
      return
    // Leave horizontal scrolling and gestures on media to their own controls.
    if (
      event.target.closest(
        'nav, video, input, textarea, [contenteditable], pre',
      )
    )
      return
    for (const node of event.composedPath()) {
      if (node === event.currentTarget) break
      if (!(node instanceof HTMLElement)) continue
      const { touchAction, overflowX } = getComputedStyle(node)
      // PostGallery owns horizontal drags via pan-y, not native scrolling.
      if (
        touchAction?.includes('pan-y') ||
        touchAction === 'none' ||
        touchAction === 'pinch-zoom' ||
        (['auto', 'scroll'].includes(overflowX) &&
          node.scrollWidth > node.clientWidth)
      )
        return
    }
    start = { touch: event.touches[0], time: event.timeStamp }
  }
  function touchEnd(event: TouchEvent) {
    const origin = start
    start = undefined
    const end = event.changedTouches[0]
    if (
      !origin ||
      !end ||
      origin.touch.identifier !== end.identifier ||
      event.touches.length ||
      (window.visualViewport?.scale ?? 1) > 1
    )
      return
    const direction = classifySwipe({
      dx: end.clientX - origin.touch.clientX,
      dy: end.clientY - origin.touch.clientY,
      ms: event.timeStamp - origin.time,
    })
    if (direction !== 'left' && direction !== 'right') return
    const index = tabs.findIndex((item) => item.tab === active)
    const next = index + (direction === 'left' ? 1 : -1)
    strip?.querySelectorAll('a')[next]?.click()
  }
</script>

<svelte:head>
  <title>
    {data.data.value?.profile.displayName ??
      data.data.value?.profile.handle ??
      'User'}
  </title>
  {#if data.data.value}
    {@const profile = data.data.value.profile}
    {@const name = profile.displayName || profile.handle || profile.did}
    <link
      rel="alternate"
      type="application/rss+xml"
      title="{name} · {$t('content.posts')}"
      href="{userLink(profile)}/rss"
    />
    <link
      rel="alternate"
      type="application/rss+xml"
      title="{name} · {$t('content.comments')}"
      href="{userLink(profile)}/rss?type=comments"
    />
    {#if !profile.accountStatus}
      <meta name="at:author" content={didAtUri(profile.did)} />
    {/if}
  {/if}
</svelte:head>

<div
  role="region"
  aria-label={$t('profile.profile')}
  class="flex flex-col max-w-full w-full"
  ontouchstart={touchStart}
  ontouchcancel={() => (start = undefined)}
  ontouchend={touchEnd}
>
  {#if data.data.value}
    {@const value = data.data.value}
    {@const profile = value.profile}
    {#if !inline}
      <ProfileHeader {profile} />
      <!-- Sticks under the navbar like the mobile tab bar under its app bar;
           from md the navbar is sticky at the top, so sit below it. -->
      <nav
        bind:this={strip}
        bind:clientWidth={stripWidth}
        class="page-band sticky top-0 md:top-14 z-20 -mx-3 sm:-mx-6 mb-2 flex justify-around overflow-x-auto [scrollbar-width:none] border-b border-card-border bg-slate-50 dark:bg-zinc-950"
        aria-label={$t('aria.profileTabs')}
      >
        {#each tabs as item (item.tab)}
          {@const selected = value.tab === item.tab}
          <div
            data-tab={item.tab}
            class={[
              'flex shrink-0 px-[18px]',
              !owner && 'flex-1 justify-center',
            ]}
          >
            <a
              href="{userLink(profile)}?type={item.tab}{filterQuery(item.tab)}"
              aria-current={selected ? 'page' : undefined}
              data-sveltekit-noscroll
              data-sveltekit-keepfocus
              class={[
                'flex flex-col justify-center gap-1.5 h-12 pt-2 text-sm whitespace-nowrap focus-visible:outline-offset-[-2px]',
                selected
                  ? 'font-bold text-slate-900 dark:text-zinc-100'
                  : 'text-meta hover:text-slate-900 dark:hover:text-zinc-100',
              ]}
            >
              <span class="flex items-center gap-1.5">
                <Icon src={item.icon} size="16" />
                {item.tab === 'saves' ? item.label : $t(item.label)}
              </span>
              <span
                class={['h-[3px] rounded-full', selected && 'bg-brand']}
              ></span>
            </a>
            {#if selected && selectedFilter}
              <button
                type="button"
                class={[
                  'grid w-9 place-items-center cursor-pointer group/filter focus-visible:outline-offset-[-2px]',
                  selectedFilter === 'all' ? 'text-meta' : 'text-brand',
                ]}
                aria-label={`Filter ${item.tab}: ${selectedFilter}`}
                popovertarget={menuId}
                onclick={positionMenu}
              >
                <span
                  class="rounded-full p-2 transition-colors group-hover/filter:bg-recessed group-focus-visible/filter:bg-recessed"
                >
                  <Icon src={SlidersHorizontal} size="16" />
                </span>
              </button>
            {/if}
          </div>
        {/each}
      </nav>
      {#if owner && selectedFilter}
        <nav
          id={menuId}
          popover="auto"
          bind:this={menu}
          class="fixed m-0 w-40 p-1 rounded-xl border border-card-border bg-white dark:bg-zinc-900 shadow-lg"
          aria-label={value.tab === 'likes'
            ? $t('aria.likesFilter')
            : 'Filter saves'}
        >
          {#each filters as item (item.filter)}
            {@const selected = selectedFilter === item.filter}
            <Button
              href="{userLink(profile)}?type={value.tab}{filterQuery(
                value.tab,
                item.filter,
              )}"
              aria-current={selected ? 'page' : undefined}
              data-sveltekit-noscroll
              data-sveltekit-keepfocus
              onclick={() => menu?.hidePopover()}
              class="w-full"
              alignment="left"
              color={selected ? 'primary' : 'tertiary'}
            >
              {$t(item.label)}
            </Button>
          {/each}
        </nav>
      {/if}
    {/if}

    {#if value.tab === 'posts'}
      {#if value.posts.feed.length > 0}
        <PostFeed posts={value.posts.feed} />
      {:else}
        <Placeholder
          icon={LayoutGrid}
          title="No posts"
          description="This user has no posts."
        />
      {/if}
      {#if value.posts.cursor}
        <Pageination
          cursor={{ next: value.posts.cursor }}
          hasMore={!!value.posts.cursor}
          href={(cursor) => `?postsCursor=${encodeURIComponent(cursor)}`}
          back={false}
        >
          {$t('content.posts')}
        </Pageination>
      {/if}
    {:else if value.tab === 'saves'}
      {#if owner}<SavedFeed filter={value.savesFilter} />{/if}
    {:else if value.tab === 'likes'}
      {#if value.likes.feed.length > 0}
        <LikedFeed items={value.likes.feed} />
      {:else}
        {@const empty = likesEmptyStates[value.likesFilter]}
        <!-- With a cursor left, this page was emptied (e.g. by dropped
             unknown items), not the list, so it makes no "none yet" claim. -->
        <Placeholder
          icon={Heart}
          title={empty.title}
          description={value.likes.cursor ? undefined : empty.description}
        />
      {/if}
      {#if value.likes.cursor}
        <Pageination
          cursor={{ next: value.likes.cursor }}
          hasMore={!!value.likes.cursor}
          href={(cursor) => `?likesCursor=${encodeURIComponent(cursor)}`}
          back={false}
        >
          {$t('content.likes')}
        </Pageination>
      {/if}
    {:else}
      {#if value.comments.comments.length > 0}
        {@const parents = new Map(
          value.commentPosts.map((post) => [post.uri, post]),
        )}
        <ul
          class="flex flex-col list-none divide-y divide-slate-200 dark:divide-zinc-800"
        >
          {#each value.comments.comments as comment (comment.uri)}
            <li>
              <ProfileComment
                {comment}
                parent={parents.get(comment.post.uri)}
              />
            </li>
          {/each}
        </ul>
      {:else}
        <Placeholder
          icon={MessageSquare}
          title="No comments"
          description="This user has no comments."
        />
      {/if}
      {#if value.comments.cursor}
        <Pageination
          cursor={{ next: value.comments.cursor }}
          hasMore={!!value.comments.cursor}
          href={(cursor) => `?commentsCursor=${encodeURIComponent(cursor)}`}
          back={false}
        >
          {$t('content.comments')}
        </Pageination>
      {/if}
    {/if}
  {:else}
    <Placeholder
      icon={CircleAlert}
      title="Failed to load profile"
      description="This profile could not be loaded. It may not exist or there was an error."
    />
  {/if}
</div>
