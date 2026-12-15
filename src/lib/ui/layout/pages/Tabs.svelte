<script lang="ts">
  import { invalidateAll } from '$app/navigation'
  import { page } from '$app/state'
  import TabButton from '$lib/ui/form/TabButton.svelte'
  import { SvelteURL } from 'svelte/reactivity'

  interface Props {
    routes: {
      href: string
      name: string
    }[]
    currentRoute?: SvelteURL | undefined
    buildUrl?: (currentRoute: SvelteURL | undefined, href: string) => string
    children?: import('svelte').Snippet
    style?: 'header' | 'subpage'
    margin?: boolean
    class?: string
  }

  let {
    routes,
    currentRoute = undefined,
    buildUrl = (_, href) => href,
    children,
    style = 'header',
    margin = true,
    class: className = '',
  }: Props = $props()

  let matchType = $derived<('search' | 'pathname')[]>(
    routes.map((i) =>
      new URL(`https://example.com${i.href}`)?.search != ''
        ? 'search'
        : 'pathname',
    ),
  )

  function isSelected(url: URL, href: SvelteURL, type: 'search' | 'pathname') {
    const currentSearch = new Set(url.searchParams.values())
    const hrefSearch = new Set(href.searchParams.values())
    // Fall back to pathname matching when none of the tab routes share a query param value with the current URL.
    const usePathname = !routes.some(
      (i) =>
        new Set(
          new URL(`https://example.com${i.href}`).searchParams.values(),
        ).intersection(currentSearch).size > 0,
    )

    const hasSearchParam = hrefSearch.intersection(currentSearch).size > 0

    if (hasSearchParam && !usePathname) return hasSearchParam
    else if ((url.search == '' || usePathname) && type == 'pathname')
      return href.pathname == url.pathname
  }
</script>

<nav
  class={[
    'tab-bar',
    style == 'header' ? 'bar-header' : 'gap-2',
    margin && 'my-2',
    margin && style == 'subpage' && 'mb-3',
    className,
  ]}
>
  {#each routes as route, index (route.href)}
    {@const selected = isSelected(
      page.url,
      new SvelteURL(`${page.url.origin}${route.href}`),
      matchType[index],
    )}
    {#if style == 'header'}
      <a
        onclick={() => invalidateAll()}
        href={buildUrl(currentRoute, route.href)}
        aria-current={selected ? 'page' : undefined}
        class="navigation-item px-3 py-1.5 text-sm"
      >
        <span class="navigation-label">{route.name}</span>
      </a>
    {:else}
      <TabButton href={buildUrl(currentRoute, route.href)} {selected}>
        {route.name}
      </TabButton>
    {/if}
  {/each}
  {@render children?.()}
</nav>

<style>
  @reference '../../../../app.css';
  .tab-bar {
    display: flex;
    flex-direction: row;
    align-items: center;
    flex-wrap: wrap;
    z-index: 20;

    @variant sm {
      margin-top: 0;
    }
  }

  .tab-bar.bar-header {
    padding: calc(var(--spacing));
    gap: calc(var(--spacing) * 1) calc(var(--spacing) * 2);
    justify-content: center;
    margin-left: calc(var(--spacing) * -3);
    margin-right: calc(var(--spacing) * -3);
    margin-top: calc(var(--spacing) * -1);

    @variant sm {
      justify-content: start;
    }
  }
</style>
