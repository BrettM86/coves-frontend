// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import type { PostView } from '$lib/api/coves/types'
import { postLink } from './helpers'
import {
  IMAGE_FULL,
  IMAGE_THUMB,
  imagePost,
  linkPost,
} from './Post.feed-card.fixture'

vi.mock('$app/environment', () => ({
  browser: true,
  building: false,
  dev: true,
  version: 'test',
}))
vi.mock('$env/dynamic/public', () => ({ env: {} }))
const svelteClientEntry = async (subpath: string): Promise<unknown> => {
  const { createRequire } = await import('node:module')
  const require_ = createRequire(import.meta.url)
  return await import(
    /* @vite-ignore */
    require_.resolve('svelte/package.json').replace('package.json', subpath)
  )
}
vi.mock('svelte', () => svelteClientEntry('src/index-client.js'))
vi.mock('svelte/reactivity', () =>
  svelteClientEntry('src/reactivity/index-client.js'),
)

let target: HTMLDivElement | undefined
let mounted: ReturnType<(typeof import('svelte'))['mount']> | undefined
let client: typeof import('svelte')
let Post: (typeof import('./Post.svelte'))['default']
let settings: (typeof import('$lib/app/state/settings.svelte'))['settings']
let previousSettings: { openLinksInNewTab: boolean; titleOpensUrl: boolean }

beforeAll(async () => {
  client = await import('svelte')
  Post = (await import('./Post.svelte')).default
  settings = (await import('$lib/app/state/settings.svelte')).settings
}, 60_000)

beforeEach(() => {
  previousSettings = {
    openLinksInNewTab: settings.openLinksInNewTab,
    titleOpensUrl: settings.posts.titleOpensUrl,
  }
  settings.openLinksInNewTab = false
  settings.posts.titleOpensUrl = false
})

