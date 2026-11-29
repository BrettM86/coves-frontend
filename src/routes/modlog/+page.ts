import { coves } from '$lib/api/client.svelte'
import type { CovesClient } from '$lib/api/coves/client'
import type {
  ListActionsOutput,
  ListActionsParams,
  ListAdminActionsOutput,
  ModerationActionView,
  ModerationAdminActionView,
} from '$lib/api/coves/types'
import { XrpcError } from '$lib/api/coves/xrpc'
import {
  tryAsDID,
  tryAsHandle,
  type DID,
  type Handle,
} from '$lib/types/atproto'
import { log } from '$lib/app/util/log'
import {
  listActionsParamsFromQuery,
  listAdminActionsParamsFromQuery,
  normalizeAdminToPublicFilters,
} from '$lib/feature/modlog/filters'
import { resolveModlogNames, type ModlogNames } from '$lib/feature/modlog/names'
import {
  resolveRestoreSnapshots,
  type RestoreSnapshots,
} from '$lib/feature/modlog/snapshots'
import type { PageLoad } from './$types'

export type ModlogPageErrorCode = 'ModerationUnavailable' | 'InvalidFilters'
export type ModlogPageNoticeCode =
  'CursorReset' | 'AdminAccessLost' | 'AdminViewUnavailable'

export type ModlogPageResult =
  | {
      view: 'public'
      adminViewAllowed: boolean
      actions: ModerationActionView[]
      cursor?: string
      names?: ModlogNames
      restoreSnapshots?: RestoreSnapshots
      errorCode?: ModlogPageErrorCode
      noticeCode?: ModlogPageNoticeCode
    }
  | {
      view: 'admin'
      adminViewAllowed: true
      adminActions: ModerationAdminActionView[]
      cursor?: string
      names: ModlogNames
      restoreSnapshots?: RestoreSnapshots
      errorCode?: ModlogPageErrorCode
      noticeCode?: 'CursorReset'
    }

/** The error's name only: a message can carry a DID or a token. */
function errorNameOf(error: unknown): string {
  if (error instanceof XrpcError) return error.errorName
  if (error instanceof Error) return error.name
  return typeof error
}

/** The ?community filter as a lookup key, when it is a DID or a handle. */
function filteredCommunityIdentifiers(community?: string): (DID | Handle)[] {
  if (!community) return []
  const identifier = tryAsDID(community) ?? tryAsHandle(community)
  return identifier ? [identifier] : []
}

async function loadPublicActions(
  client: CovesClient,
  params: ListActionsParams,
  adminViewAllowed: boolean,
  noticeCode?: 'AdminAccessLost' | 'AdminViewUnavailable',
): Promise<ModlogPageResult> {
  const publicResult = { view: 'public' as const, adminViewAllowed }
  const accessNotice = noticeCode ? { noticeCode } : {}
  try {
    let response: ListActionsOutput
    let cursorNoticeCode: 'CursorReset' | undefined
    try {
      response = await client.listActions(params)
    } catch (error) {
      if (
        !(error instanceof XrpcError) ||
        error.errorName !== 'InvalidCursor' ||
        !params.cursor
      ) {
        throw error
      }
      const retryParams = { ...params }
      delete retryParams.cursor
      response = await client.listActions(retryParams)
      cursorNoticeCode = 'CursorReset'
    }
    const { actions, cursor } = response
    // Public listActions only, even for an admin: this view shows no
    // admin-only snapshots.
    const [names, restoreSnapshots] = await Promise.all([
      resolveModlogNames(
        client,
        actions,
        [],
        filteredCommunityIdentifiers(params.community),
      ),
      resolveRestoreSnapshots(client, 'public', actions),
    ])
    const result = {
      ...publicResult,
      actions,
      cursor,
      names,
      restoreSnapshots,
      ...accessNotice,
    }
    return cursorNoticeCode
      ? { ...result, noticeCode: cursorNoticeCode }
      : result
  } catch (error) {
    if (error instanceof XrpcError && error.errorName === 'InvalidRequest') {
      return {
        ...publicResult,
        actions: [],
        errorCode: 'InvalidFilters',
        ...accessNotice,
      }
    }
    if (
      error instanceof XrpcError &&
      error.errorName === 'ModerationUnavailable'
    ) {
      log.warn('[modlog] public log unavailable', error.errorName)
      return {
        ...publicResult,
        actions: [],
        errorCode: 'ModerationUnavailable',
        ...accessNotice,
      }
    }
    throw error
  }
}

