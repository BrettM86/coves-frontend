import {
  type AtUri,
  type CommunityRef,
  isValidAtUri,
  type ListNotificationsResponse,
  type ModerationView,
  type NotificationActor,
  type NotificationRecord,
  type NotificationRootPost,
  type NotificationSubject,
  type NotificationView,
  parseAtUri,
} from '$lib/api/coves/types'
import { locale, t } from '$lib/app/state/i18n'
import { communityMention } from '$lib/app/util/community'
import { communityLink } from '$lib/app/util/links'
import { communityRemovalCodeLabel } from '$lib/feature/moderation/community-removal-code'
import { modlogReasonTextKey } from '$lib/feature/modlog/entry-text'
import { isSensitivePost } from '$lib/feature/post/content-labels'
import {
  commentLink,
  postLink,
  type PostLinkRef,
} from '$lib/feature/post/helpers'
import { isValidDID, isValidHandle, usableHandle } from '$lib/types/atproto'
import { usableDate } from './timestamp'

export type ReplyNotificationRow = NotificationView & {
  reason: 'postReply' | 'commentReply' | 'mention'
  rootPost: NotificationRootPost
  record: NotificationRecord
}

export type UpvoteNotificationRow = NotificationView & {
  reason: 'upvote'
  rootPost: NotificationRootPost
  subject: NotificationSubject
  recentUpvoters: NotificationActor[]
}

/** An invitation to a role in the community (moderator or owner); it has no root post. */
export type CommunityInvitationNotificationRow = NotificationView & {
  reason: 'communityInvitation'
  community: CommunityRef
  author: NotificationActor
}

/** Open reports in a community the viewer moderates; it names no reporter. */
export type CommunityReportNotificationRow = NotificationView & {
  reason: 'communityReport'
  community: CommunityRef
  reportCount: number
}

/**
 * Coves moderation (`labelScope: 'instance'`, or absent) or a community's
 * moderators (`'community'`, with the community) labelled the viewer's post or
 * comment NSFW (`contentLabeled`), or decided the viewer's appeal of that
 * label (`appealResolved`, with its `appealOutcome`). `rootPost` is the thread
 * post when the subject is a comment, and absent when the subject is a post.
 * `moderator`, when sent, is parsed but never shown.
 */
export type LabelNotificationRow = NotificationView & {
  reason: 'contentLabeled' | 'appealResolved'
  subject: NotificationSubject
  appealOutcome?: 'granted' | 'denied'
} & (
    | { labelScope?: 'instance' }
    | { labelScope: 'community'; community: CommunityRef }
  )

/**
 * A community's moderators (`removalScope: 'community'`) or Coves admins
 * (`'instance'`) removed the viewer's post or comment, or lifted that removal.
 * `rootPost` is as on a label row. `moderator`, set only for community scope,
 * is parsed but never shown.
 */
export type RemovalNotificationRow = NotificationView & {
  reason: 'contentRemoved' | 'contentRestored'
  subject: NotificationSubject
  community: CommunityRef
  removalScope: 'community' | 'instance'
}

/**
 * A community's moderator banned or unbanned the viewer. The row is about the
 * community, so it has no subject (the backend sends none, and one that arrives
 * is never read) and no root post.
 */
export type BanNotificationRow = Omit<NotificationView, 'subject'> & {
  reason: 'communityBanned' | 'communityUnbanned'
  community: CommunityRef
  subject?: undefined
}

/** A moderation outcome on the viewer's post or comment. */
export type ModerationOutcomeNotificationRow =
  LabelNotificationRow | RemovalNotificationRow

/** A moderation outcome on the viewer's content, or a ban or unban. */
export type ModerationNotificationRow =
  ModerationOutcomeNotificationRow | BanNotificationRow

/** A row about a post or comment: every reason but an invitation, report or ban. */
export type PostNotificationRow =
  | ReplyNotificationRow
  | UpvoteNotificationRow
  | LabelNotificationRow
  | RemovalNotificationRow

export type NotificationRow =
  | PostNotificationRow
  | BanNotificationRow
  | CommunityInvitationNotificationRow
  | CommunityReportNotificationRow

const replyReasons: ReadonlySet<string> = new Set([
  'postReply',
  'commentReply',
  'mention',
])

const labelReasons: ReadonlySet<string> = new Set([
  'contentLabeled',
  'appealResolved',
])

const removalReasons: ReadonlySet<string> = new Set([
  'contentRemoved',
  'contentRestored',
])

const banReasons: ReadonlySet<string> = new Set([
  'communityBanned',
  'communityUnbanned',
])

const moderationOutcomeReasons: ReadonlySet<string> = new Set([
  ...labelReasons,
  ...removalReasons,
  ...banReasons,
])

const removalScopes: ReadonlySet<unknown> = new Set(['community', 'instance'])

const labelScopes: ReadonlySet<unknown> = new Set(['community', 'instance'])

