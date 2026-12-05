// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AtUri } from '$lib/api/coves/types'
import type { DID } from '$lib/types/atproto'
import type { CommunityActionSubject } from './community-action'
import type { CommunityBanRequest } from './moderation.svelte'

vi.mock('$app/environment', () => ({
  browser: true,
  building: false,
  dev: true,
  version: 'test',
}))
vi.mock('$env/dynamic/public', () => ({ env: {} }))
const state = vi.hoisted(() => ({ openModals: [] as string[] }))
vi.mock('$app/state', () => ({
  page: { state, url: new URL('http://localhost/') },
}))
vi.mock('$app/navigation', () => ({
  goto: vi.fn().mockResolvedValue(undefined),
  invalidateAll: vi.fn().mockResolvedValue(undefined),
  pushState: (_url: string, next: typeof state) => Object.assign(state, next),
  replaceState: (_url: string, next: typeof state) =>
    Object.assign(state, next),
}))
vi.mock('$lib/app/state/auth.svelte', () => ({
  profile: {
    isAuthenticated: true,
    sessionExpired: false,
    meta: { profile: 'moderator' },
    current: {
      type: 'authenticated',
      did: 'did:plc:moderator',
      handle: 'moderator.test',
      jwt: 'authenticated',
    },
  },
}))
vi.mock('$lib/api/client.svelte', () => ({ coves: () => ({}) }))
vi.mock('$lib/ui/kit', async (importOriginal) => ({
  ...(await importOriginal<typeof import('$lib/ui/kit')>()),
  toast: vi.fn(),
}))
const banSubmit = vi.hoisted(() => vi.fn())
vi.mock('$lib/feature/moderation/community-action', async (importOriginal) => ({
  ...(await importOriginal<
    typeof import('$lib/feature/moderation/community-action')
  >()),
  createCommunityBanSubmission: () => ({ submit: banSubmit, retry: vi.fn() }),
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

beforeEach(async () => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  vi.spyOn(window.history, 'back').mockImplementation(() => {})
  state.openModals = []
  banSubmit.mockReset()
  client = await import('svelte')
  const { shownModal } = await import('$lib/ui/kit/modal/modal')
  shownModal.set(undefined)
  target = document.createElement('div')
  document.body.appendChild(target)
})

afterEach(async () => {
  if (mounted) await client.unmount(mounted, { outro: false })
  mounted = undefined
  target.remove()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

async function openBan(subject: CommunityActionSubject | undefined) {
  const Modal = (await import('./AdminActionModal.svelte')).default
  const props: { open: boolean } & CommunityBanRequest<
    undefined,
    CommunityActionSubject | undefined
  > = {
    open: true,
    authority: 'community',
    mode: 'ban',
    account: {
      did: 'did:plc:banned' as DID,
      handle: 'banned.test',
      community: 'did:plc:community' as DID,
    },
    subject,
    refresh: async () => undefined,
    onRefreshed: vi.fn(),
    onSettled: vi.fn(),
  }
  mounted = client.mount(Modal, { target, props, intro: false })
  client.flushSync()
  const dialog = document.querySelector<HTMLElement>('[role="dialog"]')
  expect(dialog).not.toBeNull()
  return dialog as HTMLElement
}

describe('CommunityBanModal SubjectGone', () => {
  it.each([
    ['a post menu', { kind: 'post', uri: 'at://did:plc:a/p/1' as AtUri }],
    ['a comment menu', { kind: 'comment', uri: 'at://did:plc:a/c/1' as AtUri }],
    ['the bans list', undefined],
  ] as const)(
    'opened from %s, names the account, not the post or comment',
    async (_from, subject) => {
      banSubmit.mockResolvedValue({
        code: 'SubjectGone',
        errorName: 'InvalidSubject',
      })
      const dialog = await openBan(subject)

      const ban = [...dialog.querySelectorAll('button')].find(
        (element) => element.textContent?.trim() === 'Ban',
      )
      ban?.click()
      await vi.waitFor(() => {
        client.flushSync()
        expect(
          dialog.querySelector('[role="alert"]')?.textContent?.trim(),
        ).toBe('This account could not be found.')
      })
    },
  )
})
