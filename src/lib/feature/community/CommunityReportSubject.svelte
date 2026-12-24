<script lang="ts">
  import type {
    CommunityViewDetailed,
    ReportQueueEntry,
  } from '$lib/api/coves/types'
  import { t } from '$lib/app/state/i18n'
  import { commentLink, postLink } from '$lib/feature/post/helpers'
  import { userLabel } from '$lib/feature/user/helpers'

  // The subject preview of a report queue entry, or the placeholder naming
  // why the subject cannot be shown.
  interface Props {
    entry: ReportQueueEntry
    community: CommunityViewDetailed
  }

  let { entry, community }: Props = $props()

  // The states each subject type names; anything else cannot be shown.
  const knownStates: Record<string, string[]> = {
    post: ['blocked', 'removed', 'moderated', 'notFound'],
    comment: ['blocked'],
  }

  let preview = $derived.by(() => {
    const { post, comment } = entry
    if (post) {
      return {
        href: postLink(post),
        text:
          post.record?.title?.trim() ||
          post.record?.content?.trim() ||
          $t('community.reports.noText.post'),
        author: userLabel(post.author),
      }
    }
    // A deleted comment serves no record to preview.
    if (comment && !comment.isDeleted) {
      return {
        // A comment view names no community; it is the layout's.
        href: commentLink(
          { uri: comment.post.uri, community },
          comment.uri,
          comment.author,
        ),
        text:
          comment.record?.content?.trim() ||
          $t('community.reports.noText.comment'),
        author: comment.author ? userLabel(comment.author) : undefined,
      }
    }
    return undefined
  })

  let unavailableKey = $derived.by(() => {
    const state =
      entry.subjectType === 'comment' ? entry.commentState : entry.postState
    return state &&
      Object.hasOwn(knownStates, entry.subjectType) &&
      knownStates[entry.subjectType].includes(state)
      ? `community.reports.states.${state}`
      : 'community.reports.states.unknown'
  })
</script>

{#if preview}
  <a href={preview.href} class="group flex min-w-0 flex-col gap-0.5">
    <span
      class="line-clamp-2 break-words font-medium text-slate-900 group-hover:underline dark:text-zinc-100"
    >
      {preview.text}
    </span>
    {#if preview.author}
      <span class="truncate text-xs text-slate-600 dark:text-zinc-400">
        {preview.author}
      </span>
    {/if}
  </a>
{:else}
  <p class="text-sm italic text-slate-600 dark:text-zinc-400">
    {$t(unavailableKey)}
  </p>
{/if}
