/**
 * Pure comment write paths, kept out of the components so they can be tested
 * without a DOM: what the editor is seeded with when editing, and the wire
 * input a create or an update sends.
 *
 * Editing recompiles from the editor source rather than reusing the record's
 * facets. The old facets index the old text, so keeping them after an edit
 * would annotate the wrong bytes.
 */
import type {
  AtUri,
  CommentRecord,
  CreateCommentInput,
  ImagesEmbedRecord,
  StrongRef,
  UpdateCommentInput,
} from '$lib/api/coves/types'
import { t } from '$lib/app/state/i18n'
import { NSFW_SELF_LABELS } from '$lib/feature/post/content-labels'
import { parseMarkup, trimRichText } from '$lib/feature/richtext/compose'
import { facetByteRange, spoilerRanges } from '$lib/feature/richtext/facets'
import { placedImageIndexes } from '$lib/feature/richtext/image-layout'
import {
  composeRichText,
  type MentionResolver,
} from '$lib/feature/richtext/mentions'
import { serializeMarkup } from '$lib/feature/richtext/serialize'
import {
  concealsRanges,
  wholeLineFacetSets,
} from '$lib/feature/richtext/spoiler-lines'

/**
 * Markup to load into the editor for an existing comment.
 *
 * The stored content is canonical text, so any marker in it is a character the
 * author typed. It is always serialized, which escapes those markers. Loaded
 * raw, they would become formatting on the next save and disappear.
 *
 * Some facets have no markup that compiles back to the same content. Without a
 * spoiler, the escaped content is used then: the formatting is lost, the text
 * is not. With a spoiler, saving that would publish the hidden text. So sets
 * that hide whole lines and keep less formatting are tried next. The first one
 * that keeps the place of every hidden image is used. If none does, it is the
 * first of those that keep the most.
 *
 * The last resort for a comment with a spoiler is all of its text in one
 * spoiler, with no placements. It is used when no set works, for example because
 * no markup gives back a carriage return. It is also used at once when the text
 * starts or ends with whitespace. Saving trims the text, which can move a literal
 * marker to the start of a line. Our own clients never store such text.
 *
 * Placements of the comment's `imageCount` images come back as tokens.
 * `droppedPlacements` counts the ones the source could not keep, so the editor
 * can say so.
 */
export function editorSourceFor(
  record: {
    content: string
    facets?: unknown[]
  },
  imageCount: number,
): { source: string; droppedPlacements: number } {
  const content = record.content
  const facets = record.facets ?? []
  const spoilers = spoilerRanges(content, facets)
  const placed = placedImageIndexes(imageCount, content, facets)
  const hiddenImages = [...placed].flatMap(([position, image]) => {
    const range = facetByteRange(facets[position])
    return range &&
      spoilers.some(({ start, end }) => start < range.end && end > range.start)
      ? [image]
      : []
  })
  let candidates = [facets]
  if (spoilers.length > 0)
    candidates =
      content === content.trim()
        ? [facets, ...wholeLineFacetSets(content, facets, placed)]
        : []
  let best: { source: string; droppedPlacements: number } | undefined
  let fewestLost = Infinity
  for (const candidate of candidates) {
    let droppedPlacements = 0
    const source = serializeMarkup(content, candidate, {
      imageCount,
      onDroppedPlacement: () => {
        droppedPlacements += 1
      },
    })
    const parsed = parseMarkup(source, { imageCount })
    if (
      parsed.content !== content ||
      !concealsRanges(content, parsed.facets, spoilers)
    )
      continue
    const kept = new Set(
      placedImageIndexes(imageCount, content, parsed.facets).values(),
    )
    const lost = hiddenImages.filter((image) => !kept.has(image)).length
    if (lost < fewestLost) {
      best = { source, droppedPlacements }
      fewestLost = lost
    }
    if (lost === 0) break
  }
  if (best) return best
  // The escaped content keeps no annotation, so every placement is lost.
  const droppedPlacements = placed.size
  if (spoilers.length === 0)
    return { source: serializeMarkup(content, []), droppedPlacements }
  // Saving turns a carriage return into a line break. It is one here already,
  // so a ':::' after it is escaped and cannot close the spoiler early.
  const escaped = serializeMarkup(content.replace(/\r\n?/g, '\n'), [])
  return { source: `::: spoiler\n${escaped}\n:::`, droppedPlacements }
}

/** How many images a comment embed carries: the numbers its placement tokens
 * may name. A quoted post alone carries none. The embed is the record as the
 * AppView indexed it, so it is narrowed field by field: a malformed or
 * unknown-typed embed carries no images. */
export function commentImageCount(embed: unknown): number {
  if (typeof embed !== 'object' || embed === null || !('$type' in embed))
    return 0
  switch (embed.$type) {
    case 'social.coves.embed.images':
      return 'images' in embed && Array.isArray(embed.images)
        ? embed.images.length
        : 0
    case 'social.coves.embed.imagesWithAttachment':
      return 'images' in embed &&
        typeof embed.images === 'object' &&
        embed.images !== null &&
        'images' in embed.images &&
        Array.isArray(embed.images.images)
        ? embed.images.images.length
        : 0
    default:
      return 0
  }
}

/** A comment with no text and no images, which the backend refuses. */
export class CommentContentEmptyError extends Error {
  readonly code = 'ContentEmpty'

  constructor() {
    super(t.get('comment.contentEmpty'))
    this.name = 'CommentContentEmptyError'
  }
}

/**
 * Wire input for a new comment, compiled from the editor source. Empty content
 * is allowed only when the comment carries at least one image.
 */
export async function buildCommentCreate(args: {
  source: string
  postRef: StrongRef
  parentRef?: StrongRef
  resolver: MentionResolver
  embed?: ImagesEmbedRecord
  nsfw?: boolean
}): Promise<CreateCommentInput> {
  // Trimmed twice, for two different reasons: the source, so leading blank
  // lines cannot defeat a block construct on the first line, and then the
  // compiled content, which is what the backend trims and measures facets
  // against.
  const embed = args.embed?.images.length ? args.embed : undefined
  const { content, facets } = trimRichText(
    await composeRichText(args.source.trim(), args.resolver, {
      imageCount: commentImageCount(embed),
    }),
  )
  if (content === '' && !embed) throw new CommentContentEmptyError()
  const input: CreateCommentInput = {
    // A top-level comment replies to the post itself.
    reply: { root: args.postRef, parent: args.parentRef ?? args.postRef },
    content,
  }
  if (facets) input.facets = facets
  if (embed) input.embed = embed
  if (args.nsfw) input.labels = NSFW_SELF_LABELS
  return input
}

/**
 * Wire input for an edited comment, recompiled from the editor source.
 *
 * An update replaces the whole record, so everything the edit does not touch is
 * carried over: anything left out is cleared on the server.
 */
export async function buildCommentUpdate(args: {
  source: string
  uri: AtUri
  record: CommentRecord
  resolver: MentionResolver
}): Promise<UpdateCommentInput> {
  const { content, facets } = trimRichText(
    await composeRichText(args.source.trim(), args.resolver, {
      imageCount: commentImageCount(args.record.embed),
    }),
  )
  const input: UpdateCommentInput = { uri: args.uri, content }
  if (facets) input.facets = facets
  if (args.record.embed !== undefined) input.embed = args.record.embed
  if (args.record.langs !== undefined) input.langs = args.record.langs
  if (args.record.labels !== undefined) input.labels = args.record.labels
  return input
}
