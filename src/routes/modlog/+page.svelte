<script lang="ts">
  import { onMount } from 'svelte'
  import { SvelteURLSearchParams } from 'svelte/reactivity'
  import { goto, invalidateAll } from '$app/navigation'
  import { page } from '$app/state'
  import { locale, t } from '$lib/app/state/i18n'
  import { groupModlogByDay } from '$lib/feature/modlog/day-groups'
  import {
    clearFiltersHref,
    contentTypeFromQuery,
    dateRangeFromQuery,
    hasActiveFilters,
    isUsableDay,
    moreFilterChips,
    moreFiltersCount,
    newestPageHref,
    nextPageHref,
    normalizeAdminToPublicFilters,
    normalizePublicFilters,
    withContentType,
    withDateRange,
    withFilter,
    withoutFilter,
    withoutMoreFilter,
    type ModlogChipParam,
    type ModlogContentType,
    type ModlogDateRange,
    type ModlogMoreFilterChip,
  } from '$lib/feature/modlog/filters'
  import ModlogCommunityPicker from '$lib/feature/modlog/ModlogCommunityPicker.svelte'
  import ModlogEntry from '$lib/feature/modlog/ModlogEntry.svelte'
  import ModlogViewSwitch from '$lib/feature/modlog/ModlogViewSwitch.svelte'
  import { modlogRestoreTarget } from '$lib/feature/modlog/restore-target'
  import { Button, Menu, MenuButton, Popover } from '$lib/ui/kit'
  import {
    Check,
    ChevronDown,
    Gavel,
    Icon,
    SlidersHorizontal,
    X,
  } from '$lib/ui/kit/icon'
  import { Header } from '$lib/ui/layout'
  import type { PageData } from './$types'

  let { data }: { data: PageData } = $props()
  const contentTypeId = $props.id()
  // Day headings group in UTC on the server and in the first client render,
  // so hydration matches whatever the server's zone; then the viewer's zone.
  let mounted = $state(false)
  onMount(() => {
    mounted = true
  })
  const actionCount = $derived(
    data.view === 'admin' ? data.adminActions.length : data.actions.length,
  )

  // The filters the loaded page used. The public log loaded only its public
  // filters, and an admin URL that fell back to it also without the admin
  // cursor. The address bar keeps any filters the request ignored.
  const committedQuery = $derived(
    data.view === 'admin'
      ? page.url.searchParams
      : page.url.searchParams.get('view') === 'admin'
        ? normalizeAdminToPublicFilters(page.url.searchParams)
        : normalizePublicFilters(page.url.searchParams),
  )
  // The query the next edit builds on. Each navigation overrides it so a
  // second edit made before the first navigation's load finishes keeps the
  // first edit; it resets to committedQuery whenever the page loads.
  let query = $derived(committedQuery)
  const paginationQuery = $derived(
    data.view === 'public'
      ? normalizePublicFilters(page.url.searchParams)
      : page.url.searchParams,
  )
  const navigationPending = $derived(query !== committedQuery)
  const contentType = $derived(contentTypeFromQuery(query))
  const dateRange = $derived(dateRangeFromQuery(query))
  const moreCount = $derived(moreFiltersCount(query))
  const moreChips = $derived(moreFilterChips(query))
  const community = $derived(query.get('community') || undefined)
  const chipParams: ModlogChipParam[] = [
    'subject',
    'origin',
    'authority',
    'collection',
  ]

  const actionOptions = $derived([
    { value: '', labelKey: 'modlog.filters.allActions' },
    { value: 'remove', labelKey: 'modlog.filters.removals' },
    { value: 'restore', labelKey: 'modlog.filters.restores' },
    ...(data.view === 'admin'
      ? [
          { value: 'ban-server', labelKey: 'routes.modlog.serverBans.title' },
          {
            value: 'unban-server',
            labelKey: 'routes.modlog.serverBans.lifted',
          },
        ]
      : []),
    // The public log filters by label actions only within a community.
    ...(data.view === 'admin' || community
      ? [
          { value: 'label', labelKey: 'modlog.filters.labels' },
          { value: 'retract-label', labelKey: 'modlog.filters.labelRemovals' },
        ]
      : []),
  ])
  const currentAction = $derived(
    actionOptions.find((option) => option.value === query.get('action')) ??
      actionOptions[0],
  )
  const contentTypeOptions: { value: ModlogContentType; labelKey: string }[] = [
    { value: 'all', labelKey: 'modlog.filters.all' },
    { value: 'post', labelKey: 'modlog.filters.posts' },
    { value: 'comment', labelKey: 'modlog.filters.comments' },
  ]

  let actionMenuOpen = $state(false)
  let moreFiltersOpen = $state(false)

  const linkButtonClass =
    'inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 text-sm font-medium text-slate-900 shadow-xs hover:bg-slate-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800'
  const fieldClass =
    'h-9 rounded-xl border border-slate-200 bg-white px-2.5 text-sm font-normal text-slate-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100'
  const fieldLabelClass =
    'flex flex-col gap-1.5 text-sm font-medium text-slate-700 dark:text-zinc-300'

  function modlogHref(params: URLSearchParams): string {
    const search = params.toString()
    return search ? `/modlog?${search}` : '/modlog'
  }

  function adminViewHref(params: URLSearchParams): string {
    const adminQuery = new SvelteURLSearchParams(params)
    adminQuery.delete('cursor')
    adminQuery.set('view', 'admin')
    return modlogHref(adminQuery)
  }

  function navigate(params: URLSearchParams): void {
    query = params
    void goto(modlogHref(params), { keepFocus: true, noScroll: true })
  }

  function isPlainPrimaryClick(event: MouseEvent): boolean {
    return (
      event.button === 0 &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.shiftKey &&
      !event.altKey
    )
  }

  function followLink(event: MouseEvent, href: string): void {
    if (!isPlainPrimaryClick(event)) return
    event.preventDefault()
    navigate(new URL(href, page.url).searchParams)
  }

  // Next and Newest change pages, so they keep SvelteKit's default scroll to
  // top and focus reset instead of navigate()'s filter-edit options.
  function paginate(event: MouseEvent, href: string): void {
    if (!isPlainPrimaryClick(event)) return
    event.preventDefault()
    query = new URL(href, page.url).searchParams
    void goto(href)
  }

  // A plain chip click goes through navigate() so the pending query sees the
  // removal; modified clicks keep the href's default (new tab, window, save).
  function removeChip(event: MouseEvent, without: URLSearchParams): void {
    if (!isPlainPrimaryClick(event)) return
    event.preventDefault()
    navigate(without)
  }

  function pickAction(value: string): void {
    actionMenuOpen = false
    navigate(withFilter(query, 'action', value || undefined))
  }

  // In the public view a label action needs a community, so clearing the
  // community clears a label action too.
  function pickCommunity(did: string | undefined): void {
    const next = withFilter(query, 'community', did)
    navigate(data.view === 'public' ? normalizePublicFilters(next) : next)
  }

  function pickContentType(value: ModlogContentType): void {
    if (value === contentType) return
    navigate(withContentType(query, value))
  }

  // While a year is typed digit by digit the date input reports 0002-,
  // 0020-, 0202-; only a usable day or a cleared field changes the filter.
  function pickDate(edge: keyof ModlogDateRange, value: string): void {
    if (value && !isUsableDay(value)) return
    navigate(withDateRange(query, { ...dateRange, [edge]: value }))
  }

  function resetMoreFilters(): void {
    navigate(
      withoutMoreFilter(
        withoutMoreFilter(withoutMoreFilter(query, 'type'), 'actor'),
        'dates',
      ),
    )
  }

  function utcDay(day: string): Date {
    return new Date(`${day}T00:00:00Z`)
  }

  function dateRangeText(range: ModlogDateRange): string {
    const format = new Intl.DateTimeFormat($locale, {
      timeZone: 'UTC',
      dateStyle: 'medium',
    })
    if (range.from && range.to) {
      // Older engines throw on a reversed range; show its two ends as given.
      return range.from <= range.to
        ? format.formatRange(utcDay(range.from), utcDay(range.to))
        : `${format.format(utcDay(range.from))} – ${format.format(utcDay(range.to))}`
    }
    if (range.from) {
      return $t('modlog.filters.since', {
        date: format.format(utcDay(range.from)),
      })
    }
    return $t('modlog.filters.until', {
      date: range.to ? format.format(utcDay(range.to)) : '',
    })
  }

  function moreChipText(chip: ModlogMoreFilterChip): string {
    if (chip.param === 'type') {
      return $t(
        chip.contentType === 'post'
          ? 'modlog.filters.posts'
          : 'modlog.filters.comments',
      )
    }
    if (chip.param === 'actor') {
      return $t('modlog.filters.chip', {
        label: $t('modlog.filters.moderator'),
        value: chip.actor,
      })
    }
    return dateRangeText(chip.range)
  }

  function dayGroups<T extends Parameters<typeof groupModlogByDay>[0][number]>(
    entries: readonly T[],
  ) {
    return groupModlogByDay(entries, {
      now: new Date(),
      // Read per render: the viewer's zone, not the one the module loaded in.
      timeZone: mounted
        ? Intl.DateTimeFormat().resolvedOptions().timeZone
        : 'UTC',
      locale: $locale,
      labels: {
        today: $t('modlog.day.today'),
        yesterday: $t('modlog.day.yesterday'),
        unknown: $t('modlog.day.unknown'),
      },
    })
  }
