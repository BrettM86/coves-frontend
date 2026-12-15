// @vitest-environment jsdom
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import type {
  AtUri,
  CID,
  CommentView,
  ModerationSourceView,
  PostEmbed,
} from '$lib/api/coves/types'
import type { DID, Handle } from '$lib/types/atproto'
import { facetOver } from '$lib/feature/richtext/test-helpers'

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
    route: { id: '/c/[handle=handle]/post/[owner=actor]/[rkey]' },
  },
}))
vi.mock('$app/navigation', () => ({
  goto: vi.fn(),
  pushState: vi.fn(),
  replaceState: vi.fn(),
}))
const profile = vi.hoisted(() => ({
  isAuthenticated: true,
  meta: {},
  current: {
    type: 'authenticated',
    did: 'did:plc:reader',
    handle: 'reader.test',
    jwt: 'authenticated',
  },
}))
vi.mock('$lib/app/state/auth.svelte', () => ({ profile }))
vi.mock('$lib/api/client.svelte', () => ({ coves: () => ({}) }))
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
  slide: () => ({ duration: 0 }),
  fly: () => ({ duration: 0 }),
  fade: () => ({ duration: 0 }),
  scale: () => ({ duration: 0 }),
}))

const postRef = {
  uri: 'at://did:plc:author/social.coves.community.post/one' as AtUri,
  cid: 'bafypost' as CID,
}

const BODY = 'Sensitive comment body'

const twoImages = {
  $type: 'social.coves.embed.images#view',
  images: [
    {
      thumb: 'https://img.coves.test/comment-one-thumb.jpg',
      fullsize: 'https://img.coves.test/comment-one-full.jpg',
      alt: 'Comment first image',
    },
    {
      thumb: 'https://img.coves.test/comment-two-thumb.jpg',
      fullsize: 'https://img.coves.test/comment-two-full.jpg',
      alt: 'Comment second image',
    },
  ],
} as const satisfies PostEmbed

const instanceSource: ModerationSourceView = {
  authorityDid: 'did:plc:instance' as DID,
  scope: { kind: 'instance' },
}

type Flag = 'self-label' | 'instance-label'
type Body = 'rich text' | 'markdown'

function comment(
  key: string,
  { flag, body = 'rich text' }: { flag?: Flag; body?: Body } = {},
): CommentView {
  // Rich text places the first image inline; the second goes to the gallery.
  // Markdown has no facets, so both images go to the gallery.
  const content = body === 'rich text' ? `${BODY}\n\n[image]` : BODY
  return {
    uri: `at://did:plc:commenter/social.coves.community.comment/${key}` as AtUri,
    cid: 'bafycomment' as CID,
    createdAt: '2026-09-01T00:00:00Z',
    indexedAt: '2026-09-01T00:00:00Z',
    author: {
      did: 'did:plc:commenter' as DID,
      handle: 'commenter.test' as Handle,
    },
    post: postRef,
    parent: postRef,
    record: {
      $type: 'social.coves.community.comment',
      content,
      ...(body === 'rich text'
        ? {
            facets: [
              facetOver(content, '[image]', {
                $type: 'social.coves.richtext.facet#image',
                index: 0,
              }),
            ],
          }
        : {}),
      reply: { root: postRef, parent: postRef },
      createdAt: '2026-09-01T00:00:00Z',
      ...(flag === 'self-label'
        ? {
            labels: {
              $type: 'com.atproto.label.defs#selfLabels',
              values: [{ val: 'nsfw' }],
            },
          }
        : {}),
    },
    stats: { upvotes: 1, downvotes: 0, score: 1, replyCount: 0 },
    embed: twoImages,
    ...(flag === 'instance-label'
      ? {
          moderation: {
            state: 'clear',
            contentLabels: [{ value: 'nsfw', sources: [instanceSource] }],
          },
        }
      : {}),
  }
}

let client: typeof import('svelte')
let settings: (typeof import('$lib/app/state/settings.svelte'))['settings']
let Harness: typeof import('./Comment.test-harness.svelte').default
const mounts: ReturnType<(typeof import('svelte'))['mount']>[] = []
const targets: HTMLDivElement[] = []

beforeAll(async () => {
  client = await import('svelte')
  settings = (await import('$lib/app/state/settings.svelte')).settings
  Harness = (await import('./Comment.test-harness.svelte')).default
}, 60_000)

