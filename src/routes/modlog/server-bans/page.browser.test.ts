// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushSync, mount, tick, unmount, type ComponentProps } from 'svelte'
import { invalidateAll } from '$app/navigation'
import { XrpcError } from '$lib/api/coves/xrpc'
import { t } from '$lib/app/state/i18n'
import { feed, feeds } from '$lib/feature/feeds/feed.svelte'
import { toast } from '$lib/ui/kit'
import { load } from './+page'
import Page from './+page.svelte'

async function svelteClientEntry(subpath: string): Promise<unknown> {
  const { createRequire } = await import('node:module')
  const require_ = createRequire(import.meta.url)
  return import(
    /* @vite-ignore */ require_
      .resolve('svelte/package.json')
      .replace('package.json', subpath)
  )
}
vi.mock('svelte', () => svelteClientEntry('src/index-client.js'))
vi.mock('svelte/reactivity', () =>
  svelteClientEntry('src/reactivity/index-client.js'),
)
vi.mock('$app/environment', () => ({
  browser: true,
  building: false,
  dev: true,
  version: 'test',
}))
vi.mock('$env/dynamic/public', () => ({ env: {} }))
vi.mock('$app/state', () => ({
  page: {
    url: new URL('http://localhost/modlog/server-bans'),
    data: {},
    params: {},
    route: { id: '/modlog/server-bans' },
    state: {},
  },
  navigating: { to: null },
}))
vi.mock('$app/navigation', () => ({
  invalidate: vi.fn(),
  invalidateAll: vi.fn(),
  goto: vi.fn(),
  afterNavigate: vi.fn(),
  beforeNavigate: vi.fn(),
}))
const api = vi.hoisted(() => ({
  getViewerAuthority: vi.fn(),
  listServerBans: vi.fn(),
  previewServerBan: vi.fn(),
  banServer: vi.fn(),
  unbanServer: vi.fn(),
}))
vi.mock('$lib/api/client.svelte', async (original) => ({
  ...(await original<object>()),
  coves: () => api,
}))
vi.mock('$lib/ui/kit', async (original) => ({
  ...(await original<object>()),
  toast: vi.fn(),
}))

const existing = { hostname: 'blocked.example' }
const canonical = { hostname: 'bridge.example' }
const actor = 'did:plc:abcdefghijklmnopqrstuvwx'
const label = (key: string) => t.get(`routes.modlog.serverBans.${key}`)
let mounted: ReturnType<typeof mount>
let target: HTMLDivElement

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(invalidateAll).mockReset().mockResolvedValue(undefined)
  feeds.clear()
  api.banServer.mockResolvedValue({ outcome: 'applied' })
  api.unbanServer.mockResolvedValue({ outcome: 'applied' })
  target = document.body.appendChild(document.createElement('div'))
  mounted = mount(Page, {
    target,
    props: {
      data: { bans: [existing] } as ComponentProps<typeof Page>['data'],
    },
  })
  flushSync()
})
afterEach(async () => {
  await unmount(mounted)
  target.remove()
  feeds.clear()
})

function button(key: string) {
  return [...target.querySelectorAll('button')].find(
    (element) => element.textContent.trim() === label(key),
  )
}
async function click(key: string) {
  const action = button(key)
  if (!action) throw new Error(`Missing ${label(key)} button`)
  action.click()
  await tick()
}
function edit(control: HTMLSelectElement | HTMLInputElement, value: string) {
  control.value = value
  control.dispatchEvent(
    new Event(control.tagName === 'SELECT' ? 'change' : 'input', {
      bubbles: true,
    }),
  )
  flushSync()
}
async function preview(value: string, hostname: string, sharedBridge: boolean) {
  edit(target.querySelectorAll('input')[0], value)
  api.previewServerBan.mockResolvedValue({
    hostname,
    scope: 'instance',
    knownAccountCount: 42,
    pdsAccountCount: 31,
    activityPubAccountCount: 16,
    sharedBridge,
  })
  await click('preview')
  expect(target.textContent).toContain(hostname)
}

it('only loads the private list for an instance admin', async () => {
  const event = {
    parent: async () => ({ session: { authenticated: true } }),
    fetch,
    url: new URL('http://localhost/modlog/server-bans'),
  } as Parameters<typeof load>[0]
  api.getViewerAuthority.mockResolvedValueOnce({ instanceAdmin: false })
  await expect(load(event)).rejects.toMatchObject({ status: 403 })
  expect(api.listServerBans).not.toHaveBeenCalled()
  api.getViewerAuthority.mockResolvedValueOnce({ instanceAdmin: true })
  api.listServerBans.mockResolvedValueOnce({ bans: [existing] })
  await expect(load(event)).resolves.toEqual({ bans: [existing] })
})

it('has no server type selector', () => {
  expect(target.querySelector('select')).toBeNull()
  expect(target.textContent).not.toContain('Server type')
})

it('displays overlapping known, PDS and ActivityPub account counts separately without summing them', async () => {
  await preview(actor, canonical.hostname, true)
  const impact = target.querySelector('[aria-live="polite"]')?.textContent ?? ''
  expect(impact).toMatch(/\b42\b/)
  expect(impact).toMatch(/\b31\b/)
  expect(impact).toMatch(/\b16\b/)
  expect(impact).toMatch(/known|unique/i)
  expect(impact).toMatch(/PDS[^0-9]*\b31\b|\b31\b[^0-9]*PDS/)
  expect(impact).toMatch(/ActivityPub[^0-9]*\b16\b|\b16\b[^0-9]*ActivityPub/)
  expect(impact).not.toMatch(/\b47\b|\b89\b/)
})

