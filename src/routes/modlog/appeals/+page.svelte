<script lang="ts">
  import { coves } from '$lib/api/client.svelte'
  import { XrpcError } from '$lib/api/coves/xrpc'
  import { t } from '$lib/app/state/i18n'
  import { log } from '$lib/app/util/log'
  import AppealQueueRow from '$lib/feature/modlog/AppealQueueRow.svelte'
  import { Button, toast } from '$lib/ui/kit'
  import { Header } from '$lib/ui/layout'
  import type { PageData } from './$types'

  let { data }: { data: PageData } = $props()

  // The loaded page, then whatever Load more appends and decisions remove.
  let appeals = $derived(data.appeals)
  let cursor = $derived(data.cursor)
  let loadingMore = $state(false)
  // The failure belongs to the data it was loading after; new data clears it.
  let failedFor = $state.raw<PageData>()
  const loadMoreFailed = $derived(failedFor !== undefined && failedFor === data)

  function resolve(appealId: string, message?: string): void {
    appeals = appeals.filter((entry) => entry.appealId !== appealId)
    if (message) toast({ type: 'info', content: message })
  }

  async function loadMore(from: string): Promise<void> {
    if (loadingMore) return
    loadingMore = true
    failedFor = undefined
    const requestedFor = data
    try {
      const next = await coves().listAppeals({ cursor: from })
      // The page data changed meanwhile: this page continues another list.
      if (data !== requestedFor) return
      const shown = new Set(appeals.map((entry) => entry.appealId))
      appeals = [
        ...appeals,
        ...next.appeals.filter((entry) => !shown.has(entry.appealId)),
      ]
      cursor = next.cursor
    } catch (error) {
      log.error(
        '[appeals] next page failed',
        error instanceof XrpcError
          ? error.errorName
          : error instanceof Error
            ? error.name
            : typeof error,
      )
      if (data === requestedFor) failedFor = requestedFor
    } finally {
      loadingMore = false
    }
  }
</script>

<svelte:head>
  <title>{$t('routes.modlog.appeals.title')}</title>
</svelte:head>

<div class="flex flex-col">
  <Header pageHeader>
    {#snippet extended()}
      <div class="flex min-w-0 flex-col gap-1.5">
        <h1 class="text-3xl font-medium tracking-tight">
          {$t('routes.modlog.appeals.title')}
        </h1>
        <p class="text-sm text-slate-600 dark:text-zinc-400">
          {$t('routes.modlog.appeals.description')}
        </p>
      </div>
    {/snippet}
  </Header>

  {#if data.awaitingLogin}
    <p class="py-6 text-sm text-slate-500 dark:text-zinc-400">
      {$t('routes.modlog.appeals.awaitingLogin')}
    </p>
  {:else if appeals.length === 0 && !cursor}
    <p class="py-6 text-sm text-slate-500 dark:text-zinc-400">
      {$t('routes.modlog.appeals.empty')}
    </p>
  {:else}
    {#each appeals as entry (entry.appealId)}
      <AppealQueueRow
        {entry}
        onResolved={(message) => resolve(entry.appealId, message)}
      />
    {/each}
  {/if}

  {#if loadMoreFailed}
    <p class="pt-4 text-sm text-red-600 dark:text-red-400" role="alert">
      {$t('routes.modlog.appeals.loadMoreFailed')}
    </p>
  {/if}
  {#if cursor}
    {@const from = cursor}
    <Button
      class="mt-4 self-center"
      loading={loadingMore}
      onclick={() => loadMore(from)}
    >
      {$t('routes.modlog.appeals.loadMore')}
    </Button>
  {/if}
</div>
