// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  CommunityView,
  ListCommunitiesResponse,
} from '$lib/api/coves/types'
import type { DID } from '$lib/types/atproto'

vi.mock('$app/environment', () => ({
  browser: true,
  building: false,
  dev: true,
  version: 'test',
}))
vi.mock('$env/dynamic/public', () => ({ env: {} }))
async function svelteClientEntry(subpath: string): Promise<unknown> {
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

const auth = vi.hoisted(() => ({
  profile: {
    current: { type: 'guest' } as
      | { type: 'guest' }
      | { type: 'authenticated'; did: string; handle: string },
    isAuthenticated: false,
    meta: { profile: 'guest' },
    sessionExpired: false,
  },
}))
vi.mock('$lib/app/state/auth.svelte', () => auth)
const api = vi.hoisted(() => ({
  listCommunities: vi.fn(),
  searchCommunities: vi.fn(),
}))
vi.mock('$lib/api/client.svelte', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  coves: () => api,
}))

import { log } from '$lib/app/util/log'
import ModlogCommunityPicker from './ModlogCommunityPicker.svelte'

/** jsdom has no Web Animations; finish Svelte transitions at once so popovers open and close. */
class InstantAnimation {
  currentTime = 0
  playState = 'finished'
  effect = null
  cancel(): void {}
  set onfinish(callback: (() => void) | null) {
    callback?.()
  }
}
Object.assign(Element.prototype, {
  animate: () => new InstantAnimation(),
  getAnimations: () => [],
})

let target: HTMLDivElement
let client: typeof import('svelte')
let mounted: ReturnType<(typeof import('svelte'))['mount']> | undefined
const onSelect = vi.fn()

function community(did: string, displayName: string): CommunityView {
  return {
    did: did as DID,
    name: displayName.toLowerCase(),
    displayName,
    subscriberCount: 0,
    memberCount: 12,
    postCount: 0,
  }
}
const gaming = community('did:plc:gaming', 'Gaming')
const books = community('did:plc:books', 'Books')
const games = community('did:plc:games', 'Gamesmith')
const gamma = community('did:plc:gamma', 'Gamma Rays')

function signIn(signedIn: boolean) {
  auth.profile.current = signedIn
    ? { type: 'authenticated', did: 'did:plc:me', handle: 'me.test' }
    : { type: 'guest' }
  auth.profile.isAuthenticated = signedIn
}

beforeEach(async () => {
  signIn(false)
  api.listCommunities.mockReset()
  api.searchCommunities.mockReset()
  onSelect.mockReset()
  client = await import('svelte')
  target = document.createElement('div')
  document.body.appendChild(target)
})
afterEach(async () => {
  if (mounted) await client.unmount(mounted, { outro: false })
  mounted = undefined
  target.remove()
})

function mountPicker(props: { selected?: string; selectedName?: string }) {
  mounted = client.mount(ModlogCommunityPicker, {
    target,
    props: { ...props, onSelect },
  })
  client.flushSync()
}

function collapsed(element: Element | null | undefined): string {
  return (element?.textContent ?? '').replace(/\s+/g, ' ').trim()
}

/** The pill: a plain button (not a list option) whose text is the label. */
function trigger(label: string): HTMLElement | undefined {
  return [
    ...target.querySelectorAll<HTMLElement>('button, [role="button"]'),
  ].find((element) => collapsed(element) === label)
}

/** Picker list entries: buttons or options anywhere (the popover may portal), except the pill. */
let pill: HTMLElement | undefined
function options(): HTMLElement[] {
  return [
    ...document.body.querySelectorAll<HTMLElement>('button, [role="option"]'),
  ].filter((element) => element !== pill)
}
function option(text: string): HTMLElement | undefined {
  return options().find((element) => collapsed(element).includes(text))
}
function optionsContaining(text: string): HTMLElement[] {
  return options().filter((element) => collapsed(element).includes(text))
}

function searchInput(): HTMLInputElement | undefined {
  return [...document.body.querySelectorAll('input')].find(
    (input) =>
      input.getAttribute('aria-label') === 'Search communities' ||
      [...(input.labels ?? [])].some(
        (label) => collapsed(label) === 'Search communities',
      ),
  )
}

