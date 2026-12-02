<script lang="ts">
  import { t } from '$lib/app/state/i18n'
  import CommunityForm from '$lib/feature/community/CommunityForm.svelte'
  import Placeholder from '$lib/ui/info/Placeholder.svelte'
  import { Lock } from '$lib/ui/kit/icon'

  let { data } = $props()
</script>

<svelte:head>
  <title>{$t('form.createCommunity.title')}</title>
</svelte:head>

<!-- An unknown permission keeps the form: a session expiry must not drop the
     draft, and the backend refuses creation if it is not allowed. Only a guest
     is denied, so the denial asks them to sign in. -->
{#if data.communityCreation !== 'denied'}
  <CommunityForm>
    {#snippet formtitle()}
      <div class="flex flex-col gap-1">
        <h2 class="text-2xl font-medium tracking-tight font-display">
          {$t('form.createCommunity.title')}
        </h2>
        <p class="text-slate-600 dark:text-zinc-400">
          {$t('form.createCommunity.intro')}
        </p>
      </div>
    {/snippet}
  </CommunityForm>
{:else}
  <Placeholder icon={Lock} title={$t('nav.create.logingate')} class="my-auto" />
{/if}
