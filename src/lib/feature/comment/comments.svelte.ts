import type {
  AtUri,
  CID,
  CommentRecord,
  CommentView,
  ImagesEmbedRecord,
  ModerationSourceView,
  StrongRef,
  ThreadViewComment,
} from '$lib/api/coves/types'
import { parseAtUri } from '$lib/api/coves/types'
import type { DID, Handle } from '$lib/types/atproto'
import { t } from '$lib/app/state/i18n'
import { log } from '$lib/app/util/log'
import { freshEmbed, freshPostImageUrls } from '$lib/feature/post/fresh-post'
import { EMPTY_COMMENT_STATS } from '$lib/feature/vote/subjects'

/**
 * Maximum depth CommentTree renders inline. Nodes deeper than this continue
 * on the comment permalink page instead of indenting forever. The permalink
 * page's subtree fetch depth is derived from this (see `subtreeFetchDepth`
 * and the comment permalink loader).
 */
export const MAX_INLINE_DEPTH = 4

/**
 * A CommentView whose record is guaranteed non-null. `buildCommentsTree`
 * normalizes server tombstones (null records) into synthesized placeholder
 * records, so everything downstream of the tree can read `record.*`
 * unconditionally.
 */
export type NormalizedCommentView = CommentView & {
  record: CommentRecord
  /**
   * Client-only state the server never sends. `RestoredAwaitingRefresh`: a
   * restore applied but the live comment could not be re-read yet. Any server
   * re-read goes through `normalizeCommentView`, which builds a fresh view without
   * this field, so it clears itself.
   */
  localState?: 'RestoredAwaitingRefresh'
}

export interface CommentNodeI {
  comment: NormalizedCommentView
  children: Array<CommentNodeI>
  depth: number
  loading?: boolean
  expanded?: boolean
}

/** Provider notification shared by root forms and nested reply forms. */
export const commentCreatedContext = Symbol('commentCreated')
export type CommentCreated = (
  comment: NormalizedCommentView,
  parent?: CommentNodeI,
) => void

/** Keep confirmed local writes until they appear in the loaded tree. */
export function retainCreatedComments(
  loaded: CommentNodeI[],
  previous: CommentNodeI[],
  created: ReadonlySet<AtUri>,
): CommentNodeI[] {
  const retained: CommentNodeI[] = []
  for (const node of previous) {
    const existing = searchCommentTree(loaded, node.comment.uri)
    if (existing) {
      retainCreatedComments(existing.children, node.children, created)
      continue
    }
    const children = retainCreatedComments([], node.children, created)
    if (created.has(node.comment.uri) || children.length > 0) {
      // Retain the ancestor when a newly saved reply's parent is not in this
      // response (indexing lag or a different slice of the sorted comments).
      retained.push({ ...node, children })
    }
  }
  loaded.unshift(...retained)
  return loaded
}

/**
 * The composer's `blob:` preview URLs the locally created comments in `tree`
 * show, which their view revokes once the server copy replaces them.
 */
export function localCommentImageUrls(tree: CommentNodeI[]): string[] {
  return tree.flatMap((node) => [
    ...freshPostImageUrls(node.comment),
    ...localCommentImageUrls(node.children),
  ])
}

/**
 * The placeholder content rendered for deleted comments. Centralized so
 * pre-reload (in-place mutation) and post-reload (tree normalization)
 * rendering cannot drift.
 *
 * A moderator removal names the highest authority among its sources (the
 * instance over a community); anything else, including an author deletion
 * that also carries a removal, reads as deleted by its user.
 */
export function deletedContentPlaceholder(
  comment: Pick<CommentView, 'deletionReason' | 'moderation'>,
): string {
  return `*${t.get(`comment.placeholder.${placeholderKey(comment)}`)}*`
}

function placeholderKey(
  comment: Pick<CommentView, 'deletionReason' | 'moderation'>,
): 'removedByAdmin' | 'removedByModerator' | 'removed' | 'deletedByUser' {
  if (comment.deletionReason !== 'moderator') return 'deletedByUser'
  // Moderation data arrives unchecked, so tolerate malformed sources.
  const sources: unknown = comment.moderation?.sources
  const scopes = (Array.isArray(sources) ? sources : []).map(
    (source: Partial<ModerationSourceView> | null | undefined) =>
      source?.scope?.kind,
  )
  if (scopes.includes('instance')) return 'removedByAdmin'
  if (scopes.includes('community')) return 'removedByModerator'
  return 'removed'
}

/**
 * A CommentView with a guaranteed record. The server returns tombstones with
 * a null record, so synthesize a complete one carrying the deleted-content
 * placeholder — downstream components read record.* unconditionally.
 */
export function normalizeCommentView(cv: CommentView): NormalizedCommentView {
  // `== null` (not `=== null`) is deliberate: it also guards against an
  // undefined record at runtime, which the type does not rule out.
  const record = cv.record
  if (record == null || (cv.isDeleted && record.content === '')) {
    if (record == null && !cv.isDeleted) {
      log.warn(
        `[comments] Comment ${cv.uri as string} has no record but is not marked deleted (backend data-integrity issue?); rendering as deleted.`,
      )
    }
    return {
      ...cv,
      record: {
        // Preserve optional fields (facets, langs, embed, labels) from
        // non-null deleted records, then override the required fields.
        ...record,
        $type: 'social.coves.community.comment',
        content: deletedContentPlaceholder(cv),
        reply: record?.reply ?? {
          root: cv.post,
          parent: cv.parent ?? cv.post,
        },
        createdAt: record?.createdAt ?? cv.createdAt,
      },
    }
  }
  return { ...cv, record }
}