/** The optional text fields of a ban or removal row. */
const moderationTextFields = [
  'banReason',
  'removalCode',
  'removalReason',
] as const

const appealOutcomes: ReadonlySet<unknown> = new Set(['granted', 'denied'])

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Whether `value` has a full `at://<did>/<collection>/<rkey>` uri: the form
 * `parseAtUri` accepts. `isValidAtUri` alone also accepts authority-only and
 * collection-only URIs, which `parseAtUri` rejects.
 */
function hasRecordUri(value: unknown): boolean {
  return (
    isObject(value) &&
    typeof value.uri === 'string' &&
    isValidAtUri(value.uri) &&
    // "at:", "", did, collection, rkey
    value.uri.split('/').length === 5
  )
}

function isOptionalString(value: unknown): boolean {
  return value === undefined || typeof value === 'string'
}

function isNotificationActor(value: unknown): value is NotificationActor {
  return (
    isObject(value) &&
    typeof value.did === 'string' &&
    isOptionalString(value.handle) &&
    isOptionalString(value.displayName) &&
    isOptionalString(value.avatar)
  )
}

/**
 * Keeps the rows a notification list can render, in server order. Rows are
 * untrusted wire data: a row with an unknown reason or without the references
 * its reason needs is skipped. Kept rows are returned as received, except for
 * malformed parts: an invalid `author` is dropped (the row shows as "Unknown
 * user"), invalid `recentUpvoters` entries are removed, and malformed root
 * post `author`, `createdAt` and `stats` parts are dropped, in shallow copies.
 * An upvote group whose `recentUpvoters` was omitted gets an empty list.
 */
export function parseNotificationRows(
  response: ListNotificationsResponse,
): NotificationRow[] {
  const rows: unknown[] = Array.isArray(response.notifications)
    ? response.notifications
    : []
  const parsed: NotificationRow[] = []
  for (const row of rows) {
    const notification = parseNotificationRow(row)
    if (notification) parsed.push(notification)
  }
  return parsed
}

function parseNotificationRow(received: unknown): NotificationRow | undefined {
  if (
    !isObject(received) ||
    typeof received.reason !== 'string' ||
    typeof received.sortAt !== 'string' ||
    typeof received.isRead !== 'boolean'
  ) {
    return undefined
  }
  if (received.reason === 'communityInvitation') {
    if (
      !communityRef(received.community) ||
      !isNotificationActor(received.author)
    ) {
      return undefined
    }
    return received as unknown as CommunityInvitationNotificationRow
  }
  if (received.reason === 'communityReport') {
    if (
      !communityRef(received.community) ||
      typeof received.reportCount !== 'number' ||
      !Number.isSafeInteger(received.reportCount) ||
      received.reportCount < 1
    ) {
      return undefined
    }
    return received as unknown as CommunityReportNotificationRow
  }
  const { reason } = received
  if (moderationOutcomeReasons.has(reason)) {
    return parseModerationOutcomeRow(received, reason)
  }
  if (!isObject(received.rootPost) || !hasRecordUri(received.rootPost)) {
    return undefined
  }
  const rootPost = withValidRootParts(received.rootPost)
  const row =
    rootPost === received.rootPost ? received : { ...received, rootPost }

  if (replyReasons.has(reason)) {
    if (!hasRecordUri(row.record)) return undefined
    if (row.author === undefined || isNotificationActor(row.author)) {
      return row as unknown as ReplyNotificationRow
    }
    const withoutAuthor = { ...row }
    delete withoutAuthor.author
    return withoutAuthor as unknown as ReplyNotificationRow
  }

  if (reason !== 'upvote' || !hasRecordUri(row.subject)) return undefined

  const { recentUpvoters, upvoteCount } = row
  if (recentUpvoters !== undefined && !Array.isArray(recentUpvoters)) {
    return undefined
  }
  const validUpvoters = recentUpvoters?.filter(isNotificationActor) ?? []
  // A group needs at least one upvoter to show: a valid recent upvoter, or a
  // positive count (bridged-only groups arrive with a count and no upvoters).
  const hasUpvoter =
    validUpvoters.length > 0 || usableUpvoteCount(upvoteCount) > 0
  if (!hasUpvoter) return undefined

  if (validUpvoters.length === recentUpvoters?.length) {
    return row as unknown as UpvoteNotificationRow
  }
  return {
    ...row,
    recentUpvoters: validUpvoters,
  } as unknown as UpvoteNotificationRow
}

/**
 * A ban or unban row needs a valid community; a `banExpiresAt` that is present
 * must be a usable date. A removal or restore row needs a valid community and
 * a known `removalScope`. A label row's `labelScope`, when present, must be
 * known, and a community-scope label row needs a valid community, which it
 * keeps normalized. Each other moderation outcome row needs its subject with
 * a cid, and an `appealResolved` row a known outcome. A comment subject
 * needs its thread post to be linked; a post subject has none, and a null one
 * is dropped. An invalid `moderator` and non-string `banReason`,
 * `removalCode` and `removalReason` are dropped, in a shallow copy.
 */
