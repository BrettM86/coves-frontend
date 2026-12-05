import { coves } from '$lib/api/client.svelte'
import type { CommunityViewDetailed } from '$lib/api/coves/types'
import { XrpcError } from '$lib/api/coves/xrpc'
import { encodeCommunityParam } from '$lib/app/util/community'
import { canOpenModTools } from '$lib/feature/community/helpers'
import type { Handle } from '$lib/types/atproto'
import { error, redirect } from '@sveltejs/kit'
import type { LayoutLoadEvent } from './$types'

export interface CommunitySettingsTab {
  href: string
  labelKey: string
}

export async function load({
  params,
  fetch,
  url,
  parent,
}: LayoutLoadEvent): Promise<{
  community: CommunityViewDetailed
  tabs: CommunitySettingsTab[]
  modlogHref: string
}> {
  const { session } = await parent()
  if (!session?.authenticated) {
    redirect(
      302,
      '/login?' + new URLSearchParams({ redirect: url.pathname + url.search }),
    )
  }

  let community: CommunityViewDetailed
  try {
    community = await coves({ func: fetch }).getCommunity({
      community: params.handle as Handle,
    })
  } catch (e) {
    // The same "no such community" answers the community page treats as 404.
    if (
      e instanceof XrpcError &&
      (e.status === 404
        ? e.errorName === 'NotFound' || e.errorName === 'CommunityNotFound'
        : e.status === 400 && e.errorName === 'InvalidRequest')
    ) {
      error(404, 'Community not found')
    }
    throw e
  }

  // A member without community actions gets the same page as a missing
  // community, so the area's existence tells them nothing.
  if (!canOpenModTools(community.viewer)) error(404, 'Not found')

  const base = `/c/${encodeCommunityParam(params.handle)}/settings`
  return {
    community,
    tabs: [
      // Editing the community's settings needs owner authority, the same
      // authority that grants roles.
      ...(community.viewer?.communityModeration?.includes('grant-role')
        ? [{ href: base, labelKey: 'routes.community.settings.general' }]
        : []),
      { href: `${base}/bans`, labelKey: 'routes.community.settings.bans' },
      { href: `${base}/team`, labelKey: 'routes.community.settings.team' },
      {
        href: `${base}/reports`,
        labelKey: 'routes.community.settings.reports',
      },
    ],
    modlogHref: `/modlog?${new URLSearchParams({ community: params.handle })}`,
  }
}
