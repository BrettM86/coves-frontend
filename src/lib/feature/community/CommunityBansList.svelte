<script lang="ts">
  import { coves } from '$lib/api/client.svelte'
  import type {
    CommunityBan,
    CommunityViewDetailed,
  } from '$lib/api/coves/types'
  import { XrpcError } from '$lib/api/coves/xrpc'
  import { profile } from '$lib/app/state/auth.svelte'
  import { locale, t } from '$lib/app/state/i18n'
  import { userLink } from '$lib/app/util/links'
  import { log } from '$lib/app/util/log'
  import { isExpiredSessionError } from '$lib/app/util/session-expired-error'
  import { runLookupBatches } from '$lib/feature/modlog/names'
  import {
    openCommunityAction,
    type CommunitySettledOutcome,
  } from '$lib/feature/moderation/moderation.svelte'
  import { userLabel } from '$lib/feature/user/helpers'
  import { Button, Spinner, TextInput, toast } from '$lib/ui/kit'
  import {
    isValidDID,
    isValidHandle,
    usableHandle,
    type DID,
  } from '$lib/types/atproto'
  import { onMount } from 'svelte'
  import CommunityUnbanDialog from './CommunityUnbanDialog.svelte'

  interface Props {
    community: CommunityViewDetailed
  }

  let { community }: Props = $props()

  type ListState = 'loading' | 'ready' | 'forbidden' | 'unavailable'

  const canBan = $derived(
    community.viewer?.communityModeration?.includes('ban-account') ?? false,
  )
  const canUnban = $derived(
    community.viewer?.communityModeration?.includes('unban-account') ?? false,
  )

  let bans = $state<CommunityBan[]>([])
  let cursor = $state<string | undefined>()
  let listState = $state<ListState>('loading')
  let loadingMore = $state(false)
  // DID → handle; a failed lookup is absent and the row shows the DID.
  let handles = $state<Record<string, string>>({})
  // Each load bumps this, so an older answer never overwrites a newer one.
  let generation = 0

  // UTC for SSR and hydration so both render the same text; local after mount.
  let mounted = $state(false)

  function accountLabel(did: DID): string {
    return userLabel({ did, handle: handles[did] })
  }

  function endDate(expiresAt: string): string | undefined {
    const date = new Date(expiresAt)
    if (Number.isNaN(date.getTime())) return undefined
    return new Intl.DateTimeFormat($locale, {
      dateStyle: 'long',
      timeZone: mounted ? undefined : 'UTC',
    }).format(date)
  }

  async function lookUpHandles(page: CommunityBan[]): Promise<void> {
    const api = coves()
    const missing = [...new Set(page.map((entry) => entry.subject))].filter(
      (did) => !(did in handles),
    )
    const { failed, reasons } = await runLookupBatches(
      missing.map((actor) => async () => {
        const handle = usableHandle((await api.getProfile({ actor })).handle)
        if (handle) handles[actor] = handle
      }),
    )
    if (failed > 0) {
      log.warn('[bans] name lookups failed; showing DIDs', undefined, {
        failed,
        total: missing.length,
        reasons,
      })
    }
  }

  /** Loads the first page, or the page after `after` appended to the list. */
  async function load(after?: string): Promise<void> {
    const current = ++generation
    if (after === undefined) listState = 'loading'
    else loadingMore = true
    try {
      const page = await coves().listBans({
        community: community.did,
        ...(after === undefined ? {} : { cursor: after }),
      })
      if (current !== generation) return
      if (after === undefined) {
        bans = page.bans
      } else {
        // A ban can cross the cursor boundary and come back on the next page.
        const shown = new Set(bans.map((entry) => entry.uri))
        bans = [...bans, ...page.bans.filter((entry) => !shown.has(entry.uri))]
      }
      cursor = page.cursor
      listState = 'ready'
      void lookUpHandles(page.bans)
    } catch (error) {
      if (current !== generation) return
      const name =
        error instanceof XrpcError
          ? error.errorName
          : error instanceof Error
            ? error.name
            : 'UnknownError'
      log.error('[bans] listBans failed', name)
      if (error instanceof XrpcError && error.errorName === 'Forbidden') {
        listState = 'forbidden'
      } else if (after === undefined) {
        listState = 'unavailable'
      } else {
        toast({
          content: $t('community.bans.errors.unavailable'),
          type: 'error',
        })
      }
    } finally {
      if (current === generation) loadingMore = false
    }
  }

  onMount(() => {
    mounted = true
    void load()
  })

  // The open unban confirmation, if any.
  let unbanning = $state<{ did: DID; label: string } | undefined>()
  let unbanOpen = $state(false)

  function openUnban(did: DID): void {
    unbanning = { did, label: accountLabel(did) }
    unbanOpen = true
  }

  function unbanSettled(
    did: DID,
    label: string,
    outcome: CommunitySettledOutcome<void>,
  ): void {
    bans = bans.map((entry) =>
      entry.subject === did ? { ...entry, active: false } : entry,
    )
    toast(
      outcome.code === 'AlreadyApplied'
        ? {
            type: 'info',
            content: $t('community.bans.notBanned', { account: label }),
          }
        : {
            type: 'success',
            content: $t('community.bans.unbanned', { account: label }),
          },
    )
  }

  function errorName(error: unknown): string {
    return error instanceof XrpcError
      ? error.errorName
      : error instanceof Error
        ? error.name
        : 'UnknownError'
  }

  // "Ban an account": a DID is used as typed, a handle is resolved first.
  let query = $state('')
  let notFound = $state<string | undefined>()
  let finding = $state(false)

  async function findAccount(): Promise<
    { did: DID; handle: string } | undefined
  > {
    const typed = query.trim().replace(/^@/, '')
    if (isValidDID(typed)) {
      const handle = await coves()
        .getProfile({ actor: typed })
        .then((found) => usableHandle(found.handle) ?? '')
        .catch((error: unknown) => {
          log.warn(
            '[bans] profile lookup failed; banning by DID alone',
            errorName(error),
          )
          return ''
        })
      return { did: typed, handle }
    }
    if (!isValidHandle(typed)) return undefined
    try {
      const { did } = await coves().resolveHandle({ handle: typed })
      return { did, handle: typed }
    } catch (error) {
      if (error instanceof XrpcError && error.status === 400) return undefined
      throw error
    }
  }

  function banSettled(
    label: string,
    outcome: CommunitySettledOutcome<void>,
  ): void {
    toast(
      outcome.code === 'AlreadyApplied'
        ? {
            type: 'info',
            content: $t('moderation.communityAction.ban.alreadyApplied', {
              account: label,
            }),
          }
        : {
            type: 'success',
            content: $t('moderation.communityAction.ban.applied', {
              account: label,
            }),
          },
    )
    query = ''
  }

  async function submitBan(event: SubmitEvent): Promise<void> {
    event.preventDefault()
    if (finding) return
    const typed = query.trim()
    if (!typed) return
    notFound = undefined
    finding = true
    try {
      const account = await findAccount()
      if (!account) {
        notFound = typed
        return
      }
      const label = userLabel(account)
      openCommunityAction<void, undefined>({
        authority: 'community',
        mode: 'ban',
        account: { ...account, community: community.did },
        subject: undefined,
        // Runs after the ban and after a Forbidden, so the list follows both.
        refresh: () => load(),
        onRefreshed: () => {},
        onSettled: (outcome) => banSettled(label, outcome),
      })
    } catch (error) {
      log.error('[bans] account lookup failed', errorName(error))
      // The transport shows the banner for the current expired session.
      if (isExpiredSessionError(error) && profile.sessionExpired) return
      toast({
        content: $t(
          isExpiredSessionError(error)
            ? 'toast.sessionExpired'
            : error instanceof XrpcError && error.status === 429
              ? 'error.rate_limit_error'
              : 'moderation.adminAction.errors.temporary',
        ),
        type: 'error',
      })
    } finally {
      finding = false
    }
  }
