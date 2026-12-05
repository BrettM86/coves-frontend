import type { CovesClient } from '$lib/api/coves/client'
import type { CommunityRoleView, CommunityView } from '$lib/api/coves/types'
import { XrpcError } from '$lib/api/coves/xrpc'
import { log } from '$lib/app/util/log'
import { runLookupBatches } from '$lib/feature/modlog/names'
import { usableHandle, type DID } from '$lib/types/atproto'

/** One account on a community's roster, with its name when resolved. */
export type CommunityModeratorRow = {
  did: DID
  role: 'owner' | 'moderator' | (string & {})
  handle?: string
  displayName?: string
}

function errorName(error: unknown): string {
  if (error instanceof XrpcError) return error.errorName
  return error instanceof Error ? error.name : typeof error
}

/**
 * The community's owner then its moderators, in served order, each named
 * from its profile when the lookup succeeds. A bridged community is moderated
 * on its home instance, so it has no roster here. Never rejects: a failed
 * roster read returns undefined and the page renders without it.
 */
export async function loadCommunityModerators(
  api: Pick<CovesClient, 'getModerators' | 'getProfile'>,
  community: CommunityView,
): Promise<CommunityModeratorRow[] | undefined> {
  if (community.originUrl) return undefined
  try {
    return await loadCommunityRoster(api, community.did)
  } catch (error) {
    // Also a malformed response: the page renders without a roster.
    log.warn('[community] moderators read failed', undefined, {
      errorName: errorName(error),
    })
    return undefined
  }
}

/**
 * The same roster as {@link loadCommunityModerators}, for a caller that tells
 * a failed read apart from an empty roster: a failed roster read rejects,
 * while a failed name lookup leaves its row with the DID only.
 */
export async function loadCommunityRoster(
  api: Pick<CovesClient, 'getModerators' | 'getProfile'>,
  community: DID,
): Promise<CommunityModeratorRow[]> {
  const roster = await api.getModerators({ community })
  const roles: CommunityRoleView[] = [
    ...(roster.owner ? [roster.owner] : []),
    ...roster.moderators,
  ]
  const rows: CommunityModeratorRow[] = roles.map((role) => ({
    did: role.subject,
    role: role.role,
  }))

  const { failed, reasons } = await runLookupBatches(
    rows.map((row) => async () => {
      const profile = await api.getProfile({ actor: row.did })
      const handle = usableHandle(profile.handle)
      if (handle) row.handle = handle
      if (profile.displayName) row.displayName = profile.displayName
    }),
  )
  if (failed > 0) {
    log.warn(
      '[community] moderator name lookups failed; showing DIDs',
      undefined,
      {
        failed,
        total: rows.length,
        reasons: reasons.join(', '),
      },
    )
  }
  return rows
}

const ROLE_LABEL_KEYS: Record<string, string> = {
  owner: 'cards.community.roles.owner',
  moderator: 'cards.community.roles.moderator',
}

/** The i18n key of a known community role's label; undefined for others. */
export function communityRoleLabelKey(role: string): string | undefined {
  return ROLE_LABEL_KEYS[role]
}
