import { afterAll, describe, expect, it } from 'vitest'
import {
  contentTypeFromQuery,
  dateRangeFromQuery,
  hasActiveFilters,
  listActionsParamsFromQuery,
  listAdminActionsParamsFromQuery,
  moreFilterChips,
  moreFiltersCount,
  nextPageHref,
  normalizePublicFilters,
  withContentType,
  withDateRange,
  withFilter,
  withoutFilter,
  withoutMoreFilter,
} from './filters'

describe('modlog public filters', () => {
  it.each([
    {
      name: 'post type maps to the postv2 collection',
      query: 'type=post',
      expected: { limit: 50, collection: 'social.coves.community.postv2' },
    },
    {
      name: 'unsupported action and private keys are excluded',
      query: 'action=label&actionId=a9&view=admin',
      expected: { limit: 50 },
    },
    {
      name: 'apply-removal is a public action filter',
      query: 'action=apply-removal',
      expected: { limit: 50, action: 'apply-removal' },
    },
    {
      name: 'retract-removal is a public action filter',
      query: 'action=retract-removal',
      expected: { limit: 50, action: 'retract-removal' },
    },
    {
      name: 'explicit legacy post collection overrides comment type',
      query: 'collection=social.coves.community.post&type=comment',
      expected: { limit: 50, collection: 'social.coves.community.post' },
    },
    {
      name: 'explicit postv2 collection overrides comment type',
      query: 'collection=social.coves.community.postv2&type=comment',
      expected: { limit: 50, collection: 'social.coves.community.postv2' },
    },
    {
      name: 'explicit comment collection overrides post type',
      query: 'collection=social.coves.community.comment&type=post',
      expected: { limit: 50, collection: 'social.coves.community.comment' },
    },
    {
      name: 'subject origin and authority are forwarded unchanged',
      query:
        'subject=at://did:plc:a/social.coves.community.postv2/r1&origin=local&authority=did:plc:s',
      expected: {
        limit: 50,
        subject: 'at://did:plc:a/social.coves.community.postv2/r1',
        origin: 'local',
        authority: 'did:plc:s',
      },
    },
    {
      name: 'empty actor and collection are absent so type applies',
      query: 'actor=&collection=&type=post',
      expected: { limit: 50, collection: 'social.coves.community.postv2' },
    },
    {
      name: 'empty subject origin authority cursor community and dates are absent',
      query: 'subject=&origin=&authority=&cursor=&community=&since=&until=',
      expected: { limit: 50 },
    },
  ])('B2–B4: listActionsParamsFromQuery $name', ({ query, expected }) => {
    expect(listActionsParamsFromQuery(new URLSearchParams(query))).toEqual(
      expected,
    )
  })

  it.each([
    {
      name: 'legacy post collection and conflicting comment type',
      query: 'collection=social.coves.community.post&type=comment',
      expected: 'all',
    },
    {
      name: 'postv2 collection and conflicting comment type',
      query: 'collection=social.coves.community.postv2&type=comment',
      expected: 'post',
    },
    {
      name: 'comment collection and conflicting post type',
      query: 'collection=social.coves.community.comment&type=post',
      expected: 'comment',
    },
    { name: 'post type', query: 'type=post', expected: 'post' },
    {
      name: 'empty collection and post type',
      query: 'collection=&type=post',
      expected: 'post',
    },
  ])('B3: contentTypeFromQuery $name', ({ query, expected }) => {
    expect(contentTypeFromQuery(new URLSearchParams(query))).toBe(expected)
  })

  it.each([
    {
      name: 'drops unsupported action and private keys',
      query: 'action=label&actionId=a9&view=admin&actor=x',
      expected: { actor: 'x' },
    },
    {
      name: 'keeps restore',
      query: 'action=restore',
      expected: { action: 'restore' },
    },
    {
      name: 'keeps remove',
      query: 'action=remove',
      expected: { action: 'remove' },
    },
    {
      name: 'keeps apply-removal',
      query: 'action=apply-removal',
      expected: { action: 'apply-removal' },
    },
    {
      name: 'keeps retract-removal',
      query: 'action=retract-removal',
      expected: { action: 'retract-removal' },
    },
    {
      name: 'drops retract-label',
      query: 'action=retract-label&actor=x',
      expected: { actor: 'x' },
    },
    {
      name: 'keeps cursor',
      query: 'cursor=c1&community=gaming',
      expected: { cursor: 'c1', community: 'gaming' },
    },
  ])('B5: normalizePublicFilters $name', ({ query, expected }) => {
    const input = new URLSearchParams(query)
    const before = [...input.entries()]
    const result = normalizePublicFilters(input)

    expect(Object.fromEntries(result)).toEqual(expected)
    expect([...input.entries()]).toEqual(before)
    expect(result).not.toBe(input)
  })
})

