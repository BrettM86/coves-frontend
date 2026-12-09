<script lang="ts">
  import { invalidate } from '$app/navigation'
  import { coves } from '$lib/api/client.svelte'
  import { t } from '$lib/app/state/i18n'
  import { log } from '$lib/app/util/log'
  import { Button, Modal } from '$lib/ui/kit'
  import EmailVerificationStep from './EmailVerificationStep.svelte'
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
    {:else}
      <EmailVerificationStep {flow} />
    {/if}
  </div>
</Modal>
