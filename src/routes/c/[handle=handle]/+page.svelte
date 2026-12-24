<script lang="ts">
  import { browser } from '$app/environment'
  import { navigating, page } from '$app/state'
  import { setSessionStorage } from '$lib/app/state/session'
  import { mapSort } from '$lib/api/coves/sort'
  import { communityProfileAtUri, didAtUri } from '$lib/app/util/at-uri'
  import { communityLink } from '$lib/app/util/links'
  import { communityDisplayName } from '$lib/feature/community/helpers'
  import CommunityHeader from '$lib/feature/community/CommunityHeader.svelte'
  import CommunityBanNotice from '$lib/feature/community/CommunityBanNotice.svelte'
  import CommunityInvitationBanner from '$lib/feature/community/CommunityInvitationBanner.svelte'
  import { resumables } from '$lib/feature/legacy/item.svelte'
  import { seenFeedRecordKey } from '$lib/feature/feeds/seen/feed-key'
  import { mayHaveSpoiler } from '$lib/feature/markdown/parse'
  import PostListShell from '$lib/feature/shell/PostListShell.svelte'
  import { onDestroy, onMount, untrack } from 'svelte'

  let { data } = $props()

  // Read once: which branch of the {#if} below this page was created in. The
  // server always takes the first. A load that read a saved sort the server
  // never saw takes the second, and a branch the server did not render makes
  // Svelte drop its markup and render these posts fresh, rather than hydrate
  // the server's rows (images and all) with other posts' data. After
  // hydration both branches render the same thing.
  const hydratesServerMarkup = untrack(() => data.matchesServerRender)

  // Same fallback as PostListShell: a feed loaded without a sort is hot.
  const seenFeed = $derived(
    seenFeedRecordKey(
      'community',
      data.params?.sort ? mapSort(data.params.sort).sort : 'hot',
    ),
  )

  // The feed's own default sort is `new`, so only a sort the visitor chose in
  // the URL is carried into the advertised feed.
  const rssHref = $derived.by(() => {
    if (!data.community) return undefined
    const query = new URLSearchParams(
      ['sort', 'timeframe'].flatMap((key) => {
        const value = page.url.searchParams.get(key)
        return value === null ? [] : [[key, value]]
      }),
    ).toString()
    const search = query ? `?${query}` : ''
    return `${communityLink(data.community)}/rss${search}`
  })

  onMount(() => {
    if (browser && data.community) {
      setSessionStorage('lastSeenCommunity', data.community)
    }

    if (data.community) {
      resumables.add({
        name: communityDisplayName(data.community),
        type: 'community',
        url: page.url.toString(),
        avatar: data.community.avatar,
      })
    }
  })

  onDestroy(() => {
    if (browser) {
      if (navigating?.to?.route?.id == '/create/post') return

      setSessionStorage('lastSeenCommunity', undefined)
    }
  })
</script>

<svelte:head>
  {#if data.community}
    <title>{communityDisplayName(data.community)}</title>

    <meta name="og:title" content={communityDisplayName(data.community)} />
    <!-- Metadata is plain text, so it cannot hide a spoiler. -->
    {#if data.community.description && !mayHaveSpoiler(data.community.description)}
      <meta name="og:description" content={data.community.description} />
    {/if}
    <link
      rel="alternate"
      type="application/rss+xml"
      title={communityDisplayName(data.community)}
      href={rssHref}
    />
    {#if !data.community.status && (data.community.visibility ?? 'public') === 'public'}
      <meta
        name="at:canonical"
        content={communityProfileAtUri(data.community.did)}
      />
      <meta name="at:me" content={didAtUri(data.community.did)} />
    {/if}
  {/if}
</svelte:head>

{#snippet feed()}
  {#if data.feed && data.params}
    <PostListShell
      bind:posts={data.feed}
      bind:cursor={data.cursor}
      getParams={data.params}
      params={{
        sort: data.params.sort,
        timeframe: data.params.timeframe,
      }}
      loadFeed={data.loadFeed}
      virtualList={data.virtualList}
      {seenFeed}
    >
      {#snippet extended()}
        {#if data.community}
          <CommunityHeader
            community={data.community}
            class="w-full relative"
            compact="lg"
            avatarCircle={false}
            moderators={data.moderators}
          />
          <CommunityBanNotice viewer={data.community.viewer} class="w-full" />
          <CommunityInvitationBanner
            community={data.community.did}
            invitation={data.community.viewer?.invitation}
            marker={data.invitationMarker}
            class="w-full"
          />
        {/if}
      {/snippet}
    </PostListShell>
  {/if}
{/snippet}

{#if hydratesServerMarkup}
  {@render feed()}
{:else}
  {@render feed()}
{/if}