describe('modlog community label filters', () => {
  it.each([
    {
      query: 'community=c-science&action=label',
      expected: { limit: 50, community: 'c-science', action: 'label' },
    },
    {
      query: 'community=c-science&action=retract-label',
      expected: { limit: 50, community: 'c-science', action: 'retract-label' },
    },
    { query: 'action=label', expected: { limit: 50 } },
    { query: 'community=&action=retract-label', expected: { limit: 50 } },
  ])(
    'B1: listActionsParamsFromQuery($query) keeps a label action only with a community',
    ({ query, expected }) => {
      expect(listActionsParamsFromQuery(new URLSearchParams(query))).toEqual(
        expected,
      )
    },
  )

  it.each([
    {
      query: 'community=c-science&action=label',
      expected: { community: 'c-science', action: 'label' },
    },
    {
      query: 'community=c-science&action=retract-label',
      expected: { community: 'c-science', action: 'retract-label' },
    },
    { query: 'action=label&actor=x', expected: { actor: 'x' } },
    {
      query: 'community=&action=retract-label',
      expected: { community: '' },
    },
  ])(
    'B1: normalizePublicFilters($query) keeps a label action only with a community',
    ({ query, expected }) => {
      expect(
        Object.fromEntries(normalizePublicFilters(new URLSearchParams(query))),
      ).toEqual(expected)
    },
  )
})

describe('modlog pagination hrefs', () => {
  it.each([
    {
      name: 'preserves action and actor when adding the next cursor',
      query: 'action=remove&actor=x',
      expected: { action: 'remove', actor: 'x', cursor: 'next1' },
      replacesCursor: false,
    },
    {
      name: 'replaces the old cursor without duplicating it',
      query: 'action=remove&cursor=old',
      expected: { action: 'remove', cursor: 'next1' },
      replacesCursor: true,
    },
  ])(
    'C14-B1: nextPageHref $name without mutating input',
    ({ query, expected, replacesCursor }) => {
      const input = new URLSearchParams(query)
      const before = [...input.entries()]
      const url = new URL(nextPageHref(input, 'next1'), 'http://localhost')

      expect(url.pathname).toBe('/modlog')
      expect(Object.fromEntries(url.searchParams)).toEqual(expected)
      if (replacesCursor) {
        expect(url.searchParams.getAll('cursor')).toEqual(['next1'])
      }
      expect([...input.entries()]).toEqual(before)
    },
  )
})

