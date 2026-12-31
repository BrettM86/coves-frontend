// Coves API data model types, derived from Go backend structs in:
// github.com/coves-social/coves/internal/core/{posts,communities,comments,users,votes,discover,timeline,communityFeeds}
import type { DID, Handle } from '$lib/types/atproto'

// ---------------------------------------------------------------------------
// Branded primitives
// ---------------------------------------------------------------------------

export type AtUri = string & { readonly __brand: 'AtUri' }

export type CID = string & { readonly __brand: 'CID' }

export function isValidAtUri(value: string): value is AtUri {
  return /^at:\/\/did:[a-z]+:[a-zA-Z0-9._:%-]+(\/[a-zA-Z0-9._-]+(\/[a-zA-Z0-9._-]+)?)?$/.test(
    value,
  )
}

export function asAtUri(value: string): AtUri {
  if (!isValidAtUri(value)) throw new Error(`Invalid AT-URI format: ${value}`)
  return value
}

export function tryAsAtUri(value: string): AtUri | null {
  return isValidAtUri(value) ? value : null
}

export interface ParsedAtUri {
  did: DID
  collection: string
  rkey: string
}

export function parseAtUri(uri: AtUri): ParsedAtUri {
  const str = (uri as string).replace('at://', '')
  const segments = str.split('/')
  if (segments.length < 3) {
    throw new Error(
      `Malformed AT-URI: expected at least 3 path segments (did/collection/rkey), got ${segments.length} in "${uri}"`,
    )
  }
  const [did, collection, rkey] = segments
  return { did: did as DID, collection, rkey }
}

export function isValidCID(value: string): value is CID {
  // Permissive check: CIDs can be multibase-encoded (base32, base58btc, base64, etc.)
  // Full validation would require decoding; this just rejects obviously invalid strings.
  // Real CIDs are at least 8 characters (multicodec prefix + hash digest).
  return value.length >= 8 && /^[a-zA-Z0-9+/=]+$/.test(value)
}

export function asCID(value: string): CID {
  if (!isValidCID(value)) throw new Error(`Invalid CID format: ${value}`)
  return value
}

export function tryAsCID(value: string): CID | null {
  return isValidCID(value) ? value : null
}

/** An atProto blob reference as returned by social.coves.media.uploadImage. */
export interface BlobRef {
  $type: 'blob'
  ref: { $link: string }
  mimeType: string
  size: number
}

export interface UploadImageOutput {
  blob: BlobRef
  mimeType: string
  size: number
  aspectRatio: { width: number; height: number }
}

/** One image of a `social.coves.embed.images` record. */
export interface ImagesEmbedRecordImage {
  image: BlobRef
  alt?: string
  aspectRatio?: { width: number; height: number }
}

/** The `social.coves.embed.images` embed of a post record. */
export interface ImagesEmbedRecord {
  $type: 'social.coves.embed.images'
  images: ImagesEmbedRecordImage[]
}

/** The `social.coves.embed.external` embed of a post record. */
export interface ExternalEmbedRecord {
  $type: 'social.coves.embed.external'
  external: { uri: string }
}

/** The `social.coves.embed.post` embed: a quoted post. */
export interface QuotedPostEmbedRecord {
  $type: 'social.coves.embed.post'
  post: StrongRef
}

/** The `social.coves.embed.imagesWithAttachment` embed of a record. */
export interface ImagesWithAttachmentRecord {
  $type: 'social.coves.embed.imagesWithAttachment'
  images: {
    $type?: 'social.coves.embed.images'
    images: ImagesEmbedRecordImage[]
  }
  attachment: ExternalEmbedRecord | QuotedPostEmbedRecord
}

/** The embeds a `social.coves.community.comment` record admits. */
export type CommentEmbedRecord =
  ImagesEmbedRecord | ImagesWithAttachmentRecord | QuotedPostEmbedRecord

// ---------------------------------------------------------------------------
// Record types — the actual atProto records stored in repositories
// ---------------------------------------------------------------------------

export interface PostRecord {
  $type: 'social.coves.community.post'
  community: string
  author: string
  createdAt: string
  title?: string
  content?: string
  embed?: Record<string, unknown>
  labels?: unknown
  facets?: unknown[]
  originalAuthor?: unknown
  federatedFrom?: unknown
  location?: unknown
}

export interface CommentRecord {
  $type: 'social.coves.community.comment'
  content: string
  reply: { root: StrongRef; parent: StrongRef }
  createdAt: string
  facets?: unknown[]
  langs?: string[]
  embed?: CommentEmbedRecord
  labels?: unknown
}

// ---------------------------------------------------------------------------
// Core view types — posts
// ---------------------------------------------------------------------------

export interface AuthorView {
  did: DID
  handle: Handle
  displayName?: string
  avatar?: string
  reputation?: number
  /** True for a registered Coves aggregator (an automated account); absent otherwise. */
  aggregator?: boolean
}

export interface CommunityRef {
  did: DID
  /** Absent on refs the appview could not resolve; treat like `CommunityView`. */
  handle?: Handle
  name: string
  /**
   * Home instance of the community (e.g. `coves.social`, `lemmy.world`),
   * served alongside `name` so clients can render the `!name@origin` form
   * without parsing the DNS handle. Optional until every appview ships it.
   */
  origin?: string
  /**
   * Software of the community's home instance, as its lowercase nodeinfo
   * name (e.g. `lemmy`, `piefed`). Absent when the appview does not know it.
   */
  originSoftware?: string
  avatar?: string
}

/**
 * The vote counters shared by `PostStats` and `CommentStats`.
 *
 * Declared here rather than alongside the vote arithmetic in
 * `$lib/feature/post/vote.ts` so that this module does not have to import from
 * a feature module to express `extends` — `vote.ts` already imports `AtUri`
 * from here, and the reverse edge would close a cycle. `vote.ts` re-exports it
 * so vote logic can keep importing it from the module that operates on it.
 *
 * The `extends` below is the point: it makes the subset relation a compile
 * error to break. `stats = { ...base, ...counts }` in the vote components has
 * no other guard, because TypeScript does not excess-property-check properties
 * arriving via spread.
 */
export interface VoteCounts {
  upvotes: number
  downvotes: number
  score: number
}

export interface PostStats extends VoteCounts {
  commentCount: number
  shareCount?: number
  tagCounts?: Record<string, number>
}

