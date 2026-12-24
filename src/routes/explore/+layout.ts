import { mapCommunitySort } from '$lib/api/coves/sort'
import { communityCreationAccess } from '$lib/feature/community/create-community'

export async function load({ url, parent }) {
  const sort = mapCommunitySort(url.searchParams.get('sort') ?? 'popular')
  const query = url.searchParams.get('q')?.trim() ?? ''
  const { session, sessionExpired } = await parent()
  const communityCreation = communityCreationAccess(session, sessionExpired)

  return { sort, query, communityCreation }
}