afterEach(async () => {
  if (mounted) await client.unmount(mounted, { outro: false })
  mounted = undefined
  target?.remove()
  target = undefined
  settings.openLinksInNewTab = previousSettings.openLinksInNewTab
  settings.posts.titleOpensUrl = previousSettings.titleOpensUrl
  window.getSelection()?.removeAllRanges()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function renderPost({ expandBody = false, post = linkPost() } = {}) {
  target = document.createElement('div')
  document.body.appendChild(target)
  mounted = client.mount(Post, {
    target,
    props: { post, view: 'cozy', actions: false, expandBody },
    intro: false,
  })
  client.flushSync()
  const hrefs: (string | null)[] = []
  const targets: (string | null)[] = []
  target.addEventListener('click', (event) => {
    const anchor =
      event.target instanceof Element ? event.target.closest('a') : null
    if (!anchor) return
    hrefs.push(anchor.getAttribute('href'))
    targets.push(anchor.getAttribute('target'))
    event.preventDefault()
  })
  return { post, host: target, hrefs, targets }
}

it.each(['article', '.feed-body-preview p'])(
  'opens the post when clicking plain %s',
  (selector) => {
    const { post, host, hrefs } = renderPost()
    const element = host.querySelector<HTMLElement>(selector)
    expect(element).not.toBeNull()

    element?.click()

    expect(hrefs).toEqual([postLink(post)])
  },
)

it('opens the post even when there is no title link', () => {
  const post = linkPost()
  delete post.record?.title
  const { host, hrefs } = renderPost({ post })
  expect(host.querySelector('h2')).toBeNull()
  host.querySelector('article')?.click()
  expect(hrefs).toEqual([postLink(post)])
})

it('does not open the post while a popover panel is open', () => {
  const { post, host, hrefs } = renderPost()
  const panel = document.createElement('div')
  panel.setAttribute('data-popover-panel', '')
  host.appendChild(panel)

  host.querySelector('article')?.click()

  expect(hrefs).toEqual([])
  panel.remove()
  host.querySelector('article')?.click()
  expect(hrefs).toEqual([postLink(post)])
})

it.each(['normal', 'fallback'])(
  'opens the %s permalink in a new tab when configured',
  (kind) => {
    settings.openLinksInNewTab = true
    const post = linkPost()
    if (kind === 'fallback') delete post.record?.title
    const { host, hrefs, targets } = renderPost({ post })

    host.querySelector('article')?.click()

    expect(hrefs).toEqual([postLink(post)])
    expect(targets).toEqual(['_blank'])
  },
)

it('keeps the title external and the article internal when titleOpensUrl is enabled', () => {
  settings.posts.titleOpensUrl = true
  const { post, host, hrefs } = renderPost()

  host.querySelector<HTMLAnchorElement>('h2 a')?.click()
  host.querySelector('article')?.click()

  expect(hrefs).toEqual([
    'https://www.thegamer.com/tim-sweeney/',
    postLink(post),
  ])
})

it('does not open the post while preview text is selected', () => {
  const { host, hrefs } = renderPost()
  const preview = host.querySelector<HTMLElement>('.feed-body-preview p')
  if (!preview) throw new Error('Missing body preview')
  const range = document.createRange()
  range.selectNodeContents(preview)
  const selection = window.getSelection()
  selection?.addRange(range)
  expect(selection?.isCollapsed).toBe(false)

  preview.click()

  expect(hrefs).toEqual([])
})

it('leaves a nested preview link to its own navigation', () => {
  const { host, hrefs } = renderPost()
  const link = host.querySelector<HTMLAnchorElement>(
    '.feed-body-preview a[href="https://example.com/interview"]',
  )
  if (!link) throw new Error('Missing preview link')
  const child = document.createElement('span')
  child.textContent = 'the interview'
  link.replaceChildren(child)

  child.click()

  expect(hrefs).toEqual(['https://example.com/interview'])
})

it.each(['article', '.post-body p'])(
  'does not navigate from %s when expandBody is enabled',
  (selector) => {
    const { host, hrefs } = renderPost({ expandBody: true })
    const element = host.querySelector<HTMLElement>(selector)
    expect(element).not.toBeNull()

    element?.click()

    expect(hrefs).toEqual([])
  },
)

it('never shows the Expand control on a feed card with an overflowing body', () => {
  // jsdom has no layout; model a body far taller than PostBody's limit.
  vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(1000)
  const post: PostView = linkPost({
    body: 'Long paragraph. '.repeat(100) + 'END_OF_FULL_BODY',
  })

  target = document.createElement('div')
  document.body.appendChild(target)
  mounted = client.mount(Post, {
    target,
    props: { post, view: 'cozy', actions: false },
    intro: false,
  })
  client.flushSync()

  expect(target.textContent).toContain('Long paragraph.')
  expect(target.querySelector('button[title="Expand"]')).toBeNull()
})

it('removes the thumbnail when it fails to load and keeps the link card', () => {
  target = document.createElement('div')
  document.body.appendChild(target)
  mounted = client.mount(Post, {
    target,
    props: { post: linkPost(), view: 'cozy', actions: false },
    intro: false,
  })
  client.flushSync()

  const card = target.querySelector('[data-testid="link-card"]')
  const thumbnail = target.querySelector(
    'img[src="https://cdn.example.com/thumb.jpg"]',
  )
  expect(card).not.toBeNull()
  expect(thumbnail).not.toBeNull()
  expect(card?.contains(thumbnail)).toBe(true)

  thumbnail?.dispatchEvent(new Event('error'))
  client.flushSync()

  expect(
    target.querySelector('img[src="https://cdn.example.com/thumb.jpg"]'),
  ).toBeNull()
  const kept = target.querySelector('[data-testid="link-card"]')
  expect(kept).not.toBeNull()
  expect(kept?.getAttribute('href')).toBe(
    'https://www.thegamer.com/tim-sweeney/',
  )
  expect(kept?.textContent).toContain('www.thegamer.com')
})

// A bridged image often has no aspectRatio. Once it loads, its file is
// measured and it moves into the column frame (or the tall crop). The file is
// measured through a plain Image: with srcset width descriptors the shown
// image's naturalWidth is scaled and does not give the file's pixels. The
// measured file wins over a record aspectRatio that disagrees with it.
it.each([
  { natural: { width: 300, height: 100 }, frame: 'fit', ratio: undefined },
  { natural: { width: 438, height: 1097 }, frame: 'tall', ratio: undefined },
  {
    natural: { width: 438, height: 1097 },
    frame: 'tall',
    ratio: { width: 1, height: 1 },
  },
])(
  'frames a $frame image once its file is measured (record ratio $ratio)',
  async ({ natural, frame, ratio }) => {
    vi.stubGlobal(
      'Image',
      class {
        naturalWidth = natural.width
        naturalHeight = natural.height
        onload: (() => void) | null = null
        set src(_url: string) {
          queueMicrotask(() => this.onload?.())
        }
      },
    )
    target = document.createElement('div')
    document.body.appendChild(target)
    mounted = client.mount(Post, {
      target,
      props: { post: imagePost(ratio), view: 'cozy', actions: false },
      intro: false,
    })
    client.flushSync()

    if (!ratio) expect(target.querySelector('[data-feed-frame]')).toBeNull()
    // Not the framed image's blurred backdrop copy.
    const image = [
      ...target.querySelectorAll('img:not([aria-hidden="true"])'),
    ].find((element) =>
      (element.getAttribute('src') ?? '').includes(IMAGE_FULL),
    )
    expect(image).toBeDefined()
    if (!image) return
    image.dispatchEvent(new Event('load'))
    await vi.waitFor(() =>
      expect(
        target
          ?.querySelector('[data-feed-frame]')
          ?.getAttribute('data-feed-frame'),
      ).toBe(frame),
    )
    // A framed image grows to at most twice its file's size.
    if (frame === 'fit') {
      const framed = [
        ...(target
          .querySelector('[data-feed-frame]')
          ?.querySelectorAll('img') ?? []),
      ].at(-1)
      expect(framed?.style.maxWidth).toBe('600px')
    }
  },
)

it('gives a link-only card the same compact frame as a card under a body', () => {
  const cardClass = (post: PostView): string | undefined => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    const instance = client.mount(Post, {
      target: host,
      props: { post, view: 'cozy', actions: false },
      intro: false,
    })
    client.flushSync()
    const className = host.querySelector('[data-testid="link-card"]')?.className
    void client.unmount(instance, { outro: false })
    host.remove()
    return className
  }

  const withBody = cardClass(linkPost({ body: 'A short body.' }))
  expect(withBody).toBeDefined()
  expect(cardClass(linkPost({ body: '' }))).toBe(withBody)
})

it('shows an image post attachment as one link card on the post page', () => {
  const post = linkPost()
  target = document.createElement('div')
  document.body.appendChild(target)
  mounted = client.mount(Post, {
    target,
    props: {
      post: {
        ...post,
        embed: {
          $type: 'social.coves.embed.imagesWithAttachment#view',
          images: {
            $type: 'social.coves.embed.images#view',
            images: [
              { thumb: IMAGE_THUMB, fullsize: IMAGE_FULL, alt: 'A cat' },
            ],
          },
          attachment: {
            $type: 'social.coves.embed.external#viewExternal',
            uri: 'https://example.com/story',
            title: 'The story',
          },
        },
      },
      view: 'cozy',
      expandBody: true,
      actions: false,
    },
    intro: false,
  })
  client.flushSync()

  expect(target.querySelector('a.post-link')).toBeNull()
  const cards = target.querySelectorAll('[data-testid="link-card"]')
  expect(cards).toHaveLength(1)
  expect(cards[0]?.getAttribute('href')).toBe('https://example.com/story')
  expect(cards[0]?.textContent).toContain('The story')
  const image = target.querySelector('img[alt="A cat"]')
  expect(image).not.toBeNull()
  if (!image || !cards[0]) return
  expect(
    image.compareDocumentPosition(cards[0]) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy()
})
