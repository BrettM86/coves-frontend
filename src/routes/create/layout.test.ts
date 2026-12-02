import { beforeEach, describe, expect, it, vi } from 'vitest'

const mockProfile = vi.hoisted(() => ({ sessionExpired: false }))
vi.mock('$lib/app/state/auth.svelte', () => ({ profile: mockProfile }))

import { load } from './+layout'

function makeArgs(
  session: { authenticated: boolean } | null,
  sessionExpired = false,
): Parameters<typeof load>[0] {
  return {
    url: new URL('/create/post', 'http://localhost'),
    fetch: globalThis.fetch,
    params: {},
    parent: vi.fn().mockResolvedValue({ session, sessionExpired }),
  } as unknown as Parameters<typeof load>[0]
}

describe('create layout load', () => {
  beforeEach(() => {
    mockProfile.sessionExpired = false
  })

  it('denies a guest', async () => {
    await expect(load(makeArgs(null))).resolves.toEqual({
      communityCreation: 'denied',
    })
  })

  // Creation is open to every signed-in account; the backend still refuses
  // on an instance that limits it, and the form shows that refusal.
  it('allows a signed-in viewer', async () => {
    await expect(load(makeArgs({ authenticated: true }))).resolves.toEqual({
      communityCreation: 'allowed',
    })
  })

  it('allows a signed-in viewer over a stale expired flag on the stored session', async () => {
    mockProfile.sessionExpired = true
    await expect(load(makeArgs({ authenticated: true }))).resolves.toEqual({
      communityCreation: 'allowed',
    })
  })

  it('allows a signed-in viewer over a stale expired flag from the request', async () => {
    await expect(
      load(makeArgs({ authenticated: true }, true)),
    ).resolves.toEqual({ communityCreation: 'allowed' })
  })

  it('reports an unknown permission for a guest whose request found the session expired', async () => {
    await expect(load(makeArgs(null, true))).resolves.toEqual({
      communityCreation: 'unknown',
    })
  })

  it('reports an unknown permission for a guest whose stored session has expired', async () => {
    mockProfile.sessionExpired = true
    await expect(load(makeArgs(null))).resolves.toEqual({
      communityCreation: 'unknown',
    })
  })
})
