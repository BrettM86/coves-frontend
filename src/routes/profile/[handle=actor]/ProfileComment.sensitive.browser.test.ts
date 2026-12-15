// @vitest-environment jsdom
/**
 * A profile's Comments tab conceals NSFW comments the same way the thread
 * does: body and placed images behind one reveal control while nsfwBlur is on.
 * It also renders a comment's facets, so spoilers stay hidden and links link.
 */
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
    url: new URL('http://localhost/profile/commenter.test?type=comments'),
    route: { id: '/profile/[handle=actor]' },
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

const BODY = 'Sensitive profile comment'
const ALT = 'Profile comment image'

const oneImage = {
  $type: 'social.coves.embed.images#view',
  images: [
    {
      thumb: 'https://img.coves.test/profile-comment-thumb.jpg',
      fullsize: 'https://img.coves.test/profile-comment-full.jpg',
      alt: ALT,
    },
  ],
} as const satisfies PostEmbed

const instanceSource: ModerationSourceView = {
  authorityDid: 'did:plc:instance' as DID,
  scope: { kind: 'instance' },
}

type Flag = 'self-label' | 'instance-label'
type Body = 'rich text' | 'markdown'

/**
 * Rich text places its one image inline. The profile row draws no gallery, so
 * the Markdown comment carries no images.
 */
function comment({ flag, body }: { flag: Flag; body: Body }): CommentView {
  const content = body === 'rich text' ? `${BODY}\n\n[image]` : BODY
  return {
    uri: 'at://did:plc:commenter/social.coves.community.comment/c1' as AtUri,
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
    ...(body === 'rich text' ? { embed: oneImage } : {}),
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
let ProfileComment: typeof import('./ProfileComment.svelte').default
let mounted: ReturnType<(typeof import('svelte'))['mount']> | undefined
let target: HTMLDivElement

beforeAll(async () => {
  client = await import('svelte')
  settings = (await import('$lib/app/state/settings.svelte')).settings
  ProfileComment = (await import('./ProfileComment.svelte')).default
}, 60_000)

beforeEach(() => {
  settings.nsfwBlur = true
  target = document.createElement('div')
  document.body.appendChild(target)
})
afterEach(async () => {
  if (mounted) await client.unmount(mounted, { outro: false })
  mounted = undefined
  target.remove()
})

function mountComment(view: CommentView): void {
  mounted = client.mount(ProfileComment, {
    target,
    intro: false,
    props: { comment: view },
  })
  client.flushSync()
}

/** The disclosure button that shows and hides the comment's content. */
function revealControl(): HTMLButtonElement {
  const buttons = [
    ...target.querySelectorAll<HTMLButtonElement>('button[aria-expanded]'),
  ]
  expect(buttons, 'one reveal button with aria-expanded').toHaveLength(1)
  const [button] = buttons
  if (!button) throw new Error('Missing reveal button')
  return button
}

function click(button: HTMLButtonElement): void {
  button.click()
  client.flushSync()
}

function expectConcealed(): void {
  expect(target.textContent, 'body text').not.toContain(BODY)
  expect(target.querySelector(`img[alt="${ALT}"]`), ALT).toBeNull()
  expect(target.innerHTML).not.toContain('profile-comment-full.jpg')
}

function expectShown(body: Body): void {
  expect(
    target.querySelector('.comment-body.content-prose')?.textContent,
    'body text',
  ).toContain(BODY)
  if (body === 'rich text')
    expect(target.querySelector(`img[alt="${ALT}"]`), ALT).not.toBeNull()
}

const flaggedRows: [Flag, Body][] = [
  ['self-label', 'rich text'],
  ['instance-label', 'markdown'],
]

describe('flagged profile comment with nsfwBlur on', () => {
  it.each(flaggedRows)(
    '%s %s comment conceals its body behind a reveal control',
    (flag, body) => {
      mountComment(comment({ flag, body }))

      expectConcealed()
      const control = revealControl()
      expect(control.getAttribute('aria-expanded')).toBe('false')
      const controlled = control.getAttribute('aria-controls')
      expect(controlled, 'aria-controls').toBeTruthy()
      expect(
        document.getElementById(controlled ?? ''),
        'controlled element exists',
      ).not.toBeNull()

      click(control)
      expectShown(body)
      expect(revealControl().getAttribute('aria-expanded')).toBe('true')

      click(revealControl())
      expectConcealed()
      expect(revealControl().getAttribute('aria-expanded')).toBe('false')
    },
  )
})

describe('flagged profile comment with nsfwBlur off', () => {
  it.each(flaggedRows)('%s %s comment shows its body', (flag, body) => {
    settings.nsfwBlur = false
    mountComment(comment({ flag, body }))

    expectShown(body)
    expect(target.querySelector('button[aria-expanded]')).toBeNull()
  })
})

describe('profile comment with facets', () => {
  it('hides spoiler text and renders a link', () => {
    const SPOILER = 'Snape kills Dumbledore'
    const content = `Ending: ${SPOILER}. Read example.com`
    // The replaced record carries no self-label, so nothing is concealed.
    const view: CommentView = {
      ...comment({ flag: 'self-label', body: 'markdown' }),
      record: {
        $type: 'social.coves.community.comment',
        content,
        facets: [
          facetOver(content, SPOILER, {
            $type: 'social.coves.richtext.facet#spoiler',
          }),
          facetOver(content, 'example.com', {
            $type: 'social.coves.richtext.facet#link',
            uri: 'https://example.com',
          }),
        ],
        reply: { root: postRef, parent: postRef },
        createdAt: '2026-09-01T00:00:00Z',
      },
    }
    mountComment(view)

    const hidden = [
      ...target.querySelectorAll<HTMLElement>('[aria-hidden="true"][inert]'),
    ]
    expect(
      hidden.some((element) => element.textContent?.includes(SPOILER)),
      'spoiler text sits in an inert, aria-hidden span',
    ).toBe(true)
    const visibleText = [...target.querySelectorAll('article')]
      .map((article) => {
        const copy = article.cloneNode(true)
        if (!(copy instanceof HTMLElement)) return ''
        copy
          .querySelectorAll('[aria-hidden="true"]')
          .forEach((element) => element.remove())
        return copy.textContent ?? ''
      })
      .join('')
    expect(visibleText).toContain('Ending:')
    expect(visibleText).not.toContain(SPOILER)
    expect(
      target.querySelector('a[href="https://example.com"]')?.textContent,
    ).toBe('example.com')
  })
})
