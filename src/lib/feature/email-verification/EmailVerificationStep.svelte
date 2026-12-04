<script lang="ts">
  import { t } from '$lib/app/state/i18n'
  import { Button } from '$lib/ui/kit'
  import { KeyRound } from '$lib/ui/kit/icon'
  import LineField from '$lib/feature/auth/LineField.svelte'
  import type { EmailVerificationFlow } from './flow.svelte'

  /** The send-code and enter-code steps, shared by the verify-email dialogs. */
  let { flow }: { flow: EmailVerificationFlow } = $props()
</script>

{#if flow.step === 'start'}
  <p class="text-sm text-slate-600 dark:text-zinc-400">
    {$t('emailVerification.startDescription')}
  </p>
{:else if flow.step === 'code'}
  <form
    class="flex flex-col gap-4"
    onsubmit={(event) => {
      event.preventDefault()
      void flow.confirmCode()
    }}
  >
    <LineField
      label={$t('emailVerification.codeLabel')}
      name="verify-email-code"
      icon={KeyRound}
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
