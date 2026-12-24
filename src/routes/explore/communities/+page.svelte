<script lang="ts">
  import { navigating, page } from '$app/state'
  import { t } from '$lib/app/state/i18n'
  import CommunityItem from '$lib/feature/community/CommunityItem.svelte'
  import CommunityItemBig from '$lib/feature/community/CommunityItemBig.svelte'
  import Skeleton from '$lib/ui/generic/Skeleton.svelte'
  import Placeholder from '$lib/ui/info/Placeholder.svelte'
  import { CommonList, Pageination } from '$lib/ui/layout'
  import EndPlaceholder from '$lib/ui/layout/EndPlaceholder.svelte'
  import { Material } from '$lib/ui/kit'
  import { CircleHelp } from '$lib/ui/kit/icon'

  let { data } = $props()

  // Later pages continue the list; their first rows are not the top ones.
  let showTop = $derived(
    (data.query ?? '') === '' &&
      !data.pageCursor &&
      data.communities.length > 0,
  )
</script>

{#if navigating.to?.route.id == '/explore/communities'}
  <div
    class="flex flex-col gap-3"
    role="status"
    aria-label={$t('aria.loading')}
  >
    {#each Array(5) as _}
      <Skeleton />
    {/each}
  </div>
{:else}
  <div class="@container flex flex-col h-full">
    {#if data.error}
      <p role="alert" class="py-8 text-center">
        {#if data.error === 'query-too-long'}
          {$t('routes.search.tooLong')}
        {:else if data.error === 'invalid-query'}
          {$t('routes.search.invalid')}
        {:else}
          {$t('routes.search.failed')}
          <a href={page.url.href} data-sveltekit-reload class="underline">
            {$t('routes.search.retry')}
          </a>
        {/if}
      </p>
    {:else if data.communities.length == 0}
      <Placeholder
        icon={CircleHelp}
        title={$t('routes.search.noResults.title')}
        description={$t('routes.search.noResults.description')}
      />
    {/if}

    {#if showTop}
      <EndPlaceholder size="lg" margin="md" element="h2">
        {$t('routes.search.top')}
      </EndPlaceholder>
      <div
        class="grid grid-cols-1 @lg:grid-cols-2 @3xl:grid-cols-3 gap-4 items-center border-0!"
      >
        {#each data.communities.slice(0, 3) as community (community.did)}
          <Material padding="none" rounding="3xl" class="h-full">
            <CommunityItemBig {community} />
          </Material>
        {/each}
      </div>
    {/if}

    {#if data.communities.slice(showTop ? 3 : 0).length > 0}
      <EndPlaceholder size="lg" margin="md" element="h2">
        {$t('routes.search.other')}
      </EndPlaceholder>
    {/if}
    {#if data.communities}
      {@const sliced = data.communities.slice(showTop ? 3 : 0)}
      <CommonList items={sliced}>
        {#snippet item(community)}
          <CommunityItem {community} showCounts={false} />
        {/snippet}
      </CommonList>
    {/if}
    {#if data.cursor}
      <Pageination
        cursor={{ next: data.cursor }}
        hasMore={!!data.cursor}
        href={(cursor) => `?cursor=${encodeURIComponent(cursor)}`}
        back={false}
      />
    {/if}
  </div>
{/if}
