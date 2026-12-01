<script lang="ts">
  import type { AtUri, CID, ModerationView } from '$lib/api/coves/types'
  import { profile } from '$lib/app/state/auth.svelte'
  import { t } from '$lib/app/state/i18n'
  import {
    labelAttribution,
    type LabelOrigin,
  } from '$lib/feature/post/content-labels'
  import type { DID } from '$lib/types/atproto'
  import AppealDialog from './AppealDialog.svelte'

  interface Props {
    content: {
      uri: AtUri
      cid: CID
      author?: { did: DID }
      record?: { labels?: unknown } | null
      moderation?: ModerationView
    }
  }

  let { content }: Props = $props()

  let origins = $derived(labelAttribution(content))
  let shownOrigin = $state<LabelOrigin>()
  let open = $state(false)
  // Fixed when the dialog opens: an expiring session signs the viewer out
  // mid-appeal, and the form must stay to say so.
  let appealSubject = $state<{ uri: AtUri; cid: CID }>()

  // Only the author can appeal, and only a label Coves moderation applied.
  let canAppeal = $derived(
    shownOrigin === 'instance' &&
      profile.current.type === 'authenticated' &&
      profile.current.did === content.author?.did,
  )

  function learnMore(origin: LabelOrigin): void {
    shownOrigin = origin
    appealSubject = canAppeal
      ? { uri: content.uri, cid: content.cid }
      : undefined
    open = true
  }
</script>

{#if origins.length > 0}
  <div class="flex flex-col gap-1 text-sm text-slate-600 dark:text-zinc-400">
    {#each origins as origin (origin)}
      <p class="flex flex-wrap items-center gap-x-2">
        <span>{$t(`moderation.labelAttribution.${origin}`)}</span>
        <button
          type="button"
          class="font-medium text-slate-900 underline hover:no-underline dark:text-zinc-100"
          onclick={() => learnMore(origin)}
        >
          {$t('moderation.labelAttribution.learnMore')}
        </button>
      </p>
    {/each}
  </div>
{/if}

<!-- Mounted only while open: a feed renders many of these. -->
{#if open && shownOrigin}
  <AppealDialog bind:open origin={shownOrigin} subject={appealSubject} />
{/if}
