// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CovesClient } from '$lib/api/coves/client'
import type {
  AtUri,
  CID,
  FeedViewPost,
  ModerationSubjectState,
  PostView,
} from '$lib/api/coves/types'
import type { DID, Handle } from '$lib/types/atproto'
import english from '$lib/app/state/i18n/en.json'
import { modals } from '$lib/feature/moderation/moderation.svelte'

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
    url: new URL('http://localhost/c/community.test/post/author.test/one'),
  },
}))
vi.mock('$app/navigation', () => ({
  goto: vi.fn().mockResolvedValue(undefined),
  invalidateAll: vi.fn().mockResolvedValue(undefined),
  pushState: vi.fn(),
  replaceState: vi.fn(),
}))
const profile = vi.hoisted(() => ({
  isAuthenticated: true,
  meta: { profile: 'reader' },
  current: {
    type: 'authenticated',
    did: 'did:plc:reader',
    handle: 'reader.test',
    jwt: 'authenticated',
  },
}))
vi.mock('$lib/app/state/auth.svelte', () => ({ profile }))
const apiMocks = vi.hoisted(() => ({
  getPost: vi.fn<CovesClient['getPost']>(),
}))
vi.mock('$lib/api/client.svelte', () => ({
  coves: () => ({ getPost: apiMocks.getPost }),
}))
const toast = vi.hoisted(() => vi.fn())
vi.mock('$lib/ui/kit', async (importOriginal) => ({
  ...(await importOriginal<typeof import('$lib/ui/kit')>()),
  toast,
}))
const svelteClientEntry = async (subpath: string): Promise<unknown> => {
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
}))

const middleUri =
  'at://did:plc:author/social.coves.community.postv2/p1' as AtUri
const community = {
  did: 'did:plc:community' as DID,
  handle: 'community.test' as Handle,
  name: 'garden',
  displayName: 'The Garden Club',
}

function livePost(rkey: string, title: string, body: string): PostView {
  return {
    uri:
      rkey === 'middle'
        ? middleUri
        : (`at://did:plc:${rkey}/social.coves.community.post/${rkey}` as AtUri),
    cid: (rkey === 'middle' ? 'bafy-onscreen' : `bafy${rkey}`) as CID,
    rkey,
    indexedAt: '2026-10-01T00:00:00Z',
    createdAt: '2026-10-01T00:00:00Z',
    author: {
      did: (rkey === 'middle' ? 'did:plc:author' : `did:plc:${rkey}`) as DID,
      handle: `${rkey}.test` as Handle,
    },
    community,
    record: {
      $type: 'social.coves.community.post',
      author: (rkey === 'middle' ? 'did:plc:author' : `did:plc:${rkey}`) as DID,
      community: 'did:plc:community' as DID,
      title,
      content: body,
      createdAt: '2026-10-01T00:00:00Z',
    },
    embed: {
      $type: 'social.coves.embed.external#view',
      external: {
        uri: `https://${rkey}.example.test/story`,
        title: `${rkey} external story`,
      },
    },
    viewer: {
      saved: false,
      moderation: rkey === 'middle' ? ['remove', 'label'] : [],
    },
  }
}

function initialPosts(
  moderation: string[] = ['remove', 'label'],
  saved = false,
): FeedViewPost[] {
  return [
    { post: livePost('first', 'First visible title', 'First visible body') },
    {
      post: {
        ...livePost('middle', 'Middle visible title', 'Middle visible body'),
        viewer: { saved, moderation },
      },
    },
    { post: livePost('last', 'Last visible title', 'Last visible body') },
  ]
}

const labelledState: ModerationSubjectState = {
  subject: middleUri,
  currentSubject: { uri: middleUri, cid: 'bafy-current' as CID },
  version: 'v1',
  recordState: 'present',
  moderation: { state: 'clear', contentLabels: [{ value: 'nsfw' }] },
}

const labelTranslations = (
  english.moderation.adminAction as typeof english.moderation.adminAction & {
    label?: {
      menu?: string
      post?: { applied?: string; unchanged?: string; refreshFailed?: string }
    }
  }
).label

function labelCopy(
  key: 'menu' | 'applied' | 'unchanged' | 'refreshFailed',
): string {
  const value =
    key === 'menu' ? labelTranslations?.menu : labelTranslations?.post?.[key]
  expect(
    value,
    `en.json moderation.adminAction.label.${key === 'menu' ? '' : 'post.'}${key}`,
  ).toEqual(expect.any(String))
  return value as string
}

