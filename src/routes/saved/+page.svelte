<script lang="ts">
  import { page } from '$app/state'
  import { t } from '$lib/app/state/i18n'
  import { Header } from '$lib/ui/layout'
  import { Button, ButtonGroup } from '$lib/ui/kit'
  import SavedFeed from '../profile/[handle=actor]/SavedFeed.svelte'
  import { likesFilter } from '../profile/[handle=actor]/tabs'

  let filter = $derived(likesFilter(page.url.searchParams.get('filter')))
</script>

<svelte:head><title>Saved</title></svelte:head>
<Header pageHeader>Saved</Header>
<nav aria-label="Filter saves" class="flex justify-center mb-3">
  <ButtonGroup orientation="horizontal" class="flex">
    {#each ['all', 'posts', 'comments'] as option}
      <Button
        href={option === 'all' ? '/saved' : `/saved?filter=${option}`}
        color={filter === option ? 'primary' : 'secondary'}
        aria-current={filter === option ? 'page' : undefined}
        data-sveltekit-keepfocus
        data-sveltekit-noscroll
      >
        {$t(`content.${option}`)}
      </Button>
    {/each}
  </ButtonGroup>
</nav>
<SavedFeed {filter} />