describe('admin modlog filters', () => {
  it.each(['ban-server', 'unban-server'])(
    '%s is forwarded only to admin filters, even with a community',
    (action) => {
      const query = new URLSearchParams({
        view: 'admin',
        action,
        community: 'did:plc:community',
      })
      expect(listAdminActionsParamsFromQuery(query)).toEqual({
        limit: 50,
        action,
        community: 'did:plc:community',
      })
      expect(listActionsParamsFromQuery(query)).toEqual({
        limit: 50,
        community: 'did:plc:community',
      })
      expect(Object.fromEntries(normalizePublicFilters(query))).toEqual({
        community: 'did:plc:community',
      })
      expect(query.get('action')).toBe(action)
    },
  )

  it.each([
    { query: 'view=admin&actionId=a9', expected: false },
    { query: 'view=admin&actor=x', expected: true },
    { query: 'view=admin', expected: false },
  ])('U1: hasActiveFilters($query) is $expected', ({ query, expected }) => {
    expect(hasActiveFilters(new URLSearchParams(query))).toBe(expected)
  })

  it('U1: listAdminActionsParamsFromQuery ignores an actionId in the URL', () => {
    expect(
      listAdminActionsParamsFromQuery(
        new URLSearchParams('view=admin&actionId=x&action=remove'),
      ),
    ).toEqual({ limit: 50, action: 'remove' })
  })
})

describe('modlog more filters', () => {
  it.each([
    { name: 'no filters', query: '', expected: 0 },
    { name: 'post type', query: 'type=post', expected: 1 },
    {
      name: 'actor and since only',
      query: 'actor=@a&since=2026-10-01T00:00:00Z',
      expected: 2,
    },
    {
      name: 'type, actor, since and until (dates count once)',
      query:
        'type=comment&actor=@a&since=2026-10-01T00:00:00Z&until=2026-10-10T00:00:00Z',
      expected: 3,
    },
    {
      name: 'postv2 collection counts as the content type',
      query: 'collection=social.coves.community.postv2&actor=alice&cursor=c1',
      expected: 2,
    },
    {
      name: 'action, community and URL-only params are not counted',
      query:
        'action=remove&community=did:plc:gaming&subject=at://did:plc:a/social.coves.community.postv2/r1&origin=local&authority=did:plc:s',
      expected: 0,
    },
  ])('U2: moreFiltersCount $name is $expected', ({ query, expected }) => {
    expect(moreFiltersCount(new URLSearchParams(query))).toBe(expected)
  })

  it.each([
    {
      name: 'postv2 collection gives a Posts chip',
      query: 'collection=social.coves.community.postv2&actor=alice&cursor=c1',
      expected: [
        { param: 'type', contentType: 'post' },
        { param: 'actor', actor: 'alice' },
      ],
    },
    {
      name: 'since and until give one dates chip',
      query:
        'since=2026-10-01T00:00:00Z&until=2026-10-10T00:00:00Z&type=comment&action=remove',
      expected: [
        { param: 'type', contentType: 'comment' },
        { param: 'dates', range: { from: '2026-10-01', to: '2026-10-09' } },
      ],
    },
    {
      name: 'no more filters',
      query: 'action=remove&community=did:plc:gaming&origin=local',
      expected: [],
    },
  ])('C5a: moreFilterChips $name', ({ query, expected }) => {
    expect(moreFilterChips(new URLSearchParams(query))).toEqual(expected)
  })

  it.each([
    {
      name: 'removing the type chip drops the postv2 collection and the cursor',
      query: 'collection=social.coves.community.postv2&actor=alice&cursor=c1',
      param: 'type' as const,
      expected: 'actor=alice',
    },
    {
      name: 'removing the type chip drops type',
      query: 'type=comment&actor=alice',
      param: 'type' as const,
      expected: 'actor=alice',
    },
    {
      name: 'removing the dates chip drops since and until together',
      query:
        'since=2026-10-01T00:00:00Z&until=2026-10-10T00:00:00Z&actor=a&cursor=c1',
      param: 'dates' as const,
      expected: 'actor=a',
    },
    {
      name: 'removing the actor chip keeps the others',
      query: 'actor=a&type=post&cursor=c1',
      param: 'actor' as const,
      expected: 'type=post',
    },
  ])('C5a: withoutMoreFilter $name', ({ query, param, expected }) => {
    const input = new URLSearchParams(query)
    const before = input.toString()
    const result = withoutMoreFilter(input, param)

    expect(result.toString()).toBe(expected)
    expect(input.toString()).toBe(before)
    expect(result).not.toBe(input)
  })
})

