import type { CovesClient } from '$lib/api/coves/client'
import type {
  CommunityRef,
  ModerationActionToken,
  PostView,
} from '$lib/api/coves/types'
import { isHydratedPost, isModeratedPost } from '$lib/api/coves/types'
import type { AdminActionSubject } from '$lib/feature/moderation/admin-action'
import { unavailablePostKind } from './owner'

export type PostRefreshResult =
  | { kind: 'live'; post: PostView }
  | {
      kind: 'unavailable'
      reason: 'moderated'
      community?: CommunityRef
      moderation: ModerationActionToken[]
    }
  | { kind: 'unavailable'; reason: 'removed' | 'blocked' | 'notFound' }

export type UnavailablePostResult =
  | Extract<PostRefreshResult, { kind: 'unavailable' }>
  | {
      kind: 'unavailable'
      reason: 'moderated'
      community?: CommunityRef
      localState: 'RestoredAwaitingRefresh'
      moderation?: never
    }

export function createPostRefresh(
  api: Pick<CovesClient, 'getPost'>,
): (subject: AdminActionSubject) => Promise<PostRefreshResult> {
  return async (subject) => {
    const post = await api.getPost(subject.uri)
    if (post.uri !== subject.uri) {
      const error = new Error('Post refresh returned a different post')
      error.name = 'UriMismatch'
      throw error
    }
    if (isHydratedPost(post)) return { kind: 'live', post }
    if (isModeratedPost(post)) {
      return {
        kind: 'unavailable',
        reason: 'moderated',
        ...(post.community ? { community: post.community } : {}),
        moderation: post.viewer?.moderation ?? [],
      }
    }
    const reason = unavailablePostKind(post)
    return {
      kind: 'unavailable',
      reason: reason === 'moderated' ? 'notFound' : reason,
    }
  }
}
