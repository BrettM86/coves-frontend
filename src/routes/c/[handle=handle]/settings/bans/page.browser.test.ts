// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CommunityModerationToken } from '$lib/api/coves/types'
import { XrpcError } from '$lib/api/coves/xrpc'
import { mockDefaultTimezone } from '$lib/feature/post/media/bluesky-time.fixture'
import type { DID } from '$lib/types/atproto'
import {
  DID_A,
  DID_B,
  DID_C,
  ban,
  bansDom,
  bansPageData,
  buttonIn,
  collapsed,
  control,
  inputByLabel,
  installInstantAnimations,
  profileLookup,
  stubObservers,
} from './bans.test-helpers'

vi.mock('$app/environment', () => ({
  browser: true,
  building: false,
  dev: true,
  version: 'test',
}))
vi.mock('$env/dynamic/public', () => ({ env: {} }))
vi.mock('$app/state', () => ({
  page: {
    state: {},
    url: new URL('http://localhost/c/c-modarea.coves.social/settings/bans'),
  },
  navigating: { to: null },
}))
vi.mock('$app/navigation', () => ({
  goto: vi.fn().mockResolvedValue(undefined),
  invalidateAll: vi.fn().mockResolvedValue(undefined),
  afterNavigate: vi.fn(),
  beforeNavigate: vi.fn(),
  pushState: vi.fn(),
  replaceState: vi.fn(),
}))
const api = vi.hoisted(() => ({
  listBans: vi.fn(),
  getProfile: vi.fn(),
  getCommunityState: vi.fn(),
  unbanAccount: vi.fn(),
  resolveHandle: vi.fn(),
  banAccount: vi.fn(),
}))
vi.mock('$lib/api/client.svelte', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  coves: () => api,
}))
vi.mock('$lib/app/state/auth.svelte', () => ({
  profile: {
    current: {
      type: 'authenticated',
      did: 'did:plc:viewer',
      handle: 'viewer.test',
      jwt: 'authenticated',
    },
    isAuthenticated: true,
    meta: { profile: 'viewer' },
    sessionExpired: false,
    isMod: () => false,
  },
}))
async function svelteClientEntry(subpath: string): Promise<unknown> {
  const { createRequire } = await import('node:module')
  const require_ = createRequire(import.meta.url)
  return await import(
    /* @vite-ignore */ require_
      .resolve('svelte/package.json')
      .replace('package.json', subpath)
  )
}
vi.mock('svelte', () => svelteClientEntry('src/index-client.js'))
vi.mock('svelte/reactivity', () =>
  svelteClientEntry('src/reactivity/index-client.js'),
)

import BansPage from './+page.svelte'

installInstantAnimations()

const banA = ban(DID_A, {
  reason: 'Spam links',
  expiresAt: '2026-12-05T12:00:00.000Z',
})
const banB = ban(DID_B)
const banC = ban(DID_C, { reason: 'Harassment' })

const handles: Partial<Record<DID, string>> = {
  [DID_A]: 'alice.test',
  [DID_C]: 'carol.test',
}

let target: HTMLDivElement
let client: typeof import('svelte')
let mounted: ReturnType<(typeof import('svelte'))['mount']> | undefined

const { profileLinks, rowOf, waitForProfileLink, waitForText } = bansDom({
  target: () => target,
  flush: () => client.flushSync(),
})

beforeEach(async () => {
  stubObservers()
  mockDefaultTimezone('UTC')
  for (const method of Object.values(api)) method.mockReset()
  api.listBans.mockResolvedValue({ bans: [] })
  api.getProfile.mockImplementation(profileLookup(handles))
  client = await import('svelte')
  target = document.createElement('div')
  document.body.appendChild(target)
})

