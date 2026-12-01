// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AtUri, CID, ModerationSubjectState } from '$lib/api/coves/types'
import type { DID } from '$lib/types/atproto'
import type {
  AdminActionStrongSubject,
  AdminActionSubject,
} from './admin-action'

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
const profile = vi.hoisted(() => ({
  isAuthenticated: true,
  sessionExpired: false,
  meta: { profile: 'admin' },
  current: {
    type: 'authenticated',
    did: 'did:plc:admin',
    handle: 'admin.test',
    jwt: 'authenticated',
  },
}))
vi.mock('$lib/app/state/auth.svelte', () => ({ profile }))
const getSubjectState = vi.hoisted(() => vi.fn())
const labelContent = vi.hoisted(() => vi.fn())
const retractContentLabel = vi.hoisted(() => vi.fn())
vi.mock('$lib/api/client.svelte', () => ({
  coves: () => ({ getSubjectState, labelContent, retractContentLabel }),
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

const commentSubject: AdminActionStrongSubject & { kind: 'comment' } = {
  kind: 'comment',
  uri: 'at://did:plc:author/social.coves.community.comment/c1' as AtUri,
  cid: 'bafy-comment-onscreen' as CID,
}
const labelState: ModerationSubjectState = {
  subject: commentSubject.uri,
  version: 'v1',
  recordState: 'present',
  currentSubject: { uri: commentSubject.uri, cid: commentSubject.cid },
  moderation: { state: 'clear' },
}
const retractState: ModerationSubjectState = {
  ...labelState,
  version: 'v4',
  moderation: { state: 'clear', contentLabels: [{ value: 'nsfw' }] },
  localLabels: [
    {
      value: 'nsfw',
      action: { serviceDid: 'did:web:coves.test' as DID, actionId: 'l1' },
    },
  ],
}
const refreshedItem = { uri: commentSubject.uri, cid: commentSubject.cid }
const refresh = vi.fn(
  async (_subject: AdminActionSubject): Promise<unknown> => refreshedItem,
)
const onRefreshed = vi.fn()
const onSettled = vi.fn()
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
  getSubjectState.mockReset()
  labelContent.mockReset().mockResolvedValue({
    outcome: 'applied',
    state: {
      ...labelState,
      moderation: { state: 'clear', contentLabels: [{ value: 'nsfw' }] },
    },
  })
  retractContentLabel.mockReset().mockResolvedValue({
    outcome: 'applied',
    state: { ...retractState, moderation: { state: 'clear' }, localLabels: [] },
  })
  refresh.mockReset().mockResolvedValue(refreshedItem)
  onRefreshed.mockReset()
  onSettled.mockReset()
  client = await import('svelte')
  const { shownModal } = await import('$lib/ui/kit/modal/modal')
  shownModal.set(undefined)
  target = document.createElement('div')
  document.body.appendChild(target)
})

afterEach(async () => {
  const component = mounted
  mounted = undefined
  if (component) await client.unmount(component, { outro: false })
  target.remove()
  document.body
    .querySelectorAll('[role="dialog"]')
    .forEach((dialog) => dialog.remove())
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

async function openCommentAction(
  mode: 'label' | 'retract',
): Promise<HTMLElement> {
  getSubjectState.mockResolvedValue({
    state: mode === 'label' ? labelState : retractState,
  })
  const Modal = (await import('./AdminActionModal.svelte')).default
  const subjectOf = (item: unknown) => ({
    kind: 'comment' as const,
    uri: (item as typeof refreshedItem).uri,
    cid: (item as typeof refreshedItem).cid,
  })
  const callbacks = { refresh, onRefreshed, onSettled }
  mounted = client.mount(Modal, {
    target,
    props:
      mode === 'label'
        ? {
            open: true,
            mode,
            subject: commentSubject,
            subjectOf,
            ...callbacks,
          }
        : {
            open: true,
            mode,
            subject: commentSubject,
            subjectOf,
            ...callbacks,
          },
    intro: false,
  })
  client.flushSync()
  const dialog = document.body.querySelector<HTMLElement>('[role="dialog"]')
  expect(dialog, 'admin action dialog').not.toBeNull()
  if (!dialog) throw new Error('Missing admin action dialog')
  return dialog
}

describe('AdminActionModal with a comment subject', () => {
  it.each([
    {
      mode: 'label',
      title: 'Mark comment NSFW',
      scope: 'This comment will be marked NSFW on this server for everyone.',
      postTitle: 'Mark post NSFW',
      postScope: 'This post will be marked NSFW on this server for everyone.',
    },
    {
      mode: 'retract',
      title: 'Retract comment NSFW label',
      scope:
        "This server's NSFW label will be retracted from this comment for everyone.",
      postTitle: 'Retract post NSFW label',
      postScope:
        "This server's NSFW label will be retracted from this post for everyone.",
    },
  ] as const)(
    '$mode mode shows comment wording in the title and scope',
    async ({ mode, title, scope, postTitle, postScope }) => {
      const dialog = await openCommentAction(mode)

      expect(dialog.getAttribute('aria-label')).toBe(title)
      expect(dialog.textContent).toContain(title)
      expect(dialog.textContent).toContain(scope)
      expect(dialog.textContent).not.toContain(postTitle)
      expect(dialog.textContent).not.toContain(postScope)
    },
  )

  it('confirming a comment label sends the comment strong ref to labelContent', async () => {
    const dialog = await openCommentAction('label')
    const confirm = [...dialog.querySelectorAll('button')].find(
      (button) => button.textContent?.trim() === 'Mark NSFW',
    )
    expect(confirm, 'Mark NSFW confirm').toBeDefined()
    confirm?.click()

    await vi.waitFor(() => {
      client.flushSync()
      expect(onSettled).toHaveBeenCalledWith(
        expect.objectContaining({ code: 'Applied', item: refreshedItem }),
      )
    })
    expect(labelContent).toHaveBeenCalledWith(
      expect.objectContaining({
        subject: {
          uri: 'at://did:plc:author/social.coves.community.comment/c1',
          cid: 'bafy-comment-onscreen',
        },
      }),
    )
  })
})