</script>

<svelte:head>
  <title>{$t('routes.modlog.title')}</title>
</svelte:head>

{#snippet chip(param: string, text: string, without: URLSearchParams)}
  <a
    data-filter-chip={param}
    href={modlogHref(without)}
    onclick={(event) => removeChip(event, without)}
    aria-label={$t('modlog.filters.removeFilter', { filter: text })}
    class="inline-flex h-7 shrink-0 items-center gap-1 rounded-full border border-slate-300 bg-white py-0 pr-1.5 pl-2.5 text-sm text-slate-700 hover:bg-slate-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
  >
    {text}
    <Icon src={X} size="14" />
  </a>
{/snippet}

<div class="flex flex-col">
  <Header pageHeader>
    {#snippet extended()}
      <div class="flex flex-wrap items-end justify-between gap-3">
        <div class="flex min-w-0 flex-col gap-1.5">
          <h1
            class="flex items-center gap-2 text-3xl font-medium tracking-tight"
          >
            {$t('routes.modlog.title')}
          </h1>
          <p class="text-sm text-slate-600 dark:text-zinc-400">
            {$t(
              data.view === 'admin'
                ? 'modlog.description.admin'
                : 'modlog.description.public',
            )}
          </p>
        </div>
        {#if data.adminViewAllowed}
          <div class="flex flex-wrap items-center gap-2">
            <a href="/modlog/server-bans" class={linkButtonClass}>
              {$t('routes.modlog.serverBans.title')}
            </a>
            <a href="/modlog/appeals" class={linkButtonClass}>
              {$t('routes.modlog.appeals.link')}
            </a>
            <ModlogViewSwitch
              view={data.view}
              publicHref={modlogHref(normalizeAdminToPublicFilters(query))}
              adminHref={adminViewHref(query)}
              onFollowLink={followLink}
            />
          </div>
        {/if}
      </div>
      <section
        class="flex flex-col gap-2.5"
        aria-label={$t('modlog.filters.label')}
      >
        <!-- Scrolls sideways at phone width; the popovers are portalled, so
             the overflow does not clip them. -->
        <div
          class="-mx-4 flex items-center gap-2 overflow-x-auto px-4 pb-0.5 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0"
        >
          <Menu bind:open={actionMenuOpen}>
            {#snippet target(attachment)}
              <Button
                {@attach attachment}
                color="secondary"
                size="md"
                class="shrink-0 gap-1.5"
                aria-haspopup="menu"
                aria-expanded={actionMenuOpen}
              >
                <Icon src={Gavel} size="16" />
                {$t(currentAction.labelKey)}
                <Icon src={ChevronDown} size="14" />
              </Button>
            {/snippet}
            {#each actionOptions as option (option.value)}
              <MenuButton
                role="menuitemradio"
                aria-checked={option === currentAction}
                onclick={() => pickAction(option.value)}
              >
                {$t(option.labelKey)}
                {#snippet suffix()}
                  {#if option === currentAction}
                    <Icon
                      src={Check}
                      size="16"
                      class="ml-auto text-primary-900 dark:text-primary-100"
                    />
                  {/if}
                {/snippet}
              </MenuButton>
            {/each}
          </Menu>
          <ModlogCommunityPicker
            selected={community}
            selectedName={community &&
            data.names &&
            Object.hasOwn(data.names.communityNames, community)
              ? data.names.communityNames[community]
              : undefined}
            onSelect={pickCommunity}
          />
          <Popover
            bind:open={moreFiltersOpen}
            placement="bottom-start"
            popoverClass="w-[min(21rem,calc(100vw-2rem))]"
          >
            {#snippet target(attachment)}
              <Button
                {@attach attachment}
                color="secondary"
                size="md"
                class="shrink-0 gap-1.5"
                aria-haspopup="dialog"
                aria-expanded={moreFiltersOpen}
              >
                <Icon src={SlidersHorizontal} size="16" />
                {$t('modlog.filters.more')}
                {#if moreCount > 0}
                  <span
                    class="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-slate-900 px-1.5 text-[11px] font-semibold text-white dark:bg-zinc-100 dark:text-zinc-900"
                  >
                    {moreCount}
                  </span>
                {/if}
              </Button>
            {/snippet}
            {#snippet popover()}
              <div
                data-autoclose="false"
                role="dialog"
                aria-label={$t('modlog.filters.more')}
                class="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-lg dark:border-zinc-800 dark:bg-zinc-900"
              >
                <div class="flex flex-col gap-1.5">
                  <span
                    id={`${contentTypeId}-label`}
                    class="text-sm font-medium text-slate-700 dark:text-zinc-300"
                  >
                    {$t('modlog.filters.content')}
                  </span>
                  <div
                    role="radiogroup"
                    aria-labelledby={`${contentTypeId}-label`}
                    class="grid grid-cols-3 gap-0.5 rounded-xl bg-slate-100 p-[3px] dark:bg-zinc-950"
                  >
                    {#each contentTypeOptions as option (option.value)}
                      <label
                        class="flex h-8 cursor-pointer items-center justify-center rounded-lg text-sm font-medium text-slate-600 has-checked:bg-white has-checked:text-slate-900 has-checked:shadow-sm has-focus-visible:ring-2 has-focus-visible:ring-primary-900 dark:text-zinc-400 dark:has-checked:bg-zinc-800 dark:has-checked:text-zinc-100 dark:has-focus-visible:ring-primary-100"
                      >
                        <input
                          type="radio"
                          name={`${contentTypeId}-type`}
                          value={option.value}
                          checked={contentType === option.value}
                          onchange={() => pickContentType(option.value)}
                          class="sr-only"
                        />
                        {$t(option.labelKey)}
                      </label>
                    {/each}
                  </div>
                </div>
                <label class={fieldLabelClass}>
                  {$t('modlog.filters.moderator')}
                  <input
                    name="actor"
                    type="text"
                    placeholder="@handle"
                    value={query.get('actor') ?? ''}
                    onchange={(event) =>
                      navigate(
                        withFilter(
                          query,
                          'actor',
                          // A handle may be typed with its leading "@".
                          event.currentTarget.value.trim().replace(/^@/, ''),
                        ),
                      )}
                    class={fieldClass}
                  />
                </label>
                <div class="grid grid-cols-2 gap-2.5">
                  <label class={fieldLabelClass}>
                    {$t('modlog.filters.from')}
                    <input
                      name="from"
                      type="date"
                      value={dateRange.from ?? ''}
                      onchange={(event) =>
                        pickDate('from', event.currentTarget.value)}
                      class={fieldClass}
                    />
                  </label>
                  <label class={fieldLabelClass}>
                    {$t('modlog.filters.to')}
                    <input
                      name="to"
                      type="date"
                      value={dateRange.to ?? ''}
                      onchange={(event) =>
                        pickDate('to', event.currentTarget.value)}
                      class={fieldClass}
                    />
                  </label>
                </div>
                <div
                  class="flex justify-end gap-2 border-t border-slate-100 pt-3 dark:border-zinc-800"
                >
                  <Button
                    color="secondary"
                    disabled={moreCount === 0}
                    onclick={resetMoreFilters}
                  >
                    {$t('modlog.filters.reset')}
                  </Button>
                  <Button
                    color="primary"
                    onclick={() => (moreFiltersOpen = false)}
                  >
                    {$t('modlog.filters.done')}
                  </Button>
                </div>
              </div>
            {/snippet}
          </Popover>
          {#if hasActiveFilters(query)}
            <a
              href={clearFiltersHref(data.view)}
              onclick={(event) =>
                followLink(event, clearFiltersHref(data.view))}
              class="shrink-0 px-2 text-sm text-slate-600 underline underline-offset-3 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-zinc-100"
            >
              {$t('modlog.clearFilters')}
            </a>
          {/if}
        </div>
        {#if moreChips.length > 0 || chipParams.some( (param) => query.get(param) )}
          <div class="flex flex-wrap gap-1.5">
            {#each moreChips as moreChip (moreChip.param)}
              {@render chip(
                moreChip.param,
                moreChipText(moreChip),
                withoutMoreFilter(query, moreChip.param),
              )}
            {/each}
            {#each chipParams as param (param)}
              {@const value = query.get(param)}
              <!-- A post or comment collection is the content type chip. -->
              {#if value && (param !== 'collection' || contentType === 'all')}
                {@render chip(
                  param,
                  $t('modlog.filters.chip', {
                    label: $t(`modlog.filters.chips.${param}`),
                    value,
                  }),
                  withoutFilter(query, param),
                )}
              {/if}
            {/each}
          </div>
        {/if}
      </section>
    {/snippet}
  </Header>
  {#if data.errorCode === 'ModerationUnavailable'}
    <div class="flex flex-col items-start gap-3">
      <p>{$t('routes.modlog.unavailable')}</p>
      <Button onclick={() => invalidateAll()}>
        {$t('routes.modlog.retry')}
      </Button>
    </div>
  {:else if data.errorCode === 'InvalidFilters'}
    <div class="flex flex-col items-start gap-3">
      <p>{$t('modlog.invalidFilters')}</p>
      <a
        data-modlog-clear-filters
        href={clearFiltersHref(data.view)}
        onclick={(event) => followLink(event, clearFiltersHref(data.view))}
        class={linkButtonClass}
      >
        {$t('modlog.clearFilters')}
      </a>
    </div>
  {:else}
    {#if data.noticeCode === 'CursorReset'}
      <p class="mb-3">{$t('modlog.cursorReset')}</p>
    {:else if data.noticeCode === 'AdminAccessLost'}
      <p class="mb-3">{$t('modlog.adminAccessLost')}</p>
    {:else if data.noticeCode === 'AdminViewUnavailable'}
      <p class="mb-3">{$t('modlog.adminViewUnavailable')}</p>
    {/if}
    {#if actionCount === 0}
      {#if hasActiveFilters(committedQuery)}
        <div class="flex flex-col items-start gap-3">
          <p class="text-slate-600 dark:text-zinc-400">
            {$t('modlog.noMatches')}
          </p>
          <a
            data-modlog-clear-filters
            href={clearFiltersHref(data.view)}
            onclick={(event) => followLink(event, clearFiltersHref(data.view))}
            class={linkButtonClass}
          >
            {$t('modlog.clearFilters')}
          </a>
        </div>
      {:else}
        <p class="text-slate-600 dark:text-zinc-400">
          {$t('routes.modlog.empty')}
        </p>
      {/if}
    {:else if data.view === 'admin'}
      {#each dayGroups(data.adminActions) as group, index (`${index} ${group.label}`)}
        <section aria-label={group.label}>
          <h2
            class="pt-4 pb-1 text-sm font-semibold text-slate-500 dark:text-zinc-400"
          >
            {group.label}
          </h2>
          {#each group.entries as entry (`${entry.action.ref.serviceDid} ${entry.action.ref.actionId}`)}
            {@const { action, ...admin } = entry}
            <ModlogEntry
              {action}
              {admin}
              names={data.names}
              reversedSnapshot={data.restoreSnapshots?.[
                `${action.ref.serviceDid} ${action.ref.actionId}`
              ]}
              restoreTarget={modlogRestoreTarget(entry, data.adminActions)}
            />
          {/each}
        </section>
      {/each}
    {:else}
      {#each dayGroups(data.actions) as group, index (`${index} ${group.label}`)}
        <section aria-label={group.label}>
          <h2
            class="pt-4 pb-1 text-sm font-semibold text-slate-500 dark:text-zinc-400"
          >
            {group.label}
          </h2>
          {#each group.entries as action (`${action.ref.serviceDid} ${action.ref.actionId}`)}
            <ModlogEntry
              {action}
              names={data.names}
              reversedSnapshot={data.restoreSnapshots?.[
                `${action.ref.serviceDid} ${action.ref.actionId}`
              ]}
            />
          {/each}
        </section>
      {/each}
    {/if}
    <!-- A cursor is only valid with the query that produced it, so Older
         actions reads the committed page.url and hides while a load is
         pending. -->
    {#if (data.cursor && !navigationPending) || query.has('cursor')}
      <nav
        class="flex justify-center gap-3 pt-5 pb-10"
        aria-label={$t('modlog.pagination.label')}
      >
        {#if query.has('cursor')}
          <a
            data-modlog-page="newest"
            href={newestPageHref(paginationQuery)}
            onclick={(event) =>
              paginate(event, newestPageHref(paginationQuery))}
            class={linkButtonClass}
          >
            {$t('modlog.pagination.newest')}
          </a>
        {/if}
        {#if data.cursor && !navigationPending}
          <a
            data-modlog-page="next"
            href={nextPageHref(paginationQuery, data.cursor)}
            onclick={(event) => paginate(event, event.currentTarget.href)}
            class={linkButtonClass}
          >
            {$t('modlog.pagination.next')}
          </a>
        {/if}
      </nav>
    {/if}
  {/if}
</div>
