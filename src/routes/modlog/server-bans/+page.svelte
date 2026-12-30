<script lang="ts">
  import { invalidateAll } from '$app/navigation'
  import { coves } from '$lib/api/client.svelte'
  import type { ServerBanPreview, ServerTarget } from '$lib/api/coves/types'
  import { XrpcError } from '$lib/api/coves/xrpc'
  import { t } from '$lib/app/state/i18n'
  import { log } from '$lib/app/util/log'
  import { isExpiredSessionError } from '$lib/app/util/session-expired-error'
  import { feeds } from '$lib/feature/feeds/feed.svelte'
  import { removalReasons } from '$lib/feature/moderation/admin-action'
  import { Button, toast } from '$lib/ui/kit'
  import { Header } from '$lib/ui/layout'
  import type { PageData } from './$types'

  let { data }: { data: PageData } = $props()
  const prefix = 'routes.modlog.serverBans.'
  const field =
    'h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-base font-normal dark:border-zinc-700 dark:bg-zinc-900'
  let target = $state('')
  let reason = $state('')
  let preview = $state<ServerBanPreview>()
  let lifting = $state.raw<ServerTarget>()
  let pending = $state<'preview' | 'ban' | 'lift'>()
  let failure = $state('')
  let banned = $derived(
    data.bans?.some((ban) => ban.hostname === preview?.hostname),
  )

  function reset() {
    preview = undefined
    lifting = undefined
    reason = ''
    failure = ''
  }

  function requestFailure(caught: unknown, fallback: 'unavailable' | 'failed') {
    if (isExpiredSessionError(caught)) return 'login'
    if (caught instanceof XrpcError) {
      if (caught.errorName === 'Forbidden') return 'forbidden'
      if (caught.errorName === 'InvalidSubject') return 'unverified'
      if (caught.errorName === 'InvalidRequest') return 'invalid'
    }
    log.error(
      `[server-bans] ${pending} failed`,
      caught instanceof XrpcError
        ? caught.errorName
        : caught instanceof Error
          ? caught.name
          : typeof caught,
    )
    return fallback
  }

  async function inspect(event: SubmitEvent) {
    event.preventDefault()
    const value = target.trim()
    if (!value || pending) return
    reset()
    pending = 'preview'
    try {
      preview = await coves().previewServerBan(
        value.startsWith('did:') ? { actor: value } : { hostname: value },
      )
    } catch (caught) {
      failure = requestFailure(caught, 'unavailable')
    } finally {
      pending = undefined
    }
  }

  async function changeBan() {
    const server = lifting ?? preview
    if (pending || !server || (!lifting && (!reason || banned))) return
    const { hostname } = server
    pending = lifting ? 'lift' : 'ban'
    failure = ''
    try {
      const { outcome } = lifting
        ? await coves().unbanServer({ hostname })
        : await coves().banServer({ hostname, reason })
      feeds.clear()
      const message =
        outcome === 'unchanged' ? 'unchanged' : lifting ? 'unbanned' : 'banned'
      toast({ type: 'info', content: $t(prefix + message, { host: hostname }) })
      reset()
      target = ''
      try {
        await invalidateAll()
      } catch (caught) {
        log.warn(
          '[server-bans] refresh failed',
          caught instanceof Error ? caught.name : typeof caught,
        )
        failure = 'refreshFailed'
      }
    } catch (caught) {
      failure = requestFailure(caught, 'failed')
    } finally {
      pending = undefined
    }
  }
</script>