beforeEach(() => {
  settings.nsfwBlur = true
})
afterEach(async () => {
  for (const mounted of mounts.splice(0))
    await client.unmount(mounted, { outro: false })
  for (const target of targets.splice(0)) target.remove()
})

interface Mounted {
  target: HTMLDivElement
  replaceComment: (comment: CommentView) => void
}

function mountComment(initialComment: CommentView): Mounted {
  const target = document.createElement('div')
  document.body.appendChild(target)
  targets.push(target)
  const mounted = client.mount(Harness, {
    target,
    intro: false,
    props: { initialComment, postRef },
  })
  mounts.push(mounted)
  client.flushSync()
  const exports = mounted as {
    replaceComment?: (comment: CommentView) => void
  }
  const replaceComment = exports.replaceComment
  if (!replaceComment) throw new Error('Harness missing replaceComment')
  return {
    target,
    replaceComment: (next) => {
      replaceComment(next)
      client.flushSync()
    },
  }
}

/** The disclosure button that shows and hides the comment's content. */
function revealControl(target: HTMLElement): HTMLButtonElement {
  const buttons = [
    ...target.querySelectorAll<HTMLButtonElement>('button[aria-expanded]'),
  ]
  expect(buttons, 'one reveal button with aria-expanded').toHaveLength(1)
  const [button] = buttons
  if (!button) throw new Error('Missing reveal button')
  return button
}

function hasRevealControl(target: HTMLElement): boolean {
  return target.querySelector('button[aria-expanded]') !== null
}

function click(button: HTMLButtonElement): void {
  button.click()
  client.flushSync()
}

/** An NSFW badge: an element whose whole text is "NSFW", outside any button. */
function hasNsfwBadge(target: HTMLElement): boolean {
  return [...target.querySelectorAll('*')].some(
    (element) =>
      element.textContent?.trim() === 'NSFW' &&
      element.closest('button') === null,
  )
}

const ALTS = ['Comment first image', 'Comment second image']

function expectConcealed(target: HTMLElement): void {
  expect(target.textContent, 'body text').not.toContain(BODY)
  for (const alt of ALTS)
    expect(target.querySelector(`img[alt="${alt}"]`), alt).toBeNull()
  expect(target.innerHTML).not.toContain('comment-one-full.jpg')
  expect(target.innerHTML).not.toContain('comment-two-full.jpg')
}

function expectShown(target: HTMLElement): void {
  expect(target.textContent, 'body text').toContain(BODY)
  for (const alt of ALTS)
    expect(target.querySelector(`img[alt="${alt}"]`), alt).not.toBeNull()
}

const flaggedRows: [Flag, Body][] = [
  ['self-label', 'rich text'],
  ['self-label', 'markdown'],
  ['instance-label', 'rich text'],
  ['instance-label', 'markdown'],
]

describe('flagged comment with nsfwBlur on', () => {
  it('lets metadata wrap around a shrinkable author and the NSFW badge', () => {
    const { target } = mountComment(comment('c1', { flag: 'self-label' }))
    const metadata = target.querySelector<HTMLLabelElement>(
      'label[for^="comment-expand-"]',
    )
    if (!metadata) throw new Error('Missing comment metadata')
    expect(hasNsfwBadge(metadata)).toBe(true)
    const author = metadata.querySelector('a')
    expect(author?.parentElement?.classList.contains('min-w-0')).toBe(true)
    expect(
      author?.querySelector('.handle-text.shrink.min-w-0')?.textContent,
    ).toContain('commenter.test')
    expect(metadata.classList.contains('flex-wrap')).toBe(true)
  })

  it.each(flaggedRows)(
    '%s %s comment conceals body and images behind a reveal control',
    (flag, body) => {
      const { target } = mountComment(comment('c1', { flag, body }))

      expectConcealed(target)
      expect(hasNsfwBadge(target), 'NSFW badge').toBe(true)
      const control = revealControl(target)
      expect(control.getAttribute('aria-expanded')).toBe('false')
      const controlled = control.getAttribute('aria-controls')
      expect(controlled, 'aria-controls').toBeTruthy()
      expect(
        document.getElementById(controlled ?? ''),
        'controlled element exists',
      ).not.toBeNull()

      click(control)
      expectShown(target)
      expect(revealControl(target).getAttribute('aria-expanded')).toBe('true')

      click(revealControl(target))
      expectConcealed(target)
      expect(revealControl(target).getAttribute('aria-expanded')).toBe('false')
    },
  )

  it('places the revealed rich-text image inline and the other in the gallery', () => {
    const { target } = mountComment(
      comment('c1', { flag: 'self-label', body: 'rich text' }),
    )
    click(revealControl(target))

    const paragraph = [...target.querySelectorAll('p')].find((element) =>
      element.textContent?.includes(BODY),
    )
    const root = paragraph?.parentElement
    expect(root, 'rich-text root').toBeDefined()
    if (!root) return
    const placed = target.querySelector('img[alt="Comment first image"]')
    expect(placed && root.contains(placed)).toBe(true)
    const gallery = target.querySelector('img[alt="Comment second image"]')
    expect(gallery && root.contains(gallery)).toBe(false)
  })
})

