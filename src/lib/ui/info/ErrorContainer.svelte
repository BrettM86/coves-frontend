<script lang="ts" module>
  interface PageScopedError {
    scope: string
    message: string
  }

  let errors = $state<PageScopedError[]>([])

  export function pushError(args: { scope: string; message: string }) {
    errors.push(args)
  }

  export function clearErrorScope(scope: string | null | undefined) {
    errors = errors.filter((error) => error.scope != scope)
  }
</script>

<script lang="ts">
  import { onDestroy, type Snippet } from 'svelte'
  import { Icon, CircleAlert } from '$lib/ui/kit/icon'

  onDestroy(() => {
    clearErrorScope(scope)
  })
  interface Props {
    scope?: string | undefined | null
    message?: string
    class?: string
    children?: Snippet
  }

  let { scope, message, children, class: clazz = '' }: Props = $props()

  let scopedErrors = $derived(
    errors.filter((e) => e.scope == scope || e.scope == 'global'),
  )
</script>

{#if scopedErrors.length > 0 || message}
  <div class={['flex flex-col gap-4', clazz]} role="alert">
    <div class="material-error rounded-xl px-3 py-2.5 text-sm wrap-anywhere">
      <Icon
        src={CircleAlert}
        size="20"
        class="inline-block rounded-lg clear-both float-left mr-2"
      />
      {#if message}
        {message}
      {/if}
      {@render children?.()}
      {#each scopedErrors as error}
        <p>{error.message}</p>
      {/each}
    </div>
  </div>
{/if}
