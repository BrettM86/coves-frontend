import type {
  AtUri,
  EmbedImage,
  ExternalViewExternalAttachment,
  PostEmbed,
  RecordEmbed,
} from '$lib/api/coves/types'
import { parseAtUri } from '$lib/api/coves/types'
import { truncate } from '$lib/app/util/text'
import { isImage, isVideo, isWebUrl } from '$lib/app/util/url'
import { communityLink, communityRouteParam } from '$lib/app/util/links'
import { encodePathSegment } from '$lib/app/util/path-segment'
import { isValidDID, isValidHandle, usableHandle } from '$lib/types/atproto'
import { STREAMABLE_EMBED_ORIGIN } from '$lib/app/util/embed-hosts'
import {
  type ImagePreset,
  type ImageVariant,
  imageUrl,
  withPreset,
} from '$lib/api/coves/image-proxy'

/**
 * A record-supplied media URL, or '' when it is not an absolute http(s) URL.
 *
 * External and video embed fields are plain strings on a record that may have
 * been written straight to a PDS, so the `<img src>` sinks they feed decide
 * safety here rather than trusting whatever produced the record.
 */
const webMediaUrl = (url: string | undefined): string =>
  url && isWebUrl(url) ? url : ''

/**
 * The main image list of an image embed: an `images#view`'s images, or the
 * images of an `imagesWithAttachment#view`. Empty for every other embed.
 */
export function embedImages(embed: PostEmbed | undefined): EmbedImage[] {
  if (embed?.$type === 'social.coves.embed.images#view') return embed.images
  if (embed?.$type === 'social.coves.embed.imagesWithAttachment#view')
    return embed.images.images
  return []
}

/**
 * `embed` as the media block shows it: its images replaced by `gallery`, the
 * images not placed in the body. With every image placed, an images embed
 * becomes no embed and an `imagesWithAttachment#view` keeps its shape with an
 * empty image list, so its external link still renders as the link card (a
 * post attachment renders nothing). Other embeds are unchanged.
 */
export function galleryEmbed(
  embed: PostEmbed | undefined,
  gallery: EmbedImage[],
): PostEmbed | undefined {
  const [first, ...rest] = gallery
  if (embed?.$type === 'social.coves.embed.images#view')
    return first ? { ...embed, images: [first, ...rest] } : undefined
  if (embed?.$type !== 'social.coves.embed.imagesWithAttachment#view')
    return embed
  if (first)
    return { ...embed, images: { ...embed.images, images: [first, ...rest] } }
  return externalAttachment(embed)
    ? { ...embed, images: { ...embed.images, images: [] } }
    : undefined
}

/**
 * The flattened external link attached to an `imagesWithAttachment#view`, or
 * undefined when the embed is another kind or its attachment is a post.
 */
function externalAttachment(
  embed: PostEmbed | undefined,
): ExternalViewExternalAttachment | undefined {
  return embed?.$type === 'social.coves.embed.imagesWithAttachment#view' &&
    embed.attachment.$type === 'social.coves.embed.external#viewExternal'
    ? embed.attachment
    : undefined
}

/**
 * Returns the best image URL for a post embed.
 *
 * The selected external or video URL is gated with {@link isWebUrl}: anything
 * that is not an absolute http(s) URL yields '' rather than a second choice.
 * An image embed yields undefined when its first image has no acceptable URL
 * for the variant (see {@link imageUrl}).
 *
 * @param embed - The post embed to extract an image URL from.
 * @param thumbnail - For external embeds only: when true, prefer the external
 *   embed's dedicated thumbnail over its URI. Has no effect on other embed types.
 * @param variant - For image embeds only: selects the 'thumb' (smaller) or
 *   'fullsize' proxy variant. Has no effect on other embed types.
 */