const unusableDateQueries = [
  { name: 'until in year 0', query: 'until=0000-01-01T00:00:00Z' },
  { name: 'since in year 0', query: 'since=0000-01-01T00:00:00Z' },
  { name: 'since in 1969', query: 'since=1969-12-31T00:00:00Z' },
  { name: 'until in year 202', query: 'until=0202-10-16T00:00:00Z' },
  { name: 'malformed since', query: 'since=2026-10-16' },
  { name: 'malformed until', query: 'until=not-a-date' },
]

describe('modlog unusable date params', () => {
  it.each(unusableDateQueries)(
    'R2: dateRangeFromQuery ignores $name',
    ({ query }) => {
      expect(dateRangeFromQuery(new URLSearchParams(query))).toEqual({})
    },
  )

  it.each(unusableDateQueries)(
    'R2: listActionsParamsFromQuery omits $name',
    ({ query }) => {
      expect(
        listActionsParamsFromQuery(new URLSearchParams(`${query}&actor=a`)),
      ).toEqual({ limit: 50, actor: 'a' })
    },
  )

  it.each(unusableDateQueries)(
    'R2: moreFiltersCount and moreFilterChips ignore $name',
    ({ query }) => {
      const input = new URLSearchParams(`${query}&type=post`)
      expect(moreFiltersCount(input)).toBe(1)
      expect(moreFilterChips(input)).toEqual([
        { param: 'type', contentType: 'post' },
      ])
    },
  )

  it.each(unusableDateQueries)(
    'R2: hasActiveFilters is false when the only param is $name',
    ({ query }) => {
      expect(hasActiveFilters(new URLSearchParams(query))).toBe(false)
    },
  )

  it('R2: 1970-01-01 is the earliest accepted since', () => {
    const input = new URLSearchParams('since=1970-01-01T00:00:00Z')
    expect(dateRangeFromQuery(input)).toEqual({ from: '1970-01-01' })
    expect(listActionsParamsFromQuery(input)).toEqual({
      limit: 50,
      since: '1970-01-01T00:00:00Z',
    })
    expect(hasActiveFilters(input)).toBe(true)
  })
})

const originalTimeZone = process.env.TZ
afterAll(() => {
  if (originalTimeZone === undefined) delete process.env.TZ
  else process.env.TZ = originalTimeZone
})

describe.each(['Pacific/Auckland', 'America/Los_Angeles'])(
  'modlog UTC date range in %s',
  (timeZone) => {
    it.each([
      {
        name: 'inclusive days span to the next midnight',
        query: 'community=gaming',
        range: { from: '2026-10-01', to: '2026-10-03' },
        expected: {
          community: 'gaming',
          since: '2026-10-01T00:00:00Z',
          until: '2026-10-04T00:00:00Z',
        },
      },
      {
        name: 'month boundary',
        query: '',
        range: { to: '2026-10-31' },
        expected: { until: '2026-11-01T00:00:00Z' },
      },
      {
        name: 'DST boundary',
        query: '',
        range: { to: '2026-11-01' },
        expected: { until: '2026-11-02T00:00:00Z' },
      },
      {
        name: 'from-only range deletes a stale until',
        query: 'until=2026-10-04T00:00:00Z&actor=alice.test',
        range: { from: '2026-10-01' },
        expected: { actor: 'alice.test', since: '2026-10-01T00:00:00Z' },
      },
      {
        name: 'to-only range deletes a stale since',
        query: 'since=2026-10-01T00:00:00Z&actor=alice.test',
        range: { to: '2026-10-03' },
        expected: { actor: 'alice.test', until: '2026-10-04T00:00:00Z' },
      },
    ])('B6: withDateRange $name', ({ query, range, expected }) => {
      process.env.TZ = timeZone
      expect(
        Object.fromEntries(withDateRange(new URLSearchParams(query), range)),
      ).toEqual(expected)
    })

    it.each([
      {
        name: 'converts exclusive until to inclusive to',
        query: 'since=2026-10-01T00:00:00Z&until=2026-10-04T00:00:00Z',
        expected: { from: '2026-10-01', to: '2026-10-03' },
      },
    ])('B6: dateRangeFromQuery $name', ({ query, expected }) => {
      process.env.TZ = timeZone
      expect(dateRangeFromQuery(new URLSearchParams(query))).toEqual(expected)
    })
  },
)