// TODO: Refactor to a discriminated union to enforce vote/voteUri correlation:
//   { vote: 'up' | 'down'; voteUri: AtUri } | { vote?: undefined; voteUri?: undefined }
// Still blocked, though no longer by mutation: castUpvote() now assigns a whole
// new viewer object, but it builds that object as one spread literal whose
// `vote` ('up' | undefined) and `voteUri` (AtUri | undefined) are typed
// independently, so neither union arm accepts it.
// Note the union as sketched is also wrong for this domain — between the
// optimistic write and the server response the viewer legitimately holds
// vote: 'up' with no voteUri yet, which the sketch declares impossible.
// A faithful version needs a third "pending" arm.
export interface PostViewerState {
  saved?: boolean
  saveVersion?: string
  vote?: 'up' | 'down'
  voteUri?: AtUri
  savedUri?: AtUri
  tags?: string[]
  moderation?: ModerationActionToken[]
  communityModeration?: CommunityModerationActionToken[]
}

export interface PostView {
  $type?: 'social.coves.community.post.defs#postView'
  uri: AtUri
  cid: CID
  rkey: string
  indexedAt: string
  createdAt: string
  author: AuthorView
  community: CommunityRef
  editedAt?: string
  language?: string
  record?: PostRecord
  embed?: PostEmbed
  viewer?: PostViewerState
  stats?: PostStats
  moderation?: ModerationView
  communityRemoval?: CommunityRemoval
}

/**
 * A community moderators' removal, shown to the author
 * (social.coves.community.post.defs#communityRemoval). `code` is an open set:
 * a code this client does not know is still a valid removal.
 */
export interface CommunityRemoval {
  code: CommunityRemovalCode | (string & {})
  /** The moderators' message to the author, plain text. */
  reason?: string
}

// ---------------------------------------------------------------------------
// Moderation read-side views (social.coves.moderation.defs)
// ---------------------------------------------------------------------------

export type ModerationActionToken =
  'remove' | 'restore' | 'label' | 'retract-label' | (string & {})

export type CommunityModerationActionToken =
  'remove' | 'restore' | 'ban-author' | 'label' | 'retract-label'

export type CommunityRemovalCode =
  | 'rule-violation'
  | 'spam'
  | 'off-topic'
  | 'illegal-content'
  | 'author-banned'
  | 'moderator-discretion'
  | 'harassment'
  | 'doxing'

export interface GetCommunityStateParams {
  subject: string
  community?: DID
}

export interface CommunityModerationState {
  community: DID
  subject: string
  kind: 'post' | 'comment' | 'account' | 'roster'
  version: number
  post?: { status: string }
  comment?: { removed: boolean }
  ban?: { reason?: string; expiresAt?: string; recordUri: AtUri }
  roster?: { owner?: { did: DID }; moderators: { did: DID }[] }
}

export interface CommunityRemoveCommentInput {
  subject: AtUri
  code: CommunityRemovalCode
  reason?: string
  expectedVersion: number
  idempotencyKey: string
}

export interface CommunityRestoreCommentInput {
  subject: AtUri
  expectedVersion: number
  idempotencyKey: string
}

export interface CommunityRemovePostInput {
  subject: AtUri
  code: CommunityRemovalCode
  reason?: string
  expectedVersion: number
  idempotencyKey: string
}

export interface CommunityRestorePostInput {
  subject: AtUri
  expectedVersion: number
  idempotencyKey: string
}

export interface CommunityBanAccountInput {
  community: DID
  subject: DID
  reason?: string
  expiresAt?: string
  expectedVersion: number
  idempotencyKey: string
}

export interface CommunityUnbanAccountInput {
  community: DID
  subject: DID
  expectedVersion: number
  idempotencyKey: string
}

export interface CommunityRemoveModeratorInput {
  community: DID
  subject: DID
  expectedVersion: number
  idempotencyKey: string
}

export interface CommunityResignModeratorInput {
  community: DID
  expectedVersion: number
  idempotencyKey: string
}

export interface CommunityRosterMutationOutput {
  community: DID
  subject: DID
  version: number
}

// social.coves.community.defs#invitationView: a pending moderator invitation
// or ownership offer.
export interface InvitationView {
  id: string
  community: DID
  subject: DID
  role: 'owner' | 'moderator' | (string & {})
  inviter: DID
  createdAt: string
  expiresAt: string
}

// Input of inviteModerator and offerOwnership; `subject` is a handle or a
// DID, sent as typed.
export interface CommunityInvitationInput {
  community: DID
  subject: string
  expectedVersion: number
  idempotencyKey: string
}

export interface CommunityInvitationOutput {
  invitation: InvitationView
  version: number
}

export interface CommunityListInvitationsOutput {
  invitations: InvitationView[]
}

export interface ViewerInvitation {
  invitation: InvitationView
  rosterVersion: number
}

export interface ListViewerInvitationsOutput {
  invitations: ViewerInvitation[]
}

export interface CommunityInvitationAnswerInput {
  invitation: string
  expectedVersion: number
  idempotencyKey: string
}

export interface DeclineInvitationOutput {
  invitation: string
}

export interface CommunityBan {
  subject: DID
  uri: AtUri
  cid: string
  indexedAt: string
  active: boolean
  reason?: string
  /** Absent for a permanent ban. */
  expiresAt?: string
  createdAt?: string
}

export interface ListBansParams {
  community: DID
  limit?: number
  cursor?: string
}

export interface ListBansOutput {
  bans: CommunityBan[]
  cursor?: string
}

export type ReportQueueSubjectType = 'post' | 'comment' | (string & {})

export type ReportQueuePostState =
  'blocked' | 'removed' | 'moderated' | 'notFound' | (string & {})

export type ReportQueueCommentState = 'blocked' | (string & {})

/** One reported subject of `social.coves.community.listReports`; reporters are never served. */
export interface ReportQueueEntry {
  subject: AtUri
  subjectType: ReportQueueSubjectType
  post?: PostView
  postState?: ReportQueuePostState
  comment?: CommentView
  commentState?: ReportQueueCommentState
  reasons: string[]
  reportCount: number
  firstReportedAt: string
  lastReportedAt: string
  entryType?: 'report' | 'appeal' | (string & {})
  appeal?: ReportQueueAppealView
}

export interface ReportQueueAppealView {
  appealId: string
  appellant: DID
  reason?: string
  createdAt: string
}

export interface ListReportsParams {
  community: DID
  limit?: number
  cursor?: string
}

export interface ListReportsOutput {
  reports: ReportQueueEntry[]
  cursor?: string
}

export interface DismissReportsInput {
  community: DID
  subject: AtUri
  idempotencyKey: string
}

export interface DismissReportsOutput {
  dismissedCount: number
}

export interface LabelCommunityContentInput {
  subject: AtUri
  // The subject version the moderator reviewed.
  cid: CID
  labelValue: 'nsfw'
  expectedVersion: number
  idempotencyKey: string
}

