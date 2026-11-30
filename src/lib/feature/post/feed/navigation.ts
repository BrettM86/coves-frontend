import { goto } from '$app/navigation'
import { page } from '$app/state'

const POST_PATH = /^\/c\/[^/]+\/post\/[^/]+\/[^/]+$/

/**
 * The same-origin post permalink `href` points to, or undefined when it points
 * elsewhere or does not parse as a URL.
 */
function postDestination(href: string): URL | undefined {
  let destination: URL
  try {
    destination = new URL(href, page.url)
  } catch {
    return undefined
  }
  if (
    destination.origin !== page.url.origin ||
    !POST_PATH.test(destination.pathname)
  ) {
    return undefined
  }
  return destination
}

/** The last path segment of a post permalink or at-uri: the post's record key. */
function recordKeyOf(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1)
}

export function handlePostFeedClick(event: MouseEvent): void {
  if (
    event.defaultPrevented ||
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey ||
    !(event.target instanceof Element)
  ) {
    return
  }

  const link = event.target.closest<HTMLAnchorElement>('a[href]')
  if (!link) return

  const target = link.getAttribute('target')
  if (target && target.toLowerCase() !== '_self') return
  if (
    link.hasAttribute('download') ||
    link
      .getAttribute('rel')
      ?.split(/\s+/)
      .some((token) => token.toLowerCase() === 'external') ||
    link.closest('[data-sveltekit-reload]')
  ) {
    return
  }

  const href = link.getAttribute('href')
  if (!href) return

  if (!postDestination(href)) return

  const postUri = link.closest<HTMLElement>('[data-post-uri]')?.dataset.postUri
  if (!postUri) return

  event.preventDefault()
  void goto(href, {
    state: {
      postFeedOrigin: {
        url: `${page.url.pathname}${page.url.search}${page.url.hash}`,
        scrollY: window.scrollY,
        anchor: {
          postUri,
          href,
          viewportTop: link.getBoundingClientRect().top,
        },
      },
    },
  })
}

/**
 * The feed item a click or middle-button auxclick opens: the enclosing card's
 * `data-post-uri` when the event is on a same-origin permalink to that card's
 * own post. The permalink's owner segment may be a handle or a DID, so only the
 * record keys are compared.
 */
export function feedClickthroughUri(event: MouseEvent): string | undefined {
  const opensLink =
    (event.type === 'click' && event.button === 0) ||
    (event.type === 'auxclick' && event.button === 1)
  if (!opensLink || !(event.target instanceof Element)) return undefined

  const link = event.target.closest<HTMLAnchorElement>('a[href]')
  const href = link?.getAttribute('href')
  if (!link || !href) return undefined

  const destination = postDestination(href)
  if (!destination) return undefined

  const postUri = link.closest<HTMLElement>('[data-post-uri]')?.dataset.postUri
  if (!postUri || recordKeyOf(destination.pathname) !== recordKeyOf(postUri)) {
    return undefined
  }
  return postUri
}