export const bestImageURL = (
  embed: PostEmbed | undefined,
  thumbnail: boolean = true,
  variant: ImageVariant = 'thumb',
): string | undefined => {
  if (!embed) return ''

  switch (embed.$type) {
    case 'social.coves.embed.images#view':
    case 'social.coves.embed.imagesWithAttachment#view': {
      const img = embedImages(embed)[0]
      if (img) return imageUrl(img, variant)
      // Every image placed in the body (see galleryEmbed): the link card's.
      return webMediaUrl(externalAttachment(embed)?.thumb) || undefined
    }
    case 'social.coves.embed.external':
    case 'social.coves.embed.external#view': {
      if (embed.external.thumb && thumbnail)
        return webMediaUrl(embed.external.thumb)
      return webMediaUrl(embed.external.uri)
    }
    case 'social.coves.embed.video':
    case 'social.coves.embed.video#view': {
      return webMediaUrl(embed.thumbnail)
    }
    case 'social.coves.embed.post':
    case 'social.coves.embed.post#view':
    case 'social.coves.embed.record':
    case 'social.coves.embed.record#view':
      return ''
    default: {
      const _exhaustive: never = embed
      return ''
    }
  }
}

/**
 * @deprecated Use `withPreset` from `$lib/api/coves/image-proxy` directly.
 */
export const optimizeImageURL = (
  url: string,
  preset: ImagePreset = 'content_preview',
): string => {
  return withPreset(url, preset)
}

const YOUTUBE_REGEX =
  /^(?:https?:\/\/)?(?:www\.|m\.)?(?:youtu\.be\/|youtube\.com\/(?:embed\/|shorts\/|live\/|v\/|watch\?v=|watch\?.+&v=))((\w|-){11})(?:\S+)?$/

export const isYoutubeLink = (url?: string): RegExpMatchArray | null => {
  if (!url) return null

  return url?.match?.(YOUTUBE_REGEX)
}

