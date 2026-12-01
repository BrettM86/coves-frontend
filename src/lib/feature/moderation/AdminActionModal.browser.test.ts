// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AtUri, CID, ModerationSubjectState } from '$lib/api/coves/types'
import type { DID } from '$lib/types/atproto'
import type {
  AdminActionStrongSubject,
  AdminActionSubject,
} from './admin-action'
import en from '$lib/app/state/i18n/en.json'
import { XrpcError } from '$lib/api/coves/xrpc'
import { adminActionCodesCarryingRereadItem } from './admin-action'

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
const labelContent = vi.hoisted(() => vi.fn())
const retractContentLabel = vi.hoisted(() => vi.fn())
const toast = vi.hoisted(() => vi.fn())
vi.mock('$lib/api/client.svelte', () => ({
  coves: () => ({
    getSubjectState,
    removeContent,
    restoreContent,
    labelContent,
    retractContentLabel,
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

const commentSubject: AdminActionStrongSubject = {
  kind: 'comment',
  uri: 'at://did:plc:author/social.coves.community.comment/one' as AtUri,
  cid: 'bafycomment' as CID,
}
const postSubject: AdminActionStrongSubject = {
  kind: 'post',
  uri: 'at://did:plc:author/social.coves.community.post/one' as AtUri,
  cid: 'bafypost' as CID,
}
const labelPostSubject: AdminActionStrongSubject & { kind: 'post' } = {
  kind: 'post',
  uri: 'at://did:plc:author/social.coves.community.postv2/p1' as AtUri,
  cid: 'bafy-onscreen' as CID,
}
const labelState: ModerationSubjectState = {
  subject: labelPostSubject.uri,
  version: 'v1',
  recordState: 'present',
  currentSubject: { uri: labelPostSubject.uri, cid: 'bafy-current' as CID },
  moderation: { state: 'clear' },
}
const retractState: ModerationSubjectState = {
  ...labelState,
  version: 'v4',
  moderation: { state: 'clear', contentLabels: [{ value: 'nsfw' }] },
  localLabels: [
    {
      value: 'spoiler',
      action: { serviceDid: 'did:web:coves.test' as DID, actionId: 'l0' },
    },
    {
      value: 'nsfw',
      action: { serviceDid: 'did:web:coves.test' as DID, actionId: 'l1' },
    },
  ],
}
const retractedState: ModerationSubjectState = {
  ...retractState,
  moderation: { state: 'clear', contentLabels: [] },
  localLabels: [],
}
const subjectState: ModerationSubjectState = {
  subject: commentSubject.uri,
  version: 'v1',
  recordState: 'present',
  currentSubject: { uri: commentSubject.uri, cid: commentSubject.cid },
  moderation: { state: 'clear' },
}
const refreshedItem = { uri: commentSubject.uri, cid: commentSubject.cid }
const refresh = vi.fn(
  async (_subject: AdminActionSubject): Promise<unknown> => refreshedItem,
)
const onRefreshed = vi.fn()
const onSettled = vi.fn()
let target: HTMLDivElement
let client: typeof import('svelte')
let mounted: ReturnType<(typeof import('svelte'))['mount']>[]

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
  profile.sessionExpired = false
  getSubjectState.mockReset().mockResolvedValue({ state: subjectState })
  removeContent
    .mockReset()
    .mockResolvedValue({ outcome: 'applied', state: subjectState })
  restoreContent.mockReset()
  labelContent.mockReset().mockResolvedValue({
    outcome: 'applied',
    state: {
      ...labelState,
      moderation: { state: 'clear', contentLabels: [{ value: 'nsfw' }] },
    },
  })
  retractContentLabel.mockReset().mockResolvedValue({
    outcome: 'applied',
    state: retractedState,
  })
  refresh.mockReset().mockResolvedValue(refreshedItem)
  onRefreshed.mockReset()
  onSettled.mockReset()
  toast.mockReset()
  client = await import('svelte')
  const { shownModal } = await import('$lib/ui/kit/modal/modal')
  shownModal.set(undefined)
  target = document.createElement('div')
  document.body.appendChild(target)
  mounted = []
})

afterEach(async () => {
  for (const component of mounted)
    await client.unmount(component, { outro: false })
  target.remove()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

async function open(
  subject: AdminActionStrongSubject = commentSubject,
  subjectOf: (item: unknown) => AdminActionStrongSubject | undefined = (
    item,
  ) => ({
    kind: 'comment',
    uri: (item as typeof refreshedItem).uri,
    cid: (item as typeof refreshedItem).cid,
  }),
) {
  return openWith({ mode: 'remove', subject, subjectOf })
}

async function openRestore(
  subject: AdminActionSubject = { kind: 'comment', uri: commentSubject.uri },
  subjectOf: (item: unknown) => AdminActionSubject = (item) => ({
    kind: 'comment',
    uri: (item as typeof refreshedItem).uri,
  }),
) {
  return openWith({ mode: 'restore', subject, subjectOf })
}

async function openLabel() {
  getSubjectState.mockResolvedValue({ state: labelState })
  refresh.mockResolvedValue({
    uri: labelPostSubject.uri,
    cid: labelPostSubject.cid,
  })
  return openWith({
    mode: 'label',
    subject: labelPostSubject,
    subjectOf: (item) => ({
      kind: 'post',
      uri: (item as { uri: AtUri; cid: CID }).uri,
      cid: (item as { uri: AtUri; cid: CID }).cid,
    }),
  })
}

async function openRetract(
  actionId?: string,
  state: ModerationSubjectState = retractState,
) {
  getSubjectState.mockResolvedValue({ state })
  refresh.mockResolvedValue({
    uri: labelPostSubject.uri,
    cid: labelPostSubject.cid,
  })
  return openWith({
    mode: 'retract',
    subject: labelPostSubject,
    subjectOf: (item) => ({
      kind: 'post',
      uri: (item as { uri: AtUri; cid: CID }).uri,
      cid: (item as { uri: AtUri; cid: CID }).cid,
    }),
    ...(actionId ? { actionId } : {}),
  })
}

async function openWith(
  request:
    | {
        mode: 'remove'
        subject: AdminActionStrongSubject
        subjectOf: (item: unknown) => AdminActionStrongSubject | undefined
      }
    | {
        mode: 'restore'
        subject: AdminActionSubject
        subjectOf: (item: unknown) => AdminActionSubject
        expectedActionId?: string
        expectedCid?: CID
      }
    | {
        mode: 'label'
        subject: AdminActionStrongSubject & { kind: 'post' }
        subjectOf: (item: unknown) => AdminActionStrongSubject | undefined
      }
    | {
        mode: 'retract'
        subject: AdminActionSubject
        subjectOf: (item: unknown) => AdminActionSubject
        actionId?: string
      },
) {
  const Modal = (await import('./AdminActionModal.svelte')).default
  mounted.push(
    client.mount(Modal, {
      target,
      props: {
        open: true,
        ...request,
        refresh,
        onRefreshed,
        onSettled,
      },
      intro: false,
    }),
  )
  client.flushSync()
  const dialog = document.querySelector(
    request.mode === 'restore' ||
      request.mode === 'label' ||
      request.mode === 'retract'
      ? '[role="dialog"]'
      : '[role="dialog"][aria-label="moderation.adminAction.title"]',
  )
  expect(dialog).not.toBeNull()
  return dialog as HTMLElement
}

function namedControl<T extends HTMLElement>(
  scope: ParentNode,
  selector: string,
  name: string,
): T {
  const control = [...scope.querySelectorAll<T>(selector)].find(
    (element) =>
      element.getAttribute('aria-label') === name ||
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

function choose(
  dialog: HTMLElement,
  name = 'moderation.adminAction.reasons.spam',
) {
  namedControl<HTMLInputElement>(dialog, 'input[type="radio"]', name).click()
  client.flushSync()
}

function note(dialog: HTMLElement, value: string) {
  const field = namedControl<HTMLTextAreaElement>(
    dialog,
    'textarea',
    'moderation.adminAction.privateNote',
  )
  field.value = value
  field.dispatchEvent(new Event('input', { bubbles: true }))
  client.flushSync()
}

function confirm(dialog: HTMLElement) {
  return namedControl<HTMLButtonElement>(
    dialog,
    'button',
    'moderation.adminAction.confirm',
  )
}

function restoreConfirm(dialog: HTMLElement) {
  return namedControl<HTMLButtonElement>(
    dialog,
    'button',
    'moderation.adminAction.restore.confirm',
  )
}

function labelConfirm(dialog: HTMLElement) {
  return namedControl<HTMLButtonElement>(
    dialog,
    'button',
    'moderation.adminAction.label.confirm',
  )
}

function retractConfirm(dialog: HTMLElement) {
  return namedControl<HTMLButtonElement>(
    dialog,
    'button',
    'moderation.adminAction.retract.confirm',
  )
}

function expectRetractTranslations() {
  const translations = Reflect.get(en.moderation.adminAction, 'retract') as
    { title?: string; scope?: { post?: string }; confirm?: string } | undefined
  expect(translations?.title).toEqual(expect.any(String))
  expect(translations?.scope?.post).toEqual(expect.any(String))
  expect(translations?.confirm).toEqual(expect.any(String))
}

function retry(dialog: HTMLElement) {
  return namedControl<HTMLButtonElement>(
    dialog,
    'button',
    'moderation.adminAction.retry',
  )
}

function expectFormLocked(dialog: HTMLElement) {
  const radios = [
    ...dialog.querySelectorAll<HTMLInputElement>('input[type="radio"]'),
  ]
  expect(radios).toHaveLength(6)
  for (const radio of radios) expect(radio.disabled).toBe(true)
  expect(
    namedControl<HTMLTextAreaElement>(
      dialog,
      'textarea',
      'moderation.adminAction.privateNote',
    ).disabled,
  ).toBe(true)
}

function deferred<T>() {
  let complete: ((value: T) => void) | undefined
  let fail: ((error: unknown) => void) | undefined
  const promise = new Promise<T>((resolve, reject) => {
    complete = resolve
    fail = reject
  })
  return {
    promise,
    resolve(value: T) {
      if (!complete) throw new Error('Promise was not initialized')
      complete(value)
    },
    reject(error: unknown) {
      if (!fail) throw new Error('Promise was not initialized')
      fail(error)
    },
  }
}

// What the screen shows: the checked reason and the note text.
function shownForm(dialog: HTMLElement) {
  return {
    reason: dialog.querySelector<HTMLInputElement>(
      'input[type="radio"]:checked',
    )?.value,
    privateNote: namedControl<HTMLTextAreaElement>(
      dialog,
      'textarea',
      'moderation.adminAction.privateNote',
    ).value,
  }
}

// A user can click a radio or type into the note only while it is enabled.
function attemptEdit(dialog: HTMLElement) {
  choose(dialog, 'moderation.adminAction.reasons.harassment')
  const field = namedControl<HTMLTextAreaElement>(
    dialog,
    'textarea',
    'moderation.adminAction.privateNote',
  )
  if (!field.disabled) note(dialog, 'edited while pending')
}

describe('AdminActionModal', () => {
  it('R-M2: restore offers exactly four ordered reason label/token pairs', async () => {
    const dialog = await openRestore()
    const radios = [
      ...dialog.querySelectorAll<HTMLInputElement>('input[type="radio"]'),
    ]
    expect(radios).toHaveLength(4)
    expect(
      radios.map((radio) => [
        [...(radio.labels ?? [])]
          .map((label) => label.textContent?.trim())
          .join(''),
        radio.value,
      ]),
    ).toEqual([
      [
        'moderation.adminAction.reasons.spam',
        'social.coves.moderation.defs#reasonSpam',
      ],
      [
        'moderation.adminAction.reasons.harassment',
        'social.coves.moderation.defs#reasonHarassment',
      ],
      [
        'moderation.adminAction.reasons.ruleViolation',
        'social.coves.moderation.defs#reasonRuleViolation',
      ],
      [
        'moderation.adminAction.reasons.moderatorDiscretion',
        'social.coves.moderation.defs#reasonModeratorDiscretion',
      ],
    ])
    expect(dialog.textContent).not.toContain(
      'moderation.adminAction.reasons.doxing',
    )
    expect(dialog.textContent).not.toContain(
      'moderation.adminAction.reasons.illegalContent',
    )
  })

  it.each([
    {
      kind: 'comment',
      subject: { kind: 'comment' as const, uri: commentSubject.uri },
      scope: 'moderation.adminAction.restore.scope.comment',
      removeScope: 'moderation.adminAction.scope.comment',
    },
    {
      kind: 'post',
      subject: { kind: 'post' as const, uri: postSubject.uri },
      scope: 'moderation.adminAction.restore.scope.post',
      removeScope: 'moderation.adminAction.scope.post',
    },
  ])(
    'R-M3: $kind restore uses its own title, scope and confirm translations',
    async ({ subject, scope, removeScope }) => {
      const dialog = await openRestore(subject)
      expect(dialog.getAttribute('aria-label')).toBe(
        'moderation.adminAction.restore.title',
      )
      expect(dialog.textContent).toContain(scope)
      expect(dialog.textContent).not.toContain(removeScope)
      expect(
        namedControl<HTMLButtonElement>(
          dialog,
          'button',
          'moderation.adminAction.restore.confirm',
        ),
      ).toBeDefined()

      const translations = Reflect.get(en.moderation.adminAction, 'restore') as
        | {
            title?: string
            confirm?: string
            scope?: { comment?: string; post?: string }
          }
        | undefined
      expect(translations?.title?.trim().length).toBeGreaterThan(0)
      expect(translations?.confirm?.trim().length).toBeGreaterThan(0)
      expect(translations?.scope?.comment?.trim().length).toBeGreaterThan(0)
      expect(translations?.scope?.post?.trim().length).toBeGreaterThan(0)
      expect(translations?.scope?.comment).not.toBe(translations?.scope?.post)
    },
  )

  it.each([
    {
      kind: 'comment',
      subject: commentSubject,
      key: 'moderation.adminAction.scope.comment',
    },
    {
      kind: 'post',
      subject: postSubject,
      key: 'moderation.adminAction.scope.post',
    },
  ])('B1: shows the $kind removal scope', async ({ subject, key }) => {
    const dialog = await open(subject)
    expect(dialog.textContent).toContain(key)
    const scope = (
      en.moderation as unknown as Record<
        string,
        { scope: { comment: string; post: string } }
      >
    ).adminAction?.scope
    expect(scope?.comment).toBeTruthy()
    expect(scope?.post).toBeTruthy()
    expect(scope?.comment).not.toBe(scope?.post)
  })

  it('B2: offers six ordered, mutually exclusive reasons', async () => {
    const dialog = await open()
    const groups = [...dialog.querySelectorAll('fieldset')].filter(
      (group) =>
        group.querySelector('legend')?.textContent?.trim() ===
        'moderation.adminAction.reason',
    )
    expect(groups).toHaveLength(1)
    const radios = [
      ...groups[0].querySelectorAll<HTMLInputElement>('input[type="radio"]'),
    ]
    expect(
      radios.map((radio) =>
        [...(radio.labels ?? [])]
          .map((label) => label.textContent?.trim())
          .join(''),
      ),
    ).toEqual([
      'moderation.adminAction.reasons.spam',
      'moderation.adminAction.reasons.harassment',
      'moderation.adminAction.reasons.doxing',
      'moderation.adminAction.reasons.illegalContent',
      'moderation.adminAction.reasons.ruleViolation',
      'moderation.adminAction.reasons.moderatorDiscretion',
    ])
    radios[0].click()
    radios[1].click()
    client.flushSync()
    expect(radios[0].checked).toBe(false)
    expect(radios[1].checked).toBe(true)
  })

  it.each([
    {
      label: 'moderation.adminAction.reasons.spam',
      token: 'social.coves.moderation.defs#reasonSpam',
    },
    {
      label: 'moderation.adminAction.reasons.harassment',
      token: 'social.coves.moderation.defs#reasonHarassment',
    },
    {
      label: 'moderation.adminAction.reasons.doxing',
      token: 'social.coves.moderation.defs#reasonDoxing',
    },
    {
      label: 'moderation.adminAction.reasons.illegalContent',
      token: 'social.coves.moderation.defs#reasonIllegalContent',
    },
    {
      label: 'moderation.adminAction.reasons.ruleViolation',
      token: 'social.coves.moderation.defs#reasonRuleViolation',
    },
    {
      label: 'moderation.adminAction.reasons.moderatorDiscretion',
      token: 'social.coves.moderation.defs#reasonModeratorDiscretion',
    },
  ])('B2: $label sends $token', async ({ label, token }) => {
    const dialog = await open()
    choose(dialog, label)
    confirm(dialog).click()
    await vi.waitFor(() => expect(removeContent).toHaveBeenCalledTimes(1))
    expect(removeContent.mock.calls[0][0].reason).toBe(token)
  })

  it('B3: enables Confirm only after choosing a reason', async () => {
    const dialog = await open()
    const confirm = namedControl<HTMLButtonElement>(
      dialog,
      'button',
      'moderation.adminAction.confirm',
    )
    expect(confirm.disabled).toBe(true)
    choose(dialog)
    expect(confirm.disabled).toBe(false)
  })

  it('B4: counts trimmed grapheme clusters in the note, including a family emoji as one', async () => {
    const dialog = await open()
    note(dialog, '  héllo 👨‍👩‍👧  ')
    expect(dialog.textContent).toContain(
      'moderation.adminAction.noteCount {"count":7,"max":1000}',
    )
    note(dialog, '👨‍👩‍👧‍👦')
    expect(dialog.textContent).toContain(
      'moderation.adminAction.noteCount {"count":1,"max":1000}',
    )
  })

  it.each([
    { case: '1001 graphemes', value: 'a'.repeat(1001) },
    {
      case: 'more than 10000 bytes but under 1000 graphemes',
      value: '👨‍👩‍👧‍👦'.repeat(401),
    },
  ])(
    'B4: $case shows note-too-long feedback and disables Confirm',
    async ({ value }) => {
      const dialog = await open()
      choose(dialog)
      note(dialog, value)
      expect(dialog.querySelector('[role="alert"]')?.textContent).toContain(
        'moderation.adminAction.errors.noteTooLong',
      )
      expect(
        namedControl<HTMLButtonElement>(
          dialog,
          'button',
          'moderation.adminAction.confirm',
        ).disabled,
      ).toBe(true)
    },
  )

  it('B4: exactly 1000 graphemes permits confirmation', async () => {
    const dialog = await open()
    choose(dialog)
    note(dialog, 'a'.repeat(1000))
    expect(dialog.textContent).toContain(
      'moderation.adminAction.noteCount {"count":1000,"max":1000}',
    )
    expect(
      namedControl<HTMLButtonElement>(
        dialog,
        'button',
        'moderation.adminAction.confirm',
      ).disabled,
    ).toBe(false)
  })

  it.each([
    {
      case: 'trimmed note',
      value: '  private note  ',
      expectedNote: 'private note',
    },
    { case: 'empty note', value: '', expectedNote: undefined },
    { case: 'whitespace-only note', value: '  \t  ', expectedNote: undefined },
  ])(
    'B10: sends Doxing with $case and the on-screen strong subject',
    async ({ value, expectedNote }) => {
      const dialog = await open()
      choose(dialog, 'moderation.adminAction.reasons.doxing')
      note(dialog, value)
      namedControl<HTMLButtonElement>(
        dialog,
        'button',
        'moderation.adminAction.confirm',
      ).click()
      await vi.waitFor(() => expect(removeContent).toHaveBeenCalledTimes(1))
      expect(removeContent).toHaveBeenCalledWith(
        expect.objectContaining({
          subject: {
            uri: 'at://did:plc:author/social.coves.community.comment/one',
            cid: 'bafycomment',
          },
          reason: 'social.coves.moderation.defs#reasonDoxing',
          ...(expectedNote ? { privateNote: expectedNote } : {}),
        }),
      )
      if (!expectedNote)
        expect(removeContent.mock.calls[0][0]).not.toHaveProperty('privateNote')
    },
  )
})

describe('AdminActionModal label mode', () => {
  it.each([
    { case: 'No reason', reason: undefined },
    {
      case: 'Harassment + note',
      reason: 'social.coves.moderation.defs#reasonHarassment',
    },
  ])(
    'L-M1: $case confirms a post label and settles the refreshed item',
    async ({ reason }) => {
      const translations = Reflect.get(en.moderation.adminAction, 'label') as
        | {
            title?: string
            scope?: { post?: string }
            noReason?: string
            confirm?: string
          }
        | undefined
      expect(translations?.title).toEqual(expect.any(String))
      expect(translations?.scope?.post).toEqual(expect.any(String))
      expect(translations?.noReason).toEqual(expect.any(String))
      expect(translations?.confirm).toEqual(expect.any(String))

      const dialog = await openLabel()
      expect(dialog.getAttribute('aria-label')).toBe(
        'moderation.adminAction.label.title',
      )
      expect(dialog.textContent).toContain(
        'moderation.adminAction.label.scope.post',
      )
      const noReason = namedControl<HTMLInputElement>(
        dialog,
        'input[type="radio"]',
        'moderation.adminAction.label.noReason',
      )
      const radios = [
        ...dialog.querySelectorAll<HTMLInputElement>('input[type="radio"]'),
      ]
      expect(radios).toHaveLength(5)
      expect(noReason.checked).toBe(true)
      expect(
        radios
          .filter((radio) => radio !== noReason)
          .every((radio) => !radio.checked),
      ).toBe(true)
      if (reason) {
        choose(dialog, 'moderation.adminAction.reasons.harassment')
        note(dialog, 'n1')
        expect(noReason.checked).toBe(false)
      }
      expect(labelConfirm(dialog).disabled).toBe(false)
      labelConfirm(dialog).click()

      await vi.waitFor(() => {
        client.flushSync()
        expect(onSettled).toHaveBeenCalledWith({
          code: 'Applied',
          item: { uri: labelPostSubject.uri, cid: labelPostSubject.cid },
          result: {
            outcome: 'applied',
            state: {
              ...labelState,
              moderation: {
                state: 'clear',
                contentLabels: [{ value: 'nsfw' }],
              },
            },
          },
        })
        expect(dialog.isConnected).toBe(false)
      })
      expect(labelContent).toHaveBeenCalled()
      expect(removeContent).not.toHaveBeenCalled()
      expect(restoreContent).not.toHaveBeenCalled()
      if (reason) {
        expect(labelContent).toHaveBeenCalledWith(
          expect.objectContaining({
            reason: 'social.coves.moderation.defs#reasonHarassment',
            privateNote: 'n1',
          }),
        )
      } else {
        expect(labelContent.mock.calls[0][0]).not.toHaveProperty('reason')
        expect(labelContent.mock.calls[0][0]).not.toHaveProperty('privateNote')
      }
    },
  )

  it('L-M1: label offers No reason first, then the four classification reasons, never Doxing or Illegal content', async () => {
    const dialog = await openLabel()
    const radios = [
      ...dialog.querySelectorAll<HTMLInputElement>('input[type="radio"]'),
    ]
    expect(
      radios.map((radio) => [
        [...(radio.labels ?? [])]
          .map((label) => label.textContent?.trim())
          .join(''),
        radio.value,
      ]),
    ).toEqual([
      ['moderation.adminAction.label.noReason', ''],
      [
        'moderation.adminAction.reasons.spam',
        'social.coves.moderation.defs#reasonSpam',
      ],
      [
        'moderation.adminAction.reasons.harassment',
        'social.coves.moderation.defs#reasonHarassment',
      ],
      [
        'moderation.adminAction.reasons.ruleViolation',
        'social.coves.moderation.defs#reasonRuleViolation',
      ],
      [
        'moderation.adminAction.reasons.moderatorDiscretion',
        'social.coves.moderation.defs#reasonModeratorDiscretion',
      ],
    ])
    expect(radios[0].checked).toBe(true)
    expect(dialog.textContent).not.toContain(
      'moderation.adminAction.reasons.doxing',
    )
    expect(dialog.textContent).not.toContain(
      'moderation.adminAction.reasons.illegalContent',
    )
  })

  it('L-M2: a Temporary label error retries labelContent with the identical key', async () => {
    labelContent.mockRejectedValueOnce(
      new XrpcError(503, 'ModerationUnavailable', 'Unavailable'),
    )
    const dialog = await openLabel()
    labelConfirm(dialog).click()
    await vi.waitFor(() => {
      client.flushSync()
      expect(dialog.querySelector('[role="alert"]')?.textContent).toContain(
        'moderation.adminAction.errors.temporary',
      )
    })

    retry(dialog).click()
    await vi.waitFor(() => {
      client.flushSync()
      expect(labelContent).toHaveBeenCalledTimes(2)
      expect(onSettled).toHaveBeenCalledWith(
        expect.objectContaining({ code: 'Applied' }),
      )
    })
    expect(labelContent.mock.calls[0][0].idempotencyKey).toEqual(
      expect.any(String),
    )
    expect(labelContent.mock.calls[1][0].idempotencyKey).toBe(
      labelContent.mock.calls[0][0].idempotencyKey,
    )
    expect(removeContent).not.toHaveBeenCalled()
    expect(restoreContent).not.toHaveBeenCalled()
  })

  it('L-M2: ContentChanged uses the refreshed on-screen post CID on the next Confirm', async () => {
    labelContent.mockRejectedValueOnce(
      new XrpcError(409, 'ContentChanged', 'Content changed'),
    )
    const rereadItem = {
      uri: labelPostSubject.uri,
      cid: 'bafy-next' as CID,
    }
    const dialog = await openLabel()
    getSubjectState
      .mockResolvedValueOnce({ state: labelState })
      .mockResolvedValueOnce({ state: { ...labelState, version: 'v2' } })
    refresh.mockResolvedValueOnce(rereadItem)

    labelConfirm(dialog).click()
    await vi.waitFor(() => {
      client.flushSync()
      expect(onRefreshed).toHaveBeenCalledWith(rereadItem)
    })
    expect(labelConfirm(dialog).disabled).toBe(false)
    labelConfirm(dialog).click()
    await vi.waitFor(() => expect(labelContent).toHaveBeenCalledTimes(2))
    expect(labelContent.mock.calls[1][0].subject).toEqual({
      uri: 'at://did:plc:author/social.coves.community.postv2/p1',
      cid: 'bafy-next',
    })
    expect(removeContent).not.toHaveBeenCalled()
    expect(restoreContent).not.toHaveBeenCalled()
  })
})

describe('AdminActionModal retract mode', () => {
  it.each([
    { case: 'No reason', reason: false },
    { case: 'Harassment + note', reason: true },
  ])(
    'X-M1: $case confirms a post retraction and settles the refreshed item',
    async ({ reason }) => {
      expectRetractTranslations()
      expect(en.moderation.adminAction.label.noReason).toEqual(
        expect.any(String),
      )
      const dialog = await openRetract()
      expect(dialog.getAttribute('aria-label')).toBe(
        'moderation.adminAction.retract.title',
      )
      expect(dialog.textContent).toContain(
        'moderation.adminAction.retract.scope.post',
      )
      const radios = [
        ...dialog.querySelectorAll<HTMLInputElement>('input[type="radio"]'),
      ]
      expect(
        radios.map((radio) => [
          [...(radio.labels ?? [])]
            .map((label) => label.textContent?.trim())
            .join(''),
          radio.value,
        ]),
      ).toEqual([
        ['moderation.adminAction.label.noReason', ''],
        [
          'moderation.adminAction.reasons.spam',
          'social.coves.moderation.defs#reasonSpam',
        ],
        [
          'moderation.adminAction.reasons.harassment',
          'social.coves.moderation.defs#reasonHarassment',
        ],
        [
          'moderation.adminAction.reasons.ruleViolation',
          'social.coves.moderation.defs#reasonRuleViolation',
        ],
        [
          'moderation.adminAction.reasons.moderatorDiscretion',
          'social.coves.moderation.defs#reasonModeratorDiscretion',
        ],
      ])
      expect(radios[0].checked).toBe(true)
      if (reason) {
        choose(dialog, 'moderation.adminAction.reasons.harassment')
        note(dialog, 'n1')
      }
      expect(retractConfirm(dialog).disabled).toBe(false)
      retractConfirm(dialog).click()
      await vi.waitFor(() => {
        client.flushSync()
        expect(onSettled).toHaveBeenCalledWith({
          code: 'Applied',
          item: { uri: labelPostSubject.uri, cid: labelPostSubject.cid },
          result: { outcome: 'applied', state: retractedState },
        })
        expect(dialog.isConnected).toBe(false)
      })
      expect(retractContentLabel).toHaveBeenCalledWith(
        expect.objectContaining({ actionId: 'l1' }),
      )
      expect(labelContent).not.toHaveBeenCalled()
      expect(removeContent).not.toHaveBeenCalled()
      expect(restoreContent).not.toHaveBeenCalled()
      if (reason)
        expect(retractContentLabel).toHaveBeenCalledWith(
          expect.objectContaining({
            reason: 'social.coves.moderation.defs#reasonHarassment',
            privateNote: 'n1',
          }),
        )
      else {
        expect(retractContentLabel.mock.calls[0][0]).not.toHaveProperty(
          'reason',
        )
        expect(retractContentLabel.mock.calls[0][0]).not.toHaveProperty(
          'privateNote',
        )
      }
    },
  )

  it('X-M2: DecisionChanged refreshes the reviewed subject for the next Confirm', async () => {
    expectRetractTranslations()
    expect(en.moderation.adminAction.errors.decisionChanged).toEqual(
      expect.any(String),
    )
    retractContentLabel.mockRejectedValueOnce(
      new XrpcError(400, 'DecisionNotFound', 'Decision changed'),
    )
    const rereadItem = { uri: labelPostSubject.uri, cid: 'bafy-next' as CID }
    const dialog = await openRetract()
    getSubjectState.mockResolvedValue({ state: retractState })
    refresh.mockResolvedValueOnce(rereadItem)
    retractConfirm(dialog).click()
    await vi.waitFor(() => {
      client.flushSync()
      expect(onRefreshed).toHaveBeenCalledWith(rereadItem)
    })
    expect(dialog.isConnected).toBe(true)
    expect(dialog.querySelector('[role="alert"]')?.textContent).toContain(
      'moderation.adminAction.errors.decisionChanged',
    )
    expect(retractConfirm(dialog).disabled).toBe(false)
    retractConfirm(dialog).click()
    await vi.waitFor(() => expect(retractContentLabel).toHaveBeenCalledTimes(2))
    expect(retractContentLabel.mock.calls[1][0].reviewedSubject).toEqual({
      uri: 'at://did:plc:author/social.coves.community.postv2/p1',
      cid: 'bafy-next',
    })
  })

  it("T1: an appeal's actionId is the label retracted, not the first nsfw label", async () => {
    // l1 is the first nsfw label; the appeal names l9, also present.
    const dialog = await openRetract('l9', {
      ...retractState,
      localLabels: [
        ...(retractState.localLabels ?? []),
        {
          value: 'nsfw',
          action: { serviceDid: 'did:web:coves.test' as DID, actionId: 'l9' },
        },
      ],
    })
    retractConfirm(dialog).click()

    await vi.waitFor(() => expect(retractContentLabel).toHaveBeenCalledTimes(1))
    expect(retractContentLabel.mock.calls[0][0].actionId).toBe('l9')
  })

  it("F1: an appeal's label that is no longer current sends nothing, closes and settles as DecisionChanged", async () => {
    // retractState's only nsfw label is l1; the appeal names l9.
    const dialog = await openRetract('l9')
    retractConfirm(dialog).click()

    await vi.waitFor(() => {
      client.flushSync()
      expect(onSettled).toHaveBeenCalledWith(
        expect.objectContaining({ code: 'DecisionChanged' }),
      )
      expect(dialog.isConnected).toBe(false)
    })
    expect(retractContentLabel).not.toHaveBeenCalled()
  })

  it('X-M3: Temporary retraction retries the retraction procedure and settles', async () => {
    expectRetractTranslations()
    retractContentLabel.mockRejectedValueOnce(
      new XrpcError(503, 'ModerationUnavailable', 'Unavailable'),
    )
    const dialog = await openRetract()
    retractConfirm(dialog).click()
    await vi.waitFor(() => {
      client.flushSync()
      expect(dialog.querySelector('[role="alert"]')?.textContent).toContain(
        'moderation.adminAction.errors.temporary',
      )
    })
    retry(dialog).click()
    await vi.waitFor(() => {
      client.flushSync()
      expect(retractContentLabel).toHaveBeenCalledTimes(2)
      expect(onSettled).toHaveBeenCalledWith(
        expect.objectContaining({ code: 'Applied' }),
      )
    })
    expect(labelContent).not.toHaveBeenCalled()
    expect(restoreContent).not.toHaveBeenCalled()
  })
})

describe('AdminActionModal submission lifecycle', () => {
  it.each(['getSubjectState', 'removeContent'] as const)(
    'B5: disables Confirm during pending %s and ignores back-to-back clicks',
    async (pendingAt) => {
      const read = deferred<{ state: ModerationSubjectState }>()
      const mutation = deferred<{
        outcome: 'applied'
        state: ModerationSubjectState
      }>()
      if (pendingAt === 'getSubjectState')
        getSubjectState.mockReturnValueOnce(read.promise)
      else removeContent.mockReturnValueOnce(mutation.promise)

      const dialog = await open()
      choose(dialog)
      const button = confirm(dialog)
      button.click()
      button.click() // No flush between clicks: both events see the same pending request.
      await vi.waitFor(() => {
        client.flushSync()
        expect(getSubjectState).toHaveBeenCalledTimes(1)
        if (pendingAt === 'removeContent')
          expect(removeContent).toHaveBeenCalledTimes(1)
        expect(button.disabled).toBe(true)
      })
      if (pendingAt === 'getSubjectState') {
        expect(removeContent).not.toHaveBeenCalled()
        read.resolve({ state: subjectState })
        await vi.waitFor(() => expect(removeContent).toHaveBeenCalledTimes(1))
      } else {
        mutation.resolve({ outcome: 'applied', state: subjectState })
      }
      await vi.waitFor(() => {
        client.flushSync()
        expect(onSettled).toHaveBeenCalledTimes(1)
      })
      expect(getSubjectState).toHaveBeenCalledTimes(1)
      expect(removeContent).toHaveBeenCalledTimes(1)
    },
  )

  it.each(['StateReadFailed', 'Temporary'] as const)(
    'B7: locks the reason and note while the first %s request is pending, and Retry sends what the screen shows',
    async (code) => {
      const first = deferred<never>()
      if (code === 'StateReadFailed')
        getSubjectState.mockReturnValueOnce(first.promise)
      else removeContent.mockReturnValueOnce(first.promise)
      const dialog = await open()
      choose(dialog)
      note(dialog, 'original note')
      confirm(dialog).click()
      await vi.waitFor(() => {
        client.flushSync()
        if (code === 'StateReadFailed')
          expect(getSubjectState).toHaveBeenCalledTimes(1)
        else expect(removeContent).toHaveBeenCalledTimes(1)
        expect(confirm(dialog).disabled).toBe(true)
      })
      expectFormLocked(dialog)
      attemptEdit(dialog)
      first.reject(new XrpcError(503, 'ModerationUnavailable', 'Unavailable'))
      await vi.waitFor(() => {
        client.flushSync()
        expect(dialog.querySelector('[role="alert"]')?.textContent).toContain(
          code === 'StateReadFailed'
            ? 'moderation.adminAction.errors.stateReadFailed'
            : 'moderation.adminAction.errors.temporary',
        )
      })
      expectFormLocked(dialog)
      const shown = shownForm(dialog)
      expect(shown).toEqual({
        reason: 'social.coves.moderation.defs#reasonSpam',
        privateNote: 'original note',
      })
      retry(dialog).click()
      const expectedCalls = code === 'StateReadFailed' ? 1 : 2
      await vi.waitFor(() =>
        expect(removeContent).toHaveBeenCalledTimes(expectedCalls),
      )
      expect(removeContent.mock.calls[expectedCalls - 1][0]).toEqual(
        expect.objectContaining(shown),
      )
    },
  )

  it('B7: StateReadFailed locks the reason and note, then retries the original reason', async () => {
    const read = deferred<{ state: ModerationSubjectState }>()
    getSubjectState
      .mockRejectedValueOnce(
        new XrpcError(503, 'ModerationUnavailable', 'Read unavailable'),
      )
      .mockReturnValueOnce(read.promise)
    const dialog = await open()
    choose(dialog)
    confirm(dialog).click()
    await vi.waitFor(() => {
      client.flushSync()
      expect(dialog.querySelector('[role="alert"]')?.textContent).toContain(
        'moderation.adminAction.errors.stateReadFailed',
      )
    })
    expectFormLocked(dialog)
    retry(dialog).click()
    await vi.waitFor(() => {
      client.flushSync()
      expect(getSubjectState).toHaveBeenCalledTimes(2)
      expect(retry(dialog).disabled).toBe(true)
      expect(confirm(dialog).disabled).toBe(true)
    })
    expect(removeContent).not.toHaveBeenCalled()
    read.resolve({ state: subjectState })
    await vi.waitFor(() => expect(removeContent).toHaveBeenCalledTimes(1))
    expect(removeContent).toHaveBeenCalledWith(
      expect.objectContaining({
        reason: 'social.coves.moderation.defs#reasonSpam',
      }),
    )
  })

  it('B7: Temporary retries the identical procedure without rereading state', async () => {
    const mutation = deferred<{
      outcome: 'applied'
      state: ModerationSubjectState
    }>()
    removeContent
      .mockRejectedValueOnce(
        new XrpcError(503, 'ModerationUnavailable', 'Unavailable'),
      )
      .mockReturnValueOnce(mutation.promise)
    const dialog = await open()
    choose(dialog)
    confirm(dialog).click()
    await vi.waitFor(() => {
      client.flushSync()
      expect(dialog.querySelector('[role="alert"]')?.textContent).toContain(
        'moderation.adminAction.errors.temporary',
      )
    })
    expectFormLocked(dialog)
    retry(dialog).click()
    await vi.waitFor(() => {
      client.flushSync()
      expect(removeContent).toHaveBeenCalledTimes(2)
      expect(retry(dialog).disabled).toBe(true)
      expect(confirm(dialog).disabled).toBe(true)
    })
    expect(getSubjectState).toHaveBeenCalledTimes(1)
    expect(removeContent.mock.calls[1][0]).toEqual(
      removeContent.mock.calls[0][0],
    )
    expect(removeContent.mock.calls[1][0].idempotencyKey).toBe(
      removeContent.mock.calls[0][0].idempotencyKey,
    )
    mutation.resolve({ outcome: 'applied', state: subjectState })
    await vi.waitFor(() => {
      client.flushSync()
      expect(onSettled).toHaveBeenCalledTimes(1)
    })
  })

  it.each(['StateReadFailed', 'Temporary'] as const)(
    'B7: %s disables Confirm so only Retry can resend the request',
    async (code) => {
      if (code === 'StateReadFailed')
        getSubjectState.mockRejectedValueOnce(
          new XrpcError(503, 'ModerationUnavailable', 'Unavailable'),
        )
      else
        removeContent.mockRejectedValueOnce(
          new XrpcError(503, 'ModerationUnavailable', 'Unavailable'),
        )
      const dialog = await open()
      choose(dialog)
      confirm(dialog).click()
      await vi.waitFor(() => {
        client.flushSync()
        expect(retry(dialog).disabled).toBe(false)
      })
      expect(confirm(dialog).disabled).toBe(true)
      confirm(dialog).click()
      client.flushSync()
      await Promise.resolve()
      expect(getSubjectState).toHaveBeenCalledTimes(1)
      expect(removeContent).toHaveBeenCalledTimes(
        code === 'StateReadFailed' ? 0 : 1,
      )
    },
  )

  it('R-M6: a restore for a removal that is no longer current sends nothing and shows DecisionChanged', async () => {
    getSubjectState.mockResolvedValue({
      state: {
        ...subjectState,
        moderation: { state: 'removed' },
        localRemoval: {
          serviceDid: 'did:web:coves.test' as DID,
          actionId: 'b2',
        },
      },
    })
    const dialog = await openWith({
      mode: 'restore',
      subject: { kind: 'comment', uri: commentSubject.uri },
      subjectOf: (item) => ({
        kind: 'comment',
        uri: (item as typeof refreshedItem).uri,
      }),
      expectedActionId: 'a1',
    })
    choose(dialog)
    restoreConfirm(dialog).click()
    await vi.waitFor(() => {
      client.flushSync()
      expect(dialog.querySelector('[role="alert"]')?.textContent).toContain(
        'moderation.adminAction.errors.decisionChanged',
      )
    })
    expect(restoreContent).not.toHaveBeenCalled()
    expect(onSettled).not.toHaveBeenCalled()
  })

  describe('R-M7: a restore pinned to the removed version', () => {
    const capturedCid = 'bafycaptured' as CID
    const removedState: ModerationSubjectState = {
      ...subjectState,
      currentSubject: { uri: commentSubject.uri, cid: capturedCid },
      moderation: { state: 'removed' },
      localRemoval: {
        serviceDid: 'did:web:coves.test' as DID,
        actionId: 'a1',
      },
    }

    async function openPinned(kind: 'post' | 'comment') {
      return openWith({
        mode: 'restore',
        subject: { kind, uri: commentSubject.uri },
        subjectOf: (item) => ({
          kind,
          uri: (item as typeof refreshedItem).uri,
          cid: (item as typeof refreshedItem).cid,
        }),
        expectedActionId: 'a1',
        expectedCid: capturedCid,
      })
    }

    async function expectEditedMessage(
      dialog: HTMLElement,
      kind: 'post' | 'comment',
    ) {
      await vi.waitFor(() => {
        client.flushSync()
        expect(dialog.querySelector('[role="alert"]')?.textContent).toContain(
          `moderation.adminAction.restore.${kind}.editedSinceRemoval`,
        )
      })
      expect(restoreConfirm(dialog).disabled).toBe(true)
      expect(
        namedControl<HTMLButtonElement>(dialog, 'button', 'common.cancel')
          .disabled,
      ).toBe(false)
      expect(onRefreshed).not.toHaveBeenCalled()
      expect(refresh).not.toHaveBeenCalled()
      expect(onSettled).not.toHaveBeenCalled()
    }

    it.each(['post', 'comment'] as const)(
      'an edited %s sends nothing and disables Confirm',
      async (kind) => {
        getSubjectState.mockResolvedValue({
          state: {
            ...removedState,
            currentSubject: { uri: commentSubject.uri, cid: 'bafyedited' },
          },
        })
        const dialog = await openPinned(kind)
        choose(dialog)
        restoreConfirm(dialog).click()
        await expectEditedMessage(dialog, kind)
        expect(restoreContent).not.toHaveBeenCalled()
      },
    )

    it('sends the captured version and stops on ContentChanged without re-arming', async () => {
      getSubjectState.mockResolvedValue({ state: removedState })
      restoreContent.mockRejectedValueOnce(
        new XrpcError(409, 'ContentChanged', 'Content changed'),
      )
      const dialog = await openPinned('post')
      choose(dialog)
      restoreConfirm(dialog).click()
      await expectEditedMessage(dialog, 'post')
      expect(restoreContent).toHaveBeenCalledTimes(1)
      expect(restoreContent.mock.calls[0][0]).toMatchObject({
        actionId: 'a1',
        reviewedSubject: { uri: commentSubject.uri, cid: capturedCid },
      })
      restoreConfirm(dialog).click()
      client.flushSync()
      expect(restoreContent).toHaveBeenCalledTimes(1)
    })
  })

  it('B7: restore Temporary retries the identical restore procedure', async () => {
    const removedState: ModerationSubjectState = {
      ...subjectState,
      moderation: { state: 'removed' },
      localRemoval: {
        serviceDid: 'did:web:coves.test' as DID,
        actionId: 'a1',
      },
    }
    const result = { outcome: 'applied', state: subjectState }
    getSubjectState.mockResolvedValue({ state: removedState })
    restoreContent
      .mockRejectedValueOnce(
        new XrpcError(503, 'ModerationUnavailable', 'Unavailable'),
      )
      .mockResolvedValueOnce(result)
    const dialog = await openRestore()
    choose(dialog)
    restoreConfirm(dialog).click()
    await vi.waitFor(() => {
      client.flushSync()
      expect(dialog.querySelector('[role="alert"]')?.textContent).toContain(
        'moderation.adminAction.errors.temporary',
      )
    })
    retry(dialog).click()
    await vi.waitFor(() => {
      client.flushSync()
      expect(onSettled).toHaveBeenCalledWith({
        code: 'Applied',
        item: refreshedItem,
        result,
      })
    })
    expect(restoreContent).toHaveBeenCalledTimes(2)
    expect(restoreContent.mock.calls[1][0]).toEqual(
      restoreContent.mock.calls[0][0],
    )
    expect(removeContent).not.toHaveBeenCalled()
  })

  it.each([
    {
      code: 'ActionFailed',
      error: new XrpcError(400, 'InvalidRequest', 'Bad request'),
      message: 'moderation.adminAction.errors.actionFailed',
    },
    {
      code: 'PermissionLost',
      error: new XrpcError(403, 'Forbidden', 'Forbidden'),
      message: 'moderation.adminAction.errors.permissionLost',
    },
    {
      code: 'SubjectGone',
      error: new XrpcError(404, 'SubjectNotFound', 'Gone'),
      message: 'moderation.adminAction.errors.subjectGone',
    },
    {
      code: 'StateConflict',
      error: new XrpcError(409, 'StateConflict', 'Version changed'),
      message: 'moderation.adminAction.errors.stateConflict',
    },
    {
      code: 'ContentChanged',
      error: new XrpcError(409, 'ContentChanged', 'Content changed'),
      message: 'moderation.adminAction.errors.contentChanged',
    },
  ])('B7: $code does not offer Retry', async ({ error, message }) => {
    removeContent.mockRejectedValueOnce(error)
    const dialog = await open()
    choose(dialog)
    confirm(dialog).click()
    await vi.waitFor(() => {
      client.flushSync()
      expect(dialog.querySelector('[role="alert"]')?.textContent).toContain(
        message,
      )
    })
    expect(
      [...dialog.querySelectorAll('button')].some(
        (button) =>
          button.textContent?.trim() === 'moderation.adminAction.retry',
      ),
    ).toBe(false)
  })

  it('B7: NoteTooLong does not offer Retry', async () => {
    const dialog = await open()
    choose(dialog)
    note(dialog, 'a'.repeat(1001))
    expect(dialog.querySelector('[role="alert"]')?.textContent).toContain(
      'moderation.adminAction.errors.noteTooLong',
    )
    expect(
      [...dialog.querySelectorAll('button')].some(
        (button) =>
          button.textContent?.trim() === 'moderation.adminAction.retry',
      ),
    ).toBe(false)
  })

  const rereadScenarios: Record<
    string,
    { error: XrpcError; refreshedCid: CID }
  > = {
    ContentChanged: {
      error: new XrpcError(409, 'ContentChanged', 'Content changed'),
      refreshedCid: 'bafyupdated' as CID,
    },
  }

  it.each(
    [
      ...new Set([
        ...adminActionCodesCarryingRereadItem,
        'NothingToRestore',
        'DecisionChanged',
        'NothingToRetract',
      ]),
    ].map(
      (code) =>
        [code === 'NothingToRetract' ? 'X-M2' : 'B8/R-M4', code] as const,
    ),
  )(
    '%s: %s refreshes the item and keeps Confirm available for its refreshed subject',
    async (_prefix, code) => {
      if (code === 'NothingToRetract') {
        expectRetractTranslations()
        expect(
          Reflect.get(en.moderation.adminAction.errors, 'nothingToRetract'),
        ).toEqual(expect.any(String))
        const rereadItem = {
          uri: labelPostSubject.uri,
          cid: 'bafy-next' as CID,
        }
        const dialog = await openRetract()
        getSubjectState.mockResolvedValue({
          state: { ...retractState, localLabels: undefined },
        })
        refresh.mockResolvedValueOnce(rereadItem)
        retractConfirm(dialog).click()
        await vi.waitFor(() => {
          client.flushSync()
          expect(onRefreshed).toHaveBeenCalledWith(rereadItem)
        })
        expect(dialog.isConnected).toBe(true)
        expect(retractConfirm(dialog).disabled).toBe(false)
        expect(retractContentLabel).not.toHaveBeenCalled()
        expect(onSettled).not.toHaveBeenCalled()
        return
      }
      if (code === 'NothingToRestore' || code === 'DecisionChanged') {
        const uriSubject: AdminActionSubject = {
          kind: 'comment',
          uri: commentSubject.uri,
        }
        const rereadItem = {
          uri: commentSubject.uri,
          cid: 'bafyupdated' as CID,
        }
        const removedState: ModerationSubjectState = {
          ...subjectState,
          moderation: { state: 'removed' },
          localRemoval: {
            serviceDid: 'did:web:coves.test' as DID,
            actionId: 'a1',
          },
        }
        getSubjectState.mockResolvedValue({
          state:
            code === 'NothingToRestore'
              ? { ...subjectState, moderation: { state: 'removed' } }
              : removedState,
        })
        if (code === 'DecisionChanged')
          restoreContent.mockRejectedValueOnce(
            new XrpcError(400, 'DecisionNotFound', 'Decision changed'),
          )
        refresh.mockResolvedValueOnce(rereadItem)
        const dialog = await openRestore(uriSubject, (value) => ({
          kind: 'comment',
          uri: (value as typeof rereadItem).uri,
        }))
        choose(dialog)
        namedControl<HTMLButtonElement>(
          dialog,
          'button',
          'moderation.adminAction.restore.confirm',
        ).click()
        await vi.waitFor(() => {
          client.flushSync()
          expect(onRefreshed).toHaveBeenCalledWith(rereadItem)
        })
        expect(dialog.isConnected).toBe(true)
        expect(
          namedControl<HTMLButtonElement>(
            dialog,
            'button',
            'moderation.adminAction.restore.confirm',
          ).disabled,
        ).toBe(false)
        expect(getSubjectState).toHaveBeenCalledWith({
          subject: commentSubject.uri,
        })
        expect(restoreContent).toHaveBeenCalledTimes(
          code === 'DecisionChanged' ? 1 : 0,
        )
        expect(removeContent).not.toHaveBeenCalled()
        return
      }
      const scenario = rereadScenarios[code]
      expect(scenario, `Missing reread scenario for ${code}`).toBeDefined()
      if (!scenario) throw new Error(`Missing reread scenario for ${code}`)
      const rereadItem = { uri: commentSubject.uri, cid: scenario.refreshedCid }
      removeContent.mockRejectedValueOnce(scenario.error)
      refresh.mockResolvedValueOnce(rereadItem)
      const dialog = await open()
      choose(dialog)
      confirm(dialog).click()
      await vi.waitFor(() => {
        client.flushSync()
        expect(onRefreshed).toHaveBeenCalledTimes(1)
      })
      expect(onRefreshed).toHaveBeenCalledWith(rereadItem)
      expect(dialog.isConnected).toBe(true)
      expect(confirm(dialog).disabled).toBe(false)
      confirm(dialog).click()
      await vi.waitFor(() => expect(removeContent).toHaveBeenCalledTimes(2))
      expect(removeContent).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({
          subject: {
            uri: 'at://did:plc:author/social.coves.community.comment/one',
            cid: 'bafyupdated',
          },
        }),
      )
      expect(onRefreshed).toHaveBeenCalledTimes(1)
    },
  )

  it('R-M5: applied restore that remains removed closes and settles as RestoredStillUnavailable', async () => {
    const removedState: ModerationSubjectState = {
      ...subjectState,
      moderation: { state: 'removed' },
      localRemoval: {
        serviceDid: 'did:web:coves.test' as DID,
        actionId: 'a1',
      },
    }
    const result = { outcome: 'applied', state: removedState }
    getSubjectState.mockResolvedValue({ state: removedState })
    restoreContent.mockResolvedValue(result)
    const uriSubject: AdminActionSubject = {
      kind: 'comment',
      uri: commentSubject.uri,
    }
    const dialog = await openRestore(uriSubject)
    choose(dialog)
    namedControl<HTMLButtonElement>(
      dialog,
      'button',
      'moderation.adminAction.restore.confirm',
    ).click()
    await vi.waitFor(() => {
      client.flushSync()
      expect(onSettled).toHaveBeenCalledWith({
        code: 'RestoredStillUnavailable',
        item: refreshedItem,
        result,
      })
      expect(dialog.isConnected).toBe(false)
    })
    expect(getSubjectState).toHaveBeenCalledWith({
      subject: commentSubject.uri,
    })
    expect(restoreContent).toHaveBeenCalledTimes(1)
    expect(removeContent).not.toHaveBeenCalled()
    expect(refresh).toHaveBeenCalledWith(uriSubject)
  })

  it('R-M4: ContentChanged replaces the restore subject with the reread item before the next Confirm', async () => {
    const removedState: ModerationSubjectState = {
      ...subjectState,
      currentSubject: { uri: commentSubject.uri, cid: 'bafyupdated' as CID },
      moderation: { state: 'removed' },
      localRemoval: {
        serviceDid: 'did:web:coves.test' as DID,
        actionId: 'a1',
      },
    }
    const rereadItem = { uri: commentSubject.uri, cid: 'bafyupdated' as CID }
    getSubjectState.mockResolvedValue({ state: removedState })
    restoreContent
      .mockRejectedValueOnce(
        new XrpcError(409, 'ContentChanged', 'Content changed'),
      )
      .mockResolvedValueOnce({ outcome: 'applied', state: subjectState })
    refresh.mockResolvedValueOnce(rereadItem)
    const dialog = await openRestore(
      { kind: 'comment', uri: commentSubject.uri, cid: 'bafyscreen' as CID },
      (item) => ({
        kind: 'comment',
        uri: (item as typeof rereadItem).uri,
        cid: (item as typeof rereadItem).cid,
      }),
    )
    choose(dialog)
    restoreConfirm(dialog).click()
    await vi.waitFor(() => {
      client.flushSync()
      expect(onRefreshed).toHaveBeenCalledWith(rereadItem)
    })
    expect(restoreContent.mock.calls[0][0].reviewedSubject).toEqual({
      uri: commentSubject.uri,
      cid: 'bafyscreen',
    })
    expect(restoreConfirm(dialog).disabled).toBe(false)
    restoreConfirm(dialog).click()
    await vi.waitFor(() => expect(restoreContent).toHaveBeenCalledTimes(2))
    expect(restoreContent.mock.calls[1][0].reviewedSubject.cid).toBe(
      'bafyupdated',
    )
  })

  it('R-M4: DecisionChanged on an item that rereads as unavailable keeps Confirm available for its URI-only subject', async () => {
    const removedState: ModerationSubjectState = {
      ...subjectState,
      moderation: { state: 'removed' },
      localRemoval: {
        serviceDid: 'did:web:coves.test' as DID,
        actionId: 'a1',
      },
    }
    const unavailableItem = {
      kind: 'unavailable' as const,
      uri: commentSubject.uri,
    }
    getSubjectState.mockResolvedValue({ state: removedState })
    restoreContent
      .mockRejectedValueOnce(
        new XrpcError(400, 'DecisionNotFound', 'Decision changed'),
      )
      .mockResolvedValueOnce({ outcome: 'applied', state: subjectState })
    refresh.mockResolvedValueOnce(unavailableItem)
    const dialog = await openRestore(
      { kind: 'comment', uri: commentSubject.uri },
      (item) =>
        (item as { kind?: string }).kind === 'unavailable'
          ? { kind: 'comment', uri: (item as typeof unavailableItem).uri }
          : {
              kind: 'comment',
              uri: (item as typeof refreshedItem).uri,
              cid: (item as typeof refreshedItem).cid,
            },
    )
    choose(dialog)
    restoreConfirm(dialog).click()
    await vi.waitFor(() => {
      client.flushSync()
      expect(onRefreshed).toHaveBeenCalledWith(unavailableItem)
    })
    expect(dialog.querySelector('[role="alert"]')?.textContent).toContain(
      'moderation.adminAction.errors.decisionChanged',
    )
    expect(restoreConfirm(dialog).disabled).toBe(false)
    restoreConfirm(dialog).click()
    await vi.waitFor(() => expect(restoreContent).toHaveBeenCalledTimes(2))
    expect(restoreContent.mock.calls[1][0]).toEqual(
      expect.objectContaining({
        actionId: 'a1',
        reason: 'social.coves.moderation.defs#reasonSpam',
      }),
    )
    expect(removeContent).not.toHaveBeenCalled()
  })

  it('B8: a reread item with no strong subject disables Confirm', async () => {
    removeContent.mockRejectedValueOnce(
      new XrpcError(409, 'ContentChanged', 'Content changed'),
    )
    const dialog = await open(commentSubject, (_item: unknown) => undefined)
    choose(dialog)
    confirm(dialog).click()
    await vi.waitFor(() => {
      client.flushSync()
      expect(onRefreshed).toHaveBeenCalledWith(refreshedItem)
    })
    expect(dialog.isConnected).toBe(true)
    expect(confirm(dialog).disabled).toBe(true)
    expect(removeContent).toHaveBeenCalledTimes(1)
  })

  it('B9: an expired session closes silently without a toast or settlement', async () => {
    profile.sessionExpired = true
    getSubjectState.mockRejectedValueOnce(
      new XrpcError(401, 'AuthRequired', 'Session expired'),
    )
    const dialog = await open()
    choose(dialog)
    confirm(dialog).click()
    await vi.waitFor(() => {
      client.flushSync()
      expect(dialog.isConnected).toBe(false)
    })
    expect(document.querySelector('[role="alert"]')).toBeNull()
    expect(toast).not.toHaveBeenCalled()
    expect(onSettled).not.toHaveBeenCalled()
  })

  it('B9: a 401 that leaves the session live keeps the modal open with an inline session-expired message', async () => {
    getSubjectState.mockRejectedValueOnce(
      new XrpcError(401, 'AuthRequired', 'Session expired'),
    )
    const dialog = await open()
    choose(dialog)
    confirm(dialog).click()
    await vi.waitFor(() => {
      client.flushSync()
      expect(dialog.querySelector('[role="alert"]')?.textContent).toContain(
        'toast.sessionExpired',
      )
    })
    expect(dialog.isConnected).toBe(true)
    expect(toast).not.toHaveBeenCalled()
    expect(onSettled).not.toHaveBeenCalled()
  })
})
