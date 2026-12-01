import {
  isHydratedPost,
  parseAtUri,
  type AppealQueueEntry,
  type AtUri,
  type CommentView,
  type EmbedImage,
  type PostEmbed,
  type PostView,
} from '$lib/api/coves/types'
import { imageUrl } from '$lib/api/coves/image-proxy'
import { log } from '$lib/app/util/log'
import { commentLink, postLink } from '$lib/feature/post/helpers'

export interface AppealPreviewImage {
  url: string
  alt: string
}

export type AppealPreview =
  | {
      available: true
      href: string
      text: string
      author: { did: string; handle?: string }
      images: AppealPreviewImage[]
    }
  // No href when no route reaches the subject: the URI then shows as text.
  | { available: false; href?: string }

/** The images an embed shows; video and record embeds have none to preview. */
function embedImages(embed: PostEmbed | undefined): AppealPreviewImage[] {
  let images: EmbedImage[] = []
  if (embed?.$type === 'social.coves.embed.images#view') images = embed.images
  else if (embed?.$type === 'social.coves.embed.imagesWithAttachment#view')
    images = embed.images.images
  return images.flatMap((image) => {
    const url = imageUrl(image)
    return url ? [{ url, alt: image.alt ?? '' }] : []
  })
}

/**
 * A community ref naming the post's repo DID, which the community route
 * accepts, for a post whose community the view does not carry.
 */
function repoCommunity(uri: AtUri): { did: string; name: string } {
  return { did: parseAtUri(uri).did, name: '' }
}

/**
 * Where a subject that cannot be shown links: the post route for a post, the
 * comment route when its root post is known, else nowhere.
 */
function subjectHref(
  entry: AppealQueueEntry,
  rootUri?: AtUri,
): string | undefined {
  try {
    if (entry.subjectType === 'post') {
      return postLink(
        { uri: entry.subject, community: repoCommunity(entry.subject) },
        true,
      )
    }
    if (rootUri) {
      return commentLink(
        { uri: rootUri, community: repoCommunity(rootUri) },
        entry.subject,
      )
    }
  } catch (error) {
    log.warn(
      '[appeals] unparseable subject URI',
      error instanceof Error ? error.name : typeof error,
    )
  }
  return undefined
}

export function postAppealPreview(
  entry: AppealQueueEntry,
  post: PostView | undefined,
): AppealPreview {
  if (entry.postState || !post || !isHydratedPost(post)) {
    return { available: false, href: subjectHref(entry) }
  }
  return {
    available: true,
    href: postLink(post),
    text: post.record?.title || post.record?.content || '',
    author: post.author,
    images: embedImages(post.embed),
  }
}

export function commentAppealPreview(
  entry: AppealQueueEntry,
  comment: CommentView | undefined,
): AppealPreview {
  if (
    entry.commentState ||
    !comment ||
    comment.isDeleted ||
    !comment.record ||
    !comment.author
  ) {
    return { available: false, href: subjectHref(entry, comment?.post.uri) }
  }
  return {
    available: true,
    href: commentLink(
      { uri: comment.post.uri, community: repoCommunity(comment.post.uri) },
      comment.uri,
      comment.author,
    ),
    text: comment.record.content,
    author: comment.author,
    images: embedImages(comment.embed),
  }
}
