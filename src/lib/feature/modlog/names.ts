import {
  type CommunityViewDetailed,
  type GetCommunityParams,
  type GetProfileParams,
  type ModerationActionView,
  type ModerationAdminActionView,
  type ModerationSubjectRef,
  type ProfileViewDetailed,
} from '$lib/api/coves/types'
import { XrpcError } from '$lib/api/coves/xrpc'
import { log } from '$lib/app/util/log'
import { communityDisplayName } from '$lib/feature/community/helpers'
import { usableHandle, type DID, type Handle } from '$lib/types/atproto'
import {
  modlogEntryCommunityDid,
  modlogSubjectAuthorDid,
  modlogSubjectView,
} from './subject'

export interface ModlogNameClient {
  getProfile(params: GetProfileParams): Promise<ProfileViewDetailed>
  getCommunity(params: GetCommunityParams): Promise<CommunityViewDetailed>
}

/**
 * DID → handle, and community DID or handle → community display name; a
 * failed lookup is absent.
 */
export interface ModlogNames {
  actorHandles: Record<string, string>
  communityNames: Record<string, string>
}

const NAME_LOOKUP_BATCH_SIZE = 8

function failureReason(error: unknown): string {
  if (error instanceof XrpcError) return `${error.status} ${error.errorName}`
  return error instanceof Error ? error.name : typeof error
}

/**
 * Runs lookups in bounded batches: each one counts against the visitor's
 * per-IP AppView rate limit, so they never go out as one burst. Never
 * rejects; returns the failure count and the distinct failure reasons
 * (status and error name only, safe to log).
 */
export async function runLookupBatches(
  lookups: ReadonlyArray<() => Promise<void>>,
): Promise<{ failed: number; reasons: string[] }> {
  const reasons = new Set<string>()
  let failed = 0
  for (let start = 0; start < lookups.length; start += NAME_LOOKUP_BATCH_SIZE) {
    const batch = lookups.slice(start, start + NAME_LOOKUP_BATCH_SIZE)
    const results = await Promise.allSettled(batch.map((lookup) => lookup()))
    for (const result of results) {
      if (result.status === 'rejected') {
        failed += 1
        reasons.add(failureReason(result.reason))
      }
    }
  }
  return { failed, reasons: [...reasons] }
}

/** The author of an admin entry's subject (private subject first). */
function subjectAuthorDid(entry: ModerationAdminActionView): DID | undefined {
  const subject = entry.privateSubject ?? entry.action.subject
  return subject ? modlogSubjectAuthorDid(subject) : undefined
}

/** The account an entry's account subject names, and the entry's community. */
function accountSubjectDids(
  action: ModerationActionView,
  subject: ModerationSubjectRef | undefined,
): { accountDid?: DID; communityDid?: DID } {
  if (!subject) return {}
  const { accountDid } = modlogSubjectView(subject)
  if (!accountDid) return {}
  const communityDid = modlogEntryCommunityDid(action)
  return communityDid ? { accountDid, communityDid } : { accountDid }
}

/**
 * `extraCommunityIdentifiers` (each a DID or handle) are resolved even when
 * no entry is in them, such as the community the log is filtered to.
 */
export async function resolveModlogNames(
  client: ModlogNameClient,
  actions: readonly ModerationActionView[],
  adminActions: readonly ModerationAdminActionView[] = [],
  extraCommunityIdentifiers: readonly (DID | Handle)[] = [],
): Promise<ModlogNames> {
  const accounts = [
    ...actions.map((action) => accountSubjectDids(action, action.subject)),
    ...adminActions.map((entry) =>
      accountSubjectDids(
        entry.action,
        entry.privateSubject ?? entry.action.subject,
      ),
    ),
  ]
  const actorDids = [
    ...new Set([
      ...actions.flatMap((action) => (action.actor ? [action.actor.did] : [])),
      ...adminActions.flatMap((entry) => {
        const authorDid = subjectAuthorDid(entry)
        return [
          ...(entry.actorDid ? [entry.actorDid] : []),
          ...(authorDid ? [authorDid] : []),
        ]
      }),
      ...accounts.flatMap(({ accountDid }) => (accountDid ? [accountDid] : [])),
    ]),
  ]
  const communityDids = [
    ...new Set([
      ...extraCommunityIdentifiers,
      ...actions.flatMap((action) =>
        action.subject?.communityDid ? [action.subject.communityDid] : [],
      ),
      ...adminActions.flatMap((entry) =>
        entry.privateSubject?.communityDid
          ? [entry.privateSubject.communityDid]
          : [],
      ),
      ...accounts.flatMap(({ communityDid }) =>
        communityDid ? [communityDid] : [],
      ),
      // A community-scope entry with no actor is credited to its community.
      ...[...actions, ...adminActions.map((entry) => entry.action)].flatMap(
        (action) => {
          const communityDid = modlogEntryCommunityDid(action)
          return communityDid ? [communityDid] : []
        },
      ),
    ]),
  ]

  const names: ModlogNames = { actorHandles: {}, communityNames: {} }
  const lookups: Array<() => Promise<void>> = [
    ...actorDids.map((actor) => async () => {
      const handle = usableHandle((await client.getProfile({ actor })).handle)
      if (handle) names.actorHandles[actor] = handle
    }),
    ...communityDids.map((community) => async () => {
      names.communityNames[community] = communityDisplayName(
        await client.getCommunity({ community }),
      )
    }),
  ]

  // A failed lookup leaves its DID absent and the entry falls back to the DID.
  const { failed, reasons } = await runLookupBatches(lookups)
  if (failed > 0) {
    log.warn('[modlog] name lookups failed; showing DIDs', undefined, {
      failed,
      total: lookups.length,
      reasons: reasons.join(', '),
    })
  }
  return names
}
