// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { feedClickthroughUri } from './navigation'

vi.mock('$app/state', () => ({
  page: { url: new URL('https://coves.test/?sort=hot') },
}))
vi.mock('$app/navigation', () => ({ goto: vi.fn() }))

const POST_URI = 'at://did:plc:author/social.coves.community.post/3lpost'
const POST_HREF = '/c/gardening.test/post/author.test/3lpost'

let root: HTMLElement

beforeEach(() => {
  root = document.createElement('div')
  root.innerHTML = `
    <div data-post-uri="${POST_URI}">
      <a data-link="post" href="${POST_HREF}"><span data-link="title">Title</span></a>
      <a data-link="non-post" href="/u/author.test">Author</a>
      <a data-link="own-post-by-did" href="/c/gardening.test/post/did:plc:author/3lpost">Same post by DID</a>
      <a data-link="other-post" href="/c/gardening.test/post/author.test/3lother">Another post</a>
      <a data-link="malformed-host" href="http://[">Malformed host</a>
      <a data-link="malformed-port" href="https://example.test:99999/c/gardening.test/post/author.test/3lpost">Malformed port</a>
    </div>
    <a data-link="outside" href="${POST_HREF}">Same post, outside any card</a>
  `
  document.body.appendChild(root)
})

afterEach(() => {
  root.remove()
})

function element(kind: string): Element {
  const found = root.querySelector(`[data-link="${kind}"]`)
  if (!found) throw new Error(`Missing ${kind}`)
  return found
}

/** Dispatches a real event on `kind` and returns what the helper saw for it, rethrowing anything it threw. */
function clickthroughFor(
  kind: string,
  type: 'click' | 'auxclick',
  init: MouseEventInit = {},
): string | undefined {
  let result: string | undefined
  let thrown: unknown
  const listener = (event: Event) => {
    event.preventDefault()
    try {
      result = feedClickthroughUri(event as MouseEvent)
    } catch (error) {
      thrown = error
    }
  }
  root.addEventListener(type, listener)
  element(kind).dispatchEvent(
    new MouseEvent(type, { bubbles: true, cancelable: true, ...init }),
  )
  root.removeEventListener(type, listener)
  // Surface a throw from the helper in the test instead of as an uncaught listener error.
  if (thrown !== undefined) throw thrown
  return result
}

describe('feedClickthroughUri', () => {
  it.each([
    { name: 'a plain click', type: 'click' as const, init: { button: 0 } },
    {
      name: 'a ctrl click',
      type: 'click' as const,
      init: { button: 0, ctrlKey: true },
    },
    {
      name: 'a meta click',
      type: 'click' as const,
      init: { button: 0, metaKey: true },
    },
    {
      name: 'a middle-button auxclick',
      type: 'auxclick' as const,
      init: { button: 1 },
    },
  ])('returns the card uri for $name on a post link', ({ type, init }) => {
    expect(clickthroughFor('title', type, init)).toBe(POST_URI)
  })

  it('ignores a non-post link in the same card', () => {
    expect(clickthroughFor('post', 'click', { button: 0 })).toBe(POST_URI)
    expect(clickthroughFor('non-post', 'click', { button: 0 })).toBeUndefined()
  })

  it('ignores a post link outside any feed card', () => {
    expect(clickthroughFor('post', 'click', { button: 0 })).toBe(POST_URI)
    expect(clickthroughFor('outside', 'click', { button: 0 })).toBeUndefined()
  })

  it('ignores a right-button auxclick', () => {
    expect(clickthroughFor('post', 'auxclick', { button: 1 })).toBe(POST_URI)
    expect(clickthroughFor('post', 'auxclick', { button: 2 })).toBeUndefined()
  })

  it('ignores a link in the card to a different post, but credits a link to its own post by any owner segment', () => {
    expect(clickthroughFor('own-post-by-did', 'click', { button: 0 })).toBe(
      POST_URI,
    )
    expect(
      clickthroughFor('other-post', 'click', { button: 0 }),
    ).toBeUndefined()
  })

  it.each(['malformed-host', 'malformed-port'])(
    'returns undefined without throwing for a %s href in the card',
    (kind) => {
      expect(clickthroughFor('post', 'click', { button: 0 })).toBe(POST_URI)
      expect(clickthroughFor(kind, 'click', { button: 0 })).toBeUndefined()
    },
  )
})
