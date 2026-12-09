<script lang="ts">
  import { browser } from '$app/environment'
  import { profile } from '$lib/app/state/auth.svelte'
  import { t } from '$lib/app/state/i18n'
  import { needsEmailVerification } from './needs'
  import VerifyEmailDialog from './VerifyEmailDialog.svelte'

  const DISMISSED_PREFIX = 'coves:verifyEmailDismissed:'

  // Storage can be blocked or missing; dismissal then lasts only this page.
  function storedDismissal(did: string): boolean {
    try {
      return sessionStorage.getItem(DISMISSED_PREFIX + did) === '1'
    } catch {
      return false
    }
  }

  let dismissedHere = $state<string[]>([])
  let open = $state(false)

  const did = $derived(
    profile.current.type === 'authenticated' ? profile.current.did : undefined,
  )
  const visible = $derived(
    browser &&
      did !== undefined &&
      needsEmailVerification(profile.current) &&
      !dismissedHere.includes(did) &&
      !storedDismissal(did),
  )

  // The dialog belongs to the account that opened it; switching accounts
  // closes it so the next account never sees it pop open.
  $effect.pre(() => {
    void did
    open = false
  })

  function dismiss(): void {
    if (!did) return
    dismissedHere = [...dismissedHere, did]
    try {
      sessionStorage.setItem(DISMISSED_PREFIX + did, '1')
    } catch {
      // Already hidden for this page; nothing else to keep.
    }
  }
</script>

{#if visible}
  <div
    data-testid="verify-email-banner"
    role="status"
    class="relative z-10 mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 text-slate-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
  >
    <p>{$t('emailVerification.banner')}</p>
    <div class="flex shrink-0 items-center gap-4">
      <button
        type="button"
        data-testid="verify-email-open"
        onclick={() => (open = true)}
        class="rounded-sm font-semibold underline underline-offset-4 hover:no-underline focus-visible:outline-2 focus-visible:outline-offset-4"
      >
        {$t('emailVerification.verify')}
      </button>
      <button
        type="button"
        data-testid="verify-email-dismiss"
        onclick={dismiss}
        class="rounded-sm text-slate-600 underline underline-offset-4 hover:no-underline focus-visible:outline-2 focus-visible:outline-offset-4 dark:text-zinc-400"
      >
        {$t('emailVerification.dismiss')}
      </button>
    </div>
  </div>
{/if}

<!-- Outside the banner so the done step stays on screen if another session
     refresh hides the banner while it is open; keyed so a flow never carries
     across accounts. -->
{#key did}
  {#if did}
    <VerifyEmailDialog bind:open />
  {/if}
{/key}
