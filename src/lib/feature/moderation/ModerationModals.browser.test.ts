// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AtUri, CID, ModerationSubjectState } from '$lib/api/coves/types'
import type { DID } from '$lib/types/atproto'
import type {
  AdminActionStrongSubject,
  AdminActionSubject,
} from './admin-action'
import { XrpcError } from '$lib/api/coves/xrpc'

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
  meta: { profile: 'author' },
  current: {
    type: 'authenticated',
    did: 'did:plc:author',
    handle: 'author.test',
    jwt: 'authenticated',
  },
}))
vi.mock('$lib/app/state/auth.svelte', () => ({ profile }))
vi.mock('$lib/app/state/i18n', () => {
  const translate = (key: string, values?: Record<string, unknown>) =>
    values ? `${key} ${JSON.stringify(values)}` : key
  return {
    t: {
      get: translate,
      subscribe: (run: (translator: typeof translate) => void) => {
        run(translate)
        return () => {}
      },
    },
    locale: {
      set: () => {},
      subscribe: (run: (locale: string) => void) => {
        run('en')
        return () => {}
      },
    },
  }
})
const getSubjectState = vi.hoisted(() => vi.fn())
const removeContent = vi.hoisted(() => vi.fn())
const restoreContent = vi.hoisted(() => vi.fn())
const getCommunityState = vi.hoisted(() => vi.fn())
const restoreComment = vi.hoisted(() => vi.fn())
const toast = vi.hoisted(() => vi.fn())
vi.mock('$lib/api/client.svelte', () => ({
  coves: () => ({
    getSubjectState,
    removeContent,
    restoreContent,
    getCommunityState,
    restoreComment,
  }),
}))
vi.mock('$lib/ui/kit', async (importOriginal) => ({
  ...(await importOriginal<typeof import('$lib/ui/kit')>()),
  toast,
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

const subject: AdminActionStrongSubject = {
  kind: 'comment',
  uri: 'at://did:plc:author/social.coves.community.comment/one' as AtUri,
  cid: 'bafycomment' as CID,
}
const beforeState: ModerationSubjectState = {
  subject: subject.uri,
  version: 'v1',
  recordState: 'present',
  currentSubject: { uri: subject.uri, cid: subject.cid },
  moderation: { state: 'clear' },
}
const afterState: ModerationSubjectState = {
  subject: subject.uri,
  version: 'v2',
  recordState: 'present',
  currentSubject: { uri: subject.uri, cid: subject.cid },
  moderation: { state: 'removed' },
}
const item = {
  uri: subject.uri,
  cid: subject.cid,
  viewer: { moderation: [] as string[] },
}
const refresh = vi.fn(async (_subject: AdminActionSubject) => item)
const onRefreshed = vi.fn()
const onSettled = vi.fn()
let target: HTMLDivElement
let client: typeof import('svelte')
let mounted: ReturnType<(typeof import('svelte'))['mount']>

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
  const { modals } = await import('./moderation.svelte')
  modals.adminAction.open = false
  modals.adminAction.request = undefined
  modals.communityAction.open = false
  modals.communityAction.request = undefined
  getSubjectState.mockReset().mockResolvedValue({ state: beforeState })
  removeContent.mockReset()
  restoreContent.mockReset()
  getCommunityState.mockReset().mockResolvedValue({
    community: 'did:plc:community',
    subject: subject.uri,
    kind: 'comment',
    version: 7,
    comment: { removed: true },
  })
  restoreComment.mockReset()
  refresh.mockReset().mockResolvedValue(item)
  onRefreshed.mockReset()
  onSettled.mockReset()
  toast.mockReset()
  client = await import('svelte')
  const { shownModal } = await import('$lib/ui/kit/modal/modal')
  shownModal.set(undefined)
  target = document.createElement('div')
  document.body.appendChild(target)
  const ModerationModals = (await import('./ModerationModals.svelte')).default
  mounted = client.mount(ModerationModals, { target, intro: false })
  client.flushSync()
})

afterEach(async () => {
  await client.unmount(mounted, { outro: false })
  const { modals } = await import('./moderation.svelte')
  modals.adminAction.open = false
  modals.adminAction.request = undefined
  modals.communityAction.open = false
  modals.communityAction.request = undefined
  target.remove()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('ModerationModals admin action acceptance', () => {
  it('R-M1: restores a URI-only comment with a trimmed note through the opener', async () => {
    const restoreSubject: AdminActionSubject = {
      kind: 'comment',
      uri: subject.uri,
    }
    const removedState: ModerationSubjectState = {
      ...afterState,
      localRemoval: {
        serviceDid: 'did:web:coves.test' as DID,
        actionId: 'a1',
      },
    }
    const restoredState: ModerationSubjectState = {
      ...removedState,
      moderation: { state: 'clear' },
    }
    const result = { outcome: 'applied', state: restoredState }
    getSubjectState.mockResolvedValue({ state: removedState })
    restoreContent.mockResolvedValue(result)
    const { modals, openAdminAction } = await import('./moderation.svelte')
    openAdminAction({
      mode: 'restore',
      subject: restoreSubject,
      refresh,
      subjectOf: (refreshed: typeof item): AdminActionSubject => ({
        kind: 'comment',
        uri: refreshed.uri,
      }),
      onRefreshed,
      onSettled,
    })
    const dialog = await vi.waitFor(() => {
      client.flushSync()
      const found = document.querySelector<HTMLElement>(
        '[role="dialog"][aria-label="moderation.adminAction.restore.title"]',
      )
      expect(found).not.toBeNull()
      return found as HTMLElement
    })
    namedControl<HTMLInputElement>(
      dialog,
      'input[type="radio"]',
      'moderation.adminAction.reasons.spam',
    ).click()
    client.flushSync()
    const note = namedControl<HTMLTextAreaElement>(
      dialog,
      'textarea',
      'moderation.adminAction.privateNote',
    )
    note.value = '  checked  '
    note.dispatchEvent(new Event('input', { bubbles: true }))
    client.flushSync()
    namedControl<HTMLButtonElement>(
      dialog,
      'button',
      'moderation.adminAction.restore.confirm',
    ).click()

    await vi.waitFor(() => {
      client.flushSync()
      expect(onSettled).toHaveBeenCalledTimes(1)
      expect(dialog.isConnected).toBe(false)
      expect(modals.adminAction.open).toBe(false)
    })
    expect(getSubjectState).toHaveBeenCalledWith({ subject: subject.uri })
    expect(restoreContent).toHaveBeenCalledTimes(1)
    expect(restoreContent).toHaveBeenCalledWith(
      expect.objectContaining({
        reason: 'social.coves.moderation.defs#reasonSpam',
        privateNote: 'checked',
      }),
    )
    expect(removeContent).not.toHaveBeenCalled()
    expect(refresh).toHaveBeenCalledWith(restoreSubject)
    expect(onSettled).toHaveBeenCalledWith({ code: 'Applied', item, result })
  })

  it.each([
    { outcome: 'applied', refreshFails: false, code: 'Applied' },
    { outcome: 'unchanged', refreshFails: false, code: 'Unchanged' },
    { outcome: 'applied', refreshFails: true, code: 'AppliedRefreshFailed' },
    { outcome: 'unchanged', refreshFails: true, code: 'AppliedRefreshFailed' },
  ] as const)(
    'A: $outcome removal, refreshFails=$refreshFails settles with $code through the opener',
    async ({ outcome, refreshFails, code }) => {
      const result = { outcome, state: afterState }
      removeContent.mockResolvedValue(result)
      if (refreshFails)
        refresh.mockRejectedValueOnce(new TypeError('Failed to fetch'))
      const { modals, openAdminAction } = await import('./moderation.svelte')
      openAdminAction({
        subject,
        mode: 'remove',
        refresh,
        subjectOf: (refreshed: typeof item) => ({
          kind: 'comment',
          uri: refreshed.uri,
          cid: refreshed.cid,
        }),
        onRefreshed,
        onSettled,
      })
      await vi.waitFor(() => {
        client.flushSync()
        expect(
          document.querySelector(
            '[role="dialog"][aria-label="moderation.adminAction.title"]',
          ),
        ).not.toBeNull()
      })
      const dialog = document.querySelector(
        '[role="dialog"][aria-label="moderation.adminAction.title"]',
      ) as HTMLElement
      const reason = [
        ...dialog.querySelectorAll<HTMLInputElement>('input[type="radio"]'),
      ].find((radio) =>
        [...(radio.labels ?? [])].some(
          (label) =>
            label.textContent?.trim() === 'moderation.adminAction.reasons.spam',
        ),
      )
      expect(reason).toBeDefined()
      reason?.click()
      client.flushSync()
      const confirm = [
        ...dialog.querySelectorAll<HTMLButtonElement>('button'),
      ].find(
        (button) =>
          button.textContent?.trim() === 'moderation.adminAction.confirm',
      )
      expect(confirm).toBeDefined()
      confirm?.click()
      await vi.waitFor(() => {
        client.flushSync()
        expect(
          document.querySelector(
            '[role="dialog"][aria-label="moderation.adminAction.title"]',
          ),
        ).toBeNull()
        expect(modals.adminAction.open).toBe(false)
        expect(onSettled).toHaveBeenCalledTimes(1)
      })
      expect(onSettled).toHaveBeenCalledWith(
        refreshFails
          ? { code, state: afterState, result }
          : { code, item, result },
      )
    },
  )
})

const dialogSelector =
  '[role="dialog"][aria-label="moderation.adminAction.title"]'

async function waitForDialog() {
  await vi.waitFor(() => {
    client.flushSync()
    expect(document.querySelector(dialogSelector)).not.toBeNull()
  })
  return document.querySelector(dialogSelector) as HTMLElement
}

function namedControl<T extends HTMLElement>(
  scope: ParentNode,
  selector: string,
  name: string,
): T {
  const control = [...scope.querySelectorAll<T>(selector)].find(
    (element) =>
      [
        ...('labels' in element
          ? ((element as unknown as HTMLInputElement).labels ?? [])
          : []),
      ].some((label) => label.textContent?.trim() === name) ||
      element.textContent?.trim() === name,
  )
  expect(control, `Expected ${selector} named ${name}`).toBeDefined()
  return control as T
}

describe('ModerationModals admin action request lifecycle', () => {
  it.each([
    {
      settle: 'a failure',
      outcome: () =>
        Promise.reject(new XrpcError(400, 'InvalidRequest', 'Bad request')),
      toasts: [
        {
          content: 'moderation.adminAction.errors.actionFailed',
          type: 'error',
        },
      ],
      settledA: 0,
    },
    {
      settle: 'an applied removal',
      outcome: () => Promise.resolve({ outcome: 'applied', state: afterState }),
      toasts: [],
      settledA: 1,
    },
  ])(
    'B11: request A closed by Back and settled with $settle after B opens leaves B untouched',
    async ({ outcome, toasts, settledA }) => {
      let settleA: (() => void) | undefined
      removeContent.mockReturnValueOnce(
        new Promise((resolve, reject) => {
          settleA = () => outcome().then(resolve, reject)
        }),
      )
      const { modals, openAdminAction } = await import('./moderation.svelte')
      const subjectOf = (refreshed: typeof item): AdminActionStrongSubject => ({
        kind: 'comment',
        uri: refreshed.uri,
        cid: refreshed.cid,
      })
      const onSettledA = vi.fn()
      const onRefreshedA = vi.fn()
      openAdminAction({
        subject,
        mode: 'remove',
        refresh,
        subjectOf,
        onRefreshed: onRefreshedA,
        onSettled: onSettledA,
      })
      const dialogA = await waitForDialog()
      namedControl<HTMLInputElement>(
        dialogA,
        'input[type="radio"]',
        'moderation.adminAction.reasons.spam',
      ).click()
      client.flushSync()
      namedControl<HTMLButtonElement>(
        dialogA,
        'button',
        'moderation.adminAction.confirm',
      ).click()
      await vi.waitFor(() => expect(removeContent).toHaveBeenCalledTimes(1))

      modals.adminAction.open = false
      client.flushSync()
      expect(document.querySelector(dialogSelector)).toBeNull()

      const onSettledB = vi.fn()
      const onRefreshedB = vi.fn()
      openAdminAction({
        subject,
        mode: 'remove',
        refresh,
        subjectOf,
        onRefreshed: onRefreshedB,
        onSettled: onSettledB,
      })
      const requestB = modals.adminAction.request
      const dialogB = await waitForDialog()

      settleA?.()
      await vi.waitFor(() => {
        client.flushSync()
        expect(toast).toHaveBeenCalledTimes(toasts.length)
        expect(onSettledA).toHaveBeenCalledTimes(settledA)
      })
      await new Promise((resolve) => setTimeout(resolve, 0))
      client.flushSync()

      expect(modals.adminAction.open).toBe(true)
      expect(modals.adminAction.request).toBe(requestB)
      expect(dialogB.isConnected).toBe(true)
      expect(document.querySelector(dialogSelector)).toBe(dialogB)
      expect(onSettledB).not.toHaveBeenCalled()
      expect(onRefreshedB).not.toHaveBeenCalled()
      expect(onRefreshedA).not.toHaveBeenCalled()
      expect(toast.mock.calls.map(([options]) => options)).toEqual(toasts)
    },
  )
})

const communityDialogSelector =
  '[role="dialog"][aria-label="moderation.communityAction.restore.title"]'

async function waitForCommunityDialog() {
  await vi.waitFor(() => {
    client.flushSync()
    expect(document.querySelector(communityDialogSelector)).not.toBeNull()
  })
  return document.querySelector(communityDialogSelector) as HTMLElement
}

describe('ModerationModals community action request lifecycle', () => {
  it.each([
    {
      settle: 'a failure',
      outcome: () =>
        Promise.reject(new XrpcError(400, 'InvalidRequest', 'Bad request')),
      toasts: [
        {
          content: 'moderation.adminAction.errors.actionFailed',
          type: 'error',
        },
      ],
      settledA: 0,
    },
    {
      settle: 'an applied restore',
      outcome: () =>
        Promise.resolve({
          uri: subject.uri,
          version: 8,
          actionId: 'action-1',
          alreadyApplied: false,
        }),
      toasts: [],
      settledA: 1,
    },
  ])(
    'B11: community request A closed by Back and settled with $settle after B opens leaves B untouched',
    async ({ outcome, toasts, settledA }) => {
      let settleA: (() => void) | undefined
      restoreComment.mockReturnValueOnce(
        new Promise((resolve, reject) => {
          settleA = () => outcome().then(resolve, reject)
        }),
      )
      const { modals, openCommunityAction } =
        await import('./moderation.svelte')
      const onSettledA = vi.fn()
      const onRefreshedA = vi.fn()
      openCommunityAction({
        authority: 'community',
        mode: 'restore',
        subject: { kind: 'comment', uri: subject.uri },
        refresh,
        onRefreshed: onRefreshedA,
        onSettled: onSettledA,
      })
      const dialogA = await waitForCommunityDialog()
      namedControl<HTMLButtonElement>(
        dialogA,
        'button',
        'moderation.communityAction.restore.confirm',
      ).click()
      await vi.waitFor(() => expect(restoreComment).toHaveBeenCalledTimes(1))

      modals.communityAction.open = false
      client.flushSync()
      expect(document.querySelector(communityDialogSelector)).toBeNull()

      const onSettledB = vi.fn()
      const onRefreshedB = vi.fn()
      openCommunityAction({
        authority: 'community',
        mode: 'restore',
        subject: { kind: 'comment', uri: subject.uri },
        refresh,
        onRefreshed: onRefreshedB,
        onSettled: onSettledB,
      })
      const requestB = modals.communityAction.request
      const dialogB = await waitForCommunityDialog()

      settleA?.()
      await vi.waitFor(() => {
        client.flushSync()
        expect(toast).toHaveBeenCalledTimes(toasts.length)
        expect(onSettledA).toHaveBeenCalledTimes(settledA)
      })
      await new Promise((resolve) => setTimeout(resolve, 0))
      client.flushSync()

      expect(onSettledA).toHaveBeenCalledTimes(settledA)
      expect(modals.communityAction.open).toBe(true)
      expect(modals.communityAction.request).toBe(requestB)
      expect(dialogB.isConnected).toBe(true)
      expect(document.querySelector(communityDialogSelector)).toBe(dialogB)
      expect(onSettledB).not.toHaveBeenCalled()
      expect(onRefreshedB).not.toHaveBeenCalled()
      expect(onRefreshedA).not.toHaveBeenCalled()
      expect(toast.mock.calls.map(([options]) => options)).toEqual(toasts)
    },
  )

  // The path a failed chunk load for A takes after B has opened.
  it('B11: closing superseded community request A leaves request B open', async () => {
    const { modals, openCommunityAction, closeCommunityAction } =
      await import('./moderation.svelte')
    const request = () => ({
      authority: 'community' as const,
      mode: 'restore' as const,
      subject: { kind: 'comment' as const, uri: subject.uri },
      refresh,
      onRefreshed,
      onSettled,
    })
    openCommunityAction(request())
    const requestA = modals.communityAction.request
    openCommunityAction(request())
    const requestB = modals.communityAction.request
    if (!requestA) throw new Error('Expected request A to be open')
    const dialogB = await waitForCommunityDialog()

    closeCommunityAction(requestA)
    client.flushSync()

    expect(modals.communityAction.open).toBe(true)
    expect(modals.communityAction.request).toBe(requestB)
    expect(dialogB.isConnected).toBe(true)
  })
})
