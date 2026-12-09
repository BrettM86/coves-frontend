<script lang="ts">
  import { t } from '$lib/app/state/i18n'
  import { Bot, Icon } from '$lib/ui/kit/icon'

  interface Props {
    /** Icon size in pixels; match the neighbouring name's text size. */
    size?: number
    class?: string
  }

  let { size = 16, class: clazz = '' }: Props = $props()
</script>

<!--
  @component
  Marks an aggregator (automated) account beside its name. The wrapper carries
  the accessible name and the hover tooltip; the glyph itself is decorative.
-->
<span
  role="img"
  aria-label={$t('form.profile.bot')}
  title={$t('form.profile.bot')}
  class="inline-flex shrink-0 text-slate-500 dark:text-zinc-400 {clazz}"
>
  <Icon src={Bot} {size} />
</span>
