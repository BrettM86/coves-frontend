// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CovesClient } from '$lib/api/coves/client'
import type {
  AtUri,
  CID,
  FeedViewPost,
  ModeratedPost,
  ModerationSubjectState,
  PostView,
  PostViewUnion,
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
  'at://did:plc:middle/social.coves.community.post/middle' as AtUri
const community = {
  did: 'did:plc:community' as DID,
  handle: 'community.test' as Handle,
  name: 'garden',
  displayName: 'The Garden Club',
}
const middleCommunity = {
  did: 'did:plc:middlecommunity' as DID,
  handle: 'middlecommunity.test' as Handle,
  name: 'local-garden',
  displayName: 'On-screen Garden',
}

function livePost(rkey: string, title: string, body: string): PostView {
  return {
    uri: `at://did:plc:${rkey}/social.coves.community.post/${rkey}` as AtUri,
    cid: `bafy${rkey}` as CID,
    rkey,
    indexedAt: '2026-10-01T00:00:00Z',
    createdAt: '2026-10-01T00:00:00Z',
    author: {
      did: `did:plc:${rkey}` as DID,
      handle: `${rkey}.test` as Handle,
    },
    community: rkey === 'middle' ? middleCommunity : community,
    record: {
      $type: 'social.coves.community.post',
      author: `did:plc:${rkey}` as DID,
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

function initialPosts(): FeedViewPost[] {
  return [
    { post: livePost('first', 'First visible title', 'First visible body') },
    { post: livePost('middle', 'Middle visible title', 'Middle visible body') },
    { post: livePost('last', 'Last visible title', 'Last visible body') },
  ]
}

const moderatedPost: ModeratedPost = {
  $type: 'social.coves.community.post.defs#moderatedPost',
  uri: middleUri,
  moderation: {
    state: 'removed',
    sources: [
      { authorityDid: 'did:plc:instance' as DID, scope: { kind: 'instance' } },
    ],
  },
  community,
  viewer: { moderation: ['restore'] },
}
const removedState: ModerationSubjectState = {
  subject: middleUri,
  version: 'removed-version-2',
  recordState: 'present',
  moderation: moderatedPost.moderation,
}
const removeTranslations = (
  english.moderation.adminAction
    .remove as typeof english.moderation.adminAction.remove & {
    post?: { applied?: string; unchanged?: string; refreshFailed?: string }
  }
).post
const communityText = english.post.unavailable.community.replace(
  '{{default}}',
  'The Garden Club',
)

let target: HTMLDivElement
let client: typeof import('svelte')
let mounted: ReturnType<(typeof import('svelte'))['mount']> | undefined
let previousView: 'cozy' | 'compact'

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
  settings.view = 'cozy'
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
  const { feeds } = await import('$lib/feature/feeds/feed.svelte')
  feeds.clear()
  const { unavailablePosts } = await import('./unavailable-posts.svelte')
  unavailablePosts.clear()
  modals.adminAction = { open: false, request: undefined }
  vi.unstubAllGlobals()
})

async function mountFeed(expectLiveMiddle = true) {
  const Harness = (await import('./feed/PostFeed.test-harness.svelte')).default
  mounted = client.mount(Harness, {
    target,
    intro: false,
    props: { initialPosts: initialPosts() },
  })
  client.flushSync()
  for (const [rkey, title, body] of [
    ['first', 'First visible title', 'First visible body'],
    ['middle', 'Middle visible title', 'Middle visible body'],
    ['last', 'Last visible title', 'Last visible body'],
  ]) {
    if (rkey === 'middle' && !expectLiveMiddle) continue
    const slot = postSlot(
      `at://did:plc:${rkey}/social.coves.community.post/${rkey}`,
    )
    expect(slot.textContent).toContain(title)
    expect(slot.textContent).toContain(body)
    expect(slot.textContent).toContain(`${rkey}.test`)
    expect(slot.textContent).toContain(`${rkey} external story`)
  }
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

async function chooseRemove() {
  await openMenu()
  const remove = menuItems().find(
    (button) =>
      button.textContent?.trim() === english.moderation.adminAction.remove.menu,
  )
  expect(remove, 'authorized post has a Remove menu item').toBeDefined()
  if (!remove) throw new Error('Missing Remove menu item')
  remove.click()
  client.flushSync()
  const request = modals.adminAction.request
  expect(request).toBeDefined()
  if (!request) throw new Error('Missing admin action request')
  await vi.waitFor(() => {
    client.flushSync()
    expect(menuItems()).toEqual([])
  })
  return request
}

async function rereadAndSettle(
  item: PostViewUnion,
  code: 'Applied' | 'Unchanged' = 'Applied',
) {
  apiMocks.getPost.mockResolvedValueOnce(item)
  const request = await chooseRemove()
  const refreshed = await request.refresh(request.subject)
  request.onSettled({
    code,
    item: refreshed,
    result: {
      outcome: code === 'Applied' ? 'applied' : 'unchanged',
      state: removedState,
    },
  })
  client.flushSync()
}

describe('post removal in a three-post feed (component level)', () => {
  it('B5: tombstones only the removed middle post and reports success', async () => {
    await mountFeed()
    await rereadAndSettle(moderatedPost)

    expect(middleSlot().textContent).toContain(
      english.post.unavailable.moderated,
    )
    for (const [rkey, title, body] of [
      ['first', 'First visible title', 'First visible body'],
      ['last', 'Last visible title', 'Last visible body'],
    ]) {
      const slot = postSlot(
        `at://did:plc:${rkey}/social.coves.community.post/${rkey}`,
      )
      expect(slot.textContent).toContain(title)
      expect(slot.textContent).toContain(body)
      expect(
        slot.querySelector(
          `button[title="${english.post.actions.more.label}"]`,
        ),
      ).not.toBeNull()
    }
    expect(
      removeTranslations?.applied,
      'en.json moderation.adminAction.remove.post.applied',
    ).toBeTypeOf('string')
    expect(toast).toHaveBeenCalledWith({
      type: 'success',
      content: removeTranslations?.applied,
    })
  })

  it('B5: keeps the tombstone when the feed row remounts with the same live fixtures', async () => {
    await mountFeed()
    await rereadAndSettle(moderatedPost)
    expect(middleSlot().textContent).toContain(
      english.post.unavailable.moderated,
    )

    const component = mounted
    mounted = undefined
    if (component) await client.unmount(component, { outro: false })
    await mountFeed(false)

    expect(middleSlot().textContent).toContain(
      english.post.unavailable.moderated,
    )
    expect(middleSlot().textContent).not.toContain('Middle visible title')
  })

  it.each([
    { reason: 'moderated', item: moderatedPost, community: true },
    {
      reason: 'removed',
      item: { uri: middleUri, removed: true } as const,
      community: false,
    },
    {
      reason: 'blocked',
      item: { uri: middleUri, blocked: true } as const,
      community: false,
    },
    {
      reason: 'notFound',
      item: { uri: middleUri, notFound: true } as const,
      community: false,
    },
  ])(
    'B6: $reason re-read hides the old post and its controls',
    async ({ reason, item, community: showsCommunity }) => {
      await mountFeed()
      await rereadAndSettle(item)

      const slot = middleSlot()
      const reasonText =
        english.post.unavailable[
          reason as keyof typeof english.post.unavailable
        ]
      expect(slot.textContent).toContain(reasonText)
      if (showsCommunity) expect(slot.textContent).toContain(communityText)
      else
        expect(slot.textContent).not.toContain(
          english.post.unavailable.community.split('{{')[0].trim(),
        )
      expect(slot.textContent).not.toContain('Middle visible title')
      expect(slot.textContent).not.toContain('Middle visible body')
      expect(slot.textContent).not.toContain('middle external story')
      expect(slot.textContent).not.toContain('middle.test')
      expect(
        slot.querySelector('a[href="https://middle.example.test/story"]'),
      ).toBeNull()
      for (const title of [
        english.post.actions.vote.upvote,
        english.post.actions.vote.downvote,
        english.post.actions.more.share,
      ]) {
        expect(
          slot.querySelector(
            `button[title="${title}"], button[aria-label="${title}"]`,
          ),
        ).toBeNull()
      }
      const actions = slot.querySelector<HTMLButtonElement>(
        `button[title="${english.post.actions.more.label}"]`,
      )
      if (reason === 'moderated') {
        expect(actions).not.toBeNull()
        actions?.click()
        await vi.waitFor(() => {
          client.flushSync()
          expect(
            menuItems().map((button) => button.textContent?.trim()),
          ).toEqual([english.moderation.adminAction.restore.menu])
        })
      } else {
        expect(actions).toBeNull()
      }
    },
  )

  it('B7: Unchanged shows the re-read tombstone and the already-removed success', async () => {
    await mountFeed()
    await rereadAndSettle(moderatedPost, 'Unchanged')

    expect(middleSlot().textContent).toContain(
      english.post.unavailable.moderated,
    )
    expect(
      removeTranslations?.unchanged,
      'en.json moderation.adminAction.remove.post.unchanged',
    ).toBeTypeOf('string')
    expect(
      removeTranslations?.applied,
      'en.json moderation.adminAction.remove.post.applied',
    ).toBeTypeOf('string')
    expect(toast).toHaveBeenCalledWith({
      type: 'success',
      content: removeTranslations?.unchanged,
    })
    expect(toast).not.toHaveBeenCalledWith(
      expect.objectContaining({ content: removeTranslations?.applied }),
    )
  })

  it('B8: a failed re-read hides the post with its on-screen community and warns', async () => {
    await mountFeed()
    const request = await chooseRemove()
    request.onSettled({
      code: 'AppliedRefreshFailed',
      state: removedState,
      result: { outcome: 'applied', state: removedState },
    })
    client.flushSync()

    expect(middleSlot().textContent).toContain(
      english.post.unavailable.moderated,
    )
    expect(middleSlot().textContent).toContain(
      english.post.unavailable.community.replace(
        '{{default}}',
        'On-screen Garden',
      ),
    )
    expect(
      middleSlot().querySelector(
        `button[title="${english.post.actions.more.label}"]`,
      ),
    ).toBeNull()
    const controlLabels = Array.from(
      middleSlot().querySelectorAll('button, a[role="menuitem"]'),
      (control) => control.textContent?.trim(),
    )
    expect(controlLabels).not.toContain(
      english.moderation.adminAction.remove.menu,
    )
    expect(controlLabels).not.toContain(english.post.actions.more.restore)
    expect(
      removeTranslations?.refreshFailed,
      'en.json moderation.adminAction.remove.post.refreshFailed',
    ).toBeTypeOf('string')
    expect(toast).toHaveBeenCalledWith({
      type: 'warning',
      content: removeTranslations?.refreshFailed,
    })
  })

  it('B9a: a live re-read replaces the middle post without closing the admin action', async () => {
    const harness = await mountFeed()
    const request = await chooseRemove()
    request.onRefreshed({
      kind: 'live',
      post: {
        ...livePost('middle', 'Middle edited title', 'Middle edited body'),
        cid: 'bafymiddle-new-cid' as CID,
        viewer: { saved: false, moderation: ['remove'] },
      },
    })
    client.flushSync()

    expect(middleSlot().textContent).toContain('Middle edited title')
    expect(middleSlot().textContent).toContain('Middle edited body')
    expect(middleSlot().textContent).not.toContain('Middle visible title')
    expect(middleSlot().textContent).not.toContain('Middle visible body')
    expect(harness.currentPosts()[1].cid).toBe('bafymiddle-new-cid')
    expect(modals.adminAction.open).toBe(true)
    expect(modals.adminAction.request).toBe(request)
  })

  it('B9b: Applied with a live re-read replaces the post and its moderation permissions', async () => {
    const harness = await mountFeed()
    const request = await chooseRemove()
    request.onSettled({
      code: 'Applied',
      item: {
        kind: 'live',
        post: {
          ...livePost(
            'middle',
            'Middle restored title',
            'Middle restored body',
          ),
          viewer: { saved: false, moderation: ['restore'] },
        },
      },
      result: { outcome: 'applied', state: removedState },
    })
    client.flushSync()

    expect(middleSlot().textContent).toContain('Middle restored title')
    expect(middleSlot().textContent).not.toContain(
      english.post.unavailable.moderated,
    )
    expect(harness.currentPosts()[1].viewer?.moderation).toEqual(['restore'])
  })
})
