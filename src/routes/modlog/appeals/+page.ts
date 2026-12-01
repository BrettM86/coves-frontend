import { coves } from '$lib/api/client.svelte'
import type { AppealQueueEntry } from '$lib/api/coves/types'
import { XrpcError } from '$lib/api/coves/xrpc'
import { profile } from '$lib/app/state/auth.svelte'
import { isExpiredSessionError } from '$lib/app/util/session-expired-error'
import { error, redirect } from '@sveltejs/kit'
import type { PageLoad } from './$types'

// The queue is an admin's own view: nothing to render on the server.
export const ssr = false

export const load = (async ({
  fetch,
  url,
  parent,
}): Promise<{
  appeals: AppealQueueEntry[]
  cursor?: string
  awaitingLogin?: true
}> => {
  // As on notifications: the request's session decides, not the stored
  // profile, and an expired session keeps the page for the recovery prompt.
  // A live server session outranks a profile still marked expired from
  // before the re-login.
  const { session, sessionExpired } = await parent()
  if (sessionExpired || (profile.sessionExpired && !session?.authenticated)) {
    return { appeals: [], awaitingLogin: true }
  }
  if (!session?.authenticated)
    redirect(
      302,
      '/login?' + new URLSearchParams({ redirect: url.pathname + url.search }),
    )

  const client = coves({ func: fetch })
  try {
    if ((await client.getViewerAuthority()).instanceAdmin !== true) {
      error(403, 'Forbidden')
    }
    const { appeals, cursor } = await client.listAppeals({})
    return cursor ? { appeals, cursor } : { appeals }
  } catch (caught) {
    // The session expired mid-load: keep the page for the recovery prompt.
    if (isExpiredSessionError(caught)) {
      return { appeals: [], awaitingLogin: true }
    }
    if (caught instanceof XrpcError && caught.errorName === 'Forbidden') {
      error(403, 'Forbidden')
    }
    throw caught
  }
}) satisfies PageLoad
