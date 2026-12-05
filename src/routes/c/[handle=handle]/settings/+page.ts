import { encodeCommunityParam } from '$lib/app/util/community'
import { redirect } from '@sveltejs/kit'
import type { PageLoadEvent } from './$types'

// The index is the General tab, which only viewers who may edit the
// community's settings (owner authority, shown as grant-role) get. Everyone
// else opens Banned accounts. Waiting on the layout first keeps its sign-in
// redirect and 404 ahead of this redirect.
export async function load({
  params,
  parent,
}: PageLoadEvent): Promise<Record<never, never>> {
  const { community } = await parent()
  if (community.viewer?.communityModeration?.includes('grant-role')) return {}
  redirect(302, `/c/${encodeCommunityParam(params.handle)}/settings/bans`)
}
