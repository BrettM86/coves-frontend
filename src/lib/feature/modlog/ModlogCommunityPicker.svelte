<script lang="ts">
  import { coves } from '$lib/api/client.svelte'
  import type { CommunityView } from '$lib/api/coves/types'
  import { profile } from '$lib/app/state/auth.svelte'
  import { t } from '$lib/app/state/i18n'
  import { communityAddress } from '$lib/app/util/community'
  import { log } from '$lib/app/util/log'
  import Avatar from '$lib/ui/generic/Avatar.svelte'
  import { Button, Popover } from '$lib/ui/kit'
  import { autoHideScrollbar } from '$lib/ui/kit/util/auto-hide-scrollbar'
  import { Check, ChevronDown, Icon, Search, Users } from '$lib/ui/kit/icon'
  import { untrack } from 'svelte'
  import type { Attachment } from 'svelte/attachments'

  interface Props {
    /**
     * The raw ?community filter value: usually a DID from this picker, but a
     * handle or bare name when the URL was pasted.
     */
    selected?: string
    /** Display name shown on the pill for `selected`. */
    selectedName?: string
    /** Called with the picked community's DID, or undefined for All communities. */
    onSelect: (did: string | undefined) => void
  }

  let { selected, selectedName, onSelect }: Props = $props()

  const listLimit = 20
  const searchDelayMilliseconds = 200

  let open = $state(false)
  let query = $state('')
  let subscribed = $state<CommunityView[]>([])
  let others = $state<CommunityView[]>([])
  let results = $state<CommunityView[]>([])
  let loading = $state(false)
  let failed = $state(false)
  // Each load takes a number; only the newest one may write the lists, so a
  // slow older search cannot replace the results of the latest query.
  let latestRequest = 0
  let searchTimer: ReturnType<typeof setTimeout> | undefined

  const pillLabel = $derived(
    selected ? (selectedName ?? selected) : $t('modlog.filters.allCommunities'),
  )
  const searching = $derived(query.trim() !== '')

  // The error's name only: its message may carry the viewer's identity.
  function errorName(error: unknown): string {
    return error instanceof Error ? error.name : 'UnknownError'
  }

  async function loadBrowseLists(): Promise<void> {
    const request = ++latestRequest
    loading = true
    failed = false
    const api = coves()
    // Without the subscribed list the picker still offers every community;
    // only the all-communities list failing is an error.
    const [subscribedResult, allResult] = await Promise.allSettled([
      profile.isAuthenticated
        ? api.listCommunities({ limit: listLimit, subscribed: true })
        : Promise.resolve({ communities: [] }),
      api.listCommunities({ limit: listLimit }),
    ])
    if (request !== latestRequest) return
    loading = false
    if (subscribedResult.status === 'rejected') {
      log.warn(
        '[ModlogCommunityPicker] listing subscribed communities failed',
        undefined,
        { errorName: errorName(subscribedResult.reason) },
      )
    }
    if (allResult.status === 'rejected') {
      log.error(
        '[ModlogCommunityPicker] listing communities failed',
        undefined,
        { errorName: errorName(allResult.reason) },
      )
      failed = true
      return
    }
    const subscribedCommunities =
      subscribedResult.status === 'fulfilled'
        ? subscribedResult.value.communities
        : []
    const subscribedDids = new Set(
      subscribedCommunities.map((community) => community.did),
    )
    subscribed = subscribedCommunities
    others = allResult.value.communities.filter(
      (community) => !subscribedDids.has(community.did),
    )
  }

  async function search(q: string): Promise<void> {
    const request = ++latestRequest
    loading = true
    failed = false
    try {
      const response = await coves().searchCommunities({ q, limit: listLimit })
      if (request !== latestRequest) return
      results = response.communities
    } catch (err) {
      if (request !== latestRequest) return
      log.error('[ModlogCommunityPicker] community search failed', undefined, {
        errorName: errorName(err),
      })
      failed = true
    } finally {
      if (request === latestRequest) loading = false
    }
  }

  function onQueryInput(value: string): void {
    query = value
    clearTimeout(searchTimer)
    const q = value.trim()
    if (!q) {
      void loadBrowseLists()
      return
    }
    // Invalidate any in-flight load now, so its results never show for the
    // new query while the search waits out the typing delay.
    latestRequest++
    results = []
    failed = false
    loading = true
    searchTimer = setTimeout(() => void search(q), searchDelayMilliseconds)
  }

  $effect(() => {
    if (!open) return
    // Opening starts a fresh browse; only `open` should re-run this.
    untrack(() => {
      query = ''
      results = []
      void loadBrowseLists()
    })
    return () => clearTimeout(searchTimer)
  })

  function pick(did: string | undefined): void {
    open = false
    onSelect(did)
  }

  // The popover renders hidden and Portal moves it into view after mount, so
  // focus the search a frame later, once the focus trap has saved the trigger.
  const focusWhenShown: Attachment = (element) => {
    const frame = requestAnimationFrame(() =>
      (element as HTMLInputElement).focus(),
    )
    return () => cancelAnimationFrame(frame)
  }

  const optionClass =
    'flex w-full items-center gap-2.5 px-3.5 py-2 text-left hover:bg-slate-100 dark:hover:bg-zinc-800'