function parseModerationOutcomeRow(
  received: Record<string, unknown>,
  reason: string,
): ModerationNotificationRow | undefined {
  const isBan = banReasons.has(reason)
  const isRemoval = removalReasons.has(reason)
  if ((isBan || isRemoval) && !communityRef(received.community)) {
    return undefined
  }
  if (isBan) {
    if (
      received.banExpiresAt !== undefined &&
      !usableDate(received.banExpiresAt)
    ) {
      return undefined
    }
    return withValidModerationFields(received) as unknown as BanNotificationRow
  }
  if (isRemoval && !removalScopes.has(received.removalScope)) return undefined
  let fields = received
  if (labelReasons.has(reason)) {
    const scope = received.labelScope
    if (scope !== undefined && !labelScopes.has(scope)) return undefined
    if (scope === 'community') {
      const community = communityRef(received.community)
      if (!community) return undefined
      fields = { ...received, community }
    }
  }
  const row = parseSubjectOutcomeRow(fields)
  return row && withValidModerationFields(row)
}

/** The row without an invalid `moderator` or non-string text fields. */
function withValidModerationFields<Row extends object>(row: Row): Row {
  const fields = row as Record<string, unknown>
  const invalid: string[] = moderationTextFields.filter(
    (field) => !isOptionalString(fields[field]),
  )
  if (
    fields.moderator !== undefined &&
    !isNotificationActor(fields.moderator)
  ) {
    invalid.push('moderator')
  }
  if (invalid.length === 0) return row
  const sanitized = { ...fields }
  for (const field of invalid) delete sanitized[field]
  return sanitized as Row
}

function parseSubjectOutcomeRow(
  received: Record<string, unknown>,
): ModerationOutcomeNotificationRow | undefined {
  if (!hasRecordUri(received.subject)) return undefined
  // Appeal sends a strong reference to the labelled version.
  if (typeof (received.subject as { cid?: unknown }).cid !== 'string') {
    return undefined
  }
  if (
    received.reason === 'appealResolved' &&
    !appealOutcomes.has(received.appealOutcome)
  ) {
    return undefined
  }
  // A non-string preview is dropped, so the row reads as one without it.
  const preview = (received.subject as { preview?: unknown }).preview
  if (preview !== undefined && typeof preview !== 'string') {
    const subject = { ...(received.subject as Record<string, unknown>) }
    delete subject.preview
    received = { ...received, subject }
  }
  const { rootPost } = received
  if (rootPost === undefined || rootPost === null) {
    const subject = received.subject as NotificationSubject
    if (isCommentUri(subject.uri)) return undefined
    if (rootPost === undefined) {
      return received as unknown as ModerationOutcomeNotificationRow
    }
    const withoutRoot = { ...received }
    delete withoutRoot.rootPost
    return withoutRoot as unknown as ModerationOutcomeNotificationRow
  }
  if (!isObject(rootPost) || !hasRecordUri(rootPost)) return undefined
  const validRoot = withValidRootParts(rootPost)
  const row =
    validRoot === rootPost ? received : { ...received, rootPost: validRoot }
  return row as unknown as ModerationOutcomeNotificationRow
}

// The postStats lexicon requires these nonnegative; `score` may be negative.
const rootPostStatsCounts = ['upvotes', 'downvotes', 'commentCount'] as const

function isRootPostAuthor(value: unknown): boolean {
  return (
    isObject(value) &&
    typeof value.did === 'string' &&
    isValidDID(value.did) &&
    typeof value.handle === 'string' &&
    isOptionalString(value.displayName) &&
    isOptionalString(value.avatar)
  )
}

function isRootPostStats(value: unknown): boolean {
  return (
    isObject(value) &&
    Number.isSafeInteger(value.score) &&
    rootPostStatsCounts.every((count) => {
      const number = value[count]
      return (
        typeof number === 'number' &&
        Number.isSafeInteger(number) &&
        number >= 0
      )
    })
  )
}

/**
 * The root post with each malformed card part (`author`, `createdAt`,
 * `stats`) removed, in a shallow copy; the root itself when every present
 * part is valid.
 */
function withValidRootParts(
  rootPost: Record<string, unknown>,
): Record<string, unknown> {
  const malformed: string[] = []
  if (rootPost.author !== undefined && !isRootPostAuthor(rootPost.author)) {
    malformed.push('author')
  }
  if (rootPost.createdAt !== undefined && !usableDate(rootPost.createdAt)) {
    malformed.push('createdAt')
  }
  if (rootPost.stats !== undefined && !isRootPostStats(rootPost.stats)) {
    malformed.push('stats')
  }
  if (malformed.length === 0) return rootPost
  const sanitized = { ...rootPost }
  for (const part of malformed) delete sanitized[part]
  return sanitized
}

