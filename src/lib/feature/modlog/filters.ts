import type {
  AtUri,
  ListActionsParams,
  ListAdminActionsParams,
  PublicModerationAction,
} from '$lib/api/coves/types'
import type { DID, Handle } from '$lib/types/atproto'

export type ModlogContentType = 'all' | 'post' | 'comment'
export type ModlogChipParam = 'subject' | 'origin' | 'authority' | 'collection'
/** Whole UTC days as `YYYY-MM-DD`; `to` is inclusive. */
export interface ModlogDateRange {
  from?: string
  to?: string
}

const publicActions: readonly string[] = [
  'remove',
  'restore',
  'apply-removal',
  'retract-removal',
] satisfies PublicModerationAction[]

function isPublicAction(
  action: string | null,
): action is PublicModerationAction {
  return action !== null && publicActions.includes(action)
}

/** `listActions` accepts a label action only together with a community. */
function isCommunityLabelAction(
  action: string | null,
  community: string | null,
): action is 'label' | 'retract-label' {
  return (
    Boolean(community) && (action === 'label' || action === 'retract-label')
  )
}

const postCollection = 'social.coves.community.postv2'
const commentCollection = 'social.coves.community.comment'

/**
 * Dates before this UTC year are treated as unusable: a browser date input
 * reports a partly typed year as 0002-, 0020-, 0202-, and the log has no
 * entries that old.
 */
const earliestYear = 1970

function utcDay(value: string): Date | undefined {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return undefined

  const year = Number(match[1])
  if (year < earliestYear) return undefined
  const month = Number(match[2])
  const day = Number(match[3])
  const date = new Date(0)
  date.setUTCFullYear(year, month - 1, day)
  date.setUTCHours(0, 0, 0, 0)
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() + 1 !== month ||
    date.getUTCDate() !== day
  ) {
    return undefined
  }
  return date
}

function utcInstant(value: string): Date | undefined {
  if (
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(
      value,
    )
  ) {
    return undefined
  }
  const date = new Date(value)
  if (Number.isNaN(date.getTime()) || date.getUTCFullYear() < earliestYear) {
    return undefined
  }
  return date
}

/** Whether `value` is a `YYYY-MM-DD` day the date filters accept. */
export function isUsableDay(value: string): boolean {
  return utcDay(value) !== undefined
}

function editableQuery(query: URLSearchParams): URLSearchParams {
  const result = new URLSearchParams(query)
  result.delete('cursor')
  return result
}

function setOrDelete(
  query: URLSearchParams,
  name: string,
  value: string | undefined,
): void {
  if (value) query.set(name, value)
  else query.delete(name)
}

export function listActionsParamsFromQuery(
  query: URLSearchParams,
): ListActionsParams {
  const params: ListActionsParams = { limit: 50 }
  const action = query.get('action')
  if (
    isPublicAction(action) ||
    isCommunityLabelAction(action, query.get('community'))
  ) {
    params.action = action
  }

  const collection = query.get('collection')
  if (collection) params.collection = collection
  else {
    const type = query.get('type')
    if (type === 'post') params.collection = postCollection
    if (type === 'comment') params.collection = commentCollection
  }

  const cursor = query.get('cursor')
  const subject = query.get('subject')
  const origin = query.get('origin')
  const authority = query.get('authority')
  const actor = query.get('actor')
  const community = query.get('community')
  const since = query.get('since')
  const until = query.get('until')
  if (cursor) params.cursor = cursor
  if (subject) params.subject = subject as AtUri
  if (origin) params.origin = origin as ListActionsParams['origin']
  if (authority) params.authority = authority as DID | Handle
  if (actor) params.actor = actor as DID | Handle
  if (community) params.community = community
  if (since && utcInstant(since)) params.since = since
  if (until && utcInstant(until)) params.until = until
  return params
}

export function listAdminActionsParamsFromQuery(
  query: URLSearchParams,
): ListAdminActionsParams {
  const params: ListAdminActionsParams = listActionsParamsFromQuery(query)
  const action = query.get('action')
  if (
    action === 'label' ||
    action === 'retract-label' ||
    action === 'ban-server' ||
    action === 'unban-server'
  )
    params.action = action
  return params
}

export function normalizeAdminToPublicFilters(
  query: URLSearchParams,
): URLSearchParams {
  const result = normalizePublicFilters(query)
  result.delete('cursor')
  return result
}

