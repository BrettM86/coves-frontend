<script lang="ts">
  import { t } from '$lib/app/state/i18n'
  import { navigating, page } from '$app/state'
  import { userLink } from '$lib/app/util/links'
  import CommunityItem from '$lib/feature/community/CommunityItem.svelte'
  import PostFeed from '$lib/feature/post/feed/PostFeed.svelte'
  import UserLink from '$lib/feature/user/UserLink.svelte'
  import BotBadge from '$lib/feature/user/BotBadge.svelte'
  import { usableHandle } from '$lib/types/atproto'
  import Avatar from '$lib/ui/generic/Avatar.svelte'
  import { CommonList, Pageination } from '$lib/ui/layout'
  import ProfileComment from '../profile/[handle=actor]/ProfileComment.svelte'
  let { data } = $props()

  // PostFeed updates viewer votes and stats in place. Kit load data is shallow.
  const posts = $derived.by(() => {
    const items = $state(data.type === 'posts' ? data.results : [])
    return items
  })

  const sortLabels: Record<string, string> = {
    relevance: 'routes.search.relevance',
    popular: 'routes.search.popular',
    new: 'filter.sort.new',
    top: 'filter.sort.top.label',
  }
  const sorts = $derived(
    data.type === 'communities'
      ? ['relevance', 'popular']
      : ['relevance', 'new', 'top'],
  )
</script>

<svelte:head><title>{$t('routes.search.global')}</title></svelte:head>

<header
  class="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-card-border"
>
  <h1 class="font-semibold text-xl wrap-anywhere">
    {data.q
      ? $t('routes.search.results', { query: data.q })
      : $t('routes.search.global')}
  </h1>
  {#if data.q && data.type !== 'people'}
    <nav aria-label={$t('routes.search.sort')} class="flex gap-1 text-sm">
      {#each sorts as sort}
        <a
          href={'/search?' +
            new URLSearchParams({ q: data.q, type: data.type, sort })}
          aria-current={data.sort === sort ? 'page' : undefined}
          class="rounded-full px-3 py-1.5 hover:bg-current/5 aria-[current=page]:bg-current/10 aria-[current=page]:font-semibold"
        >
          {$t(sortLabels[sort])}
        </a>
      {/each}
    </nav>
  {/if}
</header>

{#if navigating.to?.route.id === '/search'}
  <p role="status" class="py-8 text-center">{$t('routes.search.searching')}</p>
{:else if !data.q}
  <p class="py-8 text-center">{$t('routes.search.enterQuery')}</p>
{:else if data.error === 'query-too-long'}
  <p role="alert" class="py-8 text-center">{$t('routes.search.tooLong')}</p>
{:else if data.error === 'invalid-query'}
  <p role="alert" class="py-8 text-center">{$t('routes.search.invalid')}</p>
{:else if data.error === 'request-failed'}
  <p role="alert" class="py-8 text-center">
    {$t('routes.search.failed')}
    <a href={page.url.href} data-sveltekit-reload class="underline">
      {$t('routes.search.retry')}
    </a>
  </p>
{:else if !data.results.length}
  <p class="py-8 text-center">
    {$t('routes.search.empty.' + data.type)}
  </p>
{:else if data.type === 'posts'}
  <PostFeed {posts} />
{:else if data.type === 'comments'}
  <ul class="divide-y divide-card-border">
    {#each data.results as { comment, post } (comment.uri)}
      <li class="pt-3">
        {#if comment.author && !comment.isDeleted}
          <UserLink user={comment.author} avatar class="text-sm" />
        {/if}
        <ProfileComment {comment} parent={post} />
      </li>
    {/each}
  </ul>
{:else if data.type === 'communities'}
  <CommonList items={data.results}>
    {#snippet item(community)}
      <CommunityItem {community} />
    {/snippet}
  </CommonList>
{:else}
  <ul class="divide-y divide-card-border">
    {#each data.results as actor (actor.did)}
      {@const handle = usableHandle(actor.handle)}
      <li>
        <a
          href={userLink({ did: actor.did, handle })}
          class="flex items-center gap-3 py-3 hover:underline"
        >
          <Avatar url={actor.avatar} did={actor.did} width={40} alt="" />
          <span class="min-w-0">
            <span class="block truncate font-medium">
              {actor.displayName || (handle ? '@' + handle : actor.did)}
            </span>
            {#if actor.displayName && handle}<span
                class="block truncate text-sm opacity-70"
              >
                @{handle}
              </span>{/if}
          </span>
          {#if actor.aggregator}<BotBadge />{/if}
        </a>
      </li>
    {/each}
  </ul>
{/if}
{#if data.cursor}
  <Pageination
    cursor={{ next: data.cursor }}
    href={(cursor) => '?cursor=' + encodeURIComponent(cursor)}
    back={false}
  />
{/if}