/**
 * The wire `upvoteCount` when it is a positive safe integer, else 0. Rejects
 * non-numbers, fractions, and JSON overflow such as `1e400` (Infinity).
 */
function usableUpvoteCount(value: unknown): number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
    ? value
    : 0
}

/** The actor's trimmed display name, else its usable handle, else "Unknown user". */
export function actorName(actor: NotificationActor): string {
  const displayName = actor.displayName?.trim()
  if (displayName) return displayName
  return usableHandle(actor.handle) ?? t.get('routes.notifications.unknownUser')
}

export interface NotificationAuthor {
  name: string
  handle?: string
  avatarUrl?: string
  avatarSeed: string
  /** The author's DID for the default avatar; `""` when none is known. */
  did: string
  /** Set when the author is a registered aggregator (automated) account. */
  aggregator?: true
}

/**
 * Who wrote a reply or mention. Without an author the row is attributed to
 * "Unknown user", seeded by the record so each such row gets its own avatar,
 * and its DID is the record URI's authority when that is a DID.
 */
export function notificationAuthor(
  row: ReplyNotificationRow,
): NotificationAuthor {
  const { author } = row
  if (!author) {
    const authority = parseAtUri(row.record.uri).did
    return {
      name: t.get('routes.notifications.unknownUser'),
      avatarSeed: row.record.uri,
      did: isValidDID(authority) ? authority : '',
    }
  }
  const result: NotificationAuthor = {
    name: actorName(author),
    avatarSeed: author.did,
    did: author.did,
  }
  const handle = usableHandle(author.handle)
  if (handle) result.handle = handle
  if (author.avatar) result.avatarUrl = author.avatar
  if (author.aggregator === true) result.aggregator = true
  return result
}

/**
 * A stable key for a row: its reason and the record or upvoted subject URI;
 * for an invitation, report or ban, the community and when it was sent.
 * Moderation outcome rows are one per event, so one subject can have several
 * of a reason; their key adds `sortAt`.
 */
export function notificationIdentity(row: NotificationRow): string {
  switch (row.reason) {
    case 'communityInvitation':
    case 'communityReport':
    case 'communityBanned':
    case 'communityUnbanned':
      return `${row.reason}|${row.community.did}|${row.sortAt}`
    case 'upvote':
      return `upvote|${row.subject.uri}`
    case 'contentLabeled':
    case 'appealResolved':
    case 'contentRemoved':
    case 'contentRestored':
      return `${row.reason}|${row.subject.uri}|${row.sortAt}`
    default:
      return `${row.reason}|${row.record.uri}`
  }
}

/** The rows without repeats, in order: the first row with an identity wins. */
export function uniqueRows(
  rows: readonly NotificationRow[],
): NotificationRow[] {
  const seen = new Set<string>()
  return rows.filter((row) => {
    const identity = notificationIdentity(row)
    if (seen.has(identity)) return false
    seen.add(identity)
    return true
  })
}

/**
 * The link ref for a row's root post: for a moderation outcome on a post,
 * which has no root post, the subject post itself, in the row's community when
 * it names one. `rootPost.community` is unvalidated wire
 * data: it is used only when its `did` is a valid DID and its `name` a string,
 * keeping `handle` only when it is a valid handle and `origin` when a string.
 * Otherwise (placeholder roots, live roots the appview served without a
 * community) the community is named by the root post's repo DID, which the
 * community route accepts.
 */
export function notificationRootRef(row: PostNotificationRow): PostLinkRef {
  const root = isModerationOutcomeRow(row)
    ? (row.rootPost ?? { uri: row.subject.uri, community: row.community })
    : row.rootPost
  return {
    uri: root.uri,
    community: communityRef(root.community) ?? {
      did: parseAtUri(root.uri).did,
      name: '',
    },
  }
}

/**
 * The link fields of an unvalidated wire community ref: undefined unless its
 * `did` is a valid DID and its `name` a string; `handle` is kept only when it
 * is a valid handle and `origin` when a string.
 */
function communityRef(
  community: unknown,
): PostLinkRef['community'] | undefined {
  if (
    !isObject(community) ||
    typeof community.did !== 'string' ||
    !isValidDID(community.did) ||
    typeof community.name !== 'string'
  ) {
    return undefined
  }
  const result: PostLinkRef['community'] = {
    did: community.did,
    name: community.name,
  }
  if (typeof community.handle === 'string' && isValidHandle(community.handle)) {
    result.handle = community.handle
  }
  if (typeof community.origin === 'string') result.origin = community.origin
  return result
}

const commentCollection = 'social.coves.community.comment'

function isReplyRow(row: NotificationRow): row is ReplyNotificationRow {
  return replyReasons.has(row.reason)
}

