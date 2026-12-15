<script lang="ts">
  import { t } from '$lib/app/state/i18n'

  const sizes = {
    sm: 'text-2xl',
    md: 'text-3xl',
    lg: 'text-2xl sm:text-3xl',
    xl: 'text-6xl',
  }

  interface Props {
    pageHeader?: boolean
    style?: string
    class?: string
    size?: keyof typeof sizes
    children?: import('svelte').Snippet
    extended?: import('svelte').Snippet
    /** Controls beside the title, outside the heading. */
    actions?: import('svelte').Snippet
  }

  let {
    pageHeader = false,
    style = '',
    class: clazz = '',
    size = 'lg',
    children,
    extended,
    actions,
  }: Props = $props()
</script>

<header
  class={[
    pageHeader &&
      `page-band w-[calc(100%+1.5rem)] sm:w-[calc(100%+3rem)]
  bg-slate-50 dark:bg-zinc-950 -mx-3 sm:-mx-6 sm:px-6 sm:pb-6 px-4 pb-4 -mt-64 pt-64
   border-b border-card-border font-display margin z-0 mb-3 sm:mb-6`,
  ]}
  {style}
  aria-label={$t('aria.element.pageHeader')}
>
  {#snippet title(content: import('svelte').Snippet)}
    <h1
      class={[
        sizes[size],
        'flex gap-2 w-full tracking-tight font-semibold leading-snug wrap-anywhere',
        clazz,
      ]}
    >
      {@render content()}
    </h1>
  {/snippet}
  {#if children && actions}
    <div class="flex items-center gap-2">
      {@render title(children)}
      {@render actions()}
    </div>
  {:else if children}
    {@render title(children)}
  {/if}
  {#if extended}
    <div class="flex flex-col gap-3 mt-3">
      {@render extended?.()}
    </div>
  {/if}
</header>