let target: HTMLDivElement
let client: typeof import('svelte')
let mounted: ReturnType<(typeof import('svelte'))['mount']> | undefined
let previousView: 'cozy' | 'compact'
let previousBlur: boolean

beforeEach(async () => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  apiMocks.getPost.mockReset()
  toast.mockReset()
  const { settings } = await import('$lib/app/state/settings.svelte')
  previousView = settings.view
  previousBlur = settings.nsfwBlur
  settings.view = 'cozy'
  settings.nsfwBlur = true
  client = await import('svelte')
  target = document.createElement('div')
  document.body.appendChild(target)
}, 30_000)

afterEach(async () => {
  const component = mounted
  mounted = undefined
  if (component) await client.unmount(component, { outro: false })
  target.remove()
  const { settings } = await import('$lib/app/state/settings.svelte')
  settings.view = previousView
  settings.nsfwBlur = previousBlur
  const { feeds } = await import('$lib/feature/feeds/feed.svelte')
  feeds.clear()
  const { unavailablePosts } = await import('./unavailable-posts.svelte')
  unavailablePosts.clear()
  modals.adminAction = { open: false, request: undefined }
  vi.unstubAllGlobals()
})

async function mountFeed(moderation?: string[], saved?: boolean) {
  const Harness = (await import('./feed/PostFeed.test-harness.svelte')).default
  mounted = client.mount(Harness, {
    target,
    intro: false,
    props: { initialPosts: initialPosts(moderation, saved) },
  })
  client.flushSync()
  for (const [uri, title] of [
    [
      'at://did:plc:first/social.coves.community.post/first',
      'First visible title',
    ],
    [middleUri, 'Middle visible title'],
    [
      'at://did:plc:last/social.coves.community.post/last',
      'Last visible title',
    ],
  ])
    expect(postSlot(uri).textContent).toContain(title)
  return mounted as typeof mounted & { currentPosts(): PostView[] }
}

function postSlot(uri: string): HTMLLIElement {
  const slot = [
    ...target.querySelectorAll<HTMLLIElement>('li[data-post-uri]'),
  ].find((row) => row.dataset.postUri === uri)
  if (!slot) throw new Error(`Missing post slot ${uri}`)
  return slot
}

function middleSlot(): HTMLLIElement {
  return postSlot(middleUri)
}

function menuItems(): HTMLButtonElement[] {
  return [
    ...document.body.querySelectorAll<HTMLButtonElement>(
      '.portal-mount button[role="menuitem"]',
    ),
  ]
}

async function openMenu(): Promise<void> {
  expect(english.post.actions.more.label).toEqual(expect.any(String))
  const trigger = middleSlot().querySelector<HTMLButtonElement>(
    `button[title="${english.post.actions.more.label}"]`,
  )
  if (!trigger) throw new Error('Missing post actions menu trigger')
  trigger.click()
  await vi.waitFor(() => {
    client.flushSync()
    expect(menuItems().map((button) => button.textContent?.trim())).toContain(
      english.post.actions.more.reportPost,
    )
  })
}

async function chooseLabel() {
  await openMenu()
  const label = menuItems().find(
    (button) => button.textContent?.trim() === labelCopy('menu'),
  )
  expect(label, 'authorized post has a Mark NSFW menu item').toBeDefined()
  label?.click()
  client.flushSync()
  const request = modals.adminAction.request
  expect(request, 'Mark NSFW opens an admin action request').toBeDefined()
  if (!request) throw new Error('Missing label request')
  expect(request.mode).toBe('label')
  await vi.waitFor(() => {
    client.flushSync()
    expect(menuItems()).toEqual([])
  })
  return request
}

function expectConcealedMiddle(): void {
  expect(english.post.sensitive.label).toEqual(expect.any(String))
  expect(english.post.sensitive.show).toEqual(expect.any(String))
  const banner = middleSlot().querySelector<HTMLButtonElement>(
    `button[aria-label="${english.post.sensitive.show}"]`,
  )
  expect(banner?.textContent).toContain(english.post.sensitive.label)
  expect(banner?.getAttribute('aria-expanded')).toBe('false')
  expect(middleSlot().textContent).not.toContain('Middle visible body')
  expect(middleSlot().textContent).not.toContain(
    english.post.unavailable.moderated,
  )
}

