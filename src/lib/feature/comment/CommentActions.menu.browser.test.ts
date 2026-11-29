// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AtUri, CID, CommentView } from '$lib/api/coves/types'
import type { DID, Handle } from '$lib/types/atproto'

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
  meta: { profile: 'author' },
  current: {
    type: 'authenticated',
    did: 'did:plc:author',
    handle: 'author.test',
    jwt: 'authenticated',
  },
}))
vi.mock('$lib/app/state/auth.svelte', () => ({ profile }))
const i18nMode = vi.hoisted(() => ({ english: false }))
vi.mock('$lib/app/state/i18n', async () => {
  const english: unknown = (await import('$lib/app/state/i18n/en.json')).default
  const lookup = (key: string): unknown =>
    key
      .split('.')
      .reduce<unknown>(
        (node, part) =>
          typeof node === 'object' && node !== null && part in node
            ? (node as Record<string, unknown>)[part]
            : undefined,
        english,
      )
  const translate = (key: string) => {
    if (!i18nMode.english) return key
    const value = lookup(key)
    return typeof value === 'string' ? value : key
  }
  return {
    t: {
      get: translate,
      subscribe: (run: (translator: typeof translate) => void) => {
        run(translate)
        return () => {}
      },
    },
    locale: {
      set: () => {},
      subscribe: (run: (locale: string) => void) => {
        run('en')
        return () => {}
      },
    },
  }
})
vi.mock('$lib/api/client.svelte', () => ({
  coves: () => ({ deleteComment: vi.fn() }),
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

let target: HTMLDivElement
let client: typeof import('svelte')
let mounted: ReturnType<(typeof import('svelte'))['mount']> | undefined
let comment: CommentView

beforeEach(async () => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  i18nMode.english = false
  client = await import('svelte')
  const post = {
    uri: 'at://did:plc:author/social.coves.community.post/one' as AtUri,
    cid: 'bafypost' as CID,
  }
  comment = {
    uri: 'at://did:plc:author/social.coves.community.comment/reply' as AtUri,
    cid: 'bafycomment' as CID,
    author: { did: 'did:plc:author' as DID, handle: 'author.test' as Handle },
    createdAt: '2026-09-01T00:00:00Z',
    indexedAt: '2026-09-01T00:00:00Z',
    post,
    parent: post,
    stats: { upvotes: 0, downvotes: 0, score: 0, replyCount: 0 },
    record: {
      $type: 'social.coves.community.comment',
      content: 'The original comment',
      reply: { root: post, parent: post },
      createdAt: '2026-09-01T00:00:00Z',
    },
  }
  target = document.createElement('div')
  document.body.appendChild(target)
  // Imported and mounted here so first-import compile cost stays off the clock.
  const Actions = (await import('./CommentActions.test-harness.svelte')).default
  mounted = client.mount(Actions, {
    target,
    props: { initialComment: comment },
    intro: false,
  })
  client.flushSync()
}, 30_000)
afterEach(async () => {
  const component = mounted
  mounted = undefined
  if (component) await client.unmount(component, { outro: false })
  target.remove()
  vi.unstubAllGlobals()
})

function menuTrigger(): HTMLButtonElement {
  const found = target.querySelector<HTMLButtonElement>(
    'button[title="comment.actions.label"]',
  )
  if (!found) throw new Error('Missing comment actions menu trigger')
  return found
}

function portaledDeleteButton(): HTMLButtonElement | undefined {
  return [
    ...document.body.querySelectorAll<HTMLButtonElement>(
      '.portal-mount button',
    ),
  ].find(
    (element) => element.textContent?.trim() === 'post.actions.more.delete',
  )
}

describe('comment actions menu', () => {
  it('opens the real menu and unmounts in under a second', async () => {
    const trigger = menuTrigger()
    const component = mounted
    if (!component) throw new Error('Missing mounted comment actions')

    const started = performance.now()
    trigger.click()
    await vi.waitFor(() => expect(portaledDeleteButton()).toBeDefined(), {
      timeout: 5_000,
      interval: 5,
    })
    mounted = undefined
    await client.unmount(component, { outro: false })
    const elapsed = performance.now() - started

    expect(elapsed).toBeLessThan(1000)
    expect(document.body.querySelector('.portal-mount')).toBeNull()
    expect(portaledDeleteButton()).toBeUndefined()
    // Only needs to exceed the 5 s waitFor; cannot preempt the synchronous regressed block.
  }, 30_000)
})

const LOCK_ICON_PATH = 'M7 11V7a5 5 0 0 1 10 0v4'

interface MenuSection {
  heading: string | undefined
  headingVisible: boolean
  hasLockIcon: boolean
  items: string[]
  /** Items rendered with MenuButton's danger-subtle color. */
  danger: string[]
}

/** Splits the opened menu into sections at each divider, in DOM order. */
function menuSections(scope: ParentNode): MenuSection[] {
  const sections: MenuSection[] = [
    {
      heading: undefined,
      headingVisible: false,
      hasLockIcon: false,
      items: [],
      danger: [],
    },
  ]
  for (const element of scope.querySelectorAll('a, button, hr')) {
    if (element.tagName === 'HR') {
      const label = element.parentElement?.firstElementChild
      const text = label?.textContent?.trim()
      sections.push({
        heading: text === '' ? undefined : text,
        headingVisible:
          label !== null &&
          label !== undefined &&
          label !== element &&
          label.closest('.sr-only') === null,
        hasLockIcon:
          element.parentElement?.querySelector(
            `svg path[d="${LOCK_ICON_PATH}"]`,
          ) !== null,
        items: [],
        danger: [],
      })
      continue
    }
    const current = sections.at(-1)
    const label = element.textContent?.trim() ?? ''
    current?.items.push(label)
    if (element.classList.contains('text-red-500')) current?.danger.push(label)
  }
  return sections
}

describe('comment menu sections', () => {
  async function openMenu(
    moderation: string[] | undefined,
  ): Promise<ParentNode> {
    if (mounted) await client.unmount(mounted, { outro: false })
    mounted = undefined
    target.replaceChildren()
    i18nMode.english = true
    const other: CommentView = {
      ...comment,
      uri: 'at://did:plc:other/social.coves.community.comment/reply' as AtUri,
      author: { did: 'did:plc:other' as DID, handle: 'other.test' as Handle },
      ...(moderation === undefined ? {} : { viewer: { moderation } }),
    } as CommentView
    const Actions = (await import('./CommentActions.test-harness.svelte'))
      .default
    mounted = client.mount(Actions, {
      target,
      props: { initialComment: other },
      intro: false,
    })
    client.flushSync()
    const trigger = target.querySelector<HTMLButtonElement>(
      'button[title="Actions"]',
    )
    if (!trigger) throw new Error('Missing comment actions menu trigger')
    trigger.click()
    return await vi.waitFor(
      () => {
        const menu = document.body.querySelector('.portal-mount')
        if (!menu?.querySelector('button')) throw new Error('Menu not open')
        return menu
      },
      { timeout: 5_000, interval: 5 },
    )
  }

  it.each([
    {
      caseName: 'remove',
      moderation: ['remove'],
      tail: [['Report'], ['Remove']],
      danger: ['Remove'],
    },
    {
      caseName: 'restore',
      moderation: ['restore'],
      tail: [['Report'], ['Restore']],
      danger: [],
    },
    {
      caseName: 'an empty permission list',
      moderation: [],
      tail: [['Report']],
      danger: [],
    },
    {
      caseName: 'no viewer permissions',
      moderation: undefined,
      tail: [['Report']],
      danger: [],
    },
  ])(
    'puts a neutral Report alone, then an unheaded lock-free admin section, for $caseName',
    async ({ moderation, tail, danger }) => {
      const menu = await openMenu(moderation)
      const sections = menuSections(menu).filter(
        (section) => section.items.length > 0,
      )

      expect(
        sections.slice(-tail.length).map((section) => section.items),
      ).toEqual(tail)
      expect(sections.map((section) => section.headingVisible)).toEqual(
        sections.map(() => false),
      )
      expect(sections.map((section) => section.hasLockIcon)).toEqual(
        sections.map(() => false),
      )
      expect(sections.flatMap((section) => section.danger)).toEqual(danger)
      expect(menu.textContent).not.toContain('Admin')
      expect(menu.textContent).not.toContain('Moderation')
    },
    30_000,
  )
})
