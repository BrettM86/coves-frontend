import { beforeEach, describe, expect, it, vi } from 'vitest'
import { XrpcError } from '$lib/api/coves/xrpc'

const getViewerAuthority = vi.hoisted(() => vi.fn())
const covesFactory = vi.hoisted(() =>
  vi.fn((_options: { func: typeof fetch }) => ({ getViewerAuthority })),
)
vi.mock('$lib/api/client.svelte', () => ({ coves: covesFactory }))

const logError = vi.hoisted(() => vi.fn())
const logWarn = vi.hoisted(() => vi.fn())
const logInfo = vi.hoisted(() => vi.fn())
const logDebug = vi.hoisted(() => vi.fn())
vi.mock('$lib/app/util/log', () => ({
  log: { error: logError, warn: logWarn, info: logInfo, debug: logDebug },
}))

import { load } from './+page'

const eventFetch = vi.fn<typeof fetch>()

function makeEvent(): Parameters<typeof load>[0] {
  return {
    url: new URL('/c/modarea@coves.social/settings/team', 'http://localhost'),
    fetch: eventFetch,
    params: { handle: 'modarea@coves.social' },
    route: { id: '/c/[handle=handle]/settings/team' },
    parent: vi.fn().mockResolvedValue({
      session: {
        authenticated: true,
        activeAccountId: 'account-1',
        account: {
          id: 'account-1',
          did: 'did:plc:viewer',
          handle: 'viewer.test',
        },
      },
      community: {
        did: 'did:plc:modarea',
        handle: 'c-modarea.coves.social',
        name: 'modarea',
      },
    }),
    depends: vi.fn(),
    untrack: <T>(callback: () => T) => callback(),
  } as unknown as Parameters<typeof load>[0]
}

function logCalls(): unknown[][] {
  return [
    ...logError.mock.calls,
    ...logWarn.mock.calls,
    ...logInfo.mock.calls,
    ...logDebug.mock.calls,
  ]
}

beforeEach(() => {
  getViewerAuthority.mockReset()
  covesFactory.mockClear()
  logError.mockClear()
  logWarn.mockClear()
  logInfo.mockClear()
  logDebug.mockClear()
})

describe('team settings load', () => {
  it.each([
    { label: 'an instance admin', instanceAdmin: true },
    { label: 'not an instance admin', instanceAdmin: false },
  ])(
    'L1: getViewerAuthority read through the event fetch answers $label → instanceAdmin $instanceAdmin',
    async ({ instanceAdmin }) => {
      getViewerAuthority.mockResolvedValue({ instanceAdmin })

      const data = await load(makeEvent())

      expect(covesFactory.mock.calls).toEqual([[{ func: eventFetch }]])
      expect(getViewerAuthority.mock.calls).toEqual([[]])
      expect(data).toEqual({ instanceAdmin })
    },
  )

  it('L1: a failed authority read resolves instanceAdmin false and logs the error name only', async () => {
    const error = new XrpcError(
      503,
      'ModerationUnavailable',
      'down for did:plc:viewer',
    )
    getViewerAuthority.mockRejectedValue(error)

    const data = await load(makeEvent()).catch((caught: unknown) => caught)

    expect(data).toEqual({ instanceAdmin: false })
    const calls = logCalls()
    expect(calls.some((args) => args.includes('ModerationUnavailable'))).toBe(
      true,
    )
    expect(calls.flat().some((argument) => argument === error)).toBe(false)
    expect(
      calls
        .flat()
        .some(
          (argument) =>
            typeof argument === 'string' && argument.includes('did:plc:viewer'),
        ),
    ).toBe(false)
  })
})