export const load = (async ({
  fetch,
  url,
  parent,
}): Promise<ModlogPageResult> => {
  const client = coves({ func: fetch })
  const adminViewRequested = url.searchParams.get('view') === 'admin'
  let adminViewAllowed = false
  // Set when the authority read failed rather than answered "not an admin":
  // an admin URL then says why it shows the public log.
  let adminViewNotice: 'AdminAccessLost' | 'AdminViewUnavailable' | undefined
  if ((await parent()).session?.authenticated === true) {
    try {
      adminViewAllowed =
        (await client.getViewerAuthority()).instanceAdmin === true
    } catch (error) {
      adminViewAllowed = false
      const isAuthRequired =
        error instanceof XrpcError && error.errorName === 'AuthRequired'
      if (isAuthRequired) {
        adminViewNotice = 'AdminAccessLost'
        if (adminViewRequested) {
          log.warn(
            '[modlog] viewer authority read failed on the admin view',
            errorNameOf(error),
          )
        }
      } else {
        adminViewNotice = 'AdminViewUnavailable'
        log.error('[modlog] viewer authority read failed', errorNameOf(error))
      }
    }
  }

  if (adminViewRequested) {
    if (adminViewAllowed) {
      const params = listAdminActionsParamsFromQuery(url.searchParams)
      try {
        let response: ListAdminActionsOutput
        let noticeCode: 'CursorReset' | undefined
        try {
          response = await client.listAdminActions(params)
        } catch (error) {
          if (
            !(error instanceof XrpcError) ||
            error.errorName !== 'InvalidCursor' ||
            !params.cursor
          ) {
            throw error
          }
          const retryParams = { ...params }
          delete retryParams.cursor
          response = await client.listAdminActions(retryParams)
          noticeCode = 'CursorReset'
        }
        const { actions: adminActions, cursor } = response
        const [names, restoreSnapshots] = await Promise.all([
          resolveModlogNames(
            client,
            adminActions.map((entry) => entry.action),
            adminActions,
            filteredCommunityIdentifiers(params.community),
          ),
          resolveRestoreSnapshots(client, 'admin', adminActions),
        ])
        return {
          view: 'admin',
          adminViewAllowed: true,
          adminActions,
          cursor,
          names,
          restoreSnapshots,
          ...(noticeCode ? { noticeCode } : {}),
        }
      } catch (error) {
        if (error instanceof XrpcError) {
          if (
            error.errorName === 'InvalidRequest' ||
            error.errorName === 'ModerationUnavailable'
          ) {
            if (error.errorName === 'ModerationUnavailable') {
              log.warn('[modlog] admin log unavailable', error.errorName)
            }
            return {
              view: 'admin',
              adminViewAllowed: true,
              adminActions: [],
              names: { actorHandles: {}, communityNames: {} },
              errorCode:
                error.errorName === 'InvalidRequest'
                  ? 'InvalidFilters'
                  : 'ModerationUnavailable',
            }
          }
          if (
            error.errorName === 'Forbidden' ||
            error.errorName === 'AuthRequired'
          ) {
            return loadPublicActions(
              client,
              listActionsParamsFromQuery(
                normalizeAdminToPublicFilters(url.searchParams),
              ),
              false,
              'AdminAccessLost',
            )
          }
        }
        throw error
      }
    }
    return loadPublicActions(
      client,
      listActionsParamsFromQuery(
        normalizeAdminToPublicFilters(url.searchParams),
      ),
      false,
      adminViewNotice,
    )
  }

  return loadPublicActions(
    client,
    listActionsParamsFromQuery(url.searchParams),
    adminViewAllowed,
  )
}) satisfies PageLoad