// Matches the three public forms of a Streamable link — the plain
// `streamable.com/<id>`, the `/e/<id>` embed and the `/s/<id>/…` share URL —
// and captures the id. Anchored at both ends so a look-alike host
// (`streamable.com.evil.test`) or a path that merely contains the string
// (`example.com/streamable.com/x`) cannot match; the scheme is optional for
// the same reason it is in YOUTUBE_REGEX, since callers gate on `isWebUrl`
// before an absolute URL is required.
const STREAMABLE_REGEX =
  /^(?:https?:\/\/)?(?:www\.)?streamable\.com\/(?:[es]\/)?([a-z0-9]+)(?:[/?#]\S*)?$/i

export const isStreamableLink = (url?: string): RegExpMatchArray | null => {
  if (!url) return null

  return url?.match?.(STREAMABLE_REGEX)
}

/**
 * The player URL for a Streamable link, or null if it is not one.
 *
 * Built from the captured id rather than by rewriting the input, so the only
 * author-controlled part of the resulting `src` is an alphanumeric id on an
 * origin we chose.
 */
export function streamableEmbedUrl(url: string): string | null {
  const id = isStreamableLink(url)?.[1]

  return id ? `${STREAMABLE_EMBED_ORIGIN}/e/${id}` : null
}

/** The ATProto collection NSID for Coves posts, which are author-owned. */
export const POST_COLLECTION = 'social.coves.community.postv2'

/**
 * The ATProto collection NSID for the superseded community-owned posts.
 * Records in it predate `postv2` and live in the community's repo.
 */
export const LEGACY_POST_COLLECTION = 'social.coves.community.post'

/**
 * Constructs the canonical DID-based AT-URI for a post.
 * Used as a fallback when navigating directly to a post (or comment permalink)
 * URL without a cache hit or an explicit `?uri=` param. Building it from the
 * owning repo's DID (rather than a handle) keeps the hydration path stable
 * across renames — the one handle→DID hop is resolved up front.
 */
export function buildPostAtUri(ownerDid: string, rkey: string): AtUri {
  return `at://${ownerDid}/${POST_COLLECTION}/${rkey}` as AtUri
}

/**
 * Constructs the AT-URI a post would have if it were a legacy community-owned
 * record. The loader tries this shape when {@link buildPostAtUri} comes back
 * unavailable, so pre-`postv2` posts still resolve from a permalink.
 */
export function buildLegacyPostAtUri(ownerDid: string, rkey: string): AtUri {
  return `at://${ownerDid}/${LEGACY_POST_COLLECTION}/${rkey}` as AtUri
}

/**
 * Minimal shape {@link postLink} and {@link commentLink} need to build a
 * permalink: the post's AT-URI plus a community ref, and optionally the
 * author ref that supplies the prettier handle form of the owner segment.
 * Satisfied by a full `PostView` (whose `community` is a `CommunityRef`) or a
 * hand-built `{ uri, community }` object.
 */
export interface PostLinkRef {
  uri: string
  community: {
    did: string
    handle?: string
    name: string
    origin?: string
  }
  author?: {
    did: string
    handle?: string
  }
}

/**
 * The permalink segment naming the repo a record lives in. Defaults to the
 * record's AT-URI authority DID; the prettier handle is substituted only when
 * `ref` proves it belongs to that same repo, so the segment always addresses
 * the record that actually exists. An unresolved `handle.invalid` counts as no
 * handle (see {@link usableHandle}) — emitting it would route to a dead end.
 */
function repoSegment(
  authority: string,
  ref: { did: string; handle?: string } | undefined,
): string {
  const handle = ref?.did === authority ? usableHandle(ref.handle) : undefined
  return handle ?? authority
}

/**
 * Builds the canonical Coves permalink for a post:
 * `/c/<slug>/post/<owner>/<rkey>`.
 *
 * Single source of truth for post URL generation — route every post link
 * through here instead of hand-rolling the path, so the URL scheme only ever
 * lives in one place. Accepts any object carrying the post's AT-URI and a
 * community ref (see {@link PostLinkRef}).
 *
 * The community segment comes from {@link communityLink}: the canonical
 * `name` / `name@origin` when the ref carries an `origin`, else the handle
 * slug, else the DID — every form the `[handle=handle]` route matcher accepts
 * and the community loaders resolve.
 *
 * The owner segment identifies the repo the record lives in, which is the
 * AT-URI authority: the author's DID for a `postv2` record, the community's
 * DID for a legacy community-owned one. The author's handle is substituted
 * only when the ref proves the author is that same repo, so the segment
 * always addresses the record that actually exists.
 *
 * @param includeUri - When true, appends `?uri=<canonical AT-URI>` to the path.
 *   The post page reads this param to load the post immediately, without a
 *   feed-cache hit or a backend handle→DID resolution — use it right after
 *   creating a post, when the new record is not yet in any feed cache.
 */
export function postLink(post: PostLinkRef, includeUri = false): string {
  const { did, rkey } = parseAtUri(post.uri as AtUri)
  const owner = repoSegment(did, post.author)
  const path = `${communityLink(post.community)}/post/${encodePathSegment(owner)}/${encodePathSegment(rkey)}`
  if (!includeUri) return path
  return `${path}?${new URLSearchParams({ uri: post.uri })}`
}

/**
 * Builds the canonical Coves permalink for a comment:
 * `/c/<slug>/post/<owner>/<rkey>/comment/<commenter>/<crkey>`.
 *
 * Single source of truth for comment URL generation — route every comment
 * permalink through here instead of hand-rolling the path, mirroring
 * {@link postLink} (which it builds on for the post segment). Accepts any
 * object carrying the post's AT-URI and a community ref (see
 * {@link PostLinkRef}) plus the comment's AT-URI
 * (`at://<commenterDid>/social.coves.community.comment/<rkey>`), from which
 * the trailing two segments are derived.
 *
 * @param commenter - The comment's author ref, supplying the prettier handle
 *   form of the commenter segment. Omit it (or pass a ref for a different
 *   repo) and the segment falls back to the comment URI's authority DID.
 */
export function commentLink(
  post: PostLinkRef,
  commentUri: AtUri,
  commenter?: { did: string; handle?: string },
): string {
  const { did, rkey } = parseAtUri(commentUri)
  const segment = repoSegment(did, commenter)
  return `${postLink(post)}/comment/${encodePathSegment(segment)}/${encodePathSegment(rkey)}`
}

/**
 * The path a post URL should be redirected to, or null when it is already the
 * canonical one {@link postLink} emits.
 *
 * A post is reachable through several working aliases — the community's DID or
 * DNS handle in place of its canonical `name` / `name@origin` param, the
 * author's DID in place of their handle — and every alias resolves to the same
 * record. Only one of them is the link builders' output, so loaders redirect
 * the rest to it, keeping one URL per post for sharing, history and crawlers.
 *
 * Callers must redirect with 302, never 301. The canonical community segment
 * depends on `LOCAL_INSTANCE_DOMAIN`, which is deployment config
 * (`PUBLIC_INSTANCE_DOMAIN`, or the hostname of `PUBLIC_INSTANCE_URL`), and
 * browsers cache 301s indefinitely by default. A 301 issued under a
 * misconfigured domain would keep bouncing visitors to the wrong form — and,
 * once the config is fixed, into a cached loop — with no way to clear it
 * server-side.
 *
 * @param params - The route params as SvelteKit hands them to a loader, which
 *   is to say fully decoded. They are compared against the unencoded segment
 *   values {@link postLink} builds from, never against the encoded path.
 */
export function canonicalPostPath(
  post: PostLinkRef,
  params: { handle: string; owner: string },
): string | null {
  const { did } = parseAtUri(post.uri as AtUri)
  const canonical =
    params.handle === communityRouteParam(post.community) &&
    params.owner === repoSegment(did, post.author)
  return canonical ? null : postLink(post)
}

/**
 * The path a comment permalink should be redirected to, or null when it is
 * already the canonical one {@link commentLink} emits. The comment-page
 * counterpart of {@link canonicalPostPath}: the post's two segments must match
 * on top of the commenter segment, so a stale community or owner alias in a
 * comment URL is corrected the same way it is on the post page.
 *
 * @param params - The decoded route params, compared against the unencoded
 *   segment values, exactly as in {@link canonicalPostPath}.
 */
export function canonicalCommentPath(
  post: PostLinkRef,
  comment: { uri: AtUri; author?: { did: string; handle?: string } },
  params: { handle: string; owner: string; commenter: string },
): string | null {
  const { did } = parseAtUri(comment.uri)
  const canonical =
    canonicalPostPath(post, params) === null &&
    params.commenter === repoSegment(did, comment.author)
  return canonical ? null : commentLink(post, comment.uri, comment.author)
}

export type MediaType = 'video' | 'image' | 'iframe' | 'embed' | 'none'
export type IframeType = 'youtube' | 'streamable' | 'video' | 'none'

export interface BlueskyPostRef {
  actor: string
  rkey: string
}

/** Parses only the Bluesky post AT-URI shape supported by converted embeds. */
export function parseBlueskyPostRef(uri: unknown): BlueskyPostRef | undefined {
  if (typeof uri !== 'string') return undefined
  const match = /^at:\/\/([^/?#]+)\/app\.bsky\.feed\.post\/([^/?#]+)$/.exec(uri)
  if (!match) return undefined
  const [, actor, rkey] = match
  const validActor =
    !actor.includes('%') && (isValidDID(actor) || isValidHandle(actor))
  const validRkey =
    rkey !== '.' && rkey !== '..' && /^[A-Za-z0-9._~:-]{1,512}$/.test(rkey)
  return validActor && validRkey ? { actor, rkey } : undefined
}

/** Selects converted Bluesky post embeds without excluding other record embeds. */
export function getBlueskyPostEmbed(
  embed: PostEmbed | undefined,
): RecordEmbed | undefined {
  return (embed?.$type === 'social.coves.embed.post' ||
    embed?.$type === 'social.coves.embed.post#view') &&
    parseBlueskyPostRef(embed.post.uri) !== undefined
    ? embed
    : undefined
}

/**
 * Determines the media type from a Coves PostEmbed discriminated union.
 */
export function mediaType(embed?: PostEmbed): MediaType {
  if (!embed) return 'none'

  switch (embed.$type) {
    case 'social.coves.embed.images#view':
      // Image URLs are gated like the video URL below: a gallery in which no
      // image has a renderable variant is text-only. While any image renders,
      // the gallery stays and an unrenderable image shows as an unavailable tile.
      return embed.images.some(
        (img) => imageUrl(img, 'thumb') || imageUrl(img, 'fullsize'),
      )
        ? 'image'
        : 'none'
    case 'social.coves.embed.imagesWithAttachment#view': {
      if (embed.images.images.length > 0) return 'image'
      // Every image placed in the body (see galleryEmbed): what is left is
      // the attachment, which renders as a link card whatever its URI is.
      const uri = externalAttachment(embed)?.uri
      return uri && isWebUrl(uri) ? 'embed' : 'none'
    }
    case 'social.coves.embed.video':
    case 'social.coves.embed.video#view':
      // Normally a blob-proxy URL hydrated by the AppView, but hydration is
      // all-or-nothing: a record whose `video` is not a blob is served with
      // the raw string intact, so it needs the same gate as an external URI.
      return isWebUrl(embed.video) ? 'iframe' : 'none'
    case 'social.coves.embed.external':
    case 'social.coves.embed.external#view': {
      // External URIs are untrusted: records written directly to a PDS never
      // pass the AppView's scheme check, so anything that is not a plain web
      // link is treated as no embed at all rather than reaching an href sink.
      const uri = embed.external.uri
      if (!uri || !isWebUrl(uri)) return 'none'

      if (isImage(uri)) return 'image'
      if (isVideo(uri)) return 'iframe'
      if (isYoutubeLink(uri)) return 'iframe'
      if (isStreamableLink(uri)) return 'iframe'
      return 'embed'
    }
    case 'social.coves.embed.post':
    case 'social.coves.embed.post#view':
    case 'social.coves.embed.record':
    case 'social.coves.embed.record#view':
      return 'embed'
    default: {
      const _exhaustive: never = embed
      return 'none'
    }
  }
}

export function iframeType(url: string): IframeType {
  if (isVideo(url)) return 'video'
  if (isYoutubeLink(url)) return 'youtube'
  if (isStreamableLink(url)) return 'streamable'
  return 'none'
}

/**
 * Extracts the primary URL from a PostEmbed, if any.
 */
export function extractEmbedUrl(embed?: PostEmbed): string | undefined {
  if (!embed) return undefined

  switch (embed.$type) {
    case 'social.coves.embed.images#view':
      return undefined
    case 'social.coves.embed.imagesWithAttachment#view':
      return externalAttachment(embed)?.uri
    case 'social.coves.embed.external':
    case 'social.coves.embed.external#view':
      return embed.external.uri
    case 'social.coves.embed.video':
    case 'social.coves.embed.video#view':
      return embed.video
    case 'social.coves.embed.post':
    case 'social.coves.embed.post#view':
    case 'social.coves.embed.record':
    case 'social.coves.embed.record#view':
      return undefined
    default: {
      const _exhaustive: never = embed
      return undefined
    }
  }
}

/**
 * Extracts the thumbnail URL from a PostEmbed, if any. An external or video
 * thumbnail that is not an absolute http(s) URL comes back undefined.
 */
export function extractEmbedThumbnail(embed?: PostEmbed): string | undefined {
  if (!embed) return undefined

  switch (embed.$type) {
    case 'social.coves.embed.images#view':
    case 'social.coves.embed.imagesWithAttachment#view': {
      const img = embedImages(embed)[0]
      if (img) return imageUrl(img, 'thumb')
      // Every image placed in the body (see galleryEmbed): the link card's.
      return webMediaUrl(externalAttachment(embed)?.thumb) || undefined
    }
    case 'social.coves.embed.external':
    case 'social.coves.embed.external#view':
      return webMediaUrl(embed.external.thumb) || undefined
    case 'social.coves.embed.video':
    case 'social.coves.embed.video#view':
      return webMediaUrl(embed.thumbnail) || undefined
    case 'social.coves.embed.post':
    case 'social.coves.embed.post#view':
    case 'social.coves.embed.record':
    case 'social.coves.embed.record#view':
      return undefined
    default: {
      const _exhaustive: never = embed
      return undefined
    }
  }
}

/**
 * Extracts the embed title from a PostEmbed, if any.
 */
export function extractEmbedTitle(embed?: PostEmbed): string | undefined {
  if (!embed) return undefined

  switch (embed.$type) {
    case 'social.coves.embed.external':
    case 'social.coves.embed.external#view':
      return embed.external.title
    case 'social.coves.embed.imagesWithAttachment#view':
      return externalAttachment(embed)?.title
    case 'social.coves.embed.images#view':
    case 'social.coves.embed.video':
    case 'social.coves.embed.video#view':
    case 'social.coves.embed.post':
    case 'social.coves.embed.post#view':
    case 'social.coves.embed.record':
    case 'social.coves.embed.record#view':
      return undefined
    default: {
      const _exhaustive: never = embed
      return undefined
    }
  }
}

/**
 * Extracts the alt text from the first image in an ImageEmbed, if any.
 */
export function extractEmbedAlt(embed?: PostEmbed): string | undefined {
  if (!embed) return undefined

  switch (embed.$type) {
    case 'social.coves.embed.images#view':
    case 'social.coves.embed.imagesWithAttachment#view':
      return embedImages(embed)[0]?.alt
    case 'social.coves.embed.video':
    case 'social.coves.embed.video#view':
      return embed.alt
    case 'social.coves.embed.external':
    case 'social.coves.embed.external#view':
    case 'social.coves.embed.post':
    case 'social.coves.embed.post#view':
    case 'social.coves.embed.record':
    case 'social.coves.embed.record#view':
      return undefined
    default: {
      const _exhaustive: never = embed
      return undefined
    }
  }
}

// ---------------------------------------------------------------------------
// Crosspost query-param encoding
// ---------------------------------------------------------------------------

/** Draft content carried through the `?crosspost=` query param. */
export interface CrosspostDraft {
  name?: string
  body?: string
}

/**
 * Encodes a crosspost draft as URL-safe base64 for the `?crosspost=` param.
 *
 * Plain `btoa(JSON.stringify(...))` throws `InvalidCharacterError` on any
 * character above U+00FF (curly quotes, em dashes, emoji, CJK, ...), so the
 * JSON is first UTF-8 encoded byte-by-byte. Standard base64 `+` / `/` / `=`
 * are also unsafe inside a query value (`+` parses back as a space), so the
 * output uses the base64url alphabet with padding stripped.
 */
export function encodeCrosspostDraft(draft: CrosspostDraft): string {
  const bytes = new TextEncoder().encode(JSON.stringify(draft))
  let binary = ''
  for (const byte of bytes) {
    binary += String.fromCharCode(byte)
  }
  return btoa(binary)
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '')
}

/**
 * Decodes a `?crosspost=` param produced by {@link encodeCrosspostDraft}.
 *
 * Also accepts legacy standard-base64 values (with `+`, `/`, and padding)
 * for backwards compatibility with previously shared links. Returns
 * undefined for malformed input instead of throwing so a tampered URL
 * cannot crash the create-post page.
 */
export function decodeCrosspostDraft(
  param: string,
): CrosspostDraft | undefined {
  try {
    const base64 = param.replaceAll('-', '+').replaceAll('_', '/')
    const binary = atob(base64)
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0))
    const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes))
    if (typeof parsed !== 'object' || parsed === null) return undefined

    const record = parsed as Record<string, unknown>
    const draft: CrosspostDraft = {}
    if (typeof record.name === 'string') draft.name = record.name
    if (typeof record.body === 'string') draft.body = record.body
    return draft
  } catch {
    return undefined
  }
}

/**
 * Plain-text excerpt of a post body, for contexts that need a short text
 * stand-in when a post has no title (Coves posts may legitimately omit one):
 * compact list rows and document/og titles. Takes the first non-empty line,
 * strips markdown syntax that would render literally, and truncates. A
 * `literal` body is shown as written, so its syntax stays.
 */
export function postTextFallback(
  content: string | undefined,
  max = 120,
  literal = false,
): string | undefined {
  if (!content) return undefined

  // Found by index: a long body is not split just to read its first line.
  const start = content.search(/\S/)
  if (start === -1) return undefined
  const end = content.indexOf('\n', start)
  const line = content.slice(start, end === -1 ? undefined : end).trimEnd()

  const plain = literal
    ? line
    : line
        .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
        .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
        .replace(/^#{1,6}\s+/, '')
        .replace(/^>\s*/, '')
        .replace(/[*_`~]/g, '')
        .trim()
  if (!plain) return undefined

  return plain.length > max ? `${truncate(plain, max - 1).trimEnd()}…` : plain
}
