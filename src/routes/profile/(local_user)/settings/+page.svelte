<script lang="ts">
  import { t } from '$lib/app/state/i18n'
  import { Header } from '$lib/ui/layout'
  import ProfileEditor from '../../ProfileEditor.svelte'
  import type { PageData } from './$types'

  interface Props {
    inline?: boolean
    data: PageData
    children?: import('svelte').Snippet
  }

  let { inline = false, data, children }: Props = $props()
</script>

<div class="flex h-full flex-col gap-4">
  {#if !inline}
    <Header pageHeader>{$t('routes.profile.edit')}</Header>
  {/if}
  {@render children?.()}

  {#if data.profile}
    <ProfileEditor profile={data.profile} blueskyImport />
  {:else}
    <p class="text-sm text-slate-600 dark:text-zinc-400">
      {$t('toast.sessionExpired')}
    </p>
  {/if}

  <section
    class="flex flex-col gap-2 border-t border-slate-200 pt-4 dark:border-zinc-800"
  >
    <h2 class="font-medium">{$t('form.profile.deleteAccount.heading')}</h2>
    <!-- The Go AppView owns this page, so leave the SvelteKit router. -->
    <a
      href="/delete-account"
      data-sveltekit-reload
      class="self-start text-sm font-medium text-red-600 underline-offset-4 hover:underline dark:text-red-400"
    >
      {$t('form.profile.deleteAccount.link')}
    </a>
  </section>
</div>
