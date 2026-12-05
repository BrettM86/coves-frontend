// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AtUri } from '$lib/api/coves/types'
import type { DID } from '$lib/types/atproto'
import type {
  CommunityActionOutcome,
  CommunityActionSubject,
} from './community-action'
import type { CommunityActionRequest } from './moderation.svelte'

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
  meta: { profile: 'moderator' },
  current: {
    type: 'authenticated',
    did: 'did:plc:moderator',
    handle: 'moderator.test',
    jwt: 'authenticated',
  },
}))
vi.mock('$lib/app/state/auth.svelte', () => ({ profile }))
vi.mock('$lib/api/client.svelte', () => ({ coves: () => ({}) }))
const toast = vi.hoisted(() => vi.fn())
vi.mock('$lib/ui/kit', async (importOriginal) => ({
  ...(await importOriginal<typeof import('$lib/ui/kit')>()),
  toast,
}))
const removalSubmit = vi.hoisted(() => vi.fn())
const removalRetry = vi.hoisted(() => vi.fn())
const restoreSubmit = vi.hoisted(() => vi.fn())
const restoreRetry = vi.hoisted(() => vi.fn())
vi.mock('$lib/feature/moderation/community-action', async (importOriginal) => ({
  ...(await importOriginal<
    typeof import('$lib/feature/moderation/community-action')
  >()),
  createCommunityRemovalSubmission: () => ({
    submit: removalSubmit,
    retry: removalRetry,
  }),
  createCommunityRestoreSubmission: () => ({
    submit: restoreSubmit,
    retry: restoreRetry,
  }),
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

type Item = { uri: AtUri; label: string }

const subject: CommunityActionSubject = {
  kind: 'comment',
  uri: 'at://did:plc:commentauthor/social.coves.community.comment/target' as AtUri,
}
const refreshedItem: Item = { uri: subject.uri, label: 'refreshed' }
const mutationResult = {
  uri: subject.uri,
  version: 8,
  actionId: 'action-1',
  alreadyApplied: false,
}
const refresh = vi.fn(async (_subject: CommunityActionSubject) => refreshedItem)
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
  profile.sessionExpired = false
  removalSubmit.mockReset()
  removalRetry.mockReset()
  restoreSubmit.mockReset()
  restoreRetry.mockReset()
  toast.mockReset()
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
  if (mounted) await client.unmount(mounted, { outro: false })
  mounted = undefined
  target.remove()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

async function openCommunity(mode: 'remove' | 'restore') {
  const Modal = (await import('./AdminActionModal.svelte')).default
  const props: { open: boolean } & CommunityActionRequest<Item> = {
    open: true,
    authority: 'community',
    mode,
    subject,
    refresh,
    onRefreshed,
    onSettled,
  }
  mounted = client.mount(Modal, { target, props, intro: false })
  client.flushSync()
  const dialog = document.querySelector<HTMLElement>('[role="dialog"]')
  expect(dialog).not.toBeNull()
  return dialog as HTMLElement
}

function radios(dialog: HTMLElement) {
  return [...dialog.querySelectorAll<HTMLInputElement>('input[type="radio"]')]
}

function radioLabel(radio: HTMLInputElement) {
  return [...(radio.labels ?? [])]
    .map((label) => label.textContent?.trim())
    .join('')
}

function chooseCode(dialog: HTMLElement, label: string) {
  const radio = radios(dialog).find((input) => radioLabel(input) === label)
  expect(radio, `Expected a reason radio labelled ${label}`).toBeDefined()
  radio?.click()
  client.flushSync()
}

function messageField(dialog: HTMLElement) {
  const field = [
    ...dialog.querySelectorAll<HTMLTextAreaElement>('textarea'),
  ].find((element) =>
    [...(element.labels ?? [])].some(
      (label) =>
        label.textContent?.trim() === 'Message to the author (optional)',
    ),
  )
  expect(
    field,
    'Expected a textarea labelled Message to the author (optional)',
  ).toBeDefined()
  return field as HTMLTextAreaElement
}

function typeMessage(dialog: HTMLElement, value: string) {
  const field = messageField(dialog)
  field.value = value
  field.dispatchEvent(new Event('input', { bubbles: true }))
  client.flushSync()
}

function button(dialog: HTMLElement, text: string) {
  return [...dialog.querySelectorAll<HTMLButtonElement>('button')].find(
    (element) => element.textContent?.trim() === text,
  )
}

function buttonTexts(dialog: HTMLElement) {
  return [...dialog.querySelectorAll<HTMLButtonElement>('button')]
    .map((element) => element.textContent?.trim() ?? '')
    .filter((text) => text !== '')
}

function alertText(dialog: HTMLElement) {
  return dialog.querySelector('[role="alert"]')?.textContent?.trim()
}

describe('AdminActionModal community remove mode', () => {
  it('B9: renders the community removal form with its seven codes, message field and counter', async () => {
    const dialog = await openCommunity('remove')

    expect(dialog.getAttribute('aria-label')).toBe('Remove from community')
    expect(dialog.textContent).toContain(
      'This comment will be removed from the community.',
    )
    expect(dialog.querySelector('legend')?.textContent?.trim()).toBe('Reason')
    expect(
      radios(dialog).map((radio) => [radio.value, radioLabel(radio)]),
    ).toEqual([
      ['rule-violation', 'Breaks a community rule'],
      ['spam', 'Spam'],
      ['off-topic', 'Off topic'],
      ['illegal-content', 'Illegal content'],
      ['harassment', 'Harassment'],
      ['doxing', 'Doxing'],
      ['moderator-discretion', 'Moderator discretion'],
    ])
    expect(messageField(dialog).value).toBe('')
    expect(dialog.textContent).toContain('0 / 1000')
    expect(dialog.textContent).toContain('The author sees this message.')
    expect(dialog.textContent).not.toContain('Private note (optional)')

    typeMessage(dialog, 'éé')
    expect(dialog.textContent).toContain('2 / 1000')
  })

  it('B9: Confirm waits for a code and is disabled while the message is over 1000 graphemes', async () => {
    const dialog = await openCommunity('remove')

    expect(button(dialog, 'Remove')?.disabled).toBe(true)
    chooseCode(dialog, 'Spam')
    expect(button(dialog, 'Remove')?.disabled).toBe(false)

    typeMessage(dialog, 'é'.repeat(1001))
    expect(button(dialog, 'Remove')?.disabled).toBe(true)
    expect(alertText(dialog)).toBe(
      'Message is too long (maximum 1,000 characters).',
    )

    typeMessage(dialog, 'é'.repeat(1000))
    expect(button(dialog, 'Remove')?.disabled).toBe(false)
    expect(alertText(dialog)).toBeUndefined()
  })

  it('B11: Confirm sends the chosen code and message, then closes and settles on Applied', async () => {
    const applied: CommunityActionOutcome<Item> = {
      code: 'Applied',
      item: refreshedItem,
      result: mutationResult,
    }
    removalSubmit.mockResolvedValueOnce(applied)
    const dialog = await openCommunity('remove')

    chooseCode(dialog, 'Off topic')
    typeMessage(dialog, 'Please keep threads on topic')
    button(dialog, 'Remove')?.click()

    await vi.waitFor(() => {
      client.flushSync()
      expect(onSettled).toHaveBeenCalledWith({
        code: 'Applied',
        item: { uri: subject.uri, label: 'refreshed' },
        result: {
          uri: subject.uri,
          version: 8,
          actionId: 'action-1',
          alreadyApplied: false,
        },
      })
    })
    expect(removalSubmit).toHaveBeenCalledWith({
      subject: {
        kind: 'comment',
        uri: 'at://did:plc:commentauthor/social.coves.community.comment/target',
      },
      code: 'off-topic',
      message: 'Please keep threads on topic',
    })
    expect(dialog.isConnected).toBe(false)
  })
})

describe('AdminActionModal community restore mode', () => {
  it('B10: renders no reason fieldset or text field, and Confirm is enabled', async () => {
    const dialog = await openCommunity('restore')

    expect(dialog.getAttribute('aria-label')).toBe('Restore to community')
    expect(dialog.textContent).toContain(
      'This comment will be restored to the community.',
    )
    expect(dialog.querySelector('fieldset')).toBeNull()
    expect(radios(dialog)).toEqual([])
    expect(dialog.querySelector('textarea')).toBeNull()
    expect(button(dialog, 'Restore')?.disabled).toBe(false)
  })
})

type ConfirmState = 'enabled' | 'disabled' | 'absent'

const failureRows: {
  name: string
  outcome: CommunityActionOutcome<Item>
  message: string
  retry: boolean
  confirm: ConfirmState
}[] = [
  {
    name: 'StateReadFailed',
    outcome: { code: 'StateReadFailed', errorName: 'ModerationUnavailable' },
    message: 'Could not check the current moderation state. Try again.',
    retry: true,
    confirm: 'disabled',
  },
  {
    name: 'StateConflict',
    outcome: {
      code: 'StateConflict',
      state: {
        community: 'did:plc:community' as DID,
        subject: subject.uri,
        kind: 'comment',
        version: 8,
        comment: { removed: true },
      },
    },
    message: 'The moderation state changed. Review it before trying again.',
    retry: false,
    confirm: 'enabled',
  },
  {
    name: 'Temporary',
    outcome: { code: 'Temporary', errorName: 'ModerationUnavailable' },
    message: 'The service is temporarily unavailable. Try again.',
    retry: true,
    confirm: 'disabled',
  },
  {
    name: 'RateLimited',
    outcome: { code: 'RateLimited', errorName: 'RateLimitExceeded' },
    message: 'You have reached the removal limit for now. Try again later.',
    retry: false,
    confirm: 'enabled',
  },
  {
    name: 'PermissionLost',
    outcome: {
      code: 'PermissionLost',
      errorName: 'Forbidden',
      item: refreshedItem,
    },
    message: 'You are no longer a moderator of this community.',
    retry: false,
    confirm: 'absent',
  },
  {
    name: 'SubjectGone',
    outcome: { code: 'SubjectGone', errorName: 'CommentNotFound' },
    message: 'This comment no longer exists.',
    retry: false,
    confirm: 'absent',
  },
  {
    name: 'IdempotencyConflict',
    outcome: { code: 'IdempotencyConflict' },
    message:
      'This request conflicted with an earlier one. Confirm again to send it as new.',
    retry: false,
    confirm: 'enabled',
  },
  {
    name: 'SessionExpired without the session banner',
    outcome: { code: 'SessionExpired', errorName: 'AuthenticationRequired' },
    message: 'Your session has expired. Please log in again.',
    retry: false,
    confirm: 'enabled',
  },
  {
    name: 'ActionFailed',
    outcome: { code: 'ActionFailed', errorName: 'InvalidRequest' },
    message: 'Could not complete this action.',
    retry: false,
    confirm: 'enabled',
  },
]

describe('AdminActionModal community failure states', () => {
  it.each(failureRows)(
    'B12: $name keeps the modal open with its message and buttons',
    async (row) => {
      removalSubmit.mockResolvedValue(row.outcome)
      removalRetry.mockResolvedValue(row.outcome)
      const dialog = await openCommunity('remove')

      chooseCode(dialog, 'Spam')
      button(dialog, 'Remove')?.click()
      await vi.waitFor(() => {
        client.flushSync()
        expect(alertText(dialog)).toBe(row.message)
      })
      // Let any follow-up work the modal might start settle.
      for (let i = 0; i < 10; i++) await Promise.resolve()
      client.flushSync()

      expect(dialog.isConnected).toBe(true)
      expect(onSettled).not.toHaveBeenCalled()
      expect(removalSubmit).toHaveBeenCalledTimes(1)
      expect(removalRetry).not.toHaveBeenCalled()
      expect(button(dialog, 'Cancel')).toBeDefined()
      expect(button(dialog, 'Retry') !== undefined).toBe(row.retry)
      if (row.confirm === 'absent') {
        expect(buttonTexts(dialog)).toEqual(['Cancel'])
      } else {
        expect(button(dialog, 'Remove')?.disabled).toBe(
          row.confirm === 'disabled',
        )
      }
      if (row.name === 'PermissionLost') {
        expect(onRefreshed).toHaveBeenCalledWith({
          uri: subject.uri,
          label: 'refreshed',
        })
      }

      if (row.retry) {
        button(dialog, 'Retry')?.click()
        await vi.waitFor(() => {
          client.flushSync()
          expect(removalRetry).toHaveBeenCalledTimes(1)
        })
        expect(removalSubmit).toHaveBeenCalledTimes(1)
      }

      if (row.confirm === 'enabled') {
        button(dialog, 'Remove')?.click()
        await vi.waitFor(() => {
          client.flushSync()
          expect(removalSubmit).toHaveBeenCalledTimes(2)
        })
        expect(removalSubmit.mock.calls[1]).toEqual(removalSubmit.mock.calls[0])
      }
    },
  )

  it('B12: restore Temporary offers Retry, which retries the restore submission', async () => {
    restoreSubmit.mockResolvedValueOnce({
      code: 'Temporary',
      errorName: 'ModerationUnavailable',
    })
    restoreRetry.mockResolvedValue({
      code: 'Temporary',
      errorName: 'ModerationUnavailable',
    })
    const dialog = await openCommunity('restore')

    button(dialog, 'Restore')?.click()
    await vi.waitFor(() => {
      client.flushSync()
      expect(alertText(dialog)).toBe(
        'The service is temporarily unavailable. Try again.',
      )
    })
    expect(button(dialog, 'Restore')?.disabled).toBe(true)

    button(dialog, 'Retry')?.click()
    await vi.waitFor(() => {
      client.flushSync()
      expect(restoreRetry).toHaveBeenCalledTimes(1)
    })
    expect(restoreSubmit).toHaveBeenCalledTimes(1)
    expect(removalRetry).not.toHaveBeenCalled()
    expect(removalSubmit).not.toHaveBeenCalled()
  })

  it('B12: restore RateLimited says too many requests, not the removal limit', async () => {
    restoreSubmit.mockResolvedValueOnce({
      code: 'RateLimited',
      errorName: 'RateLimitExceeded',
    })
    const dialog = await openCommunity('restore')

    button(dialog, 'Restore')?.click()
    await vi.waitFor(() => {
      client.flushSync()
      expect(alertText(dialog)).toBe('Too many requests. Try again later.')
    })
  })

  it('B12: SessionExpired while the session banner is up closes the modal without settling', async () => {
    profile.sessionExpired = true
    removalSubmit.mockResolvedValueOnce({
      code: 'SessionExpired',
      errorName: 'AuthenticationRequired',
    })
    const dialog = await openCommunity('remove')

    chooseCode(dialog, 'Spam')
    button(dialog, 'Remove')?.click()
    await vi.waitFor(() => {
      client.flushSync()
      expect(dialog.isConnected).toBe(false)
    })
    expect(removalSubmit).toHaveBeenCalledTimes(1)
    expect(onSettled).not.toHaveBeenCalled()
    expect(toast).not.toHaveBeenCalled()
  })
})
