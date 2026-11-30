<script lang="ts">
  import type { FeedViewPost } from '$lib/api/coves/types'
  import { settings } from '$lib/app/state/settings.svelte'
  import Placeholder from '$lib/ui/info/Placeholder.svelte'
  import { Button } from '$lib/ui/kit'
  import type { Snippet } from 'svelte'
  import { Archive, Plus } from '$lib/ui/kit/icon'
  import { Post } from '..'
  import { handlePostFeedClick } from './navigation'
  import { reportClickthrough, reportSeen } from './seen'
  import { restorePostFeedScrollWhen } from './restoration.svelte'

  interface Props {
    posts: FeedViewPost[]
    community?: boolean
    /** Feed generator record key; when set, seen and clickthrough are reported. */
    seenFeed?: string
    children?: Snippet
  }

  let {
    posts = $bindable(),
    community = false,
    seenFeed,
    children,
  }: Props = $props()

  function onclick(event: MouseEvent): void {
    reportClickthrough(event, seenFeed, posts)
    handlePostFeedClick(event)
  }

  function onauxclick(event: MouseEvent): void {
    reportClickthrough(event, seenFeed, posts)
  }

  let listEl = $state<HTMLUListElement>()
  restorePostFeedScrollWhen(() =>
    posts.length > 0 && listEl?.querySelector('.post-container')
      ? listEl
      : undefined,
  )
</script>

{#if posts?.length == 0}
  <div class="h-full grid place-items-center">
    <Placeholder
      icon={Archive}
      title="No posts"
      description="There are no posts that match this filter."
    >
      <Button href="/communities" icon={Plus}>
        <span>Follow some communities</span>
      </Button>
    </Placeholder>
  </div>
{:else}
  <!-- svelte-ignore a11y_click_events_have_key_events (delegates native anchor clicks) -->
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions (delegates native anchor clicks) -->
  <ul bind:this={listEl} class="flex flex-col list-none" {onclick} {onauxclick}>
    {#each posts as feedPost, index (feedPost.post.uri)}
      {@const isPinned =
        feedPost.reason?.$type === 'social.coves.feed.defs#reasonPin'}
      {@const rowView =
        isPinned && settings.posts.compactFeatured ? 'compact' : settings.view}
      <li
        class={[
          'relative post-container',
          // Each row draws the divider above it in its own view's style.
          index > 0 &&
            (rowView == 'cozy'
              ? 'border-t-[0.5px] border-card-border'
              : 'border-t border-slate-200 dark:border-zinc-800'),
        ]}
        data-post-uri={feedPost.post.uri}
        {@attach reportSeen(seenFeed, feedPost)}
      >
        <Post
          priority={index === 0}
          hideCommunity={community}
          pinned={isPinned}
          view={rowView}
          bind:post={feedPost.post}
          class={[
            'transition-all duration-250',
            // Cozy cards render at 90% from md; compact rows keep full size.
            rowView == 'cozy' && 'md:[zoom:0.9]',
          ]}
        />
      </li>
    {/each}
    {@render children?.()}
  </ul>
{/if}
