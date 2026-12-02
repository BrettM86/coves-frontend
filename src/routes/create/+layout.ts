import { communityCreationAccess } from '$lib/feature/community/create-community'
import type { LayoutLoad } from './$types'

export const load: LayoutLoad = async ({ parent }) => {
  const { session, sessionExpired } = await parent()
  return { communityCreation: communityCreationAccess(session, sessionExpired) }
}