/**
 * Converts a server-provided comment tree (ThreadViewComment[]) into
 * the flat-depth CommentNodeI[] structure used by the UI.
 *
 * The server already computes the tree hierarchy via `replies`, so we
 * walk the tree recursively, assigning depth as we go.
 */
export function buildCommentsTree(
  threadComments: ThreadViewComment[],
  baseDepth: number = 0,
): CommentNodeI[] {
  function walk(thread: ThreadViewComment, depth: number): CommentNodeI {
    const normalized = normalizeCommentView(thread.comment)

    const children: CommentNodeI[] = (thread.replies ?? []).map((reply) =>
      walk(reply, depth + 1),
    )

    return {
      comment: normalized,
      children,
      depth,
      expanded: true,
    }
  }

  return threadComments.map((thread) => walk(thread, baseDepth))
}

/**
 * Depth to request when fetching a collapsed node's subtree via
 * `getComments({ parentRkey })`. The `depth` param is relative to the parent,
 * so this fills the remaining inline capacity plus one extra level — the row
 * that renders as a "continue this thread" permalink instead of expanding.
 */
export function subtreeFetchDepth(parentDepth: number): number {
  return MAX_INLINE_DEPTH + 1 - parentDepth
}

/**
 * Converts a subtree response (`getComments` with `parentRkey`) into children
 * graftable onto `parent`. The response's single top-level ThreadViewComment
 * is the parent itself, so its replies are rebuilt with the parent's depth as
 * base — landing them at `parent.depth + 1`. Returns null when the response
 * carries no root (empty response: the parent vanished between requests).
 */
export function buildSubtreeChildren(
  comments: ThreadViewComment[],
  parent: CommentNodeI,
): CommentNodeI[] | null {
  const [root] = buildCommentsTree(comments, parent.depth)
  return root ? root.children : null
}

/**
 * Returns the index of the top-level tree node whose subtree contains a
 * comment with the given rkey, or -1 when no loaded node matches. Used to
 * point a virtualized comment list at the row that must be mounted before a
 * `#comment-<rkey>` deep link can resolve its element.
 */
export function findTopLevelIndexByRkey(
  tree: CommentNodeI[],
  rkey: string,
): number {
  const contains = (node: CommentNodeI): boolean =>
    parseAtUri(node.comment.uri).rkey === rkey || node.children.some(contains)
  return tree.findIndex((node) => contains(node))
}

/**
 * Searches a CommentNodeI tree for a node matching the given AT-URI.
 * Returns the first match (depth-first), or undefined if not found.
 */
export function searchCommentTree(
  tree: CommentNodeI[],
  uri: AtUri,
): CommentNodeI | undefined {
  for (const node of tree) {
    if (node.comment.uri === uri) {
      return node
    }

    const found = searchCommentTree(node.children, uri)
    if (found) {
      return found
    }
  }
  return undefined
}

/**
 * Inserts a newly created CommentView into the tree at the correct
 * position. If the comment has a parent comment, it is prepended to the
 * parent's children. If it is a top-level comment (no parent, or a
 * parent ref pointing at the post itself) and `parentComment` is false,
 * it is prepended to the root of the tree.
 */
export function insertCommentIntoTree(
  tree: CommentNodeI[],
  cv: NormalizedCommentView,
  parentComment: boolean,
): boolean {
  const node: CommentNodeI = {
    comment: cv,
    children: [],
    depth: 0,
    expanded: true,
  }

  if (cv.parent && cv.parent.uri !== cv.post.uri) {
    const parentNode = searchCommentTree(tree, cv.parent.uri)
    if (parentNode) {
      node.depth = parentNode.depth + 1
      parentNode.children.unshift(node)
      return true
    } else {
      log.warn(
        `[comments] Parent node not found in tree for comment ${cv.uri as string}, parent: ${cv.parent.uri as string}. Comment was dropped.`,
      )
      return false
    }
  } else if (!parentComment) {
    tree.unshift(node)
    return true
  }
  return false
}

/**
 * Creates a CommentView for a newly posted comment, suitable for
 * optimistic insertion into the UI tree before server confirmation.
 *
 * With `media`, the view shows the composer's `blob:` previews and the record
 * keeps the uploaded embed, so an edit before the indexed copy loads keeps the
 * images. `labels` are the self-labels the create request sent.
 */
export function createOptimisticCommentView(
  output: { uri: AtUri; cid: CID },
  content: string,
  postRef: StrongRef,
  parentRef: StrongRef,
  author: { did: string; handle: string; avatar?: string },
  facets?: unknown[],
  media?: {
    embed: ImagesEmbedRecord
    previews: {
      previewUrl: string
      alt?: string
      aspectRatio?: { width: number; height: number }
    }[]
  },
  labels?: unknown,
): NormalizedCommentView {
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- one-shot timestamp, never held as reactive state
  const now = new Date().toISOString()
  return {
    uri: output.uri,
    cid: output.cid,
    createdAt: now,
    indexedAt: now,
    record: {
      $type: 'social.coves.community.comment',
      content,
      facets,
      ...(media ? { embed: media.embed } : {}),
      ...(labels === undefined ? {} : { labels }),
      reply: {
        root: postRef,
        parent: parentRef,
      },
      createdAt: now,
    },
    ...(media ? { embed: freshEmbed(undefined, media.previews) } : {}),
    author: {
      did: author.did as DID,
      handle: author.handle as Handle,
      avatar: author.avatar,
    },
    post: postRef,
    stats: { ...EMPTY_COMMENT_STATS },
    viewer: undefined,
    parent: parentRef,
  }
}
