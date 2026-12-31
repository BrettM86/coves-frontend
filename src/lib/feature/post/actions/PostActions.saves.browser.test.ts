// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { AtUri, PostView } from '$lib/api/coves/types'
import type { DID, Handle, InstanceURL } from '$lib/types/atproto'
import { linkPost } from '../Post.feed-card.fixture'

vi.mock('$app/environment', () => ({
  browser: true,
  building: false,
  dev: true,
  version: 'test',
}))
vi.mock('$env/dynamic/public', () => ({ env: {} }))
vi.mock('$app/state', () => ({
  page: {
    get data() {
      return pageData.get('current')
    },
    state: {},
    url: new URL('http://localhost/'),
  },
}))
vi.mock('$app/navigation', () => ({
  goto: vi.fn(),
  invalidateAll: vi.fn(),
  pushState: vi.fn(),
  replaceState: vi.fn(),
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

const { mount, unmount, flushSync } = await import('svelte')
const { SvelteMap } = await import('svelte/reactivity')
const pageData = new SvelteMap<string, object>()
const { profile } = await import('$lib/app/state/auth.svelte')
const { coves } = await import('$lib/api/client.svelte')
const { isHydratedPost } = await import('$lib/api/coves/types')
const PostActions = (await import('./PostActions.svelte')).default
const subject =
  'at://did:plc:mayalin/social.coves.community.postv2/naptime' as AtUri
const observed = { subject, saveVersion: 'first' }
const saved = { saved: true, saveVersion: 'first' }
const fetch = vi.fn<typeof globalThis.fetch>()
const mounted: ReturnType<typeof mount>[] = []
let generation = 0
function renderSession(
  did = 'did:plc:alice',
  instance = 'https://selected.test',
) {
  const session = {
    authenticated: true as const,
    activeAccountId: did,
    sessionGeneration: `session-${++generation}`,
    account: {
      id: did,
      did: did as DID,
      handle: 'alice.test' as Handle,
      instance: instance as InstanceURL,
    },
  }
  pageData.set('current', {
    session,
    sessionGeneration: session.sessionGeneration,
  })
  return session
}
function signIn(did?: string, instance?: string) {
  profile.syncFromServer(renderSession(did, instance))
  flushSync()
}
beforeEach(() => {
  vi.stubGlobal('__VERSION__', 'test')
  vi.stubGlobal('fetch', fetch.mockReset())
  signIn()
})
afterEach(async () => {
  for (const component of mounted.splice(0))
    await unmount(component, { outro: false })
  document.body.replaceChildren()
  vi.unstubAllGlobals()
})

function card(viewer: PostView['viewer'] = { saved: false }, uri = subject) {
  return mountCard({ ...linkPost(), uri, viewer })
}
function mountCard(post: PostView) {
  const target = document.createElement('div')
  document.body.appendChild(target)
  mounted.push(
    mount(PostActions, {
      target,
      intro: false,
      props: { post, onPostRefreshed: vi.fn() },
    }),
  )
  flushSync()
  return () => {
    const button = target.querySelector<HTMLButtonElement>(
      'footer button[aria-label*="save" i]',
    )
    if (!button)
      throw new Error('expected an accessible Save action in the post footer')
    return button
  }
}
const pressed = (read: ReturnType<typeof card>) =>
  read().getAttribute('aria-pressed')
function press(read: ReturnType<typeof card>) {
  read().click()
  flushSync()
}
const writes = () =>
  fetch.mock.calls
    .filter(([, init]) => init?.method === 'POST')
    .map(([url, init]) => [
      String(url).split('.').at(-1),
      JSON.parse(String(init?.body)),
    ])
const refreshed = {
  subject,
  saveVersion: 'second',
  savedAt: '2026-10-02T12:00:00Z',
  view: { $type: 'social.coves.actor.getSaved#unavailableItem' },
}
const page = () => Response.json({ syncState: 'ready', items: [refreshed] })

it('keeps the rendered save through layout session adoption but not a replacement', () => {
  profile.syncFromServer(undefined)
  const session = renderSession()
  const button = card(saved)
  const other = card(saved, `${subject}2` as AtUri)
  profile.syncFromServer(session)
  flushSync()
  expect(button().getAttribute('aria-label')).toBe('Unsave')
  expect(pressed(other)).toBe('true')
  fetch.mockResolvedValueOnce(Response.json(observed))
  press(button)
  expect(writes()).toEqual([['delete', observed]])
  signIn()
  expect(pressed(other)).not.toBe('true')
})

async function readSavedPost() {
  fetch.mockResolvedValueOnce(
    Response.json({ posts: [{ ...linkPost(), uri: subject, viewer: saved }] }),
  )
  const post = await coves().getPost(subject)
  if (!isHydratedPost(post)) throw new Error('expected a hydrated post')
  return post
}

it('does not adopt an old tagged post read mounted after sign-in replacement', async () => {
  const pending = Promise.withResolvers<Response>()
  fetch.mockReturnValueOnce(pending.promise)
  const reading = coves().getPost(subject)
  const headers = new Headers(fetch.mock.calls[0][1]?.headers)
  expect(headers.get('X-Coves-Session-Generation')).toBe(
    profile.sessionGeneration,
  )
  signIn()
  pending.resolve(
    Response.json({ posts: [{ ...linkPost(), uri: subject, viewer: saved }] }),
  )
  const post = await reading
  if (!isHydratedPost(post)) throw new Error('expected a hydrated post')
  const button = mountCard(post)
  expect(pressed(button)).not.toBe('true')
  expect(button().getAttribute('aria-label')).toBe('Save')
  expect(writes()).toEqual([])
})

it('binds an initial post read to the validated page before the layout adopts its generation', async () => {
  const session = renderSession()
  profile.syncFromServer({ ...session, sessionGeneration: undefined })
  expect(profile.isAuthenticated).toBe(true)
  expect(profile.sessionGeneration).toBeUndefined()
  const post = await readSavedPost()
  const button = mountCard(post)
  profile.syncFromServer(session)
  flushSync()
  expect.soft(button().getAttribute('aria-label')).toBe('Unsave')
  const headers = new Headers(fetch.mock.calls[0][1]?.headers)
  expect(headers.get('X-Coves-Session-Generation')).toBe(
    session.sessionGeneration,
  )
})

it('does not resurrect an earlier post read mounted after a complete empty All check', async () => {
  const post = await readSavedPost()
  fetch
    .mockResolvedValueOnce(
      Response.json({ error: 'OutcomeUnknown' }, { status: 503 }),
    )
    .mockResolvedValueOnce(Response.json({ syncState: 'ready', items: [] }))
  const other = card(saved, `${subject}2` as AtUri)
  press(other)
  await vi.waitFor(() => {
    expect(String(fetch.mock.calls[2]?.[0])).toContain('actor.getSaved')
    expect(other().disabled).toBe(false)
    expect(other().getAttribute('aria-label')).toBe('Save')
  })
  expect(mountCard(post)().getAttribute('aria-label')).toBe('Save')
})

it('ignores a remounted deleted version but accepts a new save from a fresh post read', async () => {
  const old = { ...linkPost(), uri: subject, viewer: saved }
  const next = { subject, saveVersion: 'second' }
  fetch
    .mockResolvedValueOnce(Response.json(observed))
    .mockResolvedValueOnce(
      Response.json({
        posts: [{ ...old, viewer: { saved: true, saveVersion: 'second' } }],
      }),
    )
    .mockResolvedValueOnce(Response.json(next))
  const button = mountCard(old)
  press(button)
  await vi.waitFor(() => expect(button().disabled).toBe(false))
  expect(pressed(mountCard(old))).toBe('false')
  const post = await coves().getPost(subject)
  if (!isHydratedPost(post)) throw new Error('expected a hydrated post')
  const fresh = mountCard(post)
  expect(pressed(fresh)).toBe('true')
  press(fresh)
  expect(writes()).toEqual([
    ['delete', observed],
    ['delete', next],
  ])
})

it('shares optimism but ignores busy presses until a fresh press after confirmation', async () => {
  const create = Promise.withResolvers<Response>()
  fetch
    .mockReturnValueOnce(create.promise)
    .mockResolvedValueOnce(Response.json(observed))
  const copies = [card(), card()]
  press(copies[0])
  expect(copies.map(pressed)).toEqual(['true', 'true'])
  press(copies[1])
  expect(copies.map(pressed)).toEqual(['true', 'true'])
  expect(writes()).toEqual([['create', { subject }]])
  create.resolve(Response.json(observed))
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(copies.map(pressed)).toEqual(['true', 'true'])
  expect(writes()).toEqual([['create', { subject }]])
  press(copies[1])
  await vi.waitFor(() =>
    expect(writes()).toEqual([
      ['create', { subject }],
      ['delete', observed],
    ]),
  )
  expect(copies.map(pressed)).toEqual(['false', 'false'])
})

it('rolls back both copies on definite rejection', async () => {
  fetch.mockResolvedValueOnce(
    Response.json({ error: 'TemporarilyUnavailable' }, { status: 503 }),
  )
  const copies = [card(), card()]
  press(copies[0])
  expect(copies.map(pressed)).toEqual(['true', 'true'])
  await vi.waitFor(() =>
    expect(copies.map(pressed)).toEqual(['false', 'false']),
  )
  expect(fetch).toHaveBeenCalledTimes(1)
})

it('checks stale Unsave through page two and requires a fresh press for the new version', async () => {
  const second = Promise.withResolvers<Response>()
  fetch
    .mockResolvedValueOnce(
      Response.json({ error: 'StaleVersion' }, { status: 409 }),
    )
    .mockResolvedValueOnce(
      Response.json({
        syncState: 'ready',
        items: [
          { ...refreshed, subject: `${subject}2`, saveVersion: 'unrelated' },
        ],
        cursor: 'more',
      }),
    )
    .mockReturnValueOnce(second.promise)
    .mockResolvedValueOnce(Response.json(refreshed))
  const button = card(saved)
  press(button)
  await vi.waitFor(() =>
    expect(String(fetch.mock.calls[2]?.[0])).toMatch(
      /actor\.getSaved\?.*cursor=more/,
    ),
  )
  expect(button().getAttribute('aria-label')).toMatch(/checking save/i)
  second.resolve(page())
  await vi.waitFor(() =>
    expect(button().getAttribute('aria-label')).toMatch(/unsave/i),
  )
  expect(writes()).toEqual([['delete', observed]])
  press(button)
  expect(writes()).toEqual([
    ['delete', observed],
    ['delete', { subject, saveVersion: 'second' }],
  ])
})

it('bounds stale Unsave checks to ten pages and resumes on an explicit Checking press', async () => {
  fetch.mockResolvedValueOnce(
    Response.json({ error: 'StaleVersion' }, { status: 409 }),
  )
  for (let index = 1; index <= 10; index++) {
    fetch.mockResolvedValueOnce(
      Response.json({
        syncState: 'ready',
        items: [{ ...refreshed, subject: `${subject}-other-${index}` }],
        cursor: `page-${index}`,
      }),
    )
  }
  fetch.mockResolvedValueOnce(Response.json({ syncState: 'ready', items: [] }))
  const button = card(saved)
  press(button)
  await vi.waitFor(() => expect(button().disabled).toBe(false))
  expect(fetch).toHaveBeenCalledTimes(11)
  expect(button().getAttribute('aria-label')).toMatch(/checking save/i)
  expect(writes()).toEqual([['delete', observed]])

  press(button)
  await vi.waitFor(() => {
    expect(button().disabled).toBe(false)
    expect(button().getAttribute('aria-label')).toBe('Save')
  })
  expect(fetch).toHaveBeenCalledTimes(12)
  expect(String(fetch.mock.calls[11]?.[0])).toMatch(
    /actor\.getSaved\?.*cursor=page-10(?:&|$)/,
  )
  expect(pressed(button)).toBe('false')
  expect(writes()).toEqual([['delete', observed]])
})

it('waits for library readback after a proxy timeout without replaying the write', async () => {
  const readback = Promise.withResolvers<Response>()
  fetch
    .mockResolvedValueOnce(
      Response.json({ error: 'Gateway Timeout' }, { status: 504 }),
    )
    .mockReturnValueOnce(readback.promise)
  const button = card()
  press(button)
  await vi.waitFor(() =>
    expect(String(fetch.mock.calls[1]?.[0])).toContain('actor.getSaved'),
  )
  expect(button().getAttribute('aria-label')).toMatch(/checking save/i)
  readback.resolve(page())
  await vi.waitFor(() =>
    expect(button().getAttribute('aria-label')).toMatch(/unsave/i),
  )
  expect(pressed(button)).toBe('true')
  expect(writes()).toEqual([['create', { subject }]])
})

it.each(['session', 'account', 'instance'])(
  'discards pending and cached state after %s replacement',
  async (change) => {
    const pending = Promise.withResolvers<Response>()
    fetch.mockReturnValueOnce(pending.promise)
    const button = card()
    const cached = card(saved, `${subject}2` as AtUri)
    press(button)
    expect([button, cached].map(pressed)).toEqual(['true', 'true'])
    signIn(
      change === 'account' ? 'did:plc:bob' : undefined,
      change === 'instance' ? 'https://other.test' : undefined,
    )
    expect([button, cached].map(pressed)).not.toContain('true')
    pending.resolve(Response.json(observed))
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect([button, cached].map(pressed)).not.toContain('true')
  },
)

it('consent loss clears saved versions and fences a late check in the same session', async () => {
  const check = Promise.withResolvers<Response>()
  fetch
    .mockResolvedValueOnce(
      Response.json({ error: 'OutcomeUnknown' }, { status: 503 }),
    )
    .mockReturnValueOnce(check.promise)
    .mockResolvedValueOnce(
      Response.json({ error: 'ConsentRequired' }, { status: 403 }),
    )
  const button = card(saved)
  const cached = card(saved, `${subject}2` as AtUri)
  press(button)
  await vi.waitFor(() =>
    expect(String(fetch.mock.calls[1]?.[0])).toContain('actor.getSaved'),
  )
  press(card({ saved: false }, `${subject}3` as AtUri))
  await vi.waitFor(() => expect(pressed(cached)).not.toBe('true'))
  check.resolve(page())
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect([button, cached, card(saved)].map(pressed)).not.toContain('true')
  expect(profile.isAuthenticated).toBe(true)
})
