import { describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import type { PostView } from '$lib/api/coves/types'
import { actionNames, leafWithText, renderPost } from './Post.feed-card.render'
import {
  GIF_CID,
  IMAGE_FULL,
  imagePost,
  linkPost,
  proxiedImagePost,
} from './Post.feed-card.fixture'

vi.mock('$env/dynamic/public', () => ({ env: {} }))

/** A feed card: cozy view without expandBody. */
const feedCard = (post = linkPost()) => renderPost(post, { view: 'cozy' })

const linkCard = (article: Element) =>
  article.querySelector('[data-testid="link-card"]')

const bodyPreview = (article: Element) => article.querySelector('.line-clamp-5')

const thumbnails = (root: Element) =>
  [...root.querySelectorAll('img')].filter((image) =>
    (image.getAttribute('src') ?? '').includes(
      'https://cdn.example.com/thumb.jpg',
    ),
  )

const follows = (first: Node, second: Node) =>
  Boolean(first.compareDocumentPosition(second) & 4) // DOCUMENT_POSITION_FOLLOWING

describe('Post feed card link card', () => {
  it('shows the host and no URL path', () => {
    const card = linkCard(feedCard())

    expect(card).not.toBeNull()
    if (!card) return
    expect(leafWithText(card, 'www.thegamer.com')).toHaveLength(1)
    expect(card.textContent).not.toContain('/tim-sweeney')
  })

  it('shows the external title when it differs from the post title', () => {
    const card = linkCard(feedCard())

    expect(card).not.toBeNull()
    if (!card) return
    expect(
      leafWithText(card, 'Tim Sweeney on the future of Epic'),
    ).toHaveLength(1)
  })

  it('keeps the title exactly once when it equals the external title', () => {
    const article = feedCard(linkPost({ embedTitle: 'nap time' }))
    const card = linkCard(article)

    expect(card).not.toBeNull()
    if (!card) return
    expect(card.textContent).not.toContain('nap time')
    const headings = [...article.querySelectorAll('h2')]
    expect(headings).toHaveLength(1)
    expect(leafWithText(article, 'nap time')).toHaveLength(1)
  })

  it('renders the card without an image when the embed has no thumb', () => {
    const article = feedCard(linkPost({ thumb: null }))
    const card = linkCard(article)

    expect(card).not.toBeNull()
    if (!card) return
    expect(card.getAttribute('href')).toBe(
      'https://www.thegamer.com/tim-sweeney/',
    )
    expect(leafWithText(card, 'www.thegamer.com')).toHaveLength(1)
    expect(thumbnails(article)).toHaveLength(0)
  })

  it('renders a non-interactive card for a non-http uri', () => {
    const article = feedCard(linkPost({ uri: 'javascript:alert(1)' }))
    const card = linkCard(article)

    expect(card).not.toBeNull()
    if (!card) return
    expect(card.tagName).not.toBe('A')
    expect(card.closest('a')).toBeNull()
    expect(card.querySelector('a')).toBeNull()
    expect(
      [...article.querySelectorAll('a')].filter((link) =>
        (link.getAttribute('href') ?? '').startsWith('javascript:'),
      ),
    ).toHaveLength(0)
  })

  it('shows the body in a borderless preview that keeps markdown links', () => {
    const article = feedCard()
    const body = bodyPreview(article)

    expect(body).not.toBeNull()
    if (!body) return
    expect(
      body.closest('.bg-inset-surface, .border-inset-border')?.className,
    ).toBeUndefined()
    expect(body.textContent).toContain('Sweeney spoke at length.')
    const link = body.querySelector('a')
    expect(link?.getAttribute('href')).toBe('https://example.com/interview')
    expect(link?.textContent?.trim()).toBe('the interview')
  })

  it('preserves line breaks in feed preview paragraph styles', () => {
    // Newlines survive in textContent even when the browser collapses them.
    const appStyles = readFileSync(
      new URL('../../../app.css', import.meta.url),
      'utf8',
    )
    expect(appStyles).toMatch(
      /\.feed-body-preview\s+\.content-prose\s+p\s*\{[^}]*white-space:\s*pre-line\s*;/,
    )
  })

  it.each([
    {
      name: 'three lines',
      body: 'first\nsecond\nthird',
      text: 'first\nsecond\nthird',
    },
    { name: 'two lines', body: 'alpha\nbeta', text: 'alpha\nbeta' },
  ])('keeps the single line breaks of a $name plain body', ({ body, text }) => {
    const article = feedCard(linkPost({ body }))
    const paragraphs = article.querySelectorAll(
      '.feed-body-preview .content-prose p',
    )
    expect([...paragraphs].map((paragraph) => paragraph.textContent)).toEqual([
      text,
    ])
  })

  // line-clamp-5 counts line boxes, not the blank-line margins between
  // paragraphs, so the preview also caps its box at five line-heights.
  it('caps the body preview at five line-heights', () => {
    const preview = feedCard(
      linkPost({ body: 'one\n\ntwo\n\nthree\n\nfour\n\nfive' }),
    ).querySelector('.feed-body-preview')

    expect(preview).not.toBeNull()
    if (!preview) return
    expect(preview.classList.contains('line-clamp-5')).toBe(true)
    expect(preview.classList.contains('max-h-[5lh]')).toBe(true)
  })

  it('uses the title and body typography for each post layout', () => {
    const cozy = feedCard()
    const compact = renderPost(linkPost(), { view: 'compact' })
    const detail = renderPost(linkPost(), { view: 'cozy', expandBody: true })

    for (const [article, selector] of [
      [cozy, 'h2.feed-title'],
      [compact, 'h2.compact-title'],
      [detail, 'h1.post-title'],
    ] as const) {
      const title = article.querySelector(selector)
      expect(title?.textContent?.trim()).toBe('nap time')
      expect(title?.querySelectorAll('a')).toHaveLength(1)
      expect(title?.querySelectorAll('p')).toHaveLength(0)
    }
    expect(cozy.querySelector('.feed-body-preview')?.textContent).toContain(
      'Sweeney spoke at length.',
    )
    expect(detail.querySelector('section.post-body')?.textContent).toContain(
      'Sweeney spoke at length.',
    )
  })

  it('shows a YouTube link as the player plus one link card without a thumbnail', () => {
    const article = feedCard(
      linkPost({ uri: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' }),
    )
    const cards = article.querySelectorAll('[data-testid="link-card"]')

    expect(article.querySelector('.iframe-container')).not.toBeNull()
    expect(cards).toHaveLength(1)
    expect(cards[0].getAttribute('href')).toBe(
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    )
    expect(cards[0].querySelector('img:not([width="15"])')).toBeNull()
    expect(cards[0].querySelector('.thumb')).toBeNull()
  })

  it('renders a body longer than 1000 characters through to its end', () => {
    const body = 'Long paragraph. '.repeat(100) + 'END_OF_FULL_BODY'
    const preview = bodyPreview(feedCard(linkPost({ body })))

    expect(preview).not.toBeNull()
    expect(preview?.textContent).toContain('END_OF_FULL_BODY')
  })
})

describe('Post feed card images', () => {
  const mainImage = (article: Element) =>
    [...article.querySelectorAll('img')].find((image) =>
      (image.getAttribute('src') ?? '').includes(IMAGE_FULL),
    )

  /** Class tokens of the image and its ancestors up to (not including) the article. */
  function classesUpTo(image: Element, article: Element): string[] {
    const tokens: string[] = []
    for (
      let element: Element | null = image;
      element && element !== article;
      element = element.parentElement
    )
      tokens.push(...element.classList)
    return tokens
  }

  it('does not force a feed image to full width and caps it at 560px', () => {
    const article = feedCard(imagePost())
    const image = mainImage(article)

    expect(image).toBeDefined()
    if (!image) return
    expect(image.classList.contains('max-h-[560px]')).toBe(true)
    expect(image.classList.contains('max-h-[60vh]')).toBe(false)
    expect(
      classesUpTo(image, article).filter(
        (token) => token === 'w-full' || token.endsWith(':w-full'),
      ),
    ).toEqual([])
  })

  /** The image's inline style declarations, as written. */
  const inlineStyle = (image: Element): Record<string, string> =>
    Object.fromEntries(
      (image.getAttribute('style') ?? '')
        .split(';')
        .map((declaration) => declaration.split(':'))
        .filter((parts) => parts.length === 2)
        .map(([property, value]) => [property.trim(), value.trim()]),
    )

  // The record's blob, not the view, says the image is a GIF. A GIF keeps its
  // original file: the proxy's WebP <source> would be a still frame.
  it.each([
    ['image/gif', 0],
    ['image/jpeg', 1],
  ])('gives a %s image %i <source> elements', (mimeType, sources) => {
    const article = feedCard(proxiedImagePost(mimeType))
    const image = [
      ...article.querySelectorAll('img:not([aria-hidden="true"])'),
    ].find((candidate) =>
      (candidate.getAttribute('src') ?? '').endsWith(GIF_CID),
    )
    const picture = image?.closest('picture')

    expect(picture).toBeTruthy()
    expect(picture?.querySelectorAll('source')).toHaveLength(sources)
  })

  it('reserves no width for a feed image without an aspectRatio', () => {
    const image = mainImage(feedCard(imagePost()))

    expect(image).toBeDefined()
    if (!image) return
    expect(inlineStyle(image).width).toBeUndefined()
  })

  it('keeps the detail page image at full width and 60vh', () => {
    const article = renderPost(imagePost(), { view: 'cozy', expandBody: true })
    const image = mainImage(article)

    expect(image).toBeDefined()
    if (!image) return
    // The gallery tile around the image holds the 60vh cap.
    expect(classesUpTo(image, article)).toContain('max-h-[60vh]')
    expect(image.classList.contains('max-h-[560px]')).toBe(false)
    expect(classesUpTo(image, article)).toContain('[&>*]:w-full')
    // A display override on the wrapper would turn a gallery grid to block.
    expect(
      classesUpTo(image, article).filter((token) =>
        /^\[&>\*\]:(block|flex|grid|inline)/.test(token),
      ),
    ).toEqual([])
  })
})

describe('Post feed card hostile native image', () => {
  it.each(['cozy', 'compact'] as const)(
    'renders a %s post with a file: image as text only',
    (view) => {
      const hostile = 'file:///etc/passwd'
      const post: PostView = {
        ...imagePost(),
        embed: {
          $type: 'social.coves.embed.images#view',
          images: [{ thumb: hostile, fullsize: hostile, alt: 'A cat' }],
        },
      }
      const article = renderPost(post, { view })
      // The header's community avatar is the only image a text post shows.
      const imagesOutsideHeader = [...article.querySelectorAll('img')]
        .filter((image) => !image.closest('header'))
        .map((image) => image.getAttribute('src'))

      expect(imagesOutsideHeader).toEqual([])
      expect(article.querySelectorAll('[data-gallery-tile]')).toHaveLength(0)
      expect(article.textContent).not.toContain('Image unavailable')
      expect(leafWithText(article, 'nap time')).toHaveLength(1)
    },
  )

  const hostileFirstPost = (): PostView => ({
    ...imagePost(),
    embed: {
      $type: 'social.coves.embed.images#view',
      images: [
        {
          thumb: 'file:///etc/passwd',
          fullsize: 'file:///etc/passwd',
          alt: 'A cat',
        },
        {
          thumb: 'https://cdn.example.com/second-thumb.jpg',
          fullsize: 'https://cdn.example.com/second-full.jpg',
          alt: 'A dog',
        },
      ],
    },
  })
  const imageSourcesOutsideHeader = (article: HTMLElement) =>
    [...article.querySelectorAll('img')]
      .filter((image) => !image.closest('header'))
      .map((image) => image.getAttribute('src'))

  it('keeps a cozy gallery whose first image is hostile and second is https', () => {
    const article = renderPost(hostileFirstPost(), { view: 'cozy' })
    const tiles = article.querySelectorAll('[data-gallery-tile]')
    const sources = imageSourcesOutsideHeader(article)

    expect(tiles).toHaveLength(2)
    expect(tiles[0]?.textContent).toContain('Image unavailable')
    expect(sources).toContain('https://cdn.example.com/second-thumb.jpg')
    expect(sources).not.toContain('file:///etc/passwd')
  })

  it('shows the compact thumbnail of a hostile first image as unavailable', () => {
    // The compact thumbnail is always images[0]; the second image is not shown.
    const article = renderPost(hostileFirstPost(), { view: 'compact' })

    expect(imageSourcesOutsideHeader(article)).toEqual([])
    expect(article.textContent).toContain('Image unavailable')
  })
})

describe('Post feed card acceptance', () => {
  it.each(['cozy', 'compact'] as const)(
    'groups both %s post votes on one recessed surface',
    (view) => {
      const article = renderPost(linkPost(), { view })
      const votes = article.querySelector('footer [role="group"]')
      expect(votes?.querySelectorAll('button')).toHaveLength(2)
      expect(votes?.classList.contains('bg-recessed')).toBe(true)
    },
  )

  it('orders header, title, body preview, one link card, then the action footer', () => {
    const article = feedCard()
    const header = article.querySelector('header')
    const title = article.querySelector('h2')
    const body = bodyPreview(article)
    const card = linkCard(article)
    const footer = article.querySelector('footer')

    expect(title?.textContent?.trim()).toBe('nap time')
    expect(header).not.toBeNull()
    expect(body).not.toBeNull()
    expect(card).not.toBeNull()
    expect(footer).not.toBeNull()
    if (!header || !title || !body || !card || !footer) return

    expect(follows(header, title)).toBe(true)
    expect(follows(title, body)).toBe(true)
    expect(follows(body, card)).toBe(true)
    expect(follows(card, footer)).toBe(true)

    // One anchor to the link, and it is the card holding host and thumbnail.
    const anchors = [...article.querySelectorAll('a')].filter(
      (link) =>
        link.getAttribute('href') === 'https://www.thegamer.com/tim-sweeney/',
    )
    expect(anchors).toEqual([card])
    expect(card.getAttribute('target')).toBe('_blank')
    expect((card.getAttribute('rel') ?? '').split(/\s+/)).toEqual(
      expect.arrayContaining(['noopener', 'noreferrer']),
    )
    expect(leafWithText(card, 'www.thegamer.com')).toHaveLength(1)
    expect(thumbnails(article)).toHaveLength(1)
    expect(card.contains(thumbnails(article)[0])).toBe(true)

    expect(
      article.querySelector('[data-testid="external-link-bar"]'),
    ).toBeNull()
  })

  it('renders feed header, body preview, link card and feed action bar together', () => {
    const article = feedCard()

    const communityLink = article.querySelector('header a[href^="/c/"]')
    expect(communityLink).not.toBeNull()
    if (!communityLink) return
    expect(leafWithText(communityLink, '!cats')).toHaveLength(1)

    expect(bodyPreview(article)).not.toBeNull()
    expect(linkCard(article)).not.toBeNull()
    expect(actionNames(article)).toEqual([
      'Upvote',
      'Downvote',
      'Comments',
      'Share',
      'More actions',
    ])
  })
})
