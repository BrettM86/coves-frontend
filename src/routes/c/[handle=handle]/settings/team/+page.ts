import { coves } from '$lib/api/client.svelte'
import { XrpcError } from '$lib/api/coves/xrpc'
import { log } from '$lib/app/util/log'
import type { PageLoadEvent } from './$types'

function errorNameOf(error: unknown): string {
  if (error instanceof XrpcError) return error.errorName
  if (error instanceof Error) return error.name
  return typeof error
}

// A failed authority read counts as not an instance admin: the Team tab still
// renders, without the any-account ownership offer.
export async function load({
  fetch,
}: PageLoadEvent): Promise<{ instanceAdmin: boolean }> {
  try {
    const authority = await coves({ func: fetch }).getViewerAuthority()
    return { instanceAdmin: authority.instanceAdmin === true }
  } catch (error) {
    log.error('[community] viewer authority read failed', errorNameOf(error))
    return { instanceAdmin: false }
  }
}
