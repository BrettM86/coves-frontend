<script lang="ts">
  import { coves } from '$lib/api/client.svelte'
  import type {
    AtUri,
    CommunityViewDetailed,
    ReportQueueEntry,
  } from '$lib/api/coves/types'
  import { XrpcError } from '$lib/api/coves/xrpc'
  import { profile } from '$lib/app/state/auth.svelte'
  import { t } from '$lib/app/state/i18n'
  import { log } from '$lib/app/util/log'
  import { isExpiredSessionError } from '$lib/app/util/session-expired-error'
  import { Button, Spinner, toast } from '$lib/ui/kit'
  import { onMount } from 'svelte'
  import CommunityReportEntry from './CommunityReportEntry.svelte'

  interface Props {
    community: CommunityViewDetailed
  }

  let { community }: Props = $props()

  type ListState =
    'loading' | 'ready' | 'forbidden' | 'unavailable' | 'sessionExpired'

  let entries = $state<ReportQueueEntry[]>([])
  let cursor = $state<string | undefined>()
  let listState = $state<ListState>('loading')
  let loadingMore = $state(false)
  // Each load bumps this, so an older answer never overwrites a newer one.
  let generation = 0

  /** Loads the first page, or the page after `after` appended to the list. */
  async function load(after?: string): Promise<void> {
    const current = ++generation
    if (after === undefined) listState = 'loading'
    else loadingMore = true
    try {
      const page = await coves().listReports({
        community: community.did,
        ...(after === undefined ? {} : { cursor: after }),
      })
      if (current !== generation) return
      if (after === undefined) {
        entries = page.reports
      } else {
        // An entry dropped or kept here may come back on a later page.
        const shown = new Set(entries.map((entry) => entry.subject))
        entries = [
          ...entries,
          ...page.reports.filter((entry) => !shown.has(entry.subject)),
        ]
      }
      cursor = page.cursor
      listState = 'ready'
    } catch (error) {
      if (current !== generation) return
      // Only signing in again can load the queue; a Retry cannot succeed.
      if (isExpiredSessionError(error)) {
        if (after === undefined) {
          listState = 'sessionExpired'
        } else if (!profile.sessionExpired) {
          // The transport shows the banner for the current expired session.
          toast({ content: $t('toast.sessionExpired'), type: 'error' })
        }
        return
      }
      const name =
        error instanceof XrpcError
          ? error.errorName
          : error instanceof Error
            ? error.name
            : 'UnknownError'
      log.error('[reports] listReports failed', name)
      if (error instanceof XrpcError && error.errorName === 'Forbidden') {
        listState = 'forbidden'
      } else if (after === undefined) {
        listState = 'unavailable'
      } else {
        toast({
          content: $t('community.reports.errors.unavailable'),
          type: 'error',
        })
      }
    } finally {
      if (current === generation) loadingMore = false
    }
  }

  function drop(subject: AtUri): void {
    entries = entries.filter((entry) => entry.subject !== subject)
    // The loaded page is worked through; bring in the next one.
    if (entries.length === 0 && cursor && !loadingMore) void load(cursor)
  }

  onMount(() => {
    void load()
  })
</script>

<div class="flex flex-col gap-4">
  {#if listState === 'loading'}
    <div
      class="grid place-items-center py-8"
      role="status"
      aria-label={$t('aria.loading')}
    >
      <Spinner width={24} />
    </div>
  {:else if listState === 'forbidden'}
    <p role="alert" class="text-sm text-slate-600 dark:text-zinc-400">
      {$t('community.reports.errors.forbidden')}
    </p>
  {:else if listState === 'sessionExpired'}
    <p role="alert" class="text-sm text-slate-600 dark:text-zinc-400">
      {$t('toast.sessionExpired')}
    </p>
  {:else if listState === 'unavailable'}
    <div class="flex flex-wrap items-center gap-3">
      <p role="alert" class="text-sm text-slate-600 dark:text-zinc-400">
        {$t('community.reports.errors.unavailable')}
      </p>
      <Button color="secondary" size="md" onclick={() => load()}>
        {$t('moderation.adminAction.retry')}
      </Button>
    </div>
  {:else if entries.length === 0 && !cursor}
    <p class="text-sm text-slate-600 dark:text-zinc-400">
      {$t('community.reports.empty')}
    </p>
  {:else if entries.length > 0}
    <ul
      class="flex flex-col divide-y divide-slate-200 rounded-xl border border-slate-200 dark:divide-zinc-800 dark:border-zinc-800"
    >
      {#each entries as entry (entry.subject)}
        <CommunityReportEntry
          {entry}
          {community}
          onsettled={() => drop(entry.subject)}
        />
      {/each}
    </ul>
  {/if}
  {#if listState === 'ready' && cursor}
    <div class="flex justify-center">
      <Button
        color="secondary"
        size="md"
        disabled={loadingMore}
        onclick={() => load(cursor)}
      >
        {$t('common.next')}
      </Button>
    </div>
  {/if}
</div>
