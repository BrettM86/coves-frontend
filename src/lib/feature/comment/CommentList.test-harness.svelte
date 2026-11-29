<script lang="ts">
  import type { CommentView, StrongRef } from '$lib/api/coves/types'
  import { untrack } from 'svelte'
  import Comment from './Comment.svelte'
  import { buildCommentsTree } from './comments.svelte'

  let {
    initialComments,
    postRef,
  }: { initialComments: CommentView[]; postRef: StrongRef } = $props()

  let nodes = $state(
    untrack(() =>
      buildCommentsTree(
        initialComments.map((comment) => ({ comment, replies: [] })),
      ),
    ),
  )

  /** The comments as currently held in tree state, in render order. */
  export function currentComments() {
    return nodes.map((node) => node.comment)
  }
</script>

{#each nodes as node, index (node.comment.uri)}
  <div data-testid="comment-slot" data-uri={node.comment.uri}>
    <Comment bind:node={nodes[index]} {postRef} />
  </div>
{/each}
