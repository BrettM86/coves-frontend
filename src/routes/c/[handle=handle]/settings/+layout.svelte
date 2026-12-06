<script lang="ts">
  import type { Snippet } from 'svelte'
  import { t } from '$lib/app/state/i18n'
  import { communityDisplayName } from '$lib/feature/community/helpers'
  import { Button } from '$lib/ui/kit'
  import { Gavel } from '$lib/ui/kit/icon'
  import { Header, Tabs } from '$lib/ui/layout'
  import type { LayoutData } from './$types'

  interface Props {
    data: LayoutData
    children?: Snippet
  }

  let { data, children }: Props = $props()

  const name = $derived(communityDisplayName(data.community))
</script>

<svelte:head>
  <title>{$t('routes.community.settings.title', { community: name })}</title>
</svelte:head>

<div class="flex flex-col">
  <Header pageHeader>
    {#snippet extended()}
      <div class="flex flex-wrap items-end justify-between gap-3">
        <h1 class="min-w-0 text-3xl font-medium tracking-tight">
          {$t('routes.community.settings.modTools')}
        </h1>
        <Button color="secondary" size="md" href={data.modlogHref} icon={Gavel}>
          {$t('routes.community.settings.modlog')}
        </Button>
      </div>
    {/snippet}
  </Header>
  <Tabs
    routes={data.tabs.map((tab) => ({
      href: tab.href,
      name: $t(tab.labelKey),
    }))}
  />
  {@render children?.()}
</div>
