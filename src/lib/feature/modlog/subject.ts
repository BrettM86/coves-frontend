import {
  parseAtUri,
  type AtUri,
  type ModerationActionView,
  type ModerationSubjectRef,
} from '$lib/api/coves/types'
import { log } from '$lib/app/util/log'
import { isValidDID, type DID } from '$lib/types/atproto'
import {
  LEGACY_POST_COLLECTION,
  POST_COLLECTION,
  postLink,
} from '$lib/feature/post/helpers'

const COMMENT_COLLECTION = 'social.coves.community.comment'

export type ModlogSubjectKind = 'post' | 'comment' | 'account' | 'other'

export interface ModlogSubjectView {
  kind: ModlogSubjectKind
  communityDid?: DID
  /** The account an `account` subject names. */
  accountDid?: DID
  href?: string
}

/** The account DID of an `at://<did>` subject URI, which names no record. */
function accountSubjectDid(uri: AtUri): DID | undefined {
  // Untrusted response data: the URI may be missing.
  if (typeof uri !== 'string') return undefined
  const authority = uri.match(/^at:\/\/([^/]+)$/)?.[1]
  return authority && isValidDID(authority) ? authority : undefined
}

export function modlogSubjectView(
  subject: ModerationSubjectRef,
): ModlogSubjectView {
  const accountDid = accountSubjectDid(subject.uri)
  if (accountDid) return { kind: 'account', accountDid }

  let collection: string
  try {
    collection = parseAtUri(subject.uri).collection
  } catch (err) {
    // Rendered inside a `$derived`: a throw here would fail the whole page.
    // Log only the error name: the URI (also embedded in parseAtUri's
    // message) may be an admin-only privateSubject carrying the author's DID.
    log.warn(
      '[modlog] unparseable subject URI',
      err instanceof Error ? err.name : typeof err,
    )
    return subject.communityDid
      ? { kind: 'other', communityDid: subject.communityDid }
      : { kind: 'other' }
  }
  const kind: ModlogSubjectKind =
    collection === POST_COLLECTION || collection === LEGACY_POST_COLLECTION
      ? 'post'
      : collection === COMMENT_COLLECTION
        ? 'comment'
        : 'other'

  if (!subject.communityDid) return { kind }
  const threadUri =
    kind === 'post'
      ? subject.uri
      : kind === 'comment' && subject.rootUri
        ? commentRootPostUri(subject.rootUri)
        : undefined
  if (!threadUri) return { kind, communityDid: subject.communityDid }
  return {
    kind,
    communityDid: subject.communityDid,
    href: postLink({
      uri: threadUri,
      community: { did: subject.communityDid, name: '' },
    }),
  }
}

/**
 * The community an entry on an account subject belongs to. The account
 * subject names no record, so the community comes from the action's scope; a
 * community-scope action is authored by its community. An instance-scope
 * entry has no community.
 */
export function modlogEntryCommunityDid(
  action: Pick<ModerationActionView, 'scope' | 'authorityDid'>,
): DID | undefined {
  if (action.scope.kind !== 'community') return undefined
  return action.scope.communityDid ?? action.authorityDid
}

/**
 * The subject's author: the repo DID of a post or comment URI. A legacy post
 * lives in its community's repo, so it has no author to name.
 */
export function modlogSubjectAuthorDid(
  subject: ModerationSubjectRef,
): DID | undefined {
  let parsed: ReturnType<typeof parseAtUri>
  try {
    parsed = parseAtUri(subject.uri)
  } catch {
    // modlogSubjectView already logs an unparseable subject URI.
    return undefined
  }
  return parsed.collection === POST_COLLECTION ||
    parsed.collection === COMMENT_COLLECTION
    ? parsed.did
    : undefined
}

/** The comment's root post URI, or undefined when it cannot be linked. */
function commentRootPostUri(rootUri: AtUri): AtUri | undefined {
  let collection: string
  try {
    collection = parseAtUri(rootUri).collection
  } catch (err) {
    // Log only the error name: the root URI carries the post author's DID.
    log.warn(
      '[modlog] unparseable comment root URI',
      err instanceof Error ? err.name : typeof err,
    )
    return undefined
  }
  if (collection !== POST_COLLECTION && collection !== LEGACY_POST_COLLECTION) {
    log.warn('[modlog] comment root is not a post', 'UnexpectedRootCollection')
    return undefined
  }
  return rootUri
}
