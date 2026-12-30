import { coves } from '$lib/api/client.svelte'
import { XrpcError } from '$lib/api/coves/xrpc'
import { profile } from '$lib/app/state/auth.svelte'
import { log } from '$lib/app/util/log'
import { isExpiredSessionError } from '$lib/app/util/session-expired-error'
import { error, isHttpError, redirect } from '@sveltejs/kit'
import type { PageLoad } from './$types'

export const ssr = false

export const load = (async ({ parent, url, fetch }) => {
  const { session, sessionExpired } = await parent()
  if (sessionExpired || (profile.sessionExpired && !session?.authenticated)) {
    return { awaitingLogin: true }
  }
  if (!session?.authenticated) {
    redirect(302, '/login?' + new URLSearchParams({ redirect: url.pathname }))
  }

  const client = coves({ func: fetch })
  try {
    if ((await client.getViewerAuthority()).instanceAdmin !== true) {
      error(403, 'Forbidden')
    }
    return await client.listServerBans()
  } catch (caught) {
    if (isHttpError(caught)) throw caught
    if (isExpiredSessionError(caught)) return { awaitingLogin: true }
    if (caught instanceof XrpcError && caught.errorName === 'Forbidden') {
      error(403, 'Forbidden')
    }
    log.error(
      '[server-bans] load failed',
      caught instanceof XrpcError
        ? caught.errorName
        : caught instanceof Error
          ? caught.name
          : typeof caught,
    )
    return { unavailable: true }
  }
}) satisfies PageLoad