describe('comment that is not concealed', () => {
  it.each([
    {
      name: 'nsfwBlur off on a self-labelled comment',
      blur: false,
      view: comment('c1', { flag: 'self-label' }),
      badge: true,
    },
    {
      name: 'nsfwBlur off on an instance-labelled comment',
      blur: false,
      view: comment('c1', { flag: 'instance-label' }),
      badge: true,
    },
    {
      name: 'a negated nsfw self-label',
      blur: true,
      view: ((): CommentView => {
        const view = comment('c1')
        if (!view.record) throw new Error('Missing comment record')
        view.record.labels = {
          $type: 'com.atproto.label.defs#selfLabels',
          values: [{ val: 'nsfw', neg: true }],
        }
        return view
      })(),
      badge: false,
    },
    {
      name: 'only a non-nsfw content label',
      blur: true,
      view: {
        ...comment('c1'),
        moderation: {
          state: 'clear',
          contentLabels: [{ value: 'spoiler', sources: [instanceSource] }],
        },
      },
      badge: false,
    },
  ])('shows the body and images for $name', ({ blur, view, badge }) => {
    settings.nsfwBlur = blur
    const { target } = mountComment(view)

    expectShown(target)
    expect(hasRevealControl(target), 'reveal control').toBe(false)
    expect(hasNsfwBadge(target), 'NSFW badge').toBe(badge)
  })
})

describe('several flagged comments', () => {
  it('gives each its own reveal target and reveals only the one clicked', () => {
    const first = mountComment(comment('c1', { flag: 'self-label' }))
    const second = mountComment(comment('c2', { flag: 'instance-label' }))

    const firstControlled = revealControl(first.target).getAttribute(
      'aria-controls',
    )
    const secondControlled = revealControl(second.target).getAttribute(
      'aria-controls',
    )
    expect(firstControlled).toBeTruthy()
    expect(secondControlled).toBeTruthy()
    expect(firstControlled).not.toBe(secondControlled)
    const firstTarget = document.getElementById(firstControlled ?? '')
    const secondTarget = document.getElementById(secondControlled ?? '')
    expect(firstTarget && first.target.contains(firstTarget)).toBe(true)
    expect(secondTarget && second.target.contains(secondTarget)).toBe(true)

    click(revealControl(first.target))

    expectShown(first.target)
    expectConcealed(second.target)
    expect(revealControl(second.target).getAttribute('aria-expanded')).toBe(
      'false',
    )
  })
})

describe('replacing the comment in place', () => {
  it('conceals a different flagged comment and does not restore the earlier reveal', () => {
    const view = mountComment(comment('a', { flag: 'self-label' }))
    click(revealControl(view.target))
    expectShown(view.target)

    view.replaceComment(comment('b', { flag: 'self-label' }))
    expectConcealed(view.target)
    expect(revealControl(view.target).getAttribute('aria-expanded')).toBe(
      'false',
    )

    view.replaceComment(comment('a', { flag: 'self-label' }))
    expectConcealed(view.target)
    expect(revealControl(view.target).getAttribute('aria-expanded')).toBe(
      'false',
    )
  })

  it('keeps a refreshed copy of the same comment revealed', () => {
    const view = mountComment(comment('a', { flag: 'self-label' }))
    click(revealControl(view.target))

    view.replaceComment({
      ...comment('a', { flag: 'self-label' }),
      cid: 'bafyrefreshed' as CID,
      stats: { upvotes: 4, downvotes: 0, score: 4, replyCount: 0 },
    })

    expectShown(view.target)
    expect(revealControl(view.target).getAttribute('aria-expanded')).toBe(
      'true',
    )
  })
})
