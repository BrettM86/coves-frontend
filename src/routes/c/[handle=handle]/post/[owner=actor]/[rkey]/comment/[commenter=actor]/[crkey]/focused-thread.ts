import {
  type AtUri,
  parseAtUri,
  type ThreadViewComment,
} from '$lib/api/coves/types'
import type { DID } from '$lib/types/atproto'

export type FocusedComment = { uri: AtUri; rkey: string; parentUri?: AtUri }

/**
 * The focused comment of a `parentRkey` subtree: by contract the one
 * top-level ThreadViewComment. Undefined when the subtree is empty (the
 * comment vanished between requests) or the comment lives in another repo:
 * crkeys are TIDs, unique within a repo, not across repos, so without this
 * check the commenter segment would be decoration.
 */
export function focusedThread(
  comments: ThreadViewComment[],
  commenterDid: DID,
):
  | {
      focused: FocusedComment
      commentAuthor: ThreadViewComment['comment']['author']
      focusedWithheld: boolean
    }
  | undefined {
  const root = comments[0]
  if (!root) return undefined
  const { did, rkey } = parseAtUri(root.comment.uri)
  if (did !== commenterDid) return undefined
  const parent = root.comment.parent
  return {
    focused: {
      uri: root.comment.uri,
      rkey,
      // Only a comment parent yields a "show context" hop — a parent ref
      // pointing at the post itself means the focused comment is top-level.
      parentUri:
        parent && parent.uri !== root.comment.post.uri ? parent.uri : undefined,
    },
    // The focused comment's author supplies the handle form of the commenter
    // segment the canonical permalink is built from.
    commentAuthor: root.comment.author,
    // Whether the focused comment is deleted or removed, read synchronously
    // by the page head, which then withholds the comment's at-tags. A
    // missing record counts as deleted, matching the comment tree.
    focusedWithheld:
      root.comment.record == null ||
      root.comment.isDeleted === true ||
      root.comment.moderation?.state === 'removed',
  }
}
