import type { CovesClient } from '$lib/api/coves/client'
import type { CommunityRef, CommunityViewDetailed } from '$lib/api/coves/types'
import { log } from '$lib/app/util/log'
import {
  loadCommunityModerators,
  type CommunityModeratorRow,
} from './moderators'

export async function loadThreadSidebar(
  api: Pick<CovesClient, 'getCommunity' | 'getModerators' | 'getProfile'>,
  ref: CommunityRef,
): Promise<{
  community: CommunityRef | CommunityViewDetailed
  moderators?: CommunityModeratorRow[]
}> {
  try {
    const community = await api.getCommunity({ community: ref.did })
    if (community.did === ref.did) {
      const moderators = await loadCommunityModerators(api, community)
      return { community, moderators }
    }
  } catch {
    log.warn('[community] Thread sidebar details unavailable')
  }
  return { community: ref }
}