</script>

<div class="flex flex-col gap-4">
  {#if canBan && listState !== 'forbidden'}
    <form class="flex flex-col gap-1.5" onsubmit={submitBan}>
      <div class="flex flex-wrap items-end gap-2">
        <TextInput
          class="min-w-0 flex-1"
          label={$t('community.bans.banAccount.label')}
          placeholder={$t('community.bans.banAccount.placeholder')}
          autocomplete="off"
          spellcheck="false"
          bind:value={query}
        />
        <Button submit color="secondary" size="md" disabled={finding}>
          {$t('community.bans.banAccount.submit')}
        </Button>
      </div>
      {#if notFound !== undefined}
        <p role="alert" class="text-sm text-red-600 dark:text-red-400">
          {$t('community.bans.banAccount.notFound', { handle: notFound })}
        </p>
      {/if}
    </form>
  {/if}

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
      {$t('community.bans.errors.forbidden')}
    </p>
  {:else if listState === 'unavailable'}
    <div class="flex flex-wrap items-center gap-3">
      <p role="alert" class="text-sm text-slate-600 dark:text-zinc-400">
        {$t('community.bans.errors.unavailable')}
      </p>
      <Button color="secondary" size="md" onclick={() => load()}>
        {$t('moderation.adminAction.retry')}
      </Button>
    </div>
  {:else if bans.length === 0}
    <p class="text-sm text-slate-600 dark:text-zinc-400">
      {$t('community.bans.empty')}
    </p>
  {:else}
    <ul
      class="flex flex-col divide-y divide-slate-200 rounded-xl border border-slate-200 dark:divide-zinc-800 dark:border-zinc-800"
    >
      {#each bans as entry (entry.uri)}
        {@const handle = handles[entry.subject]}
        {@const ends = entry.expiresAt ? endDate(entry.expiresAt) : undefined}
        <li class="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
          <div class="flex min-w-0 flex-col gap-1">
            <a
              href={userLink({ did: entry.subject, handle })}
              class="min-w-0 truncate font-medium text-slate-900 hover:underline dark:text-zinc-100"
            >
              {handle ?? entry.subject}
            </a>
            {#if entry.reason}
              <p
                class="whitespace-pre-line break-words text-sm text-slate-700 dark:text-zinc-300"
              >
                {$t('community.bans.reason', { reason: entry.reason })}
              </p>
            {/if}
            <p class="text-xs text-slate-600 dark:text-zinc-400">
              {#if ends}
                {$t('community.bans.ends', { date: ends })}
              {:else if !entry.expiresAt}
                {$t('community.bans.permanent')}
              {/if}
            </p>
          </div>
          <div class="flex shrink-0 items-center gap-2">
            <span
              class={[
                'rounded-full px-2 py-0.5 text-xs font-medium',
                entry.active
                  ? 'bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300'
                  : 'bg-slate-100 text-slate-600 dark:bg-zinc-800 dark:text-zinc-400',
              ]}
            >
              {$t(
                entry.active
                  ? 'community.bans.inForce'
                  : 'community.bans.ended',
              )}
            </span>
            {#if entry.active && canUnban}
              <Button
                color="secondary"
                size="md"
                onclick={() => openUnban(entry.subject)}
              >
                {$t('community.bans.unban')}
              </Button>
            {/if}
          </div>
        </li>
      {/each}
    </ul>
    {#if cursor}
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
  {/if}
</div>

<!-- Keyed by identity: a dialog closed by Back keeps its own target, so a
     late settle reports its account and cannot close a newer dialog. -->
{#each unbanning ? [unbanning] : [] as target (target)}
  <CommunityUnbanDialog
    bind:open={
      () => unbanning === target && unbanOpen,
      (value) => {
        if (!value && unbanning === target) unbanOpen = false
      }
    }
    account={{ did: target.did, community: community.did }}
    label={target.label}
    onSettled={(outcome) => unbanSettled(target.did, target.label, outcome)}
    onPermissionLost={() => void load()}
  />
{/each}
