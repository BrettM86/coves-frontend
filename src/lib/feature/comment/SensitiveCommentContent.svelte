<script lang="ts">
  import { settings } from '$lib/app/state/settings.svelte'
  import { t } from '$lib/app/state/i18n'
  import { Button } from '$lib/ui/kit'
  import { Icon, Info } from '$lib/ui/kit/icon'
  import type { CommentView } from '$lib/api/coves/types'
  import LabelAttribution from '$lib/feature/moderation/LabelAttribution.svelte'
  import type { Snippet } from 'svelte'

  interface Props {
    /** A comment with a different URI starts concealed again. */
    comment: CommentView
    sensitive: boolean
    children: Snippet
  }

  let { comment, sensitive, children }: Props = $props()
  // A derived copy, so a refreshed comment with the same URI keeps its reveal.
  let uri = $derived(comment.uri)

  let revealed = $state<string>()
  let concealed = $derived(sensitive && settings.nsfwBlur && revealed !== uri)
  const contentId = $props.id()

  $effect(() => {
    // Reset only when the row shows another comment, not when it refreshes.
    void uri
    revealed = undefined
  })
</script>

{#if sensitive && settings.nsfwBlur}
  <Button
    color="none"
    size="custom"
    shadow="none"
    alignment="left"
    class="w-full px-3 py-2.5 gap-3 bg-slate-100 hover:bg-slate-200 dark:bg-zinc-900 dark:hover:bg-zinc-800 text-sm text-slate-700 dark:text-zinc-300 transition-colors"
    aria-label={$t(concealed ? 'post.sensitive.show' : 'post.sensitive.hide')}
    aria-expanded={!concealed}
    aria-controls={contentId}
    onclick={() => (revealed = concealed ? uri : undefined)}
  >
    <Icon src={Info} size="16" class="shrink-0" />
    <span>{$t('post.sensitive.label')}</span>
    <span class="ms-auto shrink-0 text-slate-900 dark:text-zinc-100">
      {$t(
        concealed ? 'post.sensitive.showAction' : 'post.sensitive.hideAction',
      )}
    </span>
  </Button>
{/if}
{#if sensitive}
  <LabelAttribution content={comment} />
{/if}
<div id={contentId} class="contents">
  {#if !concealed}
    {@render children()}
  {/if}
</div>