export interface RetractCommunityContentLabelInput {
  subject: AtUri
  labelValue: 'nsfw'
  expectedVersion: number
  idempotencyKey: string
}

export interface DenyCommunityAppealInput {
  appealId: string
  idempotencyKey: string
}

export interface DenyCommunityAppealOutput {
  appealId: string
  status: string
  outcome: string
  resolvedAt: string
}

export interface CommunityContentMutationOutput {
  uri: AtUri
  version: number
  actionId?: string
  alreadyApplied: boolean
}

export type ModerationReason =
  | 'social.coves.moderation.defs#reasonSpam'
  | 'social.coves.moderation.defs#reasonHarassment'
  | 'social.coves.moderation.defs#reasonDoxing'
  | 'social.coves.moderation.defs#reasonIllegalContent'
  | 'social.coves.moderation.defs#reasonRuleViolation'
  | 'social.coves.moderation.defs#reasonModeratorDiscretion'
  | (string & {})

export interface ModerationActionRef {
  serviceDid: DID
  actionId: string
}

export interface ModerationSubjectRef {
  uri: AtUri
  cid?: CID
  communityDid?: DID
  rootUri?: AtUri
}

export interface ModerationContentSnapshot {
  title?: string
  text?: string
  linkUrl?: string
  capturedCid: CID
}

export interface ModerationActorRef {
  did: DID
}

export interface ModerationScope {
  kind: 'instance' | 'community' | (string & {})
  communityDid?: DID
}

export interface ModerationActionView {
  ref: ModerationActionRef
  action: PublicModerationAction | 'label' | 'retract-label' | (string & {})
  authorityDid: DID
  scope: ModerationScope
  createdAt: string
  origin: 'local' | 'inherited' | (string & {})
  subject?: ModerationSubjectRef
  reason?: ModerationReason
  labelValue?: 'nsfw' | (string & {})
  actor?: ModerationActorRef
  reverses?: ModerationActionRef
  issuedAt?: string
  contentSnapshot?: ModerationContentSnapshot
  adminActing?: boolean
  role?: 'owner' | 'moderator' | (string & {})
}

export interface ServerTarget {
  hostname: string
}

export interface ServerBanPreview extends ServerTarget {
  scope: 'instance'
  /** Distinct accounts. A single account can match both sources. */
  knownAccountCount: number
  pdsAccountCount: number
  activityPubAccountCount: number
  sharedBridge: boolean
}

export interface ModerationAdminActionView {
  action: ModerationActionView & { server?: ServerTarget }
  actorDid?: DID
  privateSubject?: ModerationSubjectRef
  privateNote?: string
  contentSnapshot?: ModerationContentSnapshot
}

export interface ModerationSourceView {
  authorityDid: DID
  scope: ModerationScope
  action?: ModerationActionRef
  reason?: ModerationReason
  /** A `com.atproto.label.defs#label` object. */
  label?: unknown
}

export interface ModerationContentLabel {
  value: 'nsfw' | (string & {})
  sources?: ModerationSourceView[]
  sourcesTruncated?: boolean
}

export interface ModerationView {
  state: 'clear' | 'removed' | (string & {})
  sources?: ModerationSourceView[]
  sourcesTruncated?: boolean
  contentLabels?: ModerationContentLabel[]
}

/** A requested post withheld by an instance moderation action. */
export interface ModeratedPost {
  $type: 'social.coves.community.post.defs#moderatedPost'
  uri: AtUri
  moderation: ModerationView
  authorDid?: DID
  community?: CommunityRef
  viewer?: {
    moderation?: ModerationActionToken[]
    communityModeration?: CommunityModerationActionToken[]
  }
}

/** A requested post removed by its community's moderators. */
export interface RemovedPost {
  uri: AtUri
  removed: true
  code?: string
  viewer?: { communityModeration?: CommunityModerationActionToken[] }
}

/** A requested post that could not be hydrated (deleted/unindexed/unresolvable). */
export interface NotFoundPost {
  uri: AtUri
  notFound: true
}

/**
 * A requested post withheld because the viewer blocks its author. Emitted by the
 * backend's blocked-by-author path. The response preserves the requested URI's
 * position in the `posts` array.
 */
export interface BlockedPost {
  uri: AtUri
  blocked: true
  blockedBy?: DID
  author?: { did: DID }
}

/**
 * One element of `getPosts` — either a hydrated post or an unavailable sentinel.
 * The response preserves the order of the requested URIs.
 */
export type PostViewUnion =
  PostView | NotFoundPost | BlockedPost | ModeratedPost | RemovedPost

const POST_VIEW_TYPE = 'social.coves.community.post.defs#postView'

/**
 * Discriminates a hydrated post from the unavailable sentinels. The flagged
 * sentinels (`notFound` / `blocked` / `removed`) carry a const discriminator;
 * `moderatedPost` carries a `$type` instead. A hydrated `PostView` has no flag
 * and either no `$type` or the `postView` one, so an item of any other `$type`
 * (a union member this client does not know yet) is never rendered as a post.
 * It must also carry an author, so an unknown flagged sentinel without a
 * `$type` is not rendered as a post either. Beyond that, checking for absent
 * flags rather than present fields keeps a real-but-malformed post (e.g. one
 * momentarily missing `cid`) classified as a post.
 */
export function isHydratedPost(
  el: PostViewUnion | null | undefined,
): el is PostView {
  if (el == null) return false
  if ('notFound' in el || 'blocked' in el || 'removed' in el) return false
  if (!('author' in el) || el.author == null) return false
  return !('$type' in el) || el.$type === POST_VIEW_TYPE
}

/** Whether a `getActorLikes` item is a kind this client can render. */
export function isLikedItem(
  item: LikedItem | UnknownLikedItem,
): item is LikedItem {
  return (
    item.$type === 'social.coves.actor.getLikes#likedPost' ||
    item.$type === 'social.coves.actor.getLikes#likedComment'
  )
}

/** Whether a `getPosts` element is a post withheld by an instance moderation action. */
export function isModeratedPost(
  el: PostViewUnion | null | undefined,
): el is ModeratedPost {
  return (
    el != null &&
    '$type' in el &&
    el.$type === 'social.coves.community.post.defs#moderatedPost'
  )
}

// ---------------------------------------------------------------------------
// Feed wrapper types
// ---------------------------------------------------------------------------

export interface FeedViewPost {
  post: PostView
  reason?: FeedReason
  reply?: ReplyRef
  feedContext?: string
  /** Client-side: copied from the FeedResponse that returned this item. */
  reqId?: string
}

