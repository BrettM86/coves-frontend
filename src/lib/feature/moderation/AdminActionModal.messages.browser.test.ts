// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AtUri, CID, ModerationSubjectState } from '$lib/api/coves/types'
import type {
  AdminActionOutcome,
  AdminActionStrongSubject,
  AdminActionSubject,
} from './admin-action'
import { adminActionCodesKeepingModalOpen } from './admin-action'
import en from '$lib/app/state/i18n/en.json'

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
const submit = vi.hoisted(() => vi.fn())
const retry = vi.hoisted(() => vi.fn())
vi.mock('./admin-action', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./admin-action')>()),
  createRemovalSubmission: () => ({ submit, retry }),
  createRestoreSubmission: () => ({ submit, retry }),
  createRetractSubmission: () => ({ submit, retry }),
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
const restoreSubject: AdminActionSubject = { kind: 'comment', uri: subject.uri }
const retractSubject: AdminActionSubject = {
  kind: 'post',
  uri: 'at://did:plc:author/social.coves.community.postv2/p1' as AtUri,
  cid: 'bafy-onscreen' as CID,
}
const rereadState: ModerationSubjectState = {
  subject: subject.uri,
  version: 'v2',
  recordState: 'present',
  currentSubject: { uri: subject.uri, cid: subject.cid },
  moderation: { state: 'clear' },
}
const item = { uri: subject.uri, cid: subject.cid }
const retractItem = { uri: retractSubject.uri, cid: 'bafy-next' as CID }
const refresh = vi.fn(async (_subject: AdminActionSubject) => item)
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
  submit.mockReset()
  retry.mockReset()
  refresh.mockReset().mockResolvedValue(item)
  onRefreshed.mockReset()
  onSettled.mockReset()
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

const messages: Record<string, string> = {
  ActionFailed: 'moderation.adminAction.errors.actionFailed',
  ContentChanged: 'moderation.adminAction.errors.contentChanged',
  DecisionChanged: 'moderation.adminAction.errors.decisionChanged',
  EditedSinceRemoval:
    'moderation.adminAction.restore.comment.editedSinceRemoval',
  NoteTooLong: 'moderation.adminAction.errors.noteTooLong',
  NothingToRestore: 'moderation.adminAction.errors.nothingToRestore',
  NothingToRetract: 'moderation.adminAction.errors.nothingToRetract',
  PermissionLost: 'moderation.adminAction.errors.permissionLost',
  StateConflict: 'moderation.adminAction.errors.stateConflict',
  StateReadFailed: 'moderation.adminAction.errors.stateReadFailed',
  SubjectGone: 'moderation.adminAction.errors.subjectGone',
  Temporary: 'moderation.adminAction.errors.temporary',
}

const outcomes: Record<string, AdminActionOutcome<typeof item>> = {
  ActionFailed: { code: 'ActionFailed', errorName: 'InvalidRequest' },
  ContentChanged: { code: 'ContentChanged', item, state: rereadState },
  DecisionChanged: { code: 'DecisionChanged', item, state: rereadState },
  EditedSinceRemoval: { code: 'EditedSinceRemoval' },
  NoteTooLong: { code: 'NoteTooLong' },
  NothingToRestore: { code: 'NothingToRestore', item, state: rereadState },
  NothingToRetract: {
    code: 'NothingToRetract',
    item: retractItem,
    state: {
      ...rereadState,
      subject: retractSubject.uri,
      currentSubject: { uri: retractSubject.uri, cid: 'bafy-next' as CID },
    },
  },
  PermissionLost: { code: 'PermissionLost', errorName: 'Forbidden' },
  StateConflict: { code: 'StateConflict', state: rereadState },
  StateReadFailed: {
    code: 'StateReadFailed',
    errorName: 'ModerationUnavailable',
  },
  SubjectGone: { code: 'SubjectGone', errorName: 'SubjectNotFound' },
  Temporary: { code: 'Temporary', errorName: 'ModerationUnavailable' },
}

describe('AdminActionModal outcome messages', () => {
  it.each(
    [
      ...new Set([
        ...adminActionCodesKeepingModalOpen,
        'NothingToRestore',
        'DecisionChanged',
        'NothingToRetract',
      ]),
    ].map(
      (code) =>
        [code === 'NothingToRetract' ? 'X-M2' : 'R-M4/B6', code] as const,
    ),
  )(
    '%s: %s stays open with its own translated inline message',
    async (_prefix, code) => {
      const message = messages[code]
      const outcome = outcomes[code]
      expect(message, `Missing message key for ${code}`).toBeDefined()
      expect(outcome, `Missing scripted outcome for ${code}`).toBeDefined()
      if (!message || !outcome) throw new Error(`Missing scenario for ${code}`)
      const restoring =
        code === 'NothingToRestore' ||
        code === 'DecisionChanged' ||
        code === 'EditedSinceRemoval'
      const retracting = code === 'NothingToRetract'
      if (retracting) {
        const translations = Reflect.get(
          en.moderation.adminAction,
          'retract',
        ) as
          | { title?: string; scope?: { post?: string }; confirm?: string }
          | undefined
        expect(translations?.title).toEqual(expect.any(String))
        expect(translations?.scope?.post).toEqual(expect.any(String))
        expect(translations?.confirm).toEqual(expect.any(String))
        expect(
          Reflect.get(en.moderation.adminAction.errors, 'nothingToRetract'),
        ).toEqual(expect.any(String))
      }
      submit.mockResolvedValueOnce(outcome)
      const Modal = (await import('./AdminActionModal.svelte')).default
      mounted = client.mount(Modal, {
        target,
        props: {
          open: true,
          refresh,
          ...(retracting
            ? {
                subject: retractSubject,
                mode: 'retract' as const,
                subjectOf: (refreshed: unknown): AdminActionSubject => ({
                  kind: 'post',
                  uri: (refreshed as typeof retractItem).uri,
                  cid: (refreshed as typeof retractItem).cid,
                }),
              }
            : restoring
              ? {
                  subject: restoreSubject,
                  mode: 'restore' as const,
                  subjectOf: (refreshed: unknown): AdminActionSubject => ({
                    kind: 'comment',
                    uri: (refreshed as typeof item).uri,
                  }),
                }
              : {
                  subject,
                  mode: 'remove' as const,
                  subjectOf: (
                    refreshed: unknown,
                  ): AdminActionStrongSubject => ({
                    kind: 'comment',
                    uri: (refreshed as typeof item).uri,
                    cid: (refreshed as typeof item).cid,
                  }),
                }),
          onRefreshed,
          onSettled,
        },
        intro: false,
      })
      client.flushSync()
      const dialog = document.querySelector<HTMLElement>(
        restoring || retracting
          ? '[role="dialog"]'
          : '[role="dialog"][aria-label="moderation.adminAction.title"]',
      )
      expect(dialog).not.toBeNull()
      const reason = [
        ...(dialog?.querySelectorAll<HTMLInputElement>('input[type="radio"]') ??
          []),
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
        ...(dialog?.querySelectorAll<HTMLButtonElement>('button') ?? []),
      ].find(
        (button) =>
          button.textContent?.trim() ===
          (retracting
            ? 'moderation.adminAction.retract.confirm'
            : restoring
              ? 'moderation.adminAction.restore.confirm'
              : 'moderation.adminAction.confirm'),
      )
      expect(confirm).toBeDefined()
      confirm?.click()
      await vi.waitFor(() => {
        client.flushSync()
        expect(submit).toHaveBeenCalledTimes(1)
        expect(dialog?.querySelector('[role="alert"]')?.textContent).toContain(
          message,
        )
      })
      expect(dialog?.isConnected).toBe(true)
      const translation = message
        .split('.')
        .reduce<unknown>(
          (node, key) =>
            typeof node === 'object' && node !== null
              ? Reflect.get(node, key)
              : undefined,
          en,
        )
      expect(
        translation,
        `Missing English translation for ${message}`,
      ).toBeTruthy()
      expect(new Set(Object.values(messages)).size).toBe(12)
      expect(onSettled).not.toHaveBeenCalled()
    },
  )
})