export function normalizePublicFilters(
  query: URLSearchParams,
): URLSearchParams {
  const result = new URLSearchParams(query)
  result.delete('actionId')
  result.delete('view')
  const action = result.get('action')
  if (
    !isPublicAction(action) &&
    !isCommunityLabelAction(action, result.get('community'))
  ) {
    result.delete('action')
  }
  return result
}
export function contentTypeFromQuery(
  query: URLSearchParams,
): ModlogContentType {
  const collection = query.get('collection')
  if (collection) {
    if (collection === postCollection) return 'post'
    if (collection === commentCollection) return 'comment'
    return 'all'
  }
  if (query.get('type') === 'post') return 'post'
  if (query.get('type') === 'comment') return 'comment'
  return 'all'
}
export function dateRangeFromQuery(query: URLSearchParams): ModlogDateRange {
  const range: ModlogDateRange = {}
  const since = query.get('since')
  const until = query.get('until')
  const from = since ? utcInstant(since) : undefined
  const to = until ? utcInstant(until) : undefined
  if (from) range.from = from.toISOString().slice(0, 10)
  if (to) {
    const date = new Date(to)
    date.setUTCDate(date.getUTCDate() - 1)
    range.to = date.toISOString().slice(0, 10)
  }
  return range
}
export function withFilter(
  query: URLSearchParams,
  name: 'action' | 'community' | 'actor',
  value: string | undefined,
): URLSearchParams {
  const result = editableQuery(query)
  setOrDelete(result, name, value)
  return result
}
export function withContentType(
  query: URLSearchParams,
  type: ModlogContentType,
): URLSearchParams {
  const result = editableQuery(query)
  result.delete('collection')
  setOrDelete(result, 'type', type === 'all' ? undefined : type)
  return result
}
export function withDateRange(
  query: URLSearchParams,
  range: ModlogDateRange,
): URLSearchParams {
  const result = editableQuery(query)
  const from = range.from ? utcDay(range.from) : undefined
  const to = range.to ? utcDay(range.to) : undefined
  setOrDelete(result, 'since', from?.toISOString().replace('.000Z', 'Z'))
  if (to) to.setUTCDate(to.getUTCDate() + 1)
  setOrDelete(result, 'until', to?.toISOString().replace('.000Z', 'Z'))
  return result
}
export function withoutFilter(
  query: URLSearchParams,
  name: ModlogChipParam,
): URLSearchParams {
  const result = editableQuery(query)
  result.delete(name)
  return result
}
function modlogHref(query: URLSearchParams): string {
  const search = query.toString()
  return search ? `/modlog?${search}` : '/modlog'
}

export function nextPageHref(query: URLSearchParams, cursor: string): string {
  const nextQuery = new URLSearchParams(query)
  nextQuery.set('cursor', cursor)
  return modlogHref(nextQuery)
}
export function newestPageHref(query: URLSearchParams): string {
  return modlogHref(editableQuery(query))
}
export function clearFiltersHref(view: 'public' | 'admin'): string {
  return view === 'admin' ? '/modlog?view=admin' : '/modlog'
}

const filterNames = [
  'action',
  'type',
  'collection',
  'community',
  'actor',
  'subject',
  'origin',
  'authority',
] as const

export function hasActiveFilters(query: URLSearchParams): boolean {
  return (
    filterNames.some((name) => query.getAll(name).some(Boolean)) ||
    (['since', 'until'] as const).some((name) =>
      query.getAll(name).some((value) => utcInstant(value) !== undefined),
    )
  )
}

export type ModlogMoreFilterChip =
  | { param: 'type'; contentType: 'post' | 'comment' }
  | { param: 'actor'; actor: string }
  | { param: 'dates'; range: ModlogDateRange }
export type ModlogMoreFilterParam = ModlogMoreFilterChip['param']

export function moreFiltersCount(query: URLSearchParams): number {
  return moreFilterChips(query).length
}

/** Active "More filters" in toolbar order: content type, actor, date range. */
export function moreFilterChips(
  query: URLSearchParams,
): ModlogMoreFilterChip[] {
  const chips: ModlogMoreFilterChip[] = []
  const contentType = contentTypeFromQuery(query)
  if (contentType !== 'all') chips.push({ param: 'type', contentType })
  const actor = query.get('actor')
  if (actor) chips.push({ param: 'actor', actor })
  const range = dateRangeFromQuery(query)
  if (range.from || range.to) chips.push({ param: 'dates', range })
  return chips
}

export function withoutMoreFilter(
  query: URLSearchParams,
  param: ModlogMoreFilterParam,
): URLSearchParams {
  switch (param) {
    case 'type':
      return withContentType(query, 'all')
    case 'actor':
      return withFilter(query, 'actor', undefined)
    case 'dates':
      return withDateRange(query, {})
  }
}
