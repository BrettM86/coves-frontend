<script lang="ts">
  import type { CommentView } from '$lib/api/coves/types'
  import type { PostLinkRef } from '$lib/feature/post'
  import { untrack } from 'svelte'
  import CommentActions from './CommentActions.svelte'

  let {
    initialComment,
    post,
  }: { initialComment: CommentView; post?: PostLinkRef } = $props()
  let comments = $state(untrack(() => [initialComment]))

  export function currentComment() {
    const comment = comments[0]
    if (!comment) throw new Error('Missing comment fixture')
    return comment
  }

  export function removeComment() {
    comments = []
  }
</script>

{#each comments as comment, index (comment.uri)}
  <CommentActions bind:comment={comments[index]} {post} />
{/each}