describe('marking a post NSFW in a three-post feed (component level)', () => {
  it.each([
    {
      case: 'L4: label permission',
      moderation: ['remove', 'label'],
      showsLabel: true,
    },
    {
      case: 'L5: retract-label permission',
      moderation: ['remove', 'retract-label'],
      showsLabel: false,
    },
  ])(
    '$case offers Remove and only offers Mark NSFW with label permission',
    async ({ moderation, showsLabel }) => {
      await mountFeed(moderation)
      await openMenu()
      const labels = menuItems().map((button) => button.textContent?.trim())
      expect(english.moderation.adminAction.remove.menu).toEqual(
        expect.any(String),
      )
      expect(labels).toContain(english.moderation.adminAction.remove.menu)
      if (!showsLabel) {
        expect(labels).not.toContain(labelCopy('menu'))
        return
      }
      expect(labels).toContain(labelCopy('menu'))
      const label = menuItems().find(
        (button) => button.textContent?.trim() === labelCopy('menu'),
      )
      label?.click()
      client.flushSync()
      expect(modals.adminAction.open).toBe(true)
      expect(modals.adminAction.request?.mode).toBe('label')
      expect(modals.adminAction.request?.subject).toEqual({
        kind: 'post',
        uri: 'at://did:plc:author/social.coves.community.postv2/p1',
        cid: 'bafy-onscreen',
      })
    },
  )

  it('L6: Applied re-reads only the middle post and conceals the labelled live result', async () => {
    const harness = await mountFeed()
    const labelledPost: PostView = {
      ...livePost('middle', 'Middle visible title', 'Middle visible body'),
      moderation: labelledState.moderation,
      viewer: { saved: false, moderation: ['remove', 'retract-label'] },
    }
    apiMocks.getPost.mockResolvedValueOnce(labelledPost)
    const request = await chooseLabel()
    const item = await request.refresh(request.subject)
    expect(apiMocks.getPost).toHaveBeenCalledWith(middleUri)
    expect(item).toEqual({ kind: 'live', post: labelledPost })
    request.onSettled({
      code: 'Applied',
      item,
      result: { outcome: 'applied', state: labelledState },
    })
    client.flushSync()

    expectConcealedMiddle()
    expect(harness.currentPosts()[1]).toEqual(labelledPost)
    for (const [uri, title, body] of [
      [
        'at://did:plc:first/social.coves.community.post/first',
        'First visible title',
        'First visible body',
      ],
      [
        'at://did:plc:last/social.coves.community.post/last',
        'Last visible title',
        'Last visible body',
      ],
    ]) {
      const slot = postSlot(uri)
      expect(slot.textContent).toContain(title)
      expect(slot.textContent).toContain(body)
      expect(slot.textContent).not.toContain(english.post.sensitive.label)
    }
    await openMenu()
    expect(
      menuItems().map((button) => button.textContent?.trim()),
    ).not.toContain(labelCopy('menu'))
    expect(toast).toHaveBeenCalledWith({
      type: 'success',
      content: labelCopy('applied'),
    })
  })

  it('L7: Unchanged renders the re-read title and reports already marked NSFW', async () => {
    const harness = await mountFeed()
    const rereadPost: PostView = {
      ...livePost('middle', 'Edited after label', 'Middle visible body'),
      moderation: labelledState.moderation,
      viewer: { saved: false, moderation: ['remove', 'retract-label'] },
    }
    apiMocks.getPost.mockResolvedValueOnce(rereadPost)
    const request = await chooseLabel()
    const item = await request.refresh(request.subject)
    request.onSettled({
      code: 'Unchanged',
      item,
      result: { outcome: 'unchanged', state: labelledState },
    })
    client.flushSync()

    expect(middleSlot().textContent).toContain('Edited after label')
    expect(middleSlot().textContent).not.toContain('Middle visible title')
    expect(harness.currentPosts()[1]).toEqual(rereadPost)
    expectConcealedMiddle()
    expect(toast).toHaveBeenCalledWith({
      type: 'success',
      content: labelCopy('unchanged'),
    })
  })

  it('L8: failed re-read keeps the on-screen post, applies server labels, and removes stale permissions', async () => {
    const harness = await mountFeed(undefined, true)
    const request = await chooseLabel()
    request.onSettled({
      code: 'AppliedRefreshFailed',
      state: labelledState,
      result: { outcome: 'applied', state: labelledState },
    })
    client.flushSync()

    expectConcealedMiddle()
    expect(middleSlot().textContent).toContain('Middle visible title')
    expect(middleSlot().textContent).not.toContain(
      english.post.unavailable.removedTitle,
    )
    expect(harness.currentPosts()[1].record?.title).toBe('Middle visible title')
    expect(harness.currentPosts()[1].record?.content).toBe(
      'Middle visible body',
    )
    expect(harness.currentPosts()[1].embed).toEqual({
      $type: 'social.coves.embed.external#view',
      external: {
        uri: 'https://middle.example.test/story',
        title: 'middle external story',
      },
    })
    expect(harness.currentPosts()[1].moderation).toEqual({
      state: 'clear',
      contentLabels: [{ value: 'nsfw' }],
    })
    expect(harness.currentPosts()[1].viewer).toEqual({
      saved: true,
      moderation: [],
    })
    const { unavailablePosts } = await import('./unavailable-posts.svelte')
    expect(unavailablePosts.has(middleUri)).toBe(false)
    await openMenu()
    const labels = menuItems().map((button) => button.textContent?.trim())
    expect(labels).not.toContain(english.moderation.adminAction.remove.menu)
    expect(labels).not.toContain(labelCopy('menu'))
    expect(toast).toHaveBeenCalledWith({
      type: 'warning',
      content: labelCopy('refreshFailed'),
    })
  })

  it('L9: failed re-read after a ContentChanged refresh keeps the edited post, concealed', async () => {
    const harness = await mountFeed()
    const request = await chooseLabel()
    const editedLive: PostView = {
      ...livePost('middle', 'Edited before confirm', 'Edited middle body'),
      cid: 'bafy-edited' as CID,
      viewer: { saved: true, moderation: ['remove', 'label'] },
    }
    const editedItem = { kind: 'live' as const, post: editedLive }
    expect(request.subjectOf(editedItem)).toEqual({
      kind: 'post',
      uri: middleUri,
      cid: 'bafy-edited',
    })
    request.onRefreshed(editedItem)
    client.flushSync()
    expect(middleSlot().textContent).toContain('Edited before confirm')

    request.onSettled({
      code: 'AppliedRefreshFailed',
      state: labelledState,
      result: { outcome: 'applied', state: labelledState },
    })
    client.flushSync()

    expect(middleSlot().textContent).toContain('Edited before confirm')
    expect(middleSlot().textContent).not.toContain('Middle visible title')
    expect(middleSlot().textContent).not.toContain('Edited middle body')
    expectConcealedMiddle()
    expect(harness.currentPosts()[1]).toEqual({
      ...editedLive,
      moderation: labelledState.moderation,
      viewer: { saved: true, moderation: [] },
    })
  })

  it.each([
    {
      case: 'Applied',
      outcome: {
        code: 'Applied' as const,
        item: {
          kind: 'live' as const,
          post: livePost(
            'middle',
            'Middle visible title',
            'Middle visible body',
          ),
        },
        result: { outcome: 'applied' as const, state: labelledState },
      },
    },
    {
      case: 'Unchanged',
      outcome: {
        code: 'Unchanged' as const,
        item: {
          kind: 'live' as const,
          post: livePost(
            'middle',
            'Middle visible title',
            'Middle visible body',
          ),
        },
        result: { outcome: 'unchanged' as const, state: labelledState },
      },
    },
    {
      case: 'AppliedRefreshFailed',
      outcome: {
        code: 'AppliedRefreshFailed' as const,
        state: labelledState,
        result: { outcome: 'applied' as const, state: labelledState },
      },
    },
  ])('L10: clears the cached feeds after $case', async ({ outcome }) => {
    await mountFeed()
    const request = await chooseLabel()
    const { Feed, feeds } = await import('$lib/feature/feeds/feed.svelte')
    feeds.set('/', new Feed<unknown, unknown>(async () => ({})))
    expect(feeds.size).toBeGreaterThan(0)

    request.onSettled(outcome)
    client.flushSync()
    expect(feeds.size).toBe(0)
  })
})