/** Whether a row tells the viewer of a moderation action on their content or on them. */
export function isModerationOutcomeRow(
  row: NotificationRow,
): row is ModerationNotificationRow {
  return moderationOutcomeReasons.has(row.reason)
}

function isLabelRow(row: NotificationRow): row is LabelNotificationRow {
  return labelReasons.has(row.reason)
}

export function isRemovalRow(
  row: NotificationRow,
): row is RemovalNotificationRow {
  return removalReasons.has(row.reason)
}

export function isBanRow(row: NotificationRow): row is BanNotificationRow {
  return banReasons.has(row.reason)
}

/** Whether `uri` names a comment record. */
export function isCommentUri(uri: AtUri): boolean {
  return parseAtUri(uri).collection === commentCollection
}

/**
 * Where a row leads: an invitation to its community page with the invitation
 * open, a report to its community's Reports tab, a ban or unban to its
 * community page, a reply or mention to its
 * record, and anything else to the upvoted or moderated subject. Reply and
 * mention records are named by their author; a subject is named by its repo
 * DID, never by an upvoter.
 */
export function notificationHref(row: NotificationRow): string {
  if (row.reason === 'communityInvitation') {
    return `${communityLink(rowCommunity(row))}?invitation=1`
  }
  if (row.reason === 'communityReport') {
    return `${communityLink(rowCommunity(row))}/settings/reports`
  }
  if (isBanRow(row)) return communityLink(rowCommunity(row))
  const rootRef = notificationRootRef(row)
  const isReply = isReplyRow(row)
  const uri = isReply ? row.record.uri : row.subject.uri
  const author = isReply && row.author ? row.author : undefined
  if (isCommentUri(uri)) {
    return commentLink(rootRef, uri, author)
  }
  return postLink({ uri, community: rootRef.community, author })
}

export type PlaceholderCopyKey =
  | 'comment.placeholder.deletedByUser'
  | 'comment.placeholder.removedByModerator'
  | 'comment.placeholder.removedByAdmin'

/**
 * The i18n key for a removed or deleted reference's placeholder. A status this
 * client does not know yet reads as a moderator removal.
 */
export function placeholderCopyKey(status: string): PlaceholderCopyKey {
  switch (status) {
    case 'deleted':
      return 'comment.placeholder.deletedByUser'
    case 'removedByServerAdmin':
      return 'comment.placeholder.removedByAdmin'
    default:
      return 'comment.placeholder.removedByModerator'
  }
}

/**
 * Whether the root post, the row's subject (the upvoted record, or the replied-to
 * post or comment) or its record is labelled NSFW, by an author self-label or
 * an active moderator or instance content label (Coves moderation's or a
 * community's). A moderation outcome row looks at its subject only: a
 * `contentLabeled` or denied `appealResolved` row is always sensitive; a
 * granted one, or a removal or restore, is sensitive only when its subject
 * still carries an NSFW label. Invitations, reports and bans have no content.
 */
export function isSensitiveRow(row: NotificationRow): boolean {
  if (
    row.reason === 'communityInvitation' ||
    row.reason === 'communityReport' ||
    isBanRow(row)
  )
    return false
  if (isRemovalRow(row)) return isSensitiveReference(row.subject)
  if (isLabelRow(row)) {
    return (
      row.reason === 'contentLabeled' ||
      row.appealOutcome !== 'granted' ||
      isSensitiveReference(row.subject)
    )
  }
  return (
    isSensitiveReference(row.rootPost) ||
    isSensitiveReference(row.subject) ||
    isSensitiveReference(row.record)
  )
}

/**
 * Whether a notification's post or comment reference carries an nsfw label:
 * the author's self-label or an active moderator or instance content label.
 */
function isSensitiveReference(
  reference: { labels?: unknown; moderation?: ModerationView } | undefined,
): boolean {
  if (!reference) return false
  return isSensitivePost({
    record: { labels: reference.labels },
    moderation: reference.moderation,
  })
}

type ModerationOutcomeKey =
  | 'routes.notifications.moderation.communityLabeledPost'
  | 'routes.notifications.moderation.communityLabeledComment'
  | 'routes.notifications.moderation.communityGrantedPost'
  | 'routes.notifications.moderation.communityGrantedComment'
  | 'routes.notifications.moderation.communityDeniedPost'
  | 'routes.notifications.moderation.communityDeniedComment'
  | 'routes.notifications.moderation.labeledPost'
  | 'routes.notifications.moderation.labeledComment'
  | 'routes.notifications.moderation.grantedPost'
  | 'routes.notifications.moderation.grantedComment'
  | 'routes.notifications.moderation.deniedPost'
  | 'routes.notifications.moderation.deniedComment'

/**
 * The i18n key of a label row's sentence: "Coves moderation labeled your post
 * NSFW.", "Moderators of {{community}} marked your post NSFW.", or the
 * appeal's outcome, for a post or a comment.
 */
