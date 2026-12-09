<script lang="ts">
  import { page } from '$app/state'
  import { t } from '$lib/app/state/i18n'
  import { loginUrl } from '$lib/app/util/login-url'
  import { Button, Modal } from '$lib/ui/kit'
  import { signInPrompt } from './sign-in-prompt.svelte'
</script>

<!-- Mounted only while open, so its portal comes after any dialog that is
     already open and stacks on top of it. -->
{#if signInPrompt.open}
  <Modal bind:open={signInPrompt.open} title={$t('signInPrompt.title')}>
    <p>{$t('signInPrompt.body')}</p>
    <div class="mt-2 flex w-full">
      <Button
        href={loginUrl(page.url)}
        class="w-full"
        color="primary"
        size="lg"
        rounding="xl"
      >
        {$t('signInPrompt.signIn')}
      </Button>
    </div>
  </Modal>
{/if}
