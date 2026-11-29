import type { AtUri, ModerationAdminActionView } from '$lib/api/coves/types'
import { modlogSubjectView } from './subject'

/**
 * A comment is reread through its root post, so its target requires it.
 * `actionId` is the removal this entry records: a restore from the entry
 * reverses only that removal.
 */
export type ModlogRestoreTarget =
  | { kind: 'post'; uri: AtUri; actionId: string }
  | { kind: 'comment'; uri: AtUri; rootUri: AtUri; actionId: string }

/**
 * The subject an admin can restore from this removal entry, or undefined when
 * it is not a post/comment removal, is already reversed by a restore on the
 * page, or is a comment without the root post URI its refresh needs.
 */
export function modlogRestoreTarget(
  entry: ModerationAdminActionView,
  pageEntries: readonly ModerationAdminActionView[],
): ModlogRestoreTarget | undefined {
  const { action } = entry
  if (action.action !== 'remove') return undefined
  const subject = entry.privateSubject ?? action.subject
  if (!subject) return undefined

  const reversed = pageEntries.some(
    (other) =>
      other.action.action === 'restore' &&
      other.action.reverses?.serviceDid === action.ref.serviceDid &&
      other.action.reverses.actionId === action.ref.actionId,
  )
  if (reversed) return undefined

  const { kind } = modlogSubjectView(subject)
  const { actionId } = action.ref
  if (kind === 'post') return { kind, uri: subject.uri, actionId }
  if (kind !== 'comment') return undefined
  const rootUri = entry.privateSubject?.rootUri ?? action.subject?.rootUri
  return rootUri ? { kind, uri: subject.uri, rootUri, actionId } : undefined
}