function moderationOutcomeKey(row: LabelNotificationRow): ModerationOutcomeKey {
  const comment = isCommentUri(row.subject.uri)
  if (row.labelScope === 'community') {
    if (row.reason === 'contentLabeled') {
      return comment
        ? 'routes.notifications.moderation.communityLabeledComment'
        : 'routes.notifications.moderation.communityLabeledPost'
    }
    if (row.appealOutcome === 'granted') {
      return comment
        ? 'routes.notifications.moderation.communityGrantedComment'
        : 'routes.notifications.moderation.communityGrantedPost'
    }
    return comment
      ? 'routes.notifications.moderation.communityDeniedComment'
      : 'routes.notifications.moderation.communityDeniedPost'
  }
  if (row.reason === 'contentLabeled') {
    return comment
      ? 'routes.notifications.moderation.labeledComment'
      : 'routes.notifications.moderation.labeledPost'
  }
  if (row.appealOutcome === 'granted') {
    return comment
      ? 'routes.notifications.moderation.grantedComment'
      : 'routes.notifications.moderation.grantedPost'
  }
  return comment
    ? 'routes.notifications.moderation.deniedComment'
    : 'routes.notifications.moderation.deniedPost'
}

export interface UpvoteSentencePart {
  text: string
  bold: boolean
}

/**
 * "alice and 4 others liked your post": up to all recent upvoters by name,
 * or the first one and a count of the rest, or only a count when no upvoter is
 * known. Names and counts are the bold parts. `upvoteCount` is unvalidated
 * wire data; anything but a positive safe integer counts as 0, and the count
 * is never below the number of named upvoters.
 */
export function upvoteSentence(
  row: UpvoteNotificationRow,
): UpvoteSentencePart[] {
  return [
    ...upvoteNames(row),
    plain(
      t.get(
        isCommentUri(row.subject.uri)
          ? 'routes.notifications.upvote.yourComment'
          : 'routes.notifications.upvote.yourPost',
      ),
    ),
  ]
}

/**
 * The upvoters part of `upvoteSentence`, without the "liked your post" ending:
 * the line under an upvote row's title.
 */
export function upvoteNames(row: UpvoteNotificationRow): UpvoteSentencePart[] {
  const upvoters = row.recentUpvoters
  const reported = usableUpvoteCount(row.upvoteCount)
  const count = Math.max(reported, upvoters.length)
  const parts: UpvoteSentencePart[] = []
  const [firstUpvoter] = upvoters

  if (!firstUpvoter) {
    parts.push(bold(t.get('routes.notifications.upvote.people', { count })))
  } else if (count > upvoters.length) {
    parts.push(
      bold(actorName(firstUpvoter)),
      plain(t.get('routes.notifications.upvote.and')),
      bold(t.get('routes.notifications.upvote.others', { count: count - 1 })),
    )
  } else {
    upvoters.forEach((upvoter, index) => {
      if (index > 0) {
        const separator =
          index === upvoters.length - 1
            ? 'routes.notifications.upvote.and'
            : 'routes.notifications.upvote.listSeparator'
        parts.push(plain(t.get(separator)))
      }
      parts.push(bold(actorName(upvoter)))
    })
  }

  return parts
}

function bold(text: string): UpvoteSentencePart {
  return { text, bold: true }
}

function plain(text: string): UpvoteSentencePart {
  return { text, bold: false }
}

/**
 * The accessible name of a row's link: who did what (and, for replies and
 * mentions, in which community), then the row's text, then `time` verbatim;
 * an empty `time` leaves the time segment and its ". " separator out.
 * The text is the excerpt or preview, or the placeholder copy of a removed or
 * deleted record, cut to its first 140 graphemes (no ellipsis) so a long
 * excerpt does not flood a screen reader; it is left out when `concealed` (the
 * caller's sensitive-content decision). Never names the root post's title or
 * any image alt.
 */
export function notificationLinkName(
  row: NotificationRow,
  options: { time: string; concealed: boolean },
): string {
  const head = linkNameHead(row, options.concealed)
  const text = options.concealed ? undefined : linkNameText(row)
  const withText = text
    ? t.get('routes.notifications.linkName.withText', { head, text })
    : head
  if (options.time === '') return withText
  return t.get('routes.notifications.linkName.withTime', {
    head: withText,
    time: options.time,
  })
}

/** The community a row names, as validated when it was parsed. */
function rowCommunity(row: {
  community: CommunityRef
}): PostLinkRef['community'] {
  return communityRef(row.community) ?? { did: row.community.did, name: '' }
}

/** "Inviter invited you to a role in !gardening@…". */
export function invitationSentence(
  row: CommunityInvitationNotificationRow,
): string {
  return t.get('routes.notifications.communityInvitation', {
    inviter: actorName(row.author),
    community: communityMention(rowCommunity(row)),
  })
}