export interface ReasonRepost {
  $type: 'social.coves.feed.defs#reasonRepost'
  by: AuthorView
  indexedAt: string
}

export interface ReasonPin {
  $type: 'social.coves.feed.defs#reasonPin'
  community: CommunityRef
}

export type FeedReason = ReasonRepost | ReasonPin

export interface ReplyRef {
  root: PostRef
  parent: PostRef
}

export interface PostRef {
  uri: AtUri
  cid: CID
}

// ---------------------------------------------------------------------------
// Core view types — communities
// ---------------------------------------------------------------------------

export type CommunityVisibility = 'public' | 'unlisted' | 'private'

export interface CommunityViewerInvitation {
  id: string
  role: 'owner' | 'moderator' | (string & {})
  expiresAt: string
}

export interface CommunityViewerState {
  subscribed?: boolean
  member?: boolean
  /** Whether the viewer hides this community from aggregate feeds. */
  blocked?: boolean
  /** Whether the viewer pinned this subscription as a favorite; only sent when subscribed. */
  favorite?: boolean
  banned?: boolean
  banReason?: string
  banExpiresAt?: string
  /** The viewer's role in this community; absent when they hold none. */
  role?: 'owner' | 'moderator' | (string & {})
  communityModeration?: CommunityModerationToken[]
  invitation?: CommunityViewerInvitation
}

export type CommunityModerationToken =
  | 'ban-account'
  | 'unban-account'
  | 'grant-role'
  | 'remove-role'
  | 'transfer-ownership'
  | (string & {})

export interface CommunityView {
  did: DID
  name: string
  /** Home instance of the community; see {@link CommunityRef.origin}. */
  origin?: string
  /** Home instance software; see {@link CommunityRef.originSoftware}. */
  originSoftware?: string
  /** Absolute URL of the community on its home instance; set only for bridged communities. */
  originUrl?: string
  subscriberCount: number
  memberCount: number
  postCount: number
  handle?: Handle
  displayName?: string
  displayHandle?: string
  avatar?: string
  visibility?: CommunityVisibility
  /**
   * Absent for a live community; `'removed'` while the instance has removed
   * it (its display name, description, avatar and banner are then withheld).
   */
  status?: 'removed' | (string & {})
  viewer?: CommunityViewerState
}

export interface CommunityViewDetailed extends CommunityView {
  createdAt: string
  allowExternalDiscovery: boolean
  description?: string
  banner?: string
  createdBy?: DID
  hostedBy?: DID
  moderationType?: 'open' | 'restricted' | 'approval'
  contentWarnings?: string[]
}

// ---------------------------------------------------------------------------
// Core view types — comments
// ---------------------------------------------------------------------------

export interface CommentRef {
  uri: AtUri
  cid: CID
}

export interface CommentStats extends VoteCounts {
  replyCount: number
}

// TODO: Refactor to a discriminated union to enforce vote/voteUri correlation:
//   { vote: 'up' | 'down'; voteUri: AtUri } | { vote?: undefined; voteUri?: undefined }
// Still blocked, though no longer by mutation: castUpvote() now assigns a whole
// new viewer object, but it builds that object as one spread literal whose
// `vote` ('up' | undefined) and `voteUri` (AtUri | undefined) are typed
// independently, so neither union arm accepts it.
// Note the union as sketched is also wrong for this domain — between the
// optimistic write and the server response the viewer legitimately holds
// vote: 'up' with no voteUri yet, which the sketch declares impossible.
// A faithful version needs a third "pending" arm.
export interface CommentViewerState {
  saved?: boolean
  saveVersion?: string
  vote?: 'up' | 'down'
  voteUri?: AtUri
  moderation?: ModerationActionToken[]
  communityModeration?: CommunityModerationActionToken[]
}

export interface CommentView {
  uri: AtUri
  cid: CID
  createdAt: string
  indexedAt: string
  /**
   * The comment's record. The server omits this field entirely for
   * deleted-comment tombstones (older backends returned `null`), so
   * consumers must handle the absent/null case (or consume the normalized
   * `CommentNodeI.comment`, whose record is guaranteed non-null by
   * `buildCommentsTree`). Note that `isDeleted` alone is not a reliable
   * discriminant: deleted comments can still arrive with a record.
   */
  record?: CommentRecord | null
  /**
   * The comment's author. The server omits this field entirely for
   * deleted-comment tombstones (older backends returned a real DID with an
   * empty handle) so deleted-comment authors stay anonymous. Present on all
   * non-deleted comments.
   */
  author?: AuthorView
  post: CommentRef
  stats: CommentStats
  embed?: PostEmbed
  viewer?: CommentViewerState
  parent?: CommentRef
  isDeleted?: boolean
  deletionReason?: string
  deletedAt?: string
  moderation?: ModerationView
}

/**
 * Discriminates a CommentView from a PostView. Invariant: `CommentView`
 * carries a required `post: CommentRef` back-reference while `PostView` has
 * no `post` field. If `PostView` ever gains a `post` field, this guard (and
 * its pinning test in types.test.ts) must be updated.
 */
export function isCommentView(
  item: PostView | CommentView,
): item is CommentView {
  return 'post' in item
}

export interface ThreadViewComment {
  comment: CommentView
  replies?: ThreadViewComment[]
  hasMore?: boolean
}

// ---------------------------------------------------------------------------
// Core view types — users / profiles
// ---------------------------------------------------------------------------

export interface ProfileStats {
  postCount: number
  commentCount: number
  communityCount: number
  reputation: number
  membershipCount: number
}

export interface ProfileViewerState {
  blocking?: AtUri
}

export interface ProfileViewDetailed {
  did: DID
  createdAt: string
  handle?: Handle
  displayName?: string
  description?: string
  avatar?: string
  banner?: string
  stats?: ProfileStats
  viewer?: ProfileViewerState
  /**
   * Absent for an active account; `'suspended'` when the backend serves a
   * reduced view of a suspended account.
   */
  accountStatus?: 'suspended' | (string & {})
  /** True for a registered Coves aggregator (an automated account); absent otherwise. */
  aggregator?: boolean
}

export type ProfileImageMimeType = 'image/png' | 'image/jpeg' | 'image/webp'

interface UpdateProfileTextFields {
  displayName?: string
  description?: string
}

type AvatarUpdateFields =
  | { avatarBlob: string; avatarMimeType: ProfileImageMimeType }
  | { avatarBlob?: never; avatarMimeType?: never }

type BannerUpdateFields =
  | { bannerBlob: string; bannerMimeType: ProfileImageMimeType }
  | { bannerBlob?: never; bannerMimeType?: never }

export type UpdateProfileInput = UpdateProfileTextFields &
  AvatarUpdateFields &
  BannerUpdateFields

