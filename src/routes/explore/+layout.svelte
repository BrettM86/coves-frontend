<script lang="ts">
  import { page } from '$app/state'
  import { t } from '$lib/app/state/i18n'
  import { searchParam } from '$lib/app/util/navigation'
  import { Header } from '$lib/ui/layout'
  import { Option, Select } from '$lib/ui/kit'
  import {
    Icon,
    ChartColumn,
    Flame,
    Languages,
    Plus,
    Star,
    Users,
  } from '$lib/ui/kit/icon'
  let { data, children } = $props()

  let sort = $derived(data.sort)
</script>

<svelte:head>
  <title>{$t('routes.explore.title')}</title>
</svelte:head>

<Header pageHeader>
  {$t('routes.explore.title')}
  {#snippet actions()}
    {#if data.communityCreation === 'allowed'}
      <a
        href="/create/community"
        class="shrink-0 rounded-full p-1.5 hover:bg-slate-200 dark:hover:bg-zinc-800 transition-colors"
        aria-label={$t('routes.explore.createCommunity')}
        title={$t('routes.explore.createCommunity')}
      >
        <Icon src={Plus} size="24" />
      </a>
    {/if}
  {/snippet}
  {#snippet extended()}
    {#if page.route.id == '/explore/communities'}
      <div class="flex flex-row flex-wrap gap-4 items-center">
        <Select
          name="sort"
          bind:value={sort}
          onchange={() => searchParam(page.url, 'sort', sort, 'cursor')}
        >
          {#snippet customLabel()}
            <span class="flex items-center gap-1">
              <Icon src={ChartColumn} size="13" />
              {$t('filter.sort.label')}
            </span>
          {/snippet}
          <Option value="popular" icon={Flame}>Popular</Option>
          <Option value="active" icon={Users}>Active</Option>
          <Option value="new" icon={Star}>
            {$t('filter.sort.new')}
          </Option>
          <Option value="alphabetical" icon={Languages}>A–Z</Option>
        </Select>
      </div>
    {/if}
  {/snippet}
</Header>

{@render children?.()}