describe('modlog filter edits', () => {
  it.each([
    {
      name: 'withFilter changes action',
      query: 'cursor=c1&community=gaming&action=remove',
      edit: (query: URLSearchParams) => withFilter(query, 'action', 'restore'),
      expected: { community: 'gaming', action: 'restore' },
    },
    {
      name: 'withFilter changes community',
      query: 'cursor=c1&action=remove&community=old',
      edit: (query: URLSearchParams) =>
        withFilter(query, 'community', 'gaming'),
      expected: { action: 'remove', community: 'gaming' },
    },
    {
      name: 'withFilter changes actor',
      query: 'cursor=c1&action=remove&actor=old',
      edit: (query: URLSearchParams) =>
        withFilter(query, 'actor', 'alice.test'),
      expected: { action: 'remove', actor: 'alice.test' },
    },
    {
      name: 'withFilter deletes an empty actor',
      query: 'cursor=c1&action=remove&actor=old',
      edit: (query: URLSearchParams) => withFilter(query, 'actor', ''),
      expected: { action: 'remove' },
    },
    {
      name: 'withContentType selects comment and drops legacy collection',
      query: 'collection=social.coves.community.post&cursor=c1',
      edit: (query: URLSearchParams) => withContentType(query, 'comment'),
      expected: { type: 'comment' },
    },
    {
      name: 'withContentType selects all and drops type and collection',
      query:
        'cursor=c1&type=post&collection=social.coves.community.post&actor=x',
      edit: (query: URLSearchParams) => withContentType(query, 'all'),
      expected: { actor: 'x' },
    },
    {
      name: 'withDateRange changes dates',
      query: 'cursor=c1&community=gaming&since=2026-09-01T00:00:00Z',
      edit: (query: URLSearchParams) =>
        withDateRange(query, { from: '2026-10-01', to: '2026-10-03' }),
      expected: {
        community: 'gaming',
        since: '2026-10-01T00:00:00Z',
        until: '2026-10-04T00:00:00Z',
      },
    },
    {
      name: 'withoutFilter removes subject',
      query: 'cursor=c1&actor=alice.test&subject=at://did:plc:a/r',
      edit: (query: URLSearchParams) => withoutFilter(query, 'subject'),
      expected: { actor: 'alice.test' },
    },
    {
      name: 'withoutFilter removes origin',
      query: 'cursor=c1&actor=alice.test&origin=local',
      edit: (query: URLSearchParams) => withoutFilter(query, 'origin'),
      expected: { actor: 'alice.test' },
    },
    {
      name: 'withoutFilter removes authority',
      query: 'cursor=c1&actor=alice.test&authority=did:plc:s',
      edit: (query: URLSearchParams) => withoutFilter(query, 'authority'),
      expected: { actor: 'alice.test' },
    },
    {
      name: 'withoutFilter removes collection',
      query:
        'cursor=c1&actor=alice.test&collection=social.coves.community.post',
      edit: (query: URLSearchParams) => withoutFilter(query, 'collection'),
      expected: { actor: 'alice.test' },
    },
  ])('B7: $name without mutating input', ({ query, edit, expected }) => {
    const input = new URLSearchParams(query)
    const before = [...input.entries()]
    const result = edit(input)

    expect(Object.fromEntries(result)).toEqual(expected)
    expect([...input.entries()]).toEqual(before)
    expect(result).not.toBe(input)
  })
})
