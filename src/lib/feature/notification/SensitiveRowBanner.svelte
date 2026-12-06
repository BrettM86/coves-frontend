<script lang="ts">
  import type { ClassValue } from 'svelte/elements'
  import { t } from '$lib/app/state/i18n'
  import { Button } from '$lib/ui/kit'
  import { Icon, Info } from '$lib/ui/kit/icon'

  interface Props {
    /** Whether the controlled content is shown. */
    expanded: boolean
    /** The id of the element holding the concealed content. */
    controls: string
    /** Asks to show the content; called only while collapsed. */
    onshow: () => void
    /** Asks to hide the content again; called only while expanded. */
    onhide: () => void
    /** Placement classes, so the row can align the banner with its content. */
    class?: ClassValue
  }

  let { expanded, controls, onshow, onhide, class: className }: Props = $props()
</script>

<!-- The post NSFW banner's copy and style, as a rounded block the row insets
     to the width of the content it covers: the wrapper takes the row's
     margins and the button fills it (a button sizes to its content, and a
     full-width button with margins would overflow the card). Show reveals the
     row; once shown, Hide conceals it again. The button stays enabled in both
     states so focus survives the press (the kit's `disabled` sets
     tabindex=-1). -->
<div class={className}>
  <Button
    color="none"
    size="custom"
    shadow="none"
    alignment="left"
    rounding="lg"
    class={[
      'w-full min-h-16 px-4 py-4 gap-3 bg-slate-100 dark:bg-zinc-900 text-slate-700 dark:text-zinc-300 transition-colors',
      'hover:bg-slate-200 dark:hover:bg-zinc-800',
    ]}
    aria-label={$t(expanded ? 'post.sensitive.hide' : 'post.sensitive.show')}
    aria-expanded={expanded}
    aria-controls={controls}
    onclick={() => (expanded ? onhide() : onshow())}
  >
    <Icon src={Info} size="20" class="shrink-0" />
    <span>{$t('post.sensitive.label')}</span>
    <span class="ms-auto shrink-0 text-slate-900 dark:text-zinc-100">
      {$t(expanded ? 'post.sensitive.hideAction' : 'post.sensitive.showAction')}
    </span>
  </Button>
</div>
