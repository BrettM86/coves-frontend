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
      moderation: rkey === 'middle' ? ['remove', 'retract-label'] : [],
    },
  }
}

function initialPosts(
  moderation: string[] = ['remove', 'retract-label'],
): FeedViewPost[] {
  return [
    { post: livePost('first', 'First visible title', 'First visible body') },
    {
      post: {
        ...livePost('middle', 'Middle visible title', 'Middle visible body'),
        moderation: { state: 'clear', contentLabels: [{ value: 'nsfw' }] },
        viewer: { saved: false, moderation },
      },
    },
    { post: livePost('last', 'Last visible title', 'Last visible body') },
  ]
}

const clearState: ModerationSubjectState = {
  subject: middleUri,
  currentSubject: { uri: middleUri, cid: 'bafy-current' as CID },
  version: 'v4',
  recordState: 'present',
  moderation: { state: 'clear', contentLabels: [] },
}

const retractTranslations = (
  english.moderation.adminAction as typeof english.moderation.adminAction & {
    retract?: {
      menu?: string
      post?: { applied?: string; unchanged?: string; refreshFailed?: string }
    }
  }
).retract

function retractCopy(
  key: 'menu' | 'applied' | 'unchanged' | 'refreshFailed',
): string {
  const value =
    key === 'menu'
      ? retractTranslations?.menu
      : retractTranslations?.post?.[key]
  expect(
    value,
    `en.json moderation.adminAction.retract.${key === 'menu' ? '' : 'post.'}${key}`,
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

async function mountFeed(moderation?: string[]) {
  const Harness = (await import('./feed/PostFeed.test-harness.svelte')).default
  mounted = client.mount(Harness, {
    target,
    intro: false,
    props: { initialPosts: initialPosts(moderation) },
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

async function chooseRetract() {
  await openMenu()
  const retract = menuItems().find(
    (button) => button.textContent?.trim() === retractCopy('menu'),
  )
  expect(
    retract,
    'authorized post has a Retract NSFW label menu item',
  ).toBeDefined()
  retract?.click()
  client.flushSync()
  const request = modals.adminAction.request
  expect(
    request,
    'Retract NSFW label opens an admin action request',
  ).toBeDefined()
  if (!request) throw new Error('Missing retract request')
  expect(request.mode).toBe('retract')
  if (request.mode !== 'retract') throw new Error('Expected a retract request')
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

function expectUnblurredMiddle(): void {
  expect(english.post.sensitive.label).toEqual(expect.any(String))
  expect(middleSlot().textContent).not.toContain(english.post.sensitive.label)
  expect(middleSlot().textContent).toContain('Middle visible body')
  expect(middleSlot().textContent).not.toContain(
    english.post.unavailable.moderated,
  )
}

async function seedFeedCache(): Promise<
  (typeof import('$lib/feature/feeds/feed.svelte'))['feeds']
> {
  const { Feed, feeds } = await import('$lib/feature/feeds/feed.svelte')
  feeds.set('/', new Feed<unknown, unknown>(async () => ({})))
  expect(feeds.size).toBeGreaterThan(0)
  return feeds
}

describe('retracting a post NSFW label in a three-post feed', () => {
  it.each([
    {
      case: 'retract-label permission',
      moderation: ['remove', 'retract-label'],
      showsRetract: true,
    },
    {
      case: 'label permission',
      moderation: ['remove', 'label'],
      showsRetract: false,
    },
  ])(
    'X-P1: $case controls the retract menu and request',
    async ({ moderation, showsRetract }) => {
      await mountFeed(moderation)
      await openMenu()
      const labels = menuItems().map((button) => button.textContent?.trim())
      if (!showsRetract) {
        expect(labels).not.toContain(retractCopy('menu'))
        return
      }
      expect(labels).toContain(retractCopy('menu'))
      expect(english.moderation.adminAction.label.menu).toEqual(
        expect.any(String),
      )
      expect(labels).not.toContain(english.moderation.adminAction.label.menu)
      const retract = menuItems().find(
        (button) => button.textContent?.trim() === retractCopy('menu'),
      )
      retract?.click()
      client.flushSync()
      expect(modals.adminAction.open).toBe(true)
      const request = modals.adminAction.request
      expect(request?.mode).toBe('retract')
      expect(request?.subject).toEqual({
        kind: 'post',
        uri: 'at://did:plc:author/social.coves.community.postv2/p1',
        cid: 'bafy-onscreen',
      })
      if (!request || request.mode !== 'retract')
        throw new Error('Missing retract request')
      expect(
        request.subjectOf({
          kind: 'live',
          post: {
            ...livePost('middle', 'Next title', 'Middle visible body'),
            cid: 'bafy-next' as CID,
          },
        }),
      ).toEqual({
        kind: 'post',
        uri: 'at://did:plc:author/social.coves.community.postv2/p1',
        cid: 'bafy-next',
      })
      expect(
        request.subjectOf({ kind: 'unavailable', reason: 'notFound' }),
      ).toEqual({
        kind: 'post',
        uri: 'at://did:plc:author/social.coves.community.postv2/p1',
      })
    },
  )

  it.each([
    { case: 'no remaining label', selfLabel: false },
    { case: 'author self-label', selfLabel: true },
  ])(
    'X-P2: Applied re-reads only the middle slot with $case',
    async ({ selfLabel }) => {
      const harness = await mountFeed()
      expectConcealedMiddle()
      const originalPost = livePost(
        'middle',
        'Middle visible title',
        'Middle visible body',
      )
      const rereadPost: PostView = {
        ...originalPost,
        record: {
          ...originalPost.record,
          $type: 'social.coves.community.post',
          author: 'did:plc:author' as DID,
          community: 'did:plc:community' as DID,
          title: 'Middle visible title',
          createdAt: '2026-10-01T00:00:00Z',
          ...(selfLabel
            ? {
                labels: {
                  $type: 'com.atproto.label.defs#selfLabels',
                  values: [{ val: 'nsfw' }],
                },
              }
            : {}),
        },
        moderation: { state: 'clear', contentLabels: [] },
        viewer: { saved: false, moderation: ['remove', 'label'] },
      }
      apiMocks.getPost.mockResolvedValueOnce(rereadPost)
      const request = await chooseRetract()
      const feeds = await seedFeedCache()
      const item = await request.refresh(request.subject)
      expect(apiMocks.getPost).toHaveBeenCalledWith(middleUri)
      expect(item).toEqual({ kind: 'live', post: rereadPost })
      request.onSettled({
        code: 'Applied',
        item,
        result: { outcome: 'applied', state: clearState },
      })
      client.flushSync()

      expect(harness.currentPosts()[1]).toEqual(rereadPost)
      if (selfLabel) expectConcealedMiddle()
      else expectUnblurredMiddle()
      expect(middleSlot().textContent).toContain('Middle visible title')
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
      const labels = menuItems().map((button) => button.textContent?.trim())
      expect(english.moderation.adminAction.label.menu).toEqual(
        expect.any(String),
      )
      expect(labels).toContain(english.moderation.adminAction.label.menu)
      expect(labels).not.toContain(retractCopy('menu'))
      expect(toast).toHaveBeenCalledWith({
        type: 'success',
        content: retractCopy('applied'),
      })
      expect(feeds.size).toBe(0)
    },
  )

  it('X-P3: Unchanged renders the re-read title and reports already retracted', async () => {
    const harness = await mountFeed()
    const rereadPost: PostView = {
      ...livePost('middle', 'Edited after retract', 'Middle visible body'),
      moderation: { state: 'clear', contentLabels: [] },
      viewer: { saved: false, moderation: ['remove', 'label'] },
    }
    apiMocks.getPost.mockResolvedValueOnce(rereadPost)
    const request = await chooseRetract()
    const feeds = await seedFeedCache()
    const item = await request.refresh(request.subject)
    request.onSettled({
      code: 'Unchanged',
      item,
      result: { outcome: 'unchanged', state: clearState },
    })
    client.flushSync()

    expect(middleSlot().textContent).toContain('Edited after retract')
    expect(middleSlot().textContent).not.toContain('Middle visible title')
    expect(harness.currentPosts()[1]).toEqual(rereadPost)
    expect(toast).toHaveBeenCalledWith({
      type: 'success',
      content: retractCopy('unchanged'),
    })
    expect(feeds.size).toBe(0)
  })

  it.each([
    { case: 'clear', anotherAuthority: false, recoveryRead: false },
    { case: 'another authority', anotherAuthority: true, recoveryRead: false },
    {
      case: 'after a recovery read',
      anotherAuthority: false,
      recoveryRead: true,
    },
  ])(
    'X-P4: AppliedRefreshFailed keeps the current post with $case',
    async ({ anotherAuthority, recoveryRead }) => {
      const harness = await mountFeed()
      expectConcealedMiddle()
      const request = await chooseRetract()
      const feeds = await seedFeedCache()
      const state: ModerationSubjectState = anotherAuthority
        ? {
            ...clearState,
            moderation: {
              state: 'clear',
              contentLabels: [
                {
                  value: 'nsfw',
                  sources: [
                    {
                      authorityDid: 'did:plc:other' as DID,
                      scope: { kind: 'instance' },
                    },
                  ],
                },
              ],
            },
          }
        : clearState
      if (recoveryRead) {
        request.onRefreshed({
          kind: 'live',
          post: {
            ...livePost(
              'middle',
              'Edited before retract',
              'Middle visible body',
            ),
            cid: 'bafy-next' as CID,
            viewer: { saved: true, moderation: ['remove', 'retract-label'] },
            moderation: { state: 'clear', contentLabels: [{ value: 'nsfw' }] },
          },
        })
        client.flushSync()
        expect(middleSlot().textContent).toContain('Edited before retract')
      }
      request.onSettled({
        code: 'AppliedRefreshFailed',
        state,
        result: { outcome: 'applied', state },
      })
      client.flushSync()

      if (anotherAuthority) expectConcealedMiddle()
      else expectUnblurredMiddle()
      expect(middleSlot().textContent).toContain(
        recoveryRead ? 'Edited before retract' : 'Middle visible title',
      )
      if (recoveryRead) {
        expect(middleSlot().textContent).not.toContain('Middle visible title')
        expect(harness.currentPosts()[1].cid).toBe('bafy-next')
      }
      expect(harness.currentPosts()[1].viewer?.moderation).toEqual([])
      expect(harness.currentPosts()[1].moderation).toEqual(state.moderation)
      const { unavailablePosts } = await import('./unavailable-posts.svelte')
      expect(unavailablePosts.has(middleUri)).toBe(false)
      await openMenu()
      const labels = menuItems().map((button) => button.textContent?.trim())
      expect(english.moderation.adminAction.remove.menu).toEqual(
        expect.any(String),
      )
      expect(english.moderation.adminAction.label.menu).toEqual(
        expect.any(String),
      )
      expect(labels).not.toContain(english.moderation.adminAction.remove.menu)
      expect(labels).not.toContain(english.moderation.adminAction.label.menu)
      expect(labels).not.toContain(retractCopy('menu'))
      expect(toast).toHaveBeenCalledWith({
        type: 'warning',
        content: retractCopy('refreshFailed'),
      })
      expect(feeds.size).toBe(0)
    },
  )

  it('X-P5: onRefreshed replaces the labelled post with the unblurred re-read', async () => {
    const harness = await mountFeed()
    expectConcealedMiddle()
    const request = await chooseRetract()
    const rereadPost: PostView = {
      ...livePost(
        'middle',
        'Refreshed after decision changed',
        'Middle visible body',
      ),
      cid: 'bafy-next' as CID,
      moderation: { state: 'clear', contentLabels: [] },
      viewer: { saved: false, moderation: ['remove', 'label'] },
    }
    request.onRefreshed({ kind: 'live', post: rereadPost })
    client.flushSync()

    expectUnblurredMiddle()
    expect(middleSlot().textContent).toContain(
      'Refreshed after decision changed',
    )
    expect(harness.currentPosts()[1]).toEqual(rereadPost)
    await openMenu()
    expect(english.moderation.adminAction.label.menu).toEqual(
      expect.any(String),
    )
    expect(menuItems().map((button) => button.textContent?.trim())).toContain(
      english.moderation.adminAction.label.menu,
    )
  })
})
