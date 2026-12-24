import { describe, expect, it, vi } from 'vitest'

import { load } from './+layout'

function makeArgs(
  session: { authenticated: boolean } | null,
  search = '',
): Parameters<typeof load>[0] {
  return {
    url: new URL(`/explore/communities${search}`, 'http://localhost'),
    fetch: globalThis.fetch,
    params: {},
    parent: vi.fn().mockResolvedValue({ session, sessionExpired: false }),
  } as unknown as Parameters<typeof load>[0]
}

// The access rules belong to the /create layout load's tests; this only checks
// that the explore layout uses the same rule.
describe('explore layout load', () => {
  it('allows a signed-in viewer', async () => {
    expect(
      (await load(makeArgs({ authenticated: true }))).communityCreation,
    ).toBe('allowed')
  })

  it('denies a guest', async () => {
    expect((await load(makeArgs(null))).communityCreation).toBe('denied')
  })

  it.each([
    { search: '?q=%20', expected: '' },
    { search: '?q=%20news%20', expected: 'news' },
  ])('trims the query in $search', async ({ search, expected }) => {
    expect((await load(makeArgs(null, search))).query).toBe(expected)
  })
})
