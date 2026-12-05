import { expect, vi } from 'vitest'
import type { ComponentProps } from 'svelte'
import type {
  AtUri,
  CommunityBan,
  CommunityModerationToken,
  CommunityViewDetailed,
  ProfileViewDetailed,
} from '$lib/api/coves/types'
import { XrpcError } from '$lib/api/coves/xrpc'
import type { DID, Handle } from '$lib/types/atproto'
import type BansPage from './+page.svelte'

// Shared fixtures and DOM lookups for the Banned accounts page tests. Each
// test file keeps its own vi.mock calls, which Vitest hoists per file.

export type BansPageData = ComponentProps<typeof BansPage>['data']

export const COMMUNITY_DID = 'did:plc:modareacommunityabcdefg' as DID
export const DID_A = 'did:plc:bannedaliceaaaaaaaaaaaaa' as DID
export const DID_B = 'did:plc:bannedbobbbbbbbbbbbbbbbb' as DID
export const DID_C = 'did:plc:bannedcarolccccccccccccc' as DID

export const community: CommunityViewDetailed = {
  did: COMMUNITY_DID,
  handle: 'c-modarea.coves.social' as Handle,
  name: 'modarea',
  subscriberCount: 4,
  memberCount: 4,
  postCount: 9,
  createdAt: '2026-10-01T00:00:00.000Z',
  allowExternalDiscovery: true,
}

export function ban(
  subject: DID,
  fields: Partial<Omit<CommunityBan, 'subject'>> = {},
): CommunityBan {
  return {
    subject,
    uri: `at://${COMMUNITY_DID}/social.coves.community.ban/${subject.slice(-4)}` as AtUri,
    cid: `bafy${subject.slice(-6)}`,
    indexedAt: '2026-11-20T12:00:00.000Z',
    active: true,
    ...fields,
  }
}

/** A getProfile implementation answering from `handles`, 400 otherwise. */
export function profileLookup(
  handles: Partial<Record<DID, string>>,
): ({ actor }: { actor: string }) => Promise<ProfileViewDetailed> {
  return ({ actor }) => {
    const handle = handles[actor as DID]
    return handle
      ? Promise.resolve({ did: actor, handle } as ProfileViewDetailed)
      : Promise.reject(new XrpcError(400, 'ProfileNotFound', 'not found'))
  }
}

export function bansPageData(
  communityModeration: CommunityModerationToken[],
): BansPageData {
  return {
    sessionExpired: false,
    sessionGeneration: undefined,
    lang: 'en',
    session: null,
    authError: null,
    community: {
      ...community,
      viewer: { role: 'moderator', communityModeration },
    },
  } as unknown as BansPageData
}

/** jsdom has no Web Animations; finish Svelte transitions at once. */
class InstantAnimation {
  currentTime = 0
  playState = 'finished'
  effect = null
  cancel(): void {}
  set onfinish(callback: (() => void) | null) {
    callback?.()
  }
}

export function installInstantAnimations(): void {
  Object.assign(Element.prototype, {
    animate: () => new InstantAnimation(),
    getAnimations: () => [],
  })
}

export function stubObservers(): void {
  const NoopObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  vi.stubGlobal('ResizeObserver', NoopObserver)
  vi.stubGlobal('IntersectionObserver', NoopObserver)
}

export function collapsed(element: Element | null | undefined): string {
  return (element?.textContent ?? '').replace(/\s+/g, ' ').trim()
}

export function buttonIn(
  root: ParentNode | undefined,
  text: string,
): HTMLElement | undefined {
  if (!root) return undefined
  return [
    ...root.querySelectorAll<HTMLElement>('button, [role="button"]'),
  ].find((element) => collapsed(element) === text)
}

export function control(text: string): HTMLElement | undefined {
  return [
    ...document.body.querySelectorAll<HTMLElement>(
      'button, [role="button"], a',
    ),
  ].find((element) => collapsed(element) === text)
}

export function inputByLabel(text: string): HTMLInputElement | undefined {
  return [...document.body.querySelectorAll('input')].find(
    (input) =>
      input.getAttribute('aria-label') === text ||
      [...(input.labels ?? [])].some((label) => collapsed(label) === text),
  )
}

/** Lookups bound to the page's mount target. */
export function bansDom(context: {
  target: () => HTMLElement
  flush: () => void
}) {
  function profileLinks(): HTMLAnchorElement[] {
    return [
      ...context.target().querySelectorAll<HTMLAnchorElement>('a[href]'),
    ].filter((anchor) =>
      decodeURIComponent(anchor.getAttribute('href') ?? '').includes(
        '/profile/',
      ),
    )
  }

  /** The profile link whose visible text is `name`. */
  function profileLink(name: string): HTMLAnchorElement | undefined {
    return profileLinks().find((anchor) => collapsed(anchor) === name)
  }

  /** The nearest ancestor of `element` that carries a ban state ("In force" or "Ended"). */
  function rowOf(element: Element | undefined): HTMLElement | undefined {
    let current = element?.parentElement ?? null
    while (current && current !== context.target().parentElement) {
      const text = collapsed(current)
      if (text.includes('In force') || text.includes('Ended')) return current
      current = current.parentElement
    }
    return undefined
  }

  async function waitForProfileLink(name: string): Promise<HTMLAnchorElement> {
    let found: HTMLAnchorElement | undefined
    await vi.waitFor(() => {
      context.flush()
      found = profileLink(name)
      expect(found, `profile link "${name}"`).toBeDefined()
    })
    if (!found) throw new Error(`profile link "${name}" not found`)
    return found
  }

  async function waitForText(text: string): Promise<void> {
    await vi.waitFor(() => {
      context.flush()
      expect(collapsed(context.target())).toContain(text)
    })
  }

  return { profileLinks, profileLink, rowOf, waitForProfileLink, waitForText }
}
