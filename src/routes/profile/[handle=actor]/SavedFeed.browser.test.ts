// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { get } from 'svelte/store'
import type { AtUri, CID, CommentView } from '$lib/api/coves/types'
import type { DID, Handle, InstanceURL } from '$lib/types/atproto'
import { linkPost } from '$lib/feature/post/Post.feed-card.fixture'
import { toasts } from '$lib/ui/kit/toast/toasts'

vi.mock('$app/environment', () => ({
  browser: true,
  building: false,
  dev: true,
  version: 'test',
}))
vi.mock('$env/dynamic/public', () => ({ env: {} }))
vi.mock('$app/state', () => ({
  page: { state: {}, url: new URL('http://localhost/saved') },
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
vi.mock('svelte/transition', async (original) => ({
  ...(await original<typeof import('svelte/transition')>()),
  fade: () => ({ duration: 0 }),
  scale: () => ({ duration: 0 }),
}))

const { mount, unmount, flushSync } = await import('svelte')
const { profile } = await import('$lib/app/state/auth.svelte')
const Actions = (
  await import('$lib/feature/comment/CommentActions.test-harness.svelte')
).default
const Post = (await import('$lib/feature/post/Post.svelte')).default
const fetch = vi.fn<typeof globalThis.fetch>()
let mounted: ReturnType<typeof mount> | undefined
let generation = 0
const target = document.createElement('div')
beforeEach(() => {
  toasts.set([])
  vi.stubGlobal('__VERSION__', 'test')
  vi.stubGlobal('fetch', fetch.mockReset())
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  adoptSession(`session-${++generation}`)
  document.body.appendChild(target)
})

function adoptSession(sessionGeneration: string) {
  const did = 'did:plc:alice' as DID
  profile.syncFromServer({
    authenticated: true,
    activeAccountId: did,
    sessionGeneration,
    account: {
      id: did,
      did,
      handle: 'alice.test' as Handle,
      instance: 'https://selected.test' as InstanceURL,
    },
  })
  flushSync()
}

afterEach(async () => {
  if (mounted) await unmount(mounted, { outro: false })
  mounted = undefined
  document.body.replaceChildren()
  vi.useRealTimers()
  toasts.set([])
  vi.unstubAllGlobals()
})

const root = linkPost()
const ref = { uri: root.uri, cid: root.cid }
const savedAt = '2026-10-02T12:00:00Z'
const comment: CommentView = {
  uri: 'at://did:plc:bob/social.coves.community.comment/reply' as AtUri,
  cid: 'bafyreply' as CID,
  author: { did: 'did:plc:bob' as DID, handle: 'bob.test' as Handle },
  createdAt: savedAt,
  indexedAt: savedAt,
  post: ref,
  parent: ref,
  stats: { upvotes: 0, downvotes: 0, score: 0, replyCount: 2 },
  record: {
    $type: 'social.coves.community.comment',
    content: 'A sleepy kitten',
    createdAt: savedAt,
    reply: { root: ref, parent: ref },
  },
}
const observed = { subject: root.uri, saveVersion: 'legacy' }
const post = {
  ...observed,
  savedAt,
  view: {
    $type: 'social.coves.actor.getSaved#savedPost',
    post: { ...root, viewer: { saved: true, saveVersion: 'legacy' } },
  },
}
const unavailable = {
  ...observed,
  savedAt,
  view: { $type: 'social.coves.actor.getSaved#unavailableItem' },
}
const reply = {
  subject: comment.uri,
  savedAt,
  saveVersion: 'reply',
  view: { $type: 'social.coves.actor.getSaved#savedComment', comment, root },
}
const feedPost = {
  ...root,
  uri: root.uri.replace('.post/', '.postv2/') as AtUri,
}
const confirmedPost = {
  ...post,
  subject: feedPost.uri,
  saveVersion: 'confirmed',
  view: {
    ...post.view,
    post: { ...feedPost, viewer: { saved: true, saveVersion: 'confirmed' } },
  },
}
const confirmedReply = { ...reply, saveVersion: 'confirmed' }
const lagWarning = /updating|delayed|longer than expected|take longer/i

function expectQuiet() {
  expect(target.textContent).not.toMatch(lagWarning)
  expect(get(toasts).filter((toast) => toast.type === 'warning')).toEqual([])
}

function expectSyncSpinner() {
  const spinner = target.querySelector('svg[role="status"]')
  expect(spinner).not.toBeNull()
  expect(spinner?.getAttribute('aria-label')?.trim()).toBeTruthy()
  expect(spinner?.closest('[aria-hidden="true"]')).toBeNull()
  expect(spinner?.classList.contains('animate-spin')).toBe(true)
  expect(target.textContent).not.toMatch(/syncing saves|no saves|no saved/i)
}

async function confirmCreate(kind: 'comment' | 'post') {
  const item = kind === 'comment' ? confirmedReply : confirmedPost
  fetch.mockResolvedValueOnce(
    Response.json({ subject: item.subject, saveVersion: 'confirmed' }),
  )
  if (kind === 'comment') {
    mounted = mount(Actions, {
      target,
      intro: false,
      props: {
        initialComment: { ...comment, viewer: { saved: false } },
        post: root,
      },
    })
    flushSync()
    const actions = target.querySelector<HTMLButtonElement>(
      'button[title="Actions"]',
    )
    if (!actions) throw new Error('Missing threaded comment actions')
    actions.click()
    const menu = await vi.waitFor(() => {
      const menu = button(/^share$/i, document.body).closest('.portal-mount')
      expect(menu).not.toBeNull()
      return menu
    })
    if (!menu) throw new Error('Missing comment menu')
    button(/^save$/i, menu).click()
  } else {
    mounted = mount(Post, {
      target,
      intro: false,
      props: { post: feedPost, view: 'cozy' },
    })
    flushSync()
    button(/^save$/i).click()
  }
  await vi.waitFor(() => {
    expect(String(fetch.mock.calls[0]?.[0])).toContain('bookmark.create')
    expect(JSON.parse(String(fetch.mock.calls[0][1]?.body))).toEqual({
      subject: item.subject,
    })
  })
  // Resolve the write before navigating away from its source component.
  await vi.advanceTimersByTimeAsync(0)
  flushSync()
  await unmount(mounted, { outro: false })
  mounted = undefined
  target.replaceChildren()
  return item
}

function page(
  items: unknown[],
  cursor?: string,
  syncState = 'ready',
  reason?: string,
) {
  return Response.json({ items, cursor, syncState, reason })
}
async function open(filter: 'all' | 'comments' | 'posts' = 'all') {
  const { default: SavedFeed } =
    await vi.importActual<typeof import('./SavedFeed.svelte')>(
      './SavedFeed.svelte',
    )
  if (mounted) await unmount(mounted, { outro: false })
  mounted = mount(SavedFeed, { target, intro: false, props: { filter } })
  flushSync()
}
function button(label: RegExp, scope: ParentNode = target) {
  const match = [...scope.querySelectorAll('button')].find((b) =>
    label.test(b.getAttribute('aria-label') ?? b.textContent.trim()),
  )
  if (!match) throw new Error(`Missing button ${label}`)
  return match
}

it.each(['profile', 'threaded'] as const)(
  'puts direct Actions, Share, Save buttons in order on a live %s comment and saves the comment rather than its parent',
  async (surface) => {
    const liveComment = { ...comment, viewer: { saved: false } }
    fetch.mockResolvedValueOnce(
      Response.json({ subject: comment.uri, saveVersion: 'direct' }),
    )
    if (surface === 'profile') {
      const ProfileComment = (await import('./ProfileComment.svelte')).default
      mounted = mount(ProfileComment, {
        target,
        intro: false,
        props: { comment: liveComment, parent: root },
      })
    } else {
      const Comment = (await import('$lib/feature/comment/Comment.svelte'))
        .default
      const { buildCommentsTree } =
        await import('$lib/feature/comment/comments.svelte')
      const [node] = buildCommentsTree([{ comment: liveComment, replies: [] }])
      if (!node) throw new Error('Missing live comment node')
      mounted = mount(Comment, {
        target,
        intro: false,
        props: { node, postRef: ref, post: root },
      })
    }
    flushSync()

    expect(target.textContent).toContain('A sleepy kitten')
    expect(fetch).not.toHaveBeenCalled()
    const directButtons = [...target.querySelectorAll('button')]
    expect
      .soft(directButtons.slice(-3).map((button) => button.title))
      .toEqual(['Actions', 'Share', 'Save'])
    expect(document.querySelector('.portal-mount')).toBeNull()
    const save = directButtons.find((button) => button.title === 'Save')
    expect(
      save,
      'Save is directly available without opening Actions',
    ).toBeDefined()
    if (!save) throw new Error('Missing direct comment Save button')
    save.click()

    await vi.waitFor(() => {
      expect(String(fetch.mock.calls[0]?.[0])).toContain('bookmark.create')
      expect(JSON.parse(String(fetch.mock.calls[0][1]?.body))).toEqual({
        subject: comment.uri,
      })
    })
  },
)

it('shows a ready empty library with a heading and separate description', async () => {
  fetch.mockResolvedValueOnce(page([]))
  await open()
  await vi.waitFor(() => {
    expect(
      target
        .querySelector('h1, h2, h3, h4, h5, h6, [role="heading"]')
        ?.textContent?.trim(),
    ).toBe('No saves yet')
    expect(
      [...target.querySelectorAll('p')].map((paragraph) =>
        paragraph.textContent?.trim(),
      ),
    ).toContain('Save a post or comment to find it here.')
  })
})

it('shows a filtered empty heading when saved posts but no comments exist', async () => {
  fetch.mockResolvedValueOnce(page([])).mockResolvedValueOnce(page([post]))
  await open('comments')
  await vi.waitFor(() =>
    expect(
      target
        .querySelector('h1, h2, h3, h4, h5, h6, [role="heading"]')
        ?.textContent?.trim(),
    ).toBe('No saved comments'),
  )
})

it('shows valid invalid-records saves with a dismissible partial-import notice and no automatic retries', async () => {
  vi.useFakeTimers()
  fetch.mockImplementation(async () =>
    page([post], undefined, 'ready', 'invalid-records'),
  )
  await open()
  await vi.advanceTimersByTimeAsync(0)
  flushSync()
  expect(target.textContent).toContain('nap time')
  expect.soft(target.textContent).toContain('Some saves couldn’t be imported.')
  await vi.advanceTimersByTimeAsync(180_000)
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(button(/^dismiss$/i).disabled).toBe(false)
})

it('keeps the invalid-records notice dismissed across remount and filter changes until session replacement', async () => {
  vi.useFakeTimers()
  fetch.mockImplementation(async () =>
    page([reply], undefined, 'ready', 'invalid-records'),
  )
  await open()
  await vi.advanceTimersByTimeAsync(0)
  button(/^dismiss$/i).click()
  flushSync()
  expect(target.textContent).not.toContain('Some saves couldn’t be imported.')
  for (const filter of ['all', 'comments'] as const) {
    await open(filter)
    await vi.advanceTimersByTimeAsync(0)
    flushSync()
    expect(target.textContent).toContain('A sleepy kitten')
    expect(target.textContent).not.toContain('Some saves couldn’t be imported.')
  }
  adoptSession(`replacement-${generation}`)
  await vi.advanceTimersByTimeAsync(0)
  flushSync()
  expect(target.textContent).toContain('Some saves couldn’t be imported.')
  expect(button(/^dismiss$/i).disabled).toBe(false)
})

it('never describes an empty invalid-records library as unsaved, even after dismissing the notice', async () => {
  vi.useFakeTimers()
  fetch.mockImplementation(async () =>
    page([], undefined, 'ready', 'invalid-records'),
  )
  await open()
  await vi.advanceTimersByTimeAsync(0)
  flushSync()
  expect.soft(target.textContent).not.toMatch(/no saves yet|haven['’]t saved/i)
  expect.soft(target.textContent).toContain('Some saves couldn’t be imported.')
  button(/^dismiss$/i).click()
  flushSync()
  expect(target.textContent).not.toContain('Some saves couldn’t be imported.')
  expect(target.textContent).not.toMatch(/no saves yet|haven['’]t saved/i)
  await open('comments')
  await vi.advanceTimersByTimeAsync(0)
  flushSync()
  expect(target.textContent).not.toMatch(/no saves yet|haven['’]t saved/i)
  expect(target.textContent).not.toContain('Some saves couldn’t be imported.')
})

it.each([
  ['comment', 'all'],
  ['post', 'all'],
  ['comment', 'comments'],
  ['post', 'posts'],
  ['comment', 'posts'],
  ['post', 'comments'],
] as const)(
  'shows a confirmed %s immediately in %s despite a ready empty index, then quietly catches up without duplicates',
  async (kind, filter) => {
    vi.useFakeTimers()
    const item = await confirmCreate(kind)
    let caughtUp = false
    fetch.mockImplementation(async (url) => {
      const selected = new URL(String(url), location.origin).searchParams.get(
        'filter',
      )
      const matches = !selected || selected === 'all' || selected === `${kind}s`
      return page(caughtUp && matches ? [item] : [])
    })
    await open(filter)
    await vi.waitFor(() => expect(fetch.mock.calls.length).toBeGreaterThan(1))
    await vi.advanceTimersByTimeAsync(0)
    flushSync()
    const matches = filter === 'all' || filter === `${kind}s`
    const rows = () =>
      kind === 'comment'
        ? target.querySelectorAll('a[href*="/comment/bob.test/reply"]')
        : target.querySelectorAll(`[data-post-uri="${feedPost.uri}"]`)
    expect.soft(rows()).toHaveLength(matches ? 1 : 0)
    expectQuiet()
    if (matches)
      expect(target.textContent).not.toMatch(/no saves|nothing saved|no saved/i)

    const readsBeforeCatchUp = fetch.mock.calls.length
    caughtUp = true
    await vi.advanceTimersByTimeAsync(4_000)
    flushSync()
    expect(fetch.mock.calls.length).toBeGreaterThan(readsBeforeCatchUp)
    expect(rows()).toHaveLength(matches ? 1 : 0)
    expectQuiet()
    expect(
      fetch.mock.calls.filter(([, init]) => init?.method === 'POST'),
    ).toHaveLength(1)
  },
)

it('replaces a confirmed comment with the unavailable row when the index catches up', async () => {
  vi.useFakeTimers()
  const item = await confirmCreate('comment')
  fetch
    .mockResolvedValueOnce(page([], undefined, 'delayed'))
    .mockResolvedValueOnce(page([{ ...item, view: unavailable.view }]))
  await open()
  await vi.advanceTimersByTimeAsync(0)
  expect(target.textContent).toContain('A sleepy kitten')
  expectQuiet()
  await vi.advanceTimersByTimeAsync(4_000)
  expect(target.textContent).not.toContain('A sleepy kitten')
  expect(target.textContent).toMatch(/unavailable/i)
  expectQuiet()
})

it.each([
  ['comment', 'all'],
  ['comment', 'comments'],
  ['post', 'all'],
  ['post', 'posts'],
] as const)(
  'shows a confirmed %s in %s quietly during syncing and dedupes on automatic catchup',
  async (kind, filter) => {
    vi.useFakeTimers()
    const item = structuredClone(await confirmCreate(kind))
    const record =
      'comment' in item.view ? item.view.comment.record : item.view.post.record
    if (!record) throw new Error('Expected a hydrated save')
    record.content = 'Indexed kitten'
    fetch
      .mockResolvedValueOnce(page([post], undefined, 'syncing'))
      .mockImplementation(async () => page([item]))
    await open(filter)
    await vi.advanceTimersByTimeAsync(0)
    flushSync()
    const rows = () =>
      kind === 'comment'
        ? target.querySelectorAll('a[href*="/comment/bob.test/reply"]')
        : target.querySelectorAll(`[data-post-uri="${feedPost.uri}"]`)
    expect.soft(rows()).toHaveLength(1)
    expect.soft(target.textContent).not.toMatch(/syncing saves/i)
    expect.soft(target.querySelector('svg[role="status"]')).toBeNull()
    expect
      .soft(
        [...target.querySelectorAll('button')].some((b) =>
          /^refresh$/i.test(b.textContent.trim()),
        ),
      )
      .toBe(false)
    expect
      .soft(target.querySelector(`[data-post-uri="${root.uri}"]`))
      .toBeNull()
    expectQuiet()

    await vi.advanceTimersByTimeAsync(4_000)
    flushSync()
    expect(rows()).toHaveLength(1)
    expect(target.textContent).toContain('Indexed kitten')
    expectQuiet()
    const settledReads = fetch.mock.calls.length
    await vi.advanceTimersByTimeAsync(180_000)
    expect(fetch).toHaveBeenCalledTimes(settledReads)
  },
)

it.each(['empty', 'comment', 'post'] as const)(
  'uses an accessible spinner without a false empty state for %s syncing with no matching local row',
  async (kind) => {
    vi.useFakeTimers()
    if (kind !== 'empty') await confirmCreate(kind)
    fetch.mockImplementation(async () => page([], undefined, 'syncing'))
    await open(
      kind === 'comment' ? 'posts' : kind === 'post' ? 'comments' : 'all',
    )
    await vi.advanceTimersByTimeAsync(0)
    flushSync()
    expectSyncSpinner()
    expect(target.textContent).not.toContain('A sleepy kitten')
    expect(target.textContent).not.toContain('nap time')
  },
)

it.each(['syncing', 'failed'] as const)(
  'never shows stale server rows while getSaved is %s',
  async (syncState) => {
    vi.useFakeTimers()
    fetch.mockResolvedValueOnce(page([post], 'old-page'))
    await open()
    await vi.advanceTimersByTimeAsync(0)
    flushSync()
    expect(target.textContent).toContain('nap time')

    fetch.mockResolvedValueOnce(page([post], undefined, syncState))
    button(/load more/i).click()
    await vi.advanceTimersByTimeAsync(0)
    flushSync()
    expect(target.textContent).not.toContain('nap time')
    expect(target.querySelector(`[data-post-uri="${root.uri}"]`)).toBeNull()
    if (syncState === 'syncing') {
      fetch.mockResolvedValueOnce(page([reply]))
      await vi.advanceTimersByTimeAsync(4_000)
      flushSync()
      expect(String(fetch.mock.calls.at(-1)?.[0])).not.toContain('cursor=')
      expect(target.textContent).toContain('A sleepy kitten')
      expect(target.querySelector(`[data-post-uri="${root.uri}"]`)).toBeNull()
    }
  },
)

it('hides confirmed local content when syncing fails', async () => {
  vi.useFakeTimers()
  await confirmCreate('comment')
  fetch.mockImplementation(async () => page([], undefined, 'failed'))
  await open()
  await vi.advanceTimersByTimeAsync(0)
  flushSync()
  expect(target.textContent).toMatch(/could not sync/i)
  expect(target.textContent).not.toContain('A sleepy kitten')
  expect(target.querySelector('a[href*="/comment/bob.test/reply"]')).toBeNull()
})

it('replaces hydrated content with unavailable after a stale Unsave finds a newer save version', async () => {
  vi.useFakeTimers()
  fetch
    .mockResolvedValueOnce(page([post]))
    .mockResolvedValueOnce(
      Response.json({ error: 'StaleVersion' }, { status: 409 }),
    )
    .mockResolvedValueOnce(page([{ ...unavailable, saveVersion: 'newer' }]))
  await open()
  await vi.waitFor(() => expect(target.textContent).toContain('nap time'))
  button(/^unsave$/i).click()
  await vi.waitFor(() => {
    expect(String(fetch.mock.calls[1]?.[0])).toContain('bookmark.delete')
    expect(String(fetch.mock.calls[2]?.[0])).toContain('actor.getSaved')
  })
  await vi.advanceTimersByTimeAsync(0)
  flushSync()

  expect.soft(target.textContent).toMatch(/unavailable/i)
  expect.soft(target.textContent).not.toContain('nap time')
  expect.soft(target.querySelectorAll('a, button')).toHaveLength(1)
  expect(button(/^unsave$/i).disabled).toBe(false)
})

it('keeps a confirmed deletion removed when a delayed old version arrives after 61 seconds', async () => {
  vi.useFakeTimers()
  fetch.mockResolvedValueOnce(page([post]))
  await open()
  await vi.waitFor(() => expect(target.textContent).toContain('nap time'))
  fetch.mockResolvedValueOnce(Response.json(observed))
  button(/^unsave$/i).click()
  await vi.advanceTimersByTimeAsync(0)
  flushSync()
  expect(target.textContent).not.toContain('nap time')

  const stale = Promise.withResolvers<Response>()
  fetch.mockReturnValueOnce(stale.promise)
  fetch.mockImplementation(async () => page([post], undefined, 'delayed'))
  await open()
  await vi.advanceTimersByTimeAsync(61_000)
  stale.resolve(page([post], undefined, 'delayed'))
  await vi.advanceTimersByTimeAsync(0)
  flushSync()

  expect(target.textContent).not.toContain('nap time')
  expect(target.querySelector(`[data-post-uri="${root.uri}"]`)).toBeNull()
})

it('automatically shows the imported post and stops polling once syncing finishes', async () => {
  vi.useFakeTimers()
  fetch
    .mockResolvedValueOnce(page([], undefined, 'syncing'))
    .mockImplementation(async () => page([post]))
  await open()
  await vi.advanceTimersByTimeAsync(0)
  flushSync()
  expectSyncSpinner()

  await vi.advanceTimersByTimeAsync(180_000)
  expect(target.textContent).toContain('nap time')
  expect(target.textContent).not.toMatch(/syncing|importing/i)
  expect(fetch).toHaveBeenCalledTimes(2)
})

it.each(['empty', 'comment'] as const)(
  'stops polling a persistently syncing %s library but still allows manual Refresh',
  async (kind) => {
    vi.useFakeTimers()
    const item = kind === 'comment' ? await confirmCreate('comment') : post
    fetch.mockImplementation(async () => page([], undefined, 'syncing'))
    await open()
    await vi.advanceTimersByTimeAsync(120_000)
    const settledReads = fetch.mock.calls.length
    expect.soft(settledReads).toBeGreaterThan(1)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(fetch).toHaveBeenCalledTimes(settledReads)

    if (kind === 'comment')
      expect(target.textContent).toContain('A sleepy kitten')
    fetch.mockResolvedValueOnce(page([item]))
    button(/^refresh$/i).click()
    await vi.advanceTimersByTimeAsync(0)
    expect(fetch).toHaveBeenCalledTimes(settledReads + 1)
    expect(target.textContent).toContain(
      kind === 'comment' ? 'A sleepy kitten' : 'nap time',
    )
  },
)

it('quietly retries a briefly delayed empty library without a confirmed local save', async () => {
  vi.useFakeTimers()
  let caughtUp = false
  fetch.mockImplementation(async () =>
    page([], undefined, caughtUp ? 'ready' : 'delayed'),
  )
  await open()
  await vi.advanceTimersByTimeAsync(0)
  flushSync()
  expectQuiet()
  caughtUp = true
  await vi.advanceTimersByTimeAsync(4_000)
  flushSync()
  expect(fetch.mock.calls.length).toBeGreaterThan(1)
  expect(target.textContent).toMatch(/no saves|nothing saved|no saved/i)
  expectQuiet()
})

it('keeps a confirmed removal hidden while an old Saved read completes', async () => {
  vi.useFakeTimers()
  fetch.mockResolvedValueOnce(page([post]))
  await open()
  await vi.waitFor(() => expect(target.textContent).toContain('nap time'))
  fetch.mockResolvedValueOnce(Response.json(observed))
  button(/^unsave$/i).click()
  await vi.waitFor(() =>
    expect(String(fetch.mock.calls[1]?.[0])).toContain('bookmark.delete'),
  )
  await vi.advanceTimersByTimeAsync(0)
  flushSync()
  expect(target.textContent).not.toContain('nap time')

  const stale = Promise.withResolvers<Response>()
  fetch.mockReturnValueOnce(stale.promise)
  fetch.mockImplementation(async () => page([post]))
  await open()
  await vi.waitFor(() => expect(fetch.mock.calls.length).toBeGreaterThan(2))
  stale.resolve(page([post]))
  await vi.advanceTimersByTimeAsync(0)
  flushSync()
  expect(target.textContent).not.toContain('nap time')
  expectQuiet()
  await vi.advanceTimersByTimeAsync(4_000)
  flushSync()
  expect(target.textContent).not.toContain('nap time')
  expect(
    fetch.mock.calls.filter(([, init]) => init?.method === 'POST'),
  ).toHaveLength(1)
})

it('drops confirmed private rows and cancels quiet retries on session replacement', async () => {
  vi.useFakeTimers()
  await confirmCreate('comment')
  fetch.mockImplementation(async () => page([]))
  await open()
  await vi.advanceTimersByTimeAsync(0)
  expect(target.textContent).toContain('A sleepy kitten')
  adoptSession('replacement')
  expect(target.textContent).not.toContain('A sleepy kitten')
  await vi.advanceTimersByTimeAsync(4_000)
  expect(target.textContent).toMatch(/no saves yet/i)
  expect(fetch).toHaveBeenCalledTimes(3)
})

it('waits for the layout to adopt the validated generation before reading Saved on reload', async () => {
  // Only the profile survives in localStorage, not the session generation.
  const cached = profile.current
  profile.syncFromServer(undefined)
  profile.meta.profiles = [cached]
  profile.meta.profile = cached.id
  expect(profile.isAuthenticated).toBe(true)
  expect(profile.sessionGeneration).toBeUndefined()
  fetch.mockImplementation(async (_, init) =>
    new Headers(init?.headers).get('X-Coves-Session-Generation') === 'validated'
      ? page([post])
      : Response.json({ error: 'SessionChanged' }, { status: 409 }),
  )

  await open()
  expect(fetch).not.toHaveBeenCalled()
  adoptSession('validated')
  await vi.waitFor(() => expect(target.textContent).toContain('nap time'))
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(String(fetch.mock.calls[0][0])).toContain('actor.getSaved')
})

it('appends comments with root context and carries the selected filter through pagination', async () => {
  fetch
    .mockResolvedValueOnce(page([reply], 'next'))
    .mockResolvedValueOnce(
      page([{ ...unavailable, subject: `${comment.uri}2` }]),
    )
  await open('comments')
  await vi.waitFor(() =>
    expect(target.textContent).toContain('A sleepy kitten'),
  )
  expect(
    target.querySelector(
      'a[href*="/post/mayalin.coves.social/naptime/comment/bob.test/reply"]',
    ),
  ).not.toBeNull()
  button(/load more|show more|next/i).click()
  await vi.waitFor(() => expect(target.textContent).toMatch(/unavailable/i))
  expect(target.textContent).toContain('A sleepy kitten')
  const params = fetch.mock.calls.map(
    ([url]) => new URL(String(url), location.origin).searchParams,
  )
  expect(params.map((p) => [p.get('filter'), p.get('cursor')])).toEqual([
    ['comments', null],
    ['comments', 'next'],
  ])
})

it('conceals an unlabelled comment behind its sensitive root warning', async () => {
  const record = {
    ...root.record,
    labels: {
      $type: 'com.atproto.label.defs#selfLabels',
      values: [{ val: 'nsfw' }],
    },
  }
  fetch.mockResolvedValueOnce(
    page([{ ...reply, view: { ...reply.view, root: { ...root, record } } }]),
  )
  await open()
  await vi.waitFor(() => expect(target.textContent).toMatch(/sensitive|nsfw/i))
  expect(target.textContent).not.toContain('A sleepy kitten')
  button(/show|reveal/i).click()
  await vi.waitFor(() =>
    expect(target.textContent).toContain('A sleepy kitten'),
  )
})

it('rechecks a legacy post on return and offers only Unsave when unavailable', async () => {
  vi.useFakeTimers()
  fetch
    .mockResolvedValueOnce(page([post]))
    .mockResolvedValueOnce(page([unavailable]))
    .mockResolvedValueOnce(Response.json(observed))
  await open()
  await vi.waitFor(() => expect(target.textContent).toContain('nap time'))
  await open()
  await vi.waitFor(() => expect(target.textContent).toMatch(/unavailable/i))
  expect(target.textContent).not.toContain('nap time')
  expect(target.querySelectorAll('a, button')).toHaveLength(1)
  button(/unsave/i).click()
  await vi.waitFor(() =>
    expect(String(fetch.mock.calls[2]?.[0])).toContain('bookmark.delete'),
  )
  expect(JSON.parse(String(fetch.mock.calls[2][1]?.body))).toEqual(observed)
  await vi.waitFor(() => expect(target.textContent).not.toMatch(/unavailable/i))

  // A fresh but lagging index must not resurrect that version or hide a newer save.
  fetch.mockImplementation(async () =>
    page([unavailable], undefined, 'delayed'),
  )
  await open()
  await vi.advanceTimersByTimeAsync(0)
  flushSync()
  expect.soft(target.textContent).not.toMatch(lagWarning)
  await vi.advanceTimersByTimeAsync(4_000)
  flushSync()
  expect(target.textContent).toMatch(/updating|delayed/i)
  expect(target.textContent).not.toMatch(/unavailable/i)
  fetch.mockImplementation(async () =>
    page([{ ...unavailable, saveVersion: 'newer' }]),
  )
  await open()
  await vi.waitFor(() => expect(target.textContent).toMatch(/unavailable/i))
})

it.each([
  ['ready', /no saves|nothing saved|no saved/i],
  ['delayed', /updating|delayed/i],
  ['failed', /failed|could not|couldn’t|couldn't/i],
] as const)(
  'distinguishes %s when the index returns no rows',
  async (state, message) => {
    vi.useFakeTimers()
    fetch.mockImplementation(async () => page([], undefined, state))
    await open()
    if (state === 'delayed') {
      await vi.advanceTimersByTimeAsync(0)
      flushSync()
      expect.soft(target.textContent).not.toMatch(lagWarning)
      await vi.advanceTimersByTimeAsync(4_000)
      flushSync()
      // Stop after a small retry budget; a persistent lag is actionable.
      expect(fetch.mock.calls.length).toBeGreaterThan(1)
      expect(fetch.mock.calls.length).toBeLessThanOrEqual(4)
      expect(target.textContent).toMatch(message)
      const settledReads = fetch.mock.calls.length
      await vi.advanceTimersByTimeAsync(10_000)
      expect(fetch).toHaveBeenCalledTimes(settledReads)
    }
    await vi.waitFor(() => expect(target.textContent).toMatch(message))
    if (state !== 'ready')
      expect(target.textContent).not.toMatch(/no saves|nothing saved|no saved/i)
  },
)

it('explains unsupported providers without prompting for another login', async () => {
  fetch.mockResolvedValueOnce(
    Response.json({ error: 'UnsupportedProvider' }, { status: 403 }),
  )
  await open()
  await vi.waitFor(() =>
    expect(target.textContent).toMatch(
      /not support|doesn.t support|unsupported/i,
    ),
  )
  expect(target.querySelector('a[href^="/login"]')).toBeNull()
})

it('clears private rows on permission loss and directs the same account to ordinary sign-in', async () => {
  fetch
    .mockResolvedValueOnce(page([post], 'more'))
    .mockResolvedValueOnce(
      Response.json({ error: 'ConsentRequired' }, { status: 403 }),
    )
  await open()
  await vi.waitFor(() => expect(target.textContent).toContain('nap time'))
  button(/load more|show more|next/i).click()
  await vi.waitFor(() =>
    expect(target.textContent).toMatch(/same account|alice.test/i),
  )
  expect(target.textContent).not.toContain('nap time')
  expect(target.querySelector('a[href^="/login"]')?.getAttribute('href')).toBe(
    '/login?redirect=%2Fsaved',
  )
  expect(profile.isAuthenticated).toBe(true)
})