<svelte:head><title>{$t(prefix + 'title')}</title></svelte:head>
<Header pageHeader>
  {#snippet extended()}
    <div class="flex flex-col gap-1.5">
      <h1 class="text-3xl font-medium tracking-tight">
        {$t(prefix + 'title')}
      </h1>
      <p class="text-sm text-slate-600 dark:text-zinc-400">
        {$t(prefix + 'description')}
      </p>
    </div>
  {/snippet}
</Header>

{#if data.awaitingLogin}
  <p>{$t(prefix + 'login')}</p>
{:else if !data.bans}
  <p role="alert" class="py-4">{$t(prefix + 'unavailable')}</p>
  <Button onclick={() => invalidateAll()}>{$t('routes.modlog.retry')}</Button>
{:else}
  <form
    class="flex flex-col gap-3 py-4 sm:flex-row sm:items-end"
    onsubmit={inspect}
  >
    <label class="flex min-w-0 flex-1 flex-col gap-1.5 text-sm font-medium">
      {$t(prefix + 'target')}
      <input
        name="target"
        class={field}
        bind:value={target}
        oninput={reset}
        disabled={!!pending}
        required
        placeholder="social.example"
        autocapitalize="off"
        autocomplete="off"
        spellcheck="false"
      />
    </label>
    <Button
      submit
      size="lg"
      class="min-h-11"
      color="primary"
      loading={pending === 'preview'}
      disabled={!target.trim() || !!pending}
    >
      {$t(prefix + 'preview')}
    </Button>
  </form>

  <div aria-live="polite">
    {#if preview}
      <section
        class="flex flex-col gap-3 rounded-xl bg-slate-50 p-4 text-sm dark:bg-zinc-900"
      >
        <div>
          <h2 class="text-lg font-medium wrap-anywhere">{preview.hostname}</h2>
          <p class="font-medium">
            {$t(prefix + 'impact', {
              total: preview.knownAccountCount,
            })}
          </p>
          <p>
            {$t(prefix + 'breakdown', {
              pds: preview.pdsAccountCount,
              origin: preview.activityPubAccountCount,
            })}
          </p>
          {#if preview.pdsAccountCount + preview.activityPubAccountCount > preview.knownAccountCount}
            <p class="text-slate-600 dark:text-zinc-400">
              {$t(prefix + 'overlap')}
            </p>
          {/if}
        </div>
        {#if banned}
          <p>{$t(prefix + 'already')}</p>
        {:else}
          <p>{$t(prefix + 'effect')}</p>
          {#if preview.sharedBridge}
            <p class="font-medium text-amber-900 dark:text-amber-300">
              {$t(prefix + 'bridge')}
            </p>
          {/if}
          <div class="flex flex-col gap-3 sm:flex-row sm:items-end">
            <label class="flex flex-1 flex-col gap-1.5 font-medium">
              {$t(prefix + 'reason')}
              <select
                class={field}
                name="reason"
                required
                bind:value={reason}
                disabled={!!pending}
              >
                <option value="" disabled>{$t(prefix + 'choose')}</option>
                {#each removalReasons as option (option.value)}
                  <option value={option.value}>{$t(option.label)}</option>
                {/each}
              </select>
            </label>
            <Button
              color="danger"
              size="lg"
              class="min-h-11"
              disabled={!reason || !!pending}
              loading={pending === 'ban'}
              onclick={changeBan}
            >
              {$t(prefix + 'ban')}
            </Button>
          </div>
        {/if}
      </section>
    {/if}
  </div>
  {#if failure && !lifting}<p
      role="alert"
      class="py-2 text-red-700 dark:text-red-400"
    >
      {$t(prefix + failure)}
    </p>{/if}
  <h2 class="mt-6 mb-2 text-lg font-medium">{$t(prefix + 'active')}</h2>
  {#each data.bans as ban (ban.hostname)}
    <section
      class="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 py-3 dark:border-zinc-800"
    >
      <h3 class="min-w-0 font-medium wrap-anywhere">{ban.hostname}</h3>
      {#if lifting?.hostname === ban.hostname}
        <p class="w-full text-sm">{$t(prefix + 'restore')}</p>
        <div class="flex gap-2">
          <Button disabled={!!pending} onclick={reset}>
            {$t(prefix + 'cancel')}
          </Button>
          <Button
            color="primary"
            loading={pending === 'lift'}
            onclick={changeBan}
          >
            {$t(prefix + 'confirmUnban')}
          </Button>
        </div>
        {#if failure}<p role="alert" class="text-red-700 dark:text-red-400">
            {$t(prefix + failure)}
          </p>{/if}
      {:else}
        <Button
          disabled={!!pending}
          onclick={() => {
            reset()
            lifting = ban
          }}
        >
          {$t(prefix + 'unban')}
        </Button>
      {/if}
    </section>
  {:else}
    <p class="text-sm text-slate-600 dark:text-zinc-400">
      {$t(prefix + 'empty')}
    </p>
  {/each}
{/if}
