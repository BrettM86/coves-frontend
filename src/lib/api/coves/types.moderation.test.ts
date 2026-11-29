import { describe, expect, it } from 'vitest'
import type {
  AtUri,
  CommentViewerState,
  ModeratedPost,
  PostViewerState,
} from './types'

describe('moderation viewer tokens', () => {
  it('accepts a tombstone viewer without saved and moderation tokens on posts and comments', () => {
    const post: ModeratedPost = {
      $type: 'social.coves.community.post.defs#moderatedPost',
      uri: 'at://did:plc:author/social.coves.community.post/p1' as AtUri,
      moderation: { state: 'removed' },
      viewer: { moderation: ['restore'] },
    }
    const postViewer: PostViewerState = {
      saved: false,
      moderation: ['remove', 'label'],
    }
    const commentViewer: CommentViewerState = { moderation: ['remove'] }

    expect(post.moderation.state).toBe('removed')
    expect(postViewer.saved).toBe(false)
    expect(commentViewer).toBeDefined()
  })
})