export interface UpdateProfileOutput {
  uri: AtUri
  cid: CID
}

/** The fields the import lexicon lists as knownValues. */
export type BlueskyProfileImportKnownField =
  'displayName' | 'description' | 'avatar' | 'banner'

/** A Bluesky profile field the import can copy. */
export type BlueskyProfileImportFieldName =
  BlueskyProfileImportKnownField | (string & {})

/** getBlueskyProfileImport's status (lexicon knownValues). */
export type BlueskyProfileImportStatus =
  | 'noBlueskyProfile'
  | 'nothingToImport'
  | 'dismissed'
  | 'complete'
  | 'offer'
  | (string & {})

/** One importable field reported by getBlueskyProfileImport. */
export interface BlueskyProfileImportField {
  field: BlueskyProfileImportFieldName
  /** Bluesky value of a text field; absent for image fields. */
  bluesky?: string
  /** Preview URL of the Bluesky avatar or banner; absent for text fields. */
  blueskyImageUrl?: string
  covesIsEmpty: boolean
}

export interface GetBlueskyProfileImportOutput {
  status: BlueskyProfileImportStatus
  fields: BlueskyProfileImportField[]
}

/** Whether the first-sign-in flow should be shown (social.coves.actor.getFirstSignIn). */
export interface GetFirstSignInOutput {
  show: boolean
}

export interface ImportBlueskyProfileInput {
  fields: BlueskyProfileImportFieldName[]
}

export interface ImportBlueskyProfileOutput {
  uri: AtUri
  cid: CID
  imported: BlueskyProfileImportFieldName[]
}

// ---------------------------------------------------------------------------
// Core view types — votes
// ---------------------------------------------------------------------------

export interface StrongRef {
  uri: AtUri
  cid: CID
}

// ---------------------------------------------------------------------------
// Embed types (discriminated union via $type)
// ---------------------------------------------------------------------------

export interface EmbedImageAspectRatio {
  width: number
  height: number
}

export interface EmbedImage {
  thumb?: string
  fullsize?: string
  alt?: string
  aspectRatio?: EmbedImageAspectRatio
}

/** A rich-text facet feature placing image `index` of the main image list at
 * the facet's byte range. It must be the facet's only feature. */
export interface ImageFacetFeature {
  $type: 'social.coves.richtext.facet#image'
  index: number
}

export interface ImageEmbed {
  $type: 'social.coves.embed.images#view'
  images: [EmbedImage, ...EmbedImage[]]
}

export interface ExternalEmbedSource {
  uri: string
  title?: string
  domain?: string
  sourcePost?: StrongRef
}

export interface ExternalEmbedExternal {
  uri: string
  title?: string
  description?: string
  thumb?: string
  domain?: string
  embedType?: string
  provider?: string
  images?: EmbedImage[]
  totalCount?: number
  sources?: ExternalEmbedSource[]
}

export interface ExternalEmbed {
  $type: 'social.coves.embed.external' | 'social.coves.embed.external#view'
  external: ExternalEmbedExternal
}

export interface VideoEmbed {
  $type: 'social.coves.embed.video' | 'social.coves.embed.video#view'
  video: string
  thumbnail?: string
  alt?: string
  duration?: number
}

export interface RecordEmbed {
  $type:
    | 'social.coves.embed.post'
    | 'social.coves.embed.post#view'
    | 'social.coves.embed.record'
    | 'social.coves.embed.record#view'
  post: StrongRef
  resolved?: unknown
}

/** The flattened `social.coves.embed.external#viewExternal` attachment. */
export interface ExternalViewExternalAttachment {
  $type: 'social.coves.embed.external#viewExternal'
  uri: string
  title?: string
  description?: string
  thumb?: string
  domain?: string
}

export interface ImagesWithAttachmentView {
  $type: 'social.coves.embed.imagesWithAttachment#view'
  /** The image list is empty once galleryEmbed has removed every placed image. */
  images: Omit<ImageEmbed, 'images'> & { images: EmbedImage[] }
  attachment: ExternalViewExternalAttachment | RecordEmbed
}

export type PostEmbed =
  | ImageEmbed
  | ExternalEmbed
  | VideoEmbed
  | RecordEmbed
  | ImagesWithAttachmentView

// ---------------------------------------------------------------------------
// Request / response types — feeds
// ---------------------------------------------------------------------------

export interface FeedPaginationParams {
  sort?: string
  timeframe?: string
  limit?: number
  cursor?: string
}

export type GetDiscoverParams = FeedPaginationParams

export type GetTimelineParams = FeedPaginationParams

export interface GetCommunityFeedParams extends FeedPaginationParams {
  community: DID | Handle
}

export interface FeedResponse {
  feed: FeedViewPost[]
  cursor?: string
  reqId?: string
}

// ---------------------------------------------------------------------------
// Request / response types — comments
// ---------------------------------------------------------------------------

export interface GetCommentsParams {
  post: AtUri
  sort?: string
  depth?: number
  limit?: number
  cursor?: string
  /**
   * Scopes the response to a single subtree: when set, `comments` contains
   * exactly one top-level ThreadViewComment — the comment with this rkey —
   * with its descendants nested beneath it. `depth` is relative to that
   * comment and `cursor` paginates its direct replies. An unknown rkey
   * yields an HTTP 404 with error name `ParentNotFound`.
   */
  parentRkey?: string
}

export interface GetCommentsResponse {
  // The backend returns the full hydrated post here, not just a strong ref —
  // so it could serve as a fallback source for the post on the permalink page.
  post: PostView
  comments: ThreadViewComment[]
  cursor?: string
}

// ---------------------------------------------------------------------------
// Request / response types — actors / profiles
// ---------------------------------------------------------------------------

export interface GetProfileParams {
  actor: DID | Handle
}

export interface GetActorPostsParams {
  actor: DID | Handle
  filter?: string
  community?: DID
  limit?: number
  cursor?: string
}

export interface GetActorPostsResponse {
  feed: FeedViewPost[]
  cursor?: string
}

export interface GetActorLikesParams {
  actor: DID | Handle
  limit?: number
  cursor?: string
  /** Narrows the mixed list; omitted means every liked post and comment. */
  filter?: GetActorLikesFilter
}

/** The kinds `getActorLikes` can narrow its list to. */
export type GetActorLikesFilter = 'posts' | 'comments'

/** The Likes tab's filter: one kind, or `all` for the unfiltered list. */
export type LikesFilter = 'all' | GetActorLikesFilter

export interface Bookmark {
  subject: AtUri
  saveVersion: string
}

