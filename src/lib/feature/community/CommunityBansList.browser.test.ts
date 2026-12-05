// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CovesClient } from '$lib/api/coves/client'
import type {
  AtUri,
  CommunityBan,
  CommunityViewDetailed,
} from '$lib/api/coves/types'
import { XrpcError } from '$lib/api/coves/xrpc'
import type { DID } from '$lib/types/atproto'

vi.mock('$app/environment', () => ({
  browser: true,
  building: false,
  dev: true,
  version: 'test',
}))
vi.mock('$env/dynamic/public', () => ({ env: {} }))
vi.mock('$app/state', () => ({
  page: { state: {}, url: new URL('http://localhost/') },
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
  listBans: vi.fn<CovesClient['listBans']>(),
  getProfile: vi.fn<CovesClient['getProfile']>(),
  resolveHandle: vi.fn<CovesClient['resolveHandle']>(),
}))
vi.mock('$lib/api/client.svelte', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  coves: () => api,
}))
const profile = vi.hoisted(() => ({
  current: {
    type: 'authenticated',
    did: 'did:plc:moderator',
    handle: 'moderator.test',
    jwt: 'authenticated',
  },
  isAuthenticated: true,
  meta: { profile: 'moderator' },
  sessionExpired: false,
  isMod: () => false,
}))
vi.mock('$lib/app/state/auth.svelte', () => ({ profile }))
const toast = vi.hoisted(() => vi.fn())
vi.mock('$lib/ui/kit', async (importOriginal) => ({
  ...(await importOriginal<typeof import('$lib/ui/kit')>()),
  toast,
}))
const log = vi.hoisted(() => ({ error: vi.fn(), warn: vi.fn() }))
vi.mock('$lib/app/util/log', () => ({ log }))
const openCommunityAction = vi.hoisted(() => vi.fn())
vi.mock(
  '$lib/feature/moderation/moderation.svelte',
  async (importOriginal) => ({
    ...(await importOriginal<object>()),
    openCommunityAction,
  }),
)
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
vi.mock('svelte/transition', async (importOriginal) => ({
  ...(await importOriginal<typeof import('svelte/transition')>()),
  fade: () => ({ duration: 0 }),
  scale: () => ({ duration: 0 }),
  slide: () => ({ duration: 0 }),
  fly: () => ({ duration: 0 }),
}))

const COMMUNITY = {
  did: 'did:plc:community',
  viewer: { communityModeration: ['ban-account', 'unban-account'] },
} as unknown as CommunityViewDetailed

const TEMPORARY = 'The service is temporarily unavailable. Try again.'
const SESSION_EXPIRED = 'Your session has expired. Please log in again.'
const RATE_LIMITED = 'Too many requests. Try again later.'

function ban(name: string): CommunityBan {
  return {
    subject: `did:plc:${name}` as DID,
    uri: `at://did:plc:community/social.coves.community.ban/${name}` as AtUri,
    cid: `cid-${name}`,
    indexedAt: '2026-12-01T12:00:00.000Z',
    active: true,
  }
}

let target: HTMLDivElement
let client: typeof import('svelte')
let mounted: ReturnType<(typeof import('svelte'))['mount']> | undefined

beforeEach(async () => {
  profile.sessionExpired = false
  api.listBans.mockReset()
  api.getProfile.mockReset().mockRejectedValue(new Error('not stubbed'))
  api.resolveHandle.mockReset()
  toast.mockReset()
  log.error.mockReset()
  log.warn.mockReset()
  openCommunityAction.mockReset()
  client = await import('svelte')
  target = document.createElement('div')
  document.body.appendChild(target)
})

afterEach(async () => {
  if (mounted) await client.unmount(mounted, { outro: false })
  mounted = undefined
  target.remove()
})

async function settle() {
  for (let i = 0; i < 10; i++) await Promise.resolve()
  client.flushSync()
}

async function render() {
  const List = (await import('./CommunityBansList.svelte')).default
  mounted = client.mount(List, {
    target,
    props: { community: COMMUNITY },
    intro: false,
  })
  await settle()
}

function rows() {
  return [...target.querySelectorAll('ul > li')]
}

function buttonNamed(text: string) {
  return [...target.querySelectorAll('button')].find(
    (element) => element.textContent?.trim() === text,
  )
}

async function findAccount(typed: string) {
  const input = target.querySelector<HTMLInputElement>('form input')
  expect(input).not.toBeNull()
  if (!input) return
  input.value = typed
  input.dispatchEvent(new Event('input', { bubbles: true }))
  client.flushSync()
  buttonNamed('Find account')?.click()
  await settle()
}

describe('CommunityBansList paging', () => {
  it('drops a ban already shown when the next page repeats it', async () => {
    api.listBans
      .mockResolvedValueOnce({ bans: [ban('a'), ban('b')], cursor: 'c1' })
      .mockResolvedValueOnce({ bans: [ban('b'), ban('c')] })
    await render()
    expect(rows()).toHaveLength(2)

    buttonNamed('Next')?.click()
    await settle()

    expect(
      rows().map((row) => row.querySelector('a')?.textContent?.trim()),
    ).toEqual(['did:plc:a', 'did:plc:b', 'did:plc:c'])
  })
})

describe('CommunityBansList ban an account', () => {
  beforeEach(() => {
    api.listBans.mockResolvedValue({ bans: [] })
  })

  it('logs the error name when the typed DID has no readable profile', async () => {
    api.getProfile.mockRejectedValue(
      new XrpcError(500, 'InternalServerError', 'boom'),
    )
    await render()

    await findAccount('did:plc:target')

    expect(log.warn).toHaveBeenCalledWith(
      expect.stringContaining('[bans]'),
      'InternalServerError',
    )
    expect(openCommunityAction).toHaveBeenCalledWith(
      expect.objectContaining({
        account: {
          did: 'did:plc:target',
          handle: '',
          community: COMMUNITY.did,
        },
      }),
    )
  })

  it('leaves an expired session to the session banner', async () => {
    profile.sessionExpired = true
    api.resolveHandle.mockRejectedValue(
      new XrpcError(401, 'AuthenticationRequired', 'expired'),
    )
    await render()

    await findAccount('target.test')

    expect(toast).not.toHaveBeenCalled()
    expect(openCommunityAction).not.toHaveBeenCalled()
  })

  it('says the session expired when a 401 comes without the banner', async () => {
    api.resolveHandle.mockRejectedValue(
      new XrpcError(401, 'AuthenticationRequired', 'expired'),
    )
    await render()

    await findAccount('target.test')

    expect(toast).toHaveBeenCalledWith({
      content: SESSION_EXPIRED,
      type: 'error',
    })
  })

  it('says too many requests on a 429', async () => {
    api.resolveHandle.mockRejectedValue(
      new XrpcError(429, 'RateLimitExceeded', 'slow down'),
    )
    await render()

    await findAccount('target.test')

    expect(toast).toHaveBeenCalledWith({ content: RATE_LIMITED, type: 'error' })
  })

  it('still says temporary for any other lookup failure', async () => {
    api.resolveHandle.mockRejectedValue(
      new XrpcError(502, 'UpstreamFailure', 'down'),
    )
    await render()

    await findAccount('target.test')

    expect(toast).toHaveBeenCalledWith({ content: TEMPORARY, type: 'error' })
  })
})
