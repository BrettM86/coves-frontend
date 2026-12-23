import type { PostView } from '$lib/api/coves/types'
import { truncate } from '$lib/app/util/text'
import { isOversizeMarkdown, mayHaveSpoiler } from '$lib/feature/markdown/parse'
import { hasFacets } from '$lib/feature/richtext/facets'
import { previewText } from '$lib/feature/richtext/preview-text'
import { isSensitivePost } from './content-labels'
import { postTextFallback } from './helpers'

type PostBody = Pick<PostView, 'embed' | 'record' | 'moderation'>

/**
 * How a post's body may stand in for a title or description: `markdown`
 * source, `plain` text to show as written because the body is too long to
 * parse, or `spoiler` when unfaceted text may hold one and must not show.
 */
type BodyText =
  { kind: 'markdown' | 'plain'; text: string } | { kind: 'spoiler' }

function bodyText({ embed, record }: PostBody): BodyText | undefined {
  if (!record?.content) return undefined
  const { content, facets } = record
  if (!hasFacets(facets) && mayHaveSpoiler(content)) return { kind: 'spoiler' }
  const text = previewText(embed, content, facets)
  return {
    kind:
      isOversizeMarkdown(content) || isOversizeMarkdown(text)
        ? 'plain'
        : 'markdown',
    text,
  }
}

/** A one-line excerpt of the body, for a post without a title. */
export function bodyExcerpt(
  post: PostBody,
  max?: number,
): BodyText | undefined {
  const body = bodyText(post)
  if (!body || body.kind === 'spoiler') return body
  const text = postTextFallback(body.text, max, body.kind === 'plain')
  return text === undefined ? undefined : { kind: body.kind, text }
}

/** {@link bodyExcerpt} as text for a page or feed title. */
export function bodyExcerptText(
  post: PostBody,
  max: number,
): string | undefined {
  if (isSensitivePost(post)) return undefined
  const excerpt = bodyExcerpt(post, max)
  return excerpt?.kind === 'spoiler' ? undefined : excerpt?.text
}

/** The start of the body for a page's description metadata, or ''. */
export function bodyDescription(post: PostBody): string {
  if (isSensitivePost(post)) return ''
  const body = bodyText(post)
  return !body || body.kind === 'spoiler' ? '' : truncate(body.text, 200)
}
