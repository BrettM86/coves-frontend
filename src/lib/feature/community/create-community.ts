import type { CreationAllowance } from '$lib/api/coves/types'
import { XrpcError } from '$lib/api/coves/xrpc'
import { profile } from '$lib/app/state/auth.svelte'
import { t } from '$lib/app/state/i18n'
import { errorMessage } from '$lib/app/util/error'

export type CommunityNameError =
  'required' | 'tooShort' | 'tooLong' | 'invalidCharacters' | 'reservedPrefix'

/**
 * The handle is <name>.<instance>. The PDS needs a handle's first label to be
 * at least 3 characters, and the AppView caps names at 24
 * (maxCommunityNameLength), which matches Coves' PDS label cap.
 */
export const COMMUNITY_NAME_MIN_LENGTH = 3
export const COMMUNITY_NAME_MAX_LENGTH = 24

export const COMMUNITY_DISPLAY_NAME_MAX_LENGTH = 128

export const COMMUNITY_DESCRIPTION_MAX_LENGTH = 1000

/** A DNS label: lowercase alphanumerics and hyphens, alphanumeric at both ends. */
const COMMUNITY_NAME_PATTERN = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/

/**
 * Whether the viewer may create communities. 'unknown' means the session has
 * expired, which is not a refusal: the form keeps its draft while the viewer
 * signs back in.
 */
export type CommunityCreationAccess = 'allowed' | 'denied' | 'unknown'

/**
 * Every signed-in account may try to create a community. The backend applies
 * the instance's COMMUNITY_CREATION policy, and the form shows its refusal.
 */
export function communityCreationAccess(
  session: { authenticated?: boolean } | null | undefined,
  sessionExpired: boolean | undefined,
): CommunityCreationAccess {
  if (session?.authenticated === true) return 'allowed'
  if (sessionExpired || profile.sessionExpired) return 'unknown'
  return 'denied'
}

export function validateCommunityName(
  name: string,
): CommunityNameError | undefined {
  if (name === '') return 'required'
  if (name.length > COMMUNITY_NAME_MAX_LENGTH) return 'tooLong'
  if (!COMMUNITY_NAME_PATTERN.test(name)) return 'invalidCharacters'
  if (name.length < COMMUNITY_NAME_MIN_LENGTH) return 'tooShort'
  // Older communities hold c-<name> handles, so the backend reserves the
  // prefix: c-sharp would read as the community named sharp.
  if (name.startsWith('c-')) return 'reservedPrefix'
  return undefined
}

/** The first character not allowed in a community name, if any. */
export function firstInvalidCommunityNameChar(
  name: string,
): string | undefined {
  return /[^a-z0-9-]/u.exec(name)?.[0]
}

/** The community's name as people will see it: !<name>@<community domain>. */
export function communityNamePreview(
  name: string,
  domain: string | null,
): string | undefined {
  if (name === '' || domain === null) return undefined
  return `!${name}@${domain}`
}

export function isCommunityNotFoundError(error: unknown): boolean {
  return (
    error instanceof XrpcError &&
    error.status === 404 &&
    (error.errorName === 'NotFound' || error.errorName === 'CommunityNotFound')
  )
}

const createCommunityErrorKeys: Record<string, string> = {
  CommunityCreationRestricted: 'form.createCommunity.restricted',
  NameTaken: 'form.createCommunity.nameTaken',
  TooManyCommunities: 'form.createCommunity.tooManyCommunities',
}

export function createCommunityErrorMessage(error: unknown): string {
  if (
    error instanceof XrpcError &&
    Object.hasOwn(createCommunityErrorKeys, error.errorName)
  ) {
    return t.get(createCommunityErrorKeys[error.errorName])
  }
  return errorMessage(error)
}

export type CreationAllowanceNotice =
  | { kind: 'remaining'; remaining: number }
  | { kind: 'reached'; limit?: number; nextAvailableAt?: Date }

function isCount(value: number | undefined): value is number {
  return Number.isInteger(value) && (value as number) >= 0
}

/**
 * What the create form tells the viewer about their creation allowance.
 * `refused` means the backend refused a create at the per-account limit. A
 * known allowance wins over the refusal, since it is the fresher answer: one
 * with creations left shows them. A refusal with no known allowance means the
 * limit is reached, with no limit or date to show.
 */
export function creationAllowanceNotice(
  allowance: CreationAllowance | undefined,
  refused: boolean,
): CreationAllowanceNotice | undefined {
  const { limit, remaining, nextAvailableAt } = allowance ?? {}
  const known = isCount(limit) && limit >= 1 && isCount(remaining)
  if (!known) return refused ? { kind: 'reached' } : undefined
  if (remaining > 0) return { kind: 'remaining', remaining }
  const next = nextAvailableAt ? new Date(nextAvailableAt) : undefined
  return next && !Number.isNaN(next.getTime())
    ? { kind: 'reached', limit, nextAvailableAt: next }
    : { kind: 'reached', limit }
}
