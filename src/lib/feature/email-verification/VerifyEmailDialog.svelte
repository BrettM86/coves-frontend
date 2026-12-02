<script lang="ts">
  import { invalidate } from '$app/navigation'
  import { coves } from '$lib/api/client.svelte'
  import { t } from '$lib/app/state/i18n'
  import { log } from '$lib/app/util/log'
  import { Button, Modal, TextInput } from '$lib/ui/kit'
  import { EmailVerificationFlow } from './flow.svelte'

  let { open = $bindable(false) }: { open?: boolean } = $props()

  // The session refresh waits until the dialog closes: invalidate resets
  // page.state, which removes the Modal's history entry and closes it before
  // the user sees the done step.
  let verified = $state(false)

  const flow = new EmailVerificationFlow({
    request: () => coves().requestEmailVerification(),
    confirm: (code) => coves().confirmEmailVerification(code),
    onVerified: () => {
      verified = true
    },
  })

  $effect(() => {
    if (open || !verified) return
    verified = false
    invalidate('app:session').catch((error: unknown) =>
      log.warn('[emailVerification] session refresh failed', error),
    )
  })
</script>

<Modal bind:open title={$t('emailVerification.title')}>
  <div class="flex flex-col gap-4">
    {#if flow.step === 'done'}
      <p data-testid="verify-email-done" role="status">
        {$t('emailVerification.done')}
      </p>
      <Button color="primary" size="lg" onclick={() => (open = false)}>
        {$t('emailVerification.close')}
      </Button>
    {:else if flow.step === 'start'}
      <p class="text-sm text-slate-600 dark:text-zinc-400">
        {$t('emailVerification.startDescription')}
      </p>
    {:else}
      <form
        class="flex flex-col gap-4"
        onsubmit={(event) => {
          event.preventDefault()
          void flow.confirmCode()
        }}
      >
        <TextInput
          label={$t('emailVerification.codeLabel')}
          bind:value={flow.code}
          data-testid="verify-email-code"
          inputmode="numeric"
          autocomplete="one-time-code"
        />
        <Button
          color="primary"
          size="lg"
          submit
          loading={flow.busy}
          disabled={flow.busy || !flow.canConfirm}
          data-testid="verify-email-confirm"
        >
          {$t('emailVerification.confirm')}
        </Button>
      </form>
    {/if}

    {#if flow.error}
      <p
        data-testid="verify-email-error"
        role="alert"
        class="text-sm text-red-600 dark:text-red-400"
      >
        {$t(`emailVerification.errors.${flow.error}`)}
        {#if flow.error === 'signInAgain'}
          <a href="/login" class="font-medium underline">
            {$t('emailVerification.errors.signInLink')}
          </a>
        {/if}
      </p>
    {/if}

    {#if flow.step === 'start'}
      <Button
        color="primary"
        size="lg"
        loading={flow.busy}
        disabled={flow.busy}
        onclick={() => flow.requestCode()}
        data-testid="verify-email-send"
      >
        {$t('emailVerification.send')}
      </Button>
    {:else if flow.step === 'code'}
      <Button
        color="tertiary"
        disabled={flow.busy}
        onclick={() => flow.resend()}
        data-testid="verify-email-resend"
      >
        {$t('emailVerification.resend')}
      </Button>
    {/if}
  </div>
</Modal>