async function openPicker(label: string) {
  pill = trigger(label)
  expect(pill).toBeDefined()
  pill?.click()
  client.flushSync()
  await vi.waitFor(() => expect(api.listCommunities).toHaveBeenCalled())
}

function type(value: string) {
  const input = searchInput()
  expect(input).toBeDefined()
  if (!input) return
  input.value = value
  input.dispatchEvent(new Event('input', { bubbles: true }))
  client.flushSync()
}

/** Text nodes and option labels in document order, for section placement. */
function precedes(first: string, second: string): boolean {
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  let firstAt = -1
  let secondAt = -1
  for (
    let index = 0, node = walker.nextNode();
    node;
    node = walker.nextNode(), index++
  ) {
    const text = node.textContent?.trim() ?? ''
    if (firstAt < 0 && text.includes(first)) firstAt = index
    if (secondAt < 0 && text.includes(second)) secondAt = index
  }
  return firstAt >= 0 && secondAt >= 0 && firstAt < secondAt
}

function deferred<T>() {
  let resolve: (value: T) => void = () => {}
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

describe('modlog community picker', () => {
  it('C4: the pill reads All communities with no selection and the name of the selected community', async () => {
    mountPicker({})
    expect(trigger('All communities')).toBeInstanceOf(HTMLElement)

    if (mounted) await client.unmount(mounted, { outro: false })
    mounted = undefined
    mountPicker({ selected: 'did:plc:gaming', selectedName: 'Gaming' })
    expect(trigger('Gaming')).toBeInstanceOf(HTMLElement)
    expect(trigger('All communities')).toBeUndefined()
  })

  it('C4: signed in, an empty query lists subscribed communities under Subscribed and the rest under More communities', async () => {
    signIn(true)
    api.listCommunities.mockImplementation(
      (params?: { subscribed?: boolean }): Promise<ListCommunitiesResponse> =>
        Promise.resolve({
          communities: params?.subscribed ? [gaming] : [gaming, books],
        }),
    )
    mountPicker({})
    await openPicker('All communities')

    await vi.waitFor(() => expect(option('Books')).toBeDefined())
    expect(api.listCommunities).toHaveBeenCalledWith(
      expect.objectContaining({ subscribed: true }),
    )
    // The More communities list is not limited to subscriptions.
    expect(
      api.listCommunities.mock.calls.some(
        ([params]) =>
          (params as { subscribed?: boolean } | undefined)?.subscribed !== true,
      ),
    ).toBe(true)
    expect(precedes('Subscribed', 'Gaming')).toBe(true)
    expect(precedes('Gaming', 'More communities')).toBe(true)
    expect(precedes('More communities', 'Books')).toBe(true)
    // A subscribed community is listed once, under Subscribed.
    expect(optionsContaining('Gaming')).toHaveLength(1)
  })

  it('C4: a guest sees one list from listCommunities without the subscribed filter', async () => {
    api.listCommunities.mockResolvedValue({ communities: [gaming, books] })
    mountPicker({})
    await openPicker('All communities')

    await vi.waitFor(() => expect(option('Books')).toBeDefined())
    expect(option('Gaming')).toBeDefined()
    expect(
      api.listCommunities.mock.calls.every(
        ([params]) =>
          (params as { subscribed?: boolean } | undefined)?.subscribed !== true,
      ),
    ).toBe(true)
    expect(document.body.textContent).not.toContain('Subscribed')
  })

  it('C4: typing searches communities by the query and shows the results', async () => {
    api.listCommunities.mockResolvedValue({ communities: [books] })
    api.searchCommunities.mockResolvedValue({ communities: [games] })
    mountPicker({})
    await openPicker('All communities')

    type('gam')
    await vi.waitFor(() =>
      expect(api.searchCommunities).toHaveBeenCalledWith(
        expect.objectContaining({ q: 'gam' }),
      ),
    )
    await vi.waitFor(() => expect(option('Gamesmith')).toBeDefined())
    expect(option('Books')).toBeUndefined()
  })

  it('C4: the latest query wins when an older search resolves last', async () => {
    api.listCommunities.mockResolvedValue({ communities: [] })
    const older = deferred<ListCommunitiesResponse>()
    const newer = deferred<ListCommunitiesResponse>()
    api.searchCommunities.mockImplementation(({ q }: { q: string }) =>
      q === 'ga' ? older.promise : newer.promise,
    )
    mountPicker({})
    await openPicker('All communities')

    type('ga')
    await vi.waitFor(() =>
      expect(api.searchCommunities).toHaveBeenCalledWith(
        expect.objectContaining({ q: 'ga' }),
      ),
    )
    type('gam')
    await vi.waitFor(() =>
      expect(api.searchCommunities).toHaveBeenCalledWith(
        expect.objectContaining({ q: 'gam' }),
      ),
    )
    newer.resolve({ communities: [games] })
    await vi.waitFor(() => expect(option('Gamesmith')).toBeDefined())
    older.resolve({ communities: [gamma] })
    await new Promise((done) => setTimeout(done, 0))
    client.flushSync()
    expect(option('Gamma Rays')).toBeUndefined()
    expect(option('Gamesmith')).toBeDefined()
  })

  it('F12: results of the previous query disappear as soon as the query changes', async () => {
    api.listCommunities.mockResolvedValue({ communities: [] })
    api.searchCommunities.mockImplementation(({ q }: { q: string }) =>
      Promise.resolve({ communities: q === 'gam' ? [gaming] : [books] }),
    )
    mountPicker({})
    await openPicker('All communities')

    type('gam')
    await vi.waitFor(() => expect(option('Gaming')).toBeDefined())
    // Checked synchronously, before the 'boo' search's debounce elapses.
    type('boo')
    expect(option('Gaming')).toBeUndefined()
  })

  it('F12: an older search that resolves while the new query waits out its delay shows nothing', async () => {
    api.listCommunities.mockResolvedValue({ communities: [] })
    const older = deferred<ListCommunitiesResponse>()
    const newer = deferred<ListCommunitiesResponse>()
    api.searchCommunities.mockImplementation(({ q }: { q: string }) =>
      q === 'ga' ? older.promise : newer.promise,
    )
    mountPicker({})
    await openPicker('All communities')

    type('ga')
    await vi.waitFor(() =>
      expect(api.searchCommunities).toHaveBeenCalledWith(
        expect.objectContaining({ q: 'ga' }),
      ),
    )
    type('gam')
    // Resolved before the 200ms delay for 'gam' elapses.
    older.resolve({ communities: [gamma] })
    await Promise.resolve()
    await Promise.resolve()
    client.flushSync()
    expect(api.searchCommunities).not.toHaveBeenCalledWith(
      expect.objectContaining({ q: 'gam' }),
    )
    expect(option('Gamma Rays')).toBeUndefined()
  })

  it('R6: signed in, a failed subscribed list still shows the other communities without an error', async () => {
    signIn(true)
    api.listCommunities.mockImplementation(
      (params?: { subscribed?: boolean }): Promise<ListCommunitiesResponse> =>
        params?.subscribed
          ? Promise.reject(new Error('subscriptions unavailable'))
          : Promise.resolve({ communities: [gaming, books] }),
    )
    mountPicker({})
    await openPicker('All communities')

    await vi.waitFor(() => expect(option('Books')).toBeDefined())
    expect(option('Gaming')).toBeDefined()
    expect(document.body.textContent).not.toContain(
      'Could not load communities. Try again in a moment.',
    )
  })

  it('R6: a failed all-communities list shows the error message', async () => {
    signIn(true)
    api.listCommunities.mockImplementation(
      (params?: { subscribed?: boolean }): Promise<ListCommunitiesResponse> =>
        params?.subscribed
          ? Promise.resolve({ communities: [gaming] })
          : Promise.reject(new Error('listing unavailable')),
    )
    mountPicker({})
    await openPicker('All communities')

    await vi.waitFor(() =>
      expect(document.body.textContent).toContain(
        'Could not load communities. Try again in a moment.',
      ),
    )
  })

  it('R6: a failed all-communities list logs the error name only', async () => {
    const logError = vi.spyOn(log, 'error').mockImplementation(() => {})
    api.listCommunities.mockRejectedValue(
      new TypeError('listing failed for did:plc:viewer'),
    )
    mountPicker({})
    await openPicker('All communities')

    await vi.waitFor(() =>
      expect(logError).toHaveBeenCalledWith(
        '[ModlogCommunityPicker] listing communities failed',
        undefined,
        { errorName: 'TypeError' },
      ),
    )
    expect(JSON.stringify(logError.mock.calls)).not.toContain('did:plc:viewer')
    logError.mockRestore()
  })

  it('R6: a failed search logs the error name only', async () => {
    const logError = vi.spyOn(log, 'error').mockImplementation(() => {})
    api.listCommunities.mockResolvedValue({ communities: [books] })
    api.searchCommunities.mockRejectedValue(
      new TypeError('search failed for did:plc:viewer'),
    )
    mountPicker({})
    await openPicker('All communities')

    type('zzz')
    await vi.waitFor(() =>
      expect(logError).toHaveBeenCalledWith(
        '[ModlogCommunityPicker] community search failed',
        undefined,
        { errorName: 'TypeError' },
      ),
    )
    expect(JSON.stringify(logError.mock.calls)).not.toContain('did:plc:viewer')
    logError.mockRestore()
  })

  it('R6: a failed search shows the error message and not the no-results message', async () => {
    api.listCommunities.mockResolvedValue({ communities: [books] })
    api.searchCommunities.mockRejectedValue(new Error('search unavailable'))
    mountPicker({})
    await openPicker('All communities')

    type('zzz')
    await vi.waitFor(() =>
      expect(document.body.textContent).toContain(
        'Could not load communities. Try again in a moment.',
      ),
    )
    expect(document.body.textContent).not.toContain('No communities match')
  })

  /** The element whose whole text is `text`, if any. */
  function messageElement(text: string): Element | undefined {
    return [...document.body.querySelectorAll('*')].find(
      (element) => collapsed(element) === text && element.children.length === 0,
    )
  }

  it.each([
    {
      name: 'no-results',
      search: () => Promise.resolve({ communities: [] }),
      message: 'No communities match “zzz”',
    },
    {
      name: 'error',
      search: () => Promise.reject(new Error('search unavailable')),
      message: 'Could not load communities. Try again in a moment.',
    },
  ])(
    'R6: the $name message is announced from a status region',
    async ({ search, message }) => {
      api.listCommunities.mockResolvedValue({ communities: [books] })
      api.searchCommunities.mockImplementation(search)
      mountPicker({})
      await openPicker('All communities')

      type('zzz')
      await vi.waitFor(() => expect(messageElement(message)).toBeDefined())
      expect(messageElement(message)?.closest('[role="status"]')).not.toBeNull()
    },
  )

  it('R4: picking a community returns focus to the pill', async () => {
    api.listCommunities.mockResolvedValue({ communities: [gaming, books] })
    mountPicker({})
    await openPicker('All communities')

    await vi.waitFor(() => expect(option('Books')).toBeDefined())
    const booksOption = option('Books')
    booksOption?.focus()
    booksOption?.click()
    client.flushSync()
    await new Promise((done) => setTimeout(done, 0))
    expect(document.activeElement).toBe(pill)
  })

  it('C4: a search with no results says so', async () => {
    api.listCommunities.mockResolvedValue({ communities: [books] })
    api.searchCommunities.mockResolvedValue({ communities: [] })
    mountPicker({})
    await openPicker('All communities')

    type('zzz')
    await vi.waitFor(() =>
      expect(document.body.textContent).toContain('No communities match “zzz”'),
    )
  })

  it('C4: picking a community reports its DID', async () => {
    api.listCommunities.mockResolvedValue({ communities: [gaming, books] })
    mountPicker({})
    await openPicker('All communities')

    await vi.waitFor(() => expect(option('Books')).toBeDefined())
    option('Books')?.click()
    client.flushSync()
    expect(onSelect).toHaveBeenCalledWith('did:plc:books')
  })

  it('C4: picking All communities clears the community', async () => {
    api.listCommunities.mockResolvedValue({ communities: [gaming, books] })
    mountPicker({ selected: 'did:plc:gaming', selectedName: 'Gaming' })
    await openPicker('Gaming')

    await vi.waitFor(() => expect(option('All communities')).toBeDefined())
    option('All communities')?.click()
    client.flushSync()
    expect(onSelect).toHaveBeenCalledWith(undefined)
  })
})