export interface SavedItem extends Bookmark {
  savedAt: string
  view:
    | { $type: 'social.coves.actor.getSaved#savedPost'; post: PostView }
    | {
        $type: 'social.coves.actor.getSaved#savedComment'
        comment: CommentView
        root: PostView
      }
    | { $type: 'social.coves.actor.getSaved#unavailableItem' }
}

export interface GetSavedResponse {
  items: SavedItem[]
  syncState: 'syncing' | 'ready' | 'delayed' | 'failed'
  reason?: string
  retryable?: boolean
  cursor?: string
}

export interface LikedPost {
  $type: 'social.coves.actor.getLikes#likedPost'
  post: PostView
}

export interface LikedComment {
  $type: 'social.coves.actor.getLikes#likedComment'
  comment: CommentView
  /** The comment's root post, for context and its permalink. */
  post: PostView
}

export type LikedItem = LikedPost | LikedComment

/** A liked-item kind added by a newer server than this client knows. */
export interface UnknownLikedItem {
  $type: string
}

export interface GetActorLikesResponse {
  feed: (LikedItem | UnknownLikedItem)[]
  cursor?: string
}

export interface GetActorCommentsParams {
  actor: DID | Handle
  community?: DID
  limit?: number
  cursor?: string
}

export interface GetActorCommentsResponse {
  comments: CommentView[]
  cursor?: string
}

// ---------------------------------------------------------------------------
// Request / response types — communities
// ---------------------------------------------------------------------------

/**
 * Anything the AppView accepts as a community: a DID, a handle, a
 * `name@origin` address (`gaming@coves.social`), or a bare community name
 * (`gaming`). The last two are ordinary strings, so the real gate is runtime
 * validation with `isValidCommunityAddress` / `isValidCommunityName` before
 * the value reaches the wire.
 */
export type CommunityIdentifier = DID | Handle | string

export interface GetCommunityParams {
  community: CommunityIdentifier
}

export interface ListCommunitiesParams {
  sort?: 'popular' | 'active' | 'new' | 'alphabetical'
  visibility?: CommunityVisibility
  limit?: number
  cursor?: string
  category?: string
  language?: string
  subscribed?: boolean
}

export interface ListCommunitiesResponse {
  communities: CommunityView[]
  cursor?: string
}

// social.coves.community.search sends the next offset as a number on every
// response, the last page included; `total` is the match count.
export interface SearchCommunitiesResponse {
  communities: CommunityView[]
  cursor?: number
  total?: number
}

export interface SearchParams {
  q: string
  cursor?: string
  limit?: number
}

export interface ContentSearchParams extends SearchParams {
  sort: 'relevance' | 'new' | 'top'
}

export interface SearchCommentsResponse {
  comments: { comment: CommentView; post: PostView }[]
  cursor?: string
}

export type SearchActor = Pick<
  ProfileViewDetailed,
  'did' | 'handle' | 'displayName' | 'avatar' | 'aggregator'
>

export interface SearchActorsResponse {
  actors: SearchActor[]
  cursor?: string
}

export interface SearchCommunitiesParams {
  sort?: 'relevance' | 'popular'
  q: string
  visibility?: CommunityVisibility
  limit?: number
  cursor?: string
  category?: string
  language?: string
}

// ---------------------------------------------------------------------------
// Request / response types — votes
// ---------------------------------------------------------------------------

export interface CreateVoteInput {
  subject: StrongRef
  direction: 'up' | 'down'
}

/**
 * `uri` and `cid` are ABSENT when the create toggled an existing same-direction
 * vote back off. The backend's create endpoint is itself a toggle: given a vote
 * that already matches the requested direction it deletes that vote and answers
 * 200 with the fields omitted (backend `internal/core/votes/service_impl.go`,
 * and `internal/api/handlers/vote/create_vote.go`, where both are tagged
 * `omitempty` with that case called out).
 *
 * The two are present together or absent together. The union forces callers
 * to check `uri` before using either: an absent `uri` means the viewer's vote
 * is now GONE server-side, which is the opposite of what a caller assuming
 * success would render.
 */
export type CreateVoteOutput =
  { uri: AtUri; cid: CID } | { uri?: undefined; cid?: undefined }

export interface DeleteVoteInput {
  subject: StrongRef
}

// ---------------------------------------------------------------------------
// Request / response types — post retrieval
// ---------------------------------------------------------------------------

/** 1–25 URIs; the response `posts` array mirrors this order 1:1. */
export interface GetPostsParams {
  uris: AtUri[]
}

export interface GetPostsResponse {
  posts: PostViewUnion[]
}

// ---------------------------------------------------------------------------
// Request / response types — post creation
// ---------------------------------------------------------------------------

export interface CreatePostInput {
  community: DID
  title?: string
  content?: string
  embed?: ExternalEmbedRecord | ImagesEmbedRecord | ImagesWithAttachmentRecord
  labels?: unknown
  facets?: unknown[]
}

/** Params for `com.atproto.identity.resolveHandle`. */
export interface ResolveHandleParams {
  handle: string
}

export interface ResolveHandleOutput {
  did: DID
}

export interface CreatePostOutput {
  uri: AtUri
  cid: CID
}

// ---------------------------------------------------------------------------
// Request / response types — comment creation
// ---------------------------------------------------------------------------

export interface CreateCommentInput {
  reply: {
    root: StrongRef
    parent: StrongRef
  }
  content: string
  facets?: unknown[]
  /** Comments only ever carry images, never a link. */
  embed?: ImagesEmbedRecord
  langs?: string[]
  labels?: unknown
}

export interface CreateCommentOutput {
  uri: AtUri
  cid: CID
}

// ---------------------------------------------------------------------------
// Request / response types — comment editing
// ---------------------------------------------------------------------------

/**
 * Input for updating an existing comment.
 *
 * Omitted-field semantics: the backend treats the update as a full record
 * replacement, so any optional field left `undefined` (facets, embed, langs,
 * labels) is CLEARED on the server, not preserved. Callers that want to keep
 * an existing value must re-send it.
 *
 * Server-side validation errors callers should pre-validate against:
 * - `ContentEmpty` — `content` is empty or whitespace-only
 * - `ContentTooLong` — `content` exceeds the maximum allowed length
 */
export interface UpdateCommentInput {
  uri: AtUri
  content: string
  facets?: unknown[]
  embed?: CommentEmbedRecord
  langs?: string[]
  labels?: unknown
}

export interface UpdateCommentOutput {
  uri: AtUri
  cid: CID
}

// ---------------------------------------------------------------------------
// Request / response types — community management
// ---------------------------------------------------------------------------

