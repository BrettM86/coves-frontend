<script lang="ts">
  import { t } from '$lib/app/state/i18n'
  import { Button, Material, toast } from '$lib/ui/kit'
  import { Icon, Copy } from '$lib/ui/kit/icon'
  interface Props {
    code: string
    language?: string
    /** The end of the code is left out, so there is no copy button: it would
     * copy only part of the code. */
    cut?: boolean
  }

  let { code, language = undefined, cut = false }: Props = $props()
</script>

<Material
  padding="none"
  rounding="2xl"
  class="flex flex-col rounded-xl
  divide-y divide-slate-200 dark:divide-zinc-800 overflow-hidden"
>
  <div
    class="w-full bg-slate-25 dark:bg-zinc-925 h-9 flex items-center justify-between p-2"
  >
    <pre class="code-baseline"> {language ?? ''}</pre>
    {#if !cut}
      <Button
        size="square-sm"
        color="tertiary"
        aria-label={$t('content.copyCode')}
        title={$t('content.copyCode')}
        onclick={async () => {
          try {
            await navigator.clipboard.writeText(code)
            toast({ content: $t('toast.copied') })
          } catch {
            toast({ content: $t('toast.copyFailed'), type: 'error' })
          }
        }}
      >
        <Icon src={Copy} size="16" class="text-slate-600 dark:text-zinc-400" />
      </Button>
    {/if}
  </div>
  <pre
    class="code-baseline w-full overflow-x-auto whitespace-pre bg-white dark:bg-zinc-950 px-4 py-3">{code}</pre>
</Material>