afterEach(async () => {
  if (mounted) await client.unmount(mounted, { outro: false })
  mounted = undefined
  target.remove()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function mountPage(communityModeration: CommunityModerationToken[]): void {
  mounted = client.mount(BansPage, {
    target,
    props: { data: bansPageData(communityModeration) },
  })
  client.flushSync()
}

describe('banned accounts list', () => {
  it('U3: lists bans by community DID with names, reasons, expiry and state, and pages with Next', async () => {
    api.listBans.mockResolvedValueOnce({ bans: [banA, banB], cursor: 'c1' })
    api.listBans.mockResolvedValueOnce({ bans: [banC] })
    mountPage(['ban-account', 'unban-account'])

    const linkA = await waitForProfileLink('alice.test')
    expect(api.listBans).toHaveBeenCalledWith(
      expect.objectContaining({ community: 'did:plc:modareacommunityabcdefg' }),
    )
    const hrefA = decodeURIComponent(linkA.getAttribute('href') ?? '')
    expect(hrefA).toMatch(
      /\/profile\/(alice\.test|did:plc:bannedaliceaaaaaaaaaaaaa)$/,
    )
    const rowA = rowOf(linkA)
    expect(collapsed(rowA)).toContain('Reason: Spam links')
    expect(collapsed(rowA)).toContain('Ends December 5, 2026')
    expect(collapsed(rowA)).toContain('In force')
    expect(collapsed(rowA)).not.toContain('Permanent')

    const linkB = await waitForProfileLink('did:plc:bannedbobbbbbbbbbbbbbbbb')
    expect(decodeURIComponent(linkB.getAttribute('href') ?? '')).toMatch(
      /\/profile\/did:plc:bannedbobbbbbbbbbbbbbbbb$/,
    )
    const rowB = rowOf(linkB)
    expect(collapsed(rowB)).toContain('Permanent')
    expect(collapsed(rowB)).toContain('In force')
    expect(collapsed(rowB)).not.toContain('alice.test')
    expect(collapsed(rowB)).not.toContain('Reason:')

    const next = control('Next')
    expect(next, 'Next control').toBeDefined()
    next?.click()
    client.flushSync()

    const linkC = await waitForProfileLink('carol.test')
    expect(api.listBans).toHaveBeenCalledWith(
      expect.objectContaining({
        community: 'did:plc:modareacommunityabcdefg',
        cursor: 'c1',
      }),
    )
    expect(collapsed(rowOf(linkC))).toContain('Reason: Harassment')
  })

  it('U4: an ended ban shows "Ended" and offers no Unban', async () => {
    api.listBans.mockResolvedValue({
      bans: [ban(DID_A, { reason: 'Spam links', active: false }), banC],
    })
    mountPage(['ban-account', 'unban-account'])

    const endedRow = rowOf(await waitForProfileLink('alice.test'))
    const inForceRow = rowOf(await waitForProfileLink('carol.test'))
    expect(collapsed(endedRow)).toContain('Ended')
    expect(collapsed(endedRow)).not.toContain('In force')
    expect(buttonIn(endedRow, 'Unban')).toBeUndefined()
    // Positive control: the viewer may unban, so an in-force row offers it.
    expect(buttonIn(inForceRow, 'Unban')).toBeDefined()
  })

  it.each<{
    label: string
    tokens: CommunityModerationToken[]
    banControl: boolean
    unbanButton: boolean
  }>([
    {
      label: 'unban-account only',
      tokens: ['unban-account'],
      banControl: false,
      unbanButton: true,
    },
    {
      label: 'ban-account only',
      tokens: ['ban-account'],
      banControl: true,
      unbanButton: false,
    },
  ])(
    'U9: a viewer with $label sees only the controls it may use',
    async ({ tokens, banControl, unbanButton }) => {
      api.listBans.mockResolvedValue({ bans: [banA] })
      mountPage(tokens)

      const row = rowOf(await waitForProfileLink('alice.test'))
      expect(collapsed(row)).toContain('In force')
      expect(buttonIn(row, 'Unban') !== undefined).toBe(unbanButton)
      expect(inputByLabel('Ban an account') !== undefined).toBe(banControl)
    },
  )

  it.each([
    {
      label: 'Forbidden',
      failure: new XrpcError(403, 'Forbidden', 'not a moderator'),
      message: "You no longer have access to this community's moderator area.",
    },
    {
      label: 'ModerationUnavailable',
      failure: new XrpcError(503, 'ModerationUnavailable', 'down'),
      message: 'Banned accounts could not load.',
    },
  ])(
    'U10: a $label listBans failure shows its message',
    async ({ failure, message }) => {
      api.listBans.mockRejectedValue(failure)
      mountPage(['ban-account', 'unban-account'])

      await waitForText(message)
      expect(profileLinks()).toEqual([])
    },
  )

  it('U10: Retry after ModerationUnavailable reloads the list', async () => {
    api.listBans.mockRejectedValueOnce(
      new XrpcError(503, 'ModerationUnavailable', 'down'),
    )
    mountPage(['ban-account', 'unban-account'])
    await waitForText('Banned accounts could not load.')

    api.listBans.mockResolvedValue({ bans: [banA] })
    const retry = control('Retry')
    expect(retry, 'Retry button').toBeDefined()
    retry?.click()
    client.flushSync()

    const row = rowOf(await waitForProfileLink('alice.test'))
    expect(collapsed(row)).toContain('Reason: Spam links')
    expect(collapsed(target)).not.toContain('Banned accounts could not load.')
  })
})