export interface CreateCommunityInput {
  name: string
  displayName?: string
  description: string
  visibility?: CommunityVisibility
  language?: string
  allowExternalDiscovery?: boolean
}

export interface CreateCommunityResponse {
  uri: AtUri
  cid: CID
  did: DID
  handle: Handle
}

export type CommunityContentWarning = 'nsfw' | 'violence' | 'spoilers'

export type CommunityImageMimeType = 'image/png' | 'image/jpeg' | 'image/webp'

export interface UpdateCommunityInput {
  communityDid: DID
  displayName?: string
  description?: string
  avatarBlob?: string
  avatarMimeType?: CommunityImageMimeType
  bannerBlob?: string
  bannerMimeType?: CommunityImageMimeType
  visibility?: CommunityVisibility
  /** Open knownValues in the lexicon: values outside CommunityContentWarning are kept as sent. */
  contentWarnings?: string[]
  allowExternalDiscovery?: boolean
}

export interface UpdateCommunityOutput {
  uri: AtUri
  cid: CID
}

export interface SubscribeCommunityInput {
  community: DID | Handle
  /** Sets or clears the favorite flag; on an existing subscription it updates in place. */
  favorite?: boolean
}

export interface SubscribeCommunityOutput {
  uri: string
  cid: string
  existing?: boolean
  /** The stored favorite after the write; absent on backends without favorites. */
  favorite?: boolean
  /** The stored content visibility (1-5) after the write; absent on older backends. */
  contentVisibility?: number
}

export interface UnsubscribeCommunityInput {
  community: DID | Handle
}

export interface BlockCommunityInput {
  community: DID | Handle
}

export interface GetBlockedCommunitiesParams {
  limit?: number
  cursor?: string
}

export interface BlockedCommunityEntry {
  communityDid: DID
  recordUri: AtUri
  recordCid: CID
  blockedAt: string
}

export interface GetBlockedCommunitiesResponse {
  blocks: BlockedCommunityEntry[]
  cursor?: string
}

// ---------------------------------------------------------------------------
// Request / response types — user blocking
// ---------------------------------------------------------------------------

export interface BlockUserInput {
  /** DID or handle of the user to (un)block. */
  subject: DID | Handle
}

export interface GetBlockedUsersParams {
  limit?: number
  offset?: number
}

export interface BlockedUserEntry {
  blockedDid: DID
  recordUri: AtUri
  recordCid: CID
  blockedAt: string
}

export interface GetBlockedUsersResponse {
  blocks: BlockedUserEntry[]
}

// ---------------------------------------------------------------------------
// Request / response types — admin reports
// ---------------------------------------------------------------------------

/**
 * Report reason categories accepted by `social.coves.admin.submitReport`,
 * in the display order presented to the user. Values and semantics must
 * match the backend enum (internal/core/adminreports/report.go) and the
 * mobile client's ReportDialog so all clients send identical payloads.
 * Human-readable labels/descriptions live in i18n under
 * `moderation.reportModal.reasons`.
 */
export const REPORT_REASONS = [
  'spam',
  'harassment',
  'doxing',
  'illegal',
  'csam',
  'other',
] as const

export type ReportReason = (typeof REPORT_REASONS)[number]

/** Maximum characters allowed in a report explanation (backend-enforced). */
export const MAX_REPORT_EXPLANATION_LENGTH = 1000

/**
 * Input for `social.coves.admin.submitReport`.
 * The backend derives the target type (post/comment) from the AT-URI's
 * collection, so only the URI, reason, and optional explanation are sent.
 */
export interface SubmitReportInput {
  targetUri: AtUri
  reason: ReportReason
  explanation?: string
}

/** Output of `social.coves.admin.submitReport`. */
export interface SubmitReportOutput {
  /** Always `true`; the backend hardcodes it on the success path. */
  success: true
  reportId: number
}

// ---------------------------------------------------------------------------
// Notifications (social.coves.notification.*)
// ---------------------------------------------------------------------------

/** The account's notification preferences, one switch per notification kind. */
export interface NotificationPreferences {
  postReply: boolean
  commentReply: boolean
  mention: boolean
  upvote: boolean
}

/** Input for `social.coves.notification.putPreferences`: the switches to change. */
export type PutNotificationPreferencesInput = Partial<NotificationPreferences>

/** Output of `social.coves.notification.getUnreadCount`; capped at 101 (more than 100). */
export interface UnreadNotificationCount {
  count: number
}

/** Why a notification was produced; other reasons may be added later. */
export type NotificationReason =
  | 'postReply'
  | 'commentReply'
  | 'mention'
  | 'upvote'
  | 'communityInvitation'
  | 'communityReport'
  | 'contentLabeled'
  | 'appealResolved'
  | 'communityBanned'
  | 'communityUnbanned'
  | 'contentRemoved'
  | 'contentRestored'
  | (string & {})

/** Read-time status of a reference that is no longer available. */
export type NotificationStatus =
  'deleted' | 'removedByModerator' | 'removedByServerAdmin' | (string & {})

export interface NotificationActor {
  did: DID
  handle?: string
  displayName?: string
  avatar?: string
  /** True for a registered Coves aggregator (an automated account); absent otherwise. */
  aggregator?: boolean
}

export interface NotificationRootPost {
  uri: AtUri
  cid: CID
  status?: NotificationStatus
  title?: string
  labels?: unknown
  /** Active moderator and instance content labels; absent when none. */
  moderation?: ModerationView
  thumbnail?: string
  thumbnailAlt?: string
  community?: CommunityRef
  author?: AuthorView
  createdAt?: string
  stats?: PostStats
}

export interface NotificationSubject {
  uri: AtUri
  cid: CID
  status?: NotificationStatus
  preview?: string
  labels?: unknown
  /** Active moderator and instance content labels; absent when none. */
  moderation?: ModerationView
  thumbnail?: string
  thumbnailAlt?: string
}

export interface NotificationRecord {
  uri: AtUri
  cid: CID
  status?: NotificationStatus
  excerpt?: string
  createdAt?: string
  labels?: unknown
  /** Active moderator and instance content labels; absent when none. */
  moderation?: ModerationView
  thumbnail?: string
  thumbnailAlt?: string
}

