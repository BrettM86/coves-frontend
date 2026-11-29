<script lang="ts">
  import type { FeedViewPost } from '$lib/api/coves/types'
  import { untrack } from 'svelte'
  import PostFeed from './PostFeed.svelte'

  let { initialPosts }: { initialPosts: FeedViewPost[] } = $props()

  let posts = $state(untrack(() => initialPosts))

  /** The feed's posts as currently held in state, in render order. */
  export function currentPosts() {
    return posts.map((feedPost) => feedPost.post)
  }
</script>

<PostFeed bind:posts />