/** "3 open reports in !gardening@…". */
export function reportSentence(row: CommunityReportNotificationRow): string {
  return t.get('routes.notifications.communityReport', {
    count: row.reportCount,
    community: communityMention(rowCommunity(row)),
  })
}

function linkNameHead(row: NotificationRow, concealed: boolean): string {
  if (row.reason === 'communityInvitation') return invitationSentence(row)
  if (row.reason === 'communityReport') return reportSentence(row)
  if (row.reason === 'upvote') {
    return upvoteSentence(row)
      .map((part) => part.text)
      .join('')
  }
  if (isModerationOutcomeRow(row)) {
    // The sentence ends in a period; drop it so the link-name separators
    // that follow ("head: text", "head. time") do not double it.
    const sentence = moderationOutcomeSentence(row, { concealed }).replace(
      /\.$/,
      '',
    )
    const note = moderationOutcomeNote(row)
    return note
      ? t.get('routes.notifications.linkName.withNote', {
          head: sentence,
          note,
        })
      : sentence
  }
  const head = t.get(`routes.notifications.linkName.${row.reason}`, {
    name: notificationAuthor(row).name,
  })
  const { community } = notificationRootRef(row)
  if (row.rootPost.status || community.name === '') return head
  return t.get('routes.notifications.linkName.inCommunity', {
    head,
    community: communityMention(community),
  })
}

/**
 * The line a moderation outcome row shows under its sentence even while
 * concealed: a removal's code label ("Reason: Spam"), or the status note of a
 * restore whose subject is still unavailable.
 */
function moderationOutcomeNote(
  row: ModerationNotificationRow,
): string | undefined {
  if (row.reason === 'contentRemoved') {
    const label = removalCodeLabel(row)
    return (
      label && t.get('routes.notifications.moderation.reasonLabel', { label })
    )
  }
  if (row.reason === 'contentRestored' && row.subject.status) {
    return t.get(placeholderCopyKey(row.subject.status))
  }
  return undefined
}

/** Graphemes of a row's text the link name keeps. */
const MAX_LINK_NAME_TEXT_GRAPHEMES = 140

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' })

function linkNameText(row: NotificationRow): string | undefined {
  if (row.reason === 'communityInvitation' || row.reason === 'communityReport')
    return undefined
  const text = rowText(row)
  if (!text) return text
  let kept = ''
  let count = 0
  for (const { segment } of graphemes.segment(text)) {
    if (count === MAX_LINK_NAME_TEXT_GRAPHEMES) break
    kept += segment
    count++
  }
  return kept
}

/**
 * The text a row shows under its sentence: a ban's reason, a community's
 * reason for a removal and a removed or restored comment's preview (a post's
 * is in the sentence), a reply or mention's record, else its subject.
 */
function rowText(
  row: Exclude<
    NotificationRow,
    CommunityInvitationNotificationRow | CommunityReportNotificationRow
  >,
): string | undefined {
  if (isBanRow(row)) return row.banReason?.trim() || undefined
  if (isRemovalRow(row)) {
    // An instance row's reason is a token, named only by its code label.
    const reason =
      row.reason === 'contentRemoved' && row.removalScope === 'community'
        ? row.removalReason?.trim()
        : undefined
    const preview = removalCommentPreview(row)
    if (reason && preview) {
      return t.get('routes.notifications.linkName.withNote', {
        head: reason,
        note: preview,
      })
    }
    return reason || preview
  }
  if (isReplyRow(row)) return replyRecordText(row)
  return subjectText(row.subject)
}

/**
 * The text an upvote row shows for its subject, shared by the row and the
 * link name: the placeholder copy of a removed or deleted subject, else its
 * preview.
 */
export function upvoteSubjectText(
  row: UpvoteNotificationRow,
): string | undefined {
  return subjectText(row.subject)
}

/**
 * The text a row shows for its subject: the placeholder copy of a removed or
 * deleted subject, else its preview.
 */
export function subjectText(subject: NotificationSubject): string | undefined {
  const { status, preview, uri } = subject
  if (status) return t.get(placeholderCopyKey(status))
  if (isCommentUri(uri) && isBlank(preview)) return imageOnlyText()
  return preview
}

/**
 * A comment's text is empty only when it carries images (the backend refuses
 * an empty comment without them), and the notification view has no image flag
 * for comments, so a missing or blank comment excerpt or preview stands for its
 * images. The backend omits an empty preview or excerpt (`omitempty`), and it
 * drops rows whose comment is missing or deleted without a status, so a live
 * comment with no preview key is one with empty content.
 */
function isBlank(text: unknown): text is string | undefined {
  return text === undefined || (typeof text === 'string' && text.trim() === '')
}

function imageOnlyText(): string {
  return t.get('routes.notifications.image')
}