it('warns about a shared bridge and requires a reason before banning the resolved hostname', async () => {
  await preview(actor, canonical.hostname, true)
  expect(api.previewServerBan).toHaveBeenCalledExactlyOnceWith({ actor })
  expect(target.textContent).toContain(label('bridge'))
  expect(target.querySelectorAll('select')).toHaveLength(1)
  const reason = target.querySelectorAll('select')[0]
  expect(reason.value).toBe('')
  await click('ban')
  expect(api.banServer).not.toHaveBeenCalled()
  edit(reason, 'social.coves.moderation.defs#reasonSpam')
  await click('ban')
  expect(api.banServer).toHaveBeenCalledExactlyOnceWith({
    ...canonical,
    reason: 'social.coves.moderation.defs#reasonSpam',
  })
})

it('discards the hostname preview after editing the target', async () => {
  const hostname = 'social.example'
  await preview(hostname, hostname, false)
  expect(api.previewServerBan).toHaveBeenCalledExactlyOnceWith({ hostname })
  expect(target.textContent).not.toContain(label('bridge'))
  edit(
    target.querySelectorAll('select')[0],
    'social.coves.moderation.defs#reasonSpam',
  )
  edit(target.querySelectorAll('input')[0], 'other.example')
  expect(target.textContent).not.toContain(hostname)
  for (const count of ['42', '31', '16']) {
    expect(target.textContent).not.toContain(count)
  }
  expect(button('ban')?.disabled ?? true).toBe(true)
  expect(api.banServer).not.toHaveBeenCalled()
})

it('requires inline confirmation before unbanning the listed server', async () => {
  expect(target.textContent).toContain(existing.hostname)
  expect(button('confirmUnban')).toBeUndefined()
  await click('unban')
  expect(api.unbanServer).not.toHaveBeenCalled()
  await click('confirmUnban')
  expect(api.unbanServer).toHaveBeenCalledExactlyOnceWith(existing)
})

async function confirm(action: 'ban' | 'lift') {
  if (action === 'lift') {
    await click('unban')
    await click('confirmUnban')
  } else {
    await preview(canonical.hostname, canonical.hostname, false)
    edit(
      target.querySelectorAll('select')[0],
      'social.coves.moderation.defs#reasonSpam',
    )
    await click('ban')
  }
}

async function cacheFeed() {
  const cached = feed('/', async (params) => ({ feed: [], params }))
  await cached.load({})
  expect(cached.peek()).toEqual({ feed: [], params: {} })
  expect(feeds.has('/')).toBe(true)
}

it.each(['ban', 'lift'] as const)(
  'a confirmed %s evicts a real cached feed and invalidates the list',
  async (action) => {
    await cacheFeed()
    await confirm(action)
    expect(
      action === 'ban' ? api.banServer : api.unbanServer,
    ).toHaveBeenCalledTimes(1)
    expect(invalidateAll).toHaveBeenCalledTimes(1)
    expect(feeds.has('/')).toBe(false)
  },
)

it.each(['ban', 'lift'] as const)(
  'a confirmed %s with a failed refresh reports refreshFailed, not a failed mutation',
  async (action) => {
    await cacheFeed()
    vi.mocked(invalidateAll).mockRejectedValueOnce(
      new Error('Refresh unavailable'),
    )
    await confirm(action)
    await vi.waitFor(() => {
      const feedback = [
        target.textContent,
        ...vi.mocked(toast).mock.calls.map(([message]) => message.content),
      ].join('\n')
      expect(feedback).toContain(label('refreshFailed'))
      expect(feedback).not.toContain(label('failed'))
    })
    expect(invalidateAll).toHaveBeenCalledTimes(1)
    expect(
      action === 'ban' ? api.banServer : api.unbanServer,
    ).toHaveBeenCalledTimes(1)
    expect(feeds.has('/')).toBe(false)
  },
)

it('shows login feedback for a 401 preview response', async () => {
  edit(target.querySelectorAll('input')[0], canonical.hostname)
  api.previewServerBan.mockRejectedValueOnce(
    new XrpcError(401, 'AuthenticationRequired', 'Session expired'),
  )
  await click('preview')
  expect(target.textContent).toContain(label('login'))
  expect(target.textContent).not.toContain(label('unavailable'))
  expect(api.banServer).not.toHaveBeenCalled()
})

it('keeps a rejected lift visible and retryable without invalidating cached feeds', async () => {
  await cacheFeed()
  api.unbanServer.mockRejectedValueOnce(
    new XrpcError(503, 'Unavailable', 'Try again'),
  )
  await confirm('lift')
  expect(target.textContent).toContain(existing.hostname)
  expect(target.querySelector('[role="alert"]')?.textContent).toContain(
    label('failed'),
  )
  expect(button('confirmUnban')?.disabled).toBe(false)
  expect(invalidateAll).not.toHaveBeenCalled()
  expect(feeds.has('/')).toBe(true)
  await click('confirmUnban')
  expect(api.unbanServer).toHaveBeenNthCalledWith(2, existing)
  expect(invalidateAll).toHaveBeenCalledTimes(1)
})