/** One row of `social.coves.notification.listNotifications`. */
export interface NotificationView {
  reason: NotificationReason
  sortAt: string
  isRead: boolean
  /**
   * The thread post. Absent on `communityInvitation` and `communityReport`
   * rows; `contentLabeled` and `appealResolved` rows have it only when the
   * subject is a comment.
   */
  rootPost?: NotificationRootPost
  subject?: NotificationSubject
  record?: NotificationRecord
  author?: NotificationActor
  upvoteCount?: number
  recentUpvoters?: NotificationActor[]
  community?: CommunityRef
  /** Open reports for a `communityReport` row. */
  reportCount?: number
  /** On `appealResolved` rows: whether the label was retracted (granted) or stays. */
  appealOutcome?: 'granted' | 'denied' | (string & {})
  banReason?: string
  banExpiresAt?: string
  moderator?: NotificationActor
  removalScope?: 'community' | 'instance' | (string & {})
  /** On `contentLabeled` and `appealResolved` rows: who applied the label. Absent reads as instance. */
  labelScope?: 'instance' | 'community' | (string & {})
  removalCode?: string
  removalReason?: string
}

/** Output of `social.coves.notification.listNotifications`. */
export interface ListNotificationsResponse {
  notifications: NotificationView[]
  cursor?: string
  seenAt?: string
}

// ---------------------------------------------------------------------------
// XRPC error response
// ---------------------------------------------------------------------------

export interface XrpcErrorResponse {
  error: string
  message: string
}

// ---------------------------------------------------------------------------
// Request / response types — administrative moderation
// ---------------------------------------------------------------------------

export interface ModerationLocalLabel {
  value: 'nsfw' | (string & {})
  action: ModerationActionRef
}

export interface ModerationSubjectState {
  subject: AtUri
  version: string
  moderation: ModerationView
  recordState: 'present' | 'deleted' | 'unavailable' | (string & {})
  currentSubject?: StrongRef
  localRemoval?: ModerationActionRef
  localLabels?: ModerationLocalLabel[]
}

export interface ModerationMutationResult {
  outcome: 'applied' | 'unchanged' | (string & {})
  state: ModerationSubjectState
  action?: ModerationAdminActionView
}

export interface GetSubjectStateParams {
  subject: AtUri
}

export interface GetSubjectStateOutput {
  state: ModerationSubjectState
}

export interface RestoreContentInput {
  actionId: string
  expectedVersion: string
  idempotencyKey: string
  reason: ModerationReason
  reviewedSubject?: StrongRef
  privateNote?: string
}

export interface AppealQueueEntry {
  subject: AtUri
  subjectType: 'post' | 'comment' | (string & {})
  post?: PostView
  postState?: string
  comment?: CommentView
  commentState?: string
  reasons: string[]
  reportCount: number
  firstReportedAt: string
  lastReportedAt: string
  appealId: string
  appealedActionId: string
  subjectCid: CID
  appealReason?: string
  appellantDid: DID
}

export interface ListAppealsParams {
  limit?: number
  cursor?: string
}

export interface ListAppealsOutput {
  appeals: AppealQueueEntry[]
  cursor?: string
}

export interface DenyAppealInput {
  appealId: string
  idempotencyKey: string
}

export interface DenyAppealOutput {
  appealId: string
  status: string
  outcome: string
  resolvedAt: string
}

export interface CreateReportInput {
  reasonType: 'com.atproto.moderation.defs#reasonAppeal' | (string & {})
  subject: { $type: 'com.atproto.repo.strongRef'; uri: AtUri; cid: CID }
  reason?: string
}

export interface CreateReportOutput {
  id: number
  reasonType: string
  reason?: string
  subject: { $type: 'com.atproto.repo.strongRef'; uri: AtUri; cid: CID }
  reportedBy: DID
  createdAt: string
}

export interface AppealCommunityContentLabelInput {
  subject: { uri: AtUri; cid: CID }
  reason?: string
}

export interface AppealCommunityContentLabelOutput {
  appealId: string
  createdAt: string
}

export interface LabelContentInput {
  subject: StrongRef
  labelValue: 'nsfw'
  expectedVersion: string
  idempotencyKey: string
  reason?: ModerationReason
  privateNote?: string
}

export interface RetractContentLabelInput {
  actionId: string
  expectedVersion: string
  idempotencyKey: string
  reason?: ModerationReason
  reviewedSubject?: StrongRef
  privateNote?: string
}

export interface RemoveContentInput {
  subject: StrongRef
  expectedVersion: string
  idempotencyKey: string
  reason: ModerationReason
  privateNote?: string
}

/**
 * The action kinds the public moderation log serves and accepts as a
 * `listActions` filter: admin removals and restores, and a community's
 * removal record taking (`apply-removal`) or losing (`retract-removal`)
 * effect. Community-scope label applies and retractions are also public,
 * but `listActions` filters by `label` or `retract-label` only together with
 * a `community` filter; instance-scope label actions are withheld.
 */
export type PublicModerationAction =
  | 'remove'
  | 'restore'
  | 'apply-removal'
  | 'retract-removal'
  | 'grant-role'
  | 'remove-role'
  | 'transfer-ownership'

export interface ListActionsParams {
  limit?: number
  cursor?: string
  subject?: AtUri
  collection?: string
  action?: PublicModerationAction | 'label' | 'retract-label'
  origin?: 'local' | 'inherited'
  authority?: DID | Handle
  actor?: DID | Handle
  /** Community DID, handle, bare name, or `name@origin`. */
  community?: string
  since?: string
  until?: string
}

export interface ListActionsOutput {
  actions: ModerationActionView[]
  cursor?: string
}

export interface ViewerAuthority {
  instanceAdmin: boolean
}

export interface CheckHandleAvailabilityParams {
  handle: string
}

/** Advisory: account and community creation stay authoritative. */
export interface HandleAvailability {
  available: boolean
  reason?: 'invalid' | 'taken' | (string & {})
  message?: string
}

export interface CreationAllowance {
  canCreate: boolean
  limit?: number
  remaining?: number
  nextAvailableAt?: string
}

export interface GetActorRolesParams {
  actor: DID
}

/** The account's role in one community this instance hosts. */
export interface ActorRoleView {
  community: DID
  role: 'owner' | 'moderator' | (string & {})
  createdAt: string
}

export interface ActorRoles {
  actor: DID
  roles: ActorRoleView[]
}

export interface GetModeratorsParams {
  /** The community's DID. */
  community: string
}

/** One account's role in a community. */
export interface CommunityRoleView {
  subject: DID
  role: 'owner' | 'moderator' | (string & {})
  createdAt: string
}

export interface CommunityModeratorsOutput {
  community: DID
  owner?: CommunityRoleView
  moderators: CommunityRoleView[]
}

export interface ListAdminActionsParams extends Omit<
  ListActionsParams,
  'action'
> {
  action?:
    | PublicModerationAction
    | 'label'
    | 'retract-label'
    | 'ban-server'
    | 'unban-server'
  actionId?: string
}

export interface ListAdminActionsOutput {
  actions: ModerationAdminActionView[]
  cursor?: string
}