</script>

{#snippet communityOption(community: CommunityView)}
  <button type="button" class={optionClass} onclick={() => pick(community.did)}>
    <Avatar
      url={community.avatar}
      alt={community.displayName ?? community.name}
      width={30}
      circle={false}
      class="shrink-0 rounded-lg"
    />
    <span class="flex min-w-0 flex-1 flex-col">
      <span
        class="truncate text-sm font-medium text-slate-900 dark:text-zinc-100"
      >
        {community.displayName ?? community.name}
      </span>
      <span class="truncate text-xs text-slate-500 dark:text-zinc-400">
        {communityAddress(community)}
      </span>
    </span>
    {#if community.did === selected}
      <Icon
        src={Check}
        size="16"
        class="shrink-0 text-primary-900 dark:text-primary-100"
      />
    {/if}
  </button>
{/snippet}

{#snippet sectionLabel(text: string)}
  <div
    class="px-3.5 pt-2.5 pb-1 text-xs font-medium text-slate-500 dark:text-zinc-400"
  >
    {text}
  </div>
{/snippet}

<Popover
  bind:open
  placement="bottom-start"
  popoverClass="w-[min(21rem,calc(100vw-2rem))]"
>
  {#snippet target(attachment)}
    <Button
      {@attach attachment}
      color="secondary"
      size="md"
      class="max-w-60 shrink-0 gap-1.5"
      aria-haspopup="dialog"
      aria-expanded={open}
    >
      <Icon src={Users} size="16" />
      <span class="truncate">{pillLabel}</span>
      <Icon src={ChevronDown} size="14" />
    </Button>
  {/snippet}
  {#snippet popover()}
    <div
      data-autoclose="false"
      role="dialog"
      aria-label={$t('modlog.filters.community')}
      class="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-lg dark:border-zinc-800 dark:bg-zinc-900"
    >
      <div class="border-b border-slate-100 p-2.5 dark:border-zinc-800">
        <label
          class="flex h-9 items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-2.5 text-slate-500 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-400"
        >
          <Icon src={Search} size="16" />
          <input
            {@attach focusWhenShown}
            type="search"
            value={query}
            oninput={(event) => onQueryInput(event.currentTarget.value)}
            aria-label={$t('modlog.filters.searchCommunities')}
            placeholder={$t('modlog.filters.searchCommunities')}
            class="h-8 min-w-0 flex-1 border-0 bg-transparent p-0 text-sm text-slate-900 outline-none focus:ring-0 dark:text-zinc-100"
          />
        </label>
      </div>
      <div
        {@attach autoHideScrollbar}
        class="max-h-80 overflow-y-auto pt-1 pb-1.5"
      >
        {#if !searching}
          <button
            type="button"
            class={optionClass}
            onclick={() => pick(undefined)}
          >
            <span
              class="flex size-[30px] shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-700 dark:bg-zinc-800 dark:text-zinc-300"
            >
              <Icon src={Users} size="16" />
            </span>
            <span class="flex-1 text-sm font-medium">
              {$t('modlog.filters.allCommunities')}
            </span>
            {#if !selected}
              <Icon
                src={Check}
                size="16"
                class="shrink-0 text-primary-900 dark:text-primary-100"
              />
            {/if}
          </button>
        {/if}
        <div role="status">
          {#if failed}
            <p
              class="px-5 py-6 text-center text-sm text-red-600 dark:text-red-400"
            >
              {$t('modlog.filters.communitiesFailed')}
            </p>
          {:else if searching && results.length === 0 && !loading}
            <p class="px-5 py-7 text-center text-sm font-semibold">
              {$t('modlog.filters.noCommunityMatches', {
                query: query.trim(),
              })}
            </p>
          {/if}
        </div>
        {#if searching && !failed}
          {#each results as community (community.did)}
            {@render communityOption(community)}
          {/each}
        {:else if !failed}
          {#if subscribed.length > 0}
            {@render sectionLabel($t('modlog.filters.subscribed'))}
            {#each subscribed as community (community.did)}
              {@render communityOption(community)}
            {/each}
            {#if others.length > 0}
              {@render sectionLabel($t('modlog.filters.moreCommunities'))}
            {/if}
          {/if}
          {#each others as community (community.did)}
            {@render communityOption(community)}
          {/each}
        {/if}
      </div>
    </div>
  {/snippet}
</Popover>
