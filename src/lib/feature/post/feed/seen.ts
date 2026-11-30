import type { Attachment } from 'svelte/attachments'
import type { FeedViewPost } from '$lib/api/coves/types'
import { seenAfterDwell } from '$lib/feature/feeds/seen/dwell'
import type { SeenFeedItem } from '$lib/feature/feeds/seen/reporter'
import { getSeenReporter } from '$lib/feature/feeds/seen/shared-reporter'
import { feedClickthroughUri } from './navigation'

function seenItem(feedPost: FeedViewPost): SeenFeedItem {
  return {
    uri: feedPost.post.uri,
    feedContext: feedPost.feedContext,
    reqId: feedPost.reqId,
  }
}

/** Reports `feedPost` as seen in `seenFeed` once its card has dwelled in view. */
export function reportSeen(
  seenFeed: string | undefined,
  feedPost: FeedViewPost,
): Attachment<Element> | undefined {
  if (!seenFeed) return undefined
  const item = seenItem(feedPost)
  return seenAfterDwell(() => getSeenReporter()?.seen(seenFeed, item))
}

/**
 * Reports a clickthrough when a click or middle-button auxclick opens one of
 * `posts` from the feed. Never prevents or delays the navigation.
 */
export function reportClickthrough(
  event: MouseEvent,
  seenFeed: string | undefined,
  posts: FeedViewPost[],
): void {
  if (!seenFeed) return
  const uri = feedClickthroughUri(event)
  const feedPost = uri && posts.find(({ post }) => post.uri === uri)
  if (feedPost) getSeenReporter()?.clickthrough(seenFeed, seenItem(feedPost))
}