export interface RepliedToComment {
  text: string
  /** Whether `text` is the placeholder copy of a removed or deleted comment. */
  placeholder: boolean
}

/**
 * The viewer's comment a `commentReply` row answers, from the row's subject:
 * the placeholder copy when it is removed or deleted, else its preview.
 * Undefined for other reasons, and for a subject that is not a comment or has
 * a non-string preview. On reply rows `subject` is unvalidated wire
 * data, so its shape is checked here.
 */
export function repliedToComment(
  row: ReplyNotificationRow,
): RepliedToComment | undefined {
  if (row.reason !== 'commentReply') return undefined
  const subject: unknown = row.subject
  if (!isObject(subject) || !hasRecordUri(subject)) return undefined
  if (!isCommentUri(subject.uri as AtUri)) return undefined
  if (typeof subject.status === 'string' && subject.status !== '') {
    return {
      text: t.get(placeholderCopyKey(subject.status)),
      placeholder: true,
    }
  }
  if (isBlank(subject.preview)) {
    return { text: imageOnlyText(), placeholder: false }
  }
  if (typeof subject.preview === 'string') {
    return { text: subject.preview, placeholder: false }
  }
  return undefined
}

/**
 * The text a reply or mention row shows for its record, shared by the card
 * and the link name: the placeholder copy of a removed or deleted record, else
 * its excerpt. A post mention's excerpt is the backend's 1,000-grapheme cut
 * of the post's own title (no ellipsis), which the root title already shows,
 * so it is left out when the title equals or starts with it. Lexicon titles
 * are at most 300 graphemes, so the cut never shortens a title.
 */
export function replyRecordText(row: ReplyNotificationRow): string | undefined {
  const { status, excerpt, uri } = row.record
  if (status) return t.get(placeholderCopyKey(status))
  if (isCommentUri(uri) && isBlank(excerpt)) return imageOnlyText()
  const { title } = row.rootPost
  if (
    row.reason === 'mention' &&
    !isCommentUri(uri) &&
    excerpt &&
    title?.startsWith(excerpt)
  ) {
    return undefined
  }
  return excerpt
}

/**
 * The author's preview of a removed or restored comment, shown even while the
 * comment is removed; undefined for a post (its preview is in the sentence)
 * and for withheld content, which arrives without one.
 */
export function removalCommentPreview(
  row: RemovalNotificationRow,
): string | undefined {
  const { uri, preview } = row.subject
  return isCommentUri(uri) && !isBlank(preview) ? preview : undefined
}

/**
 * A moderation outcome row's sentence: "You have been banned from !c@o until
 * Jan 5, 2027.", "Your post “Title” was removed by Coves admins." and so on.
 * No moderator or admin is named. A post's preview is its title in the
 * sentence, left out when `concealed` (the caller's sensitive-content
 * decision) or withheld.
 */
export function moderationOutcomeSentence(
  row: ModerationNotificationRow,
  options: { concealed?: boolean } = {},
): string {
  if (isLabelRow(row)) {
    return row.labelScope === 'community'
      ? t.get(moderationOutcomeKey(row), {
          community: communityMention(rowCommunity(row)),
        })
      : t.get(moderationOutcomeKey(row))
  }
  const community = communityMention(rowCommunity(row))
  if (isBanRow(row)) {
    if (row.reason === 'communityUnbanned') {
      return t.get('routes.notifications.moderation.unbanned', { community })
    }
    const until = usableDate(row.banExpiresAt)
    if (!until) {
      return t.get('routes.notifications.moderation.banned', { community })
    }
    return t.get('routes.notifications.moderation.bannedUntil', {
      community,
      date: new Intl.DateTimeFormat(locale.get(), {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      }).format(until),
    })
  }
  const action = row.reason === 'contentRemoved' ? 'removed' : 'lifted'
  const scope = row.removalScope === 'instance' ? 'Instance' : 'Community'
  const key = `routes.notifications.moderation.${action}${scope}` as const
  if (isCommentUri(row.subject.uri)) {
    return t.get(`${key}Comment`, { community })
  }
  const preview = options.concealed ? undefined : row.subject.preview?.trim()
  if (!preview) return t.get(`${key}Post`, { community })
  return t.get(`${key}PostTitled`, { community, preview })
}

/**
 * The label of a removal row's reason: a community code's label, or an
 * instance reason token's (from `removalCode`, else `removalReason`), never
 * the raw token. Unknown codes and tokens read as "Other reason"; undefined
 * for a row without a code or token, and for any other reason.
 */
export function removalCodeLabel(
  row: ModerationNotificationRow,
): string | undefined {
  if (!isRemovalRow(row)) return undefined
  if (row.removalScope === 'instance') {
    const key = modlogReasonTextKey(row.removalCode || row.removalReason)
    return key && t.get(key)
  }
  return row.removalCode
    ? t.get(communityRemovalCodeLabel(row.removalCode))
    : undefined
}
