import type { CovesClient } from '$lib/api/coves/client'
import { parseAtUri, type AtUri, type CommentView } from '$lib/api/coves/types'
import type { AdminActionSubject } from '$lib/feature/moderation/admin-action'

export function createCommentRefresh(
  api: Pick<CovesClient, 'getComments'>,
  post: AtUri,
): (subject: AdminActionSubject) => Promise<CommentView> {
  return async (subject) => {
    const response = await api.getComments({
      post,
      parentRkey: parseAtUri(subject.uri).rkey,
      depth: 0,
    })
    const comment = response.comments[0]?.comment
    if (!comment) {
      throw namedError('EmptyResponse', 'Comment refresh returned no comment')
    }
    // parentRkey resolves by (root, rkey) only and rkeys are client-chosen,
    // so another author's comment can share the target's rkey.
    if (comment.uri !== subject.uri) {
      throw namedError(
        'UriMismatch',
        'Comment refresh returned a different comment',
      )
    }
    return comment
  }
}

function namedError(name: string, message: string): Error {
  const error = new Error(message)
  error.name = name
  return error
}
