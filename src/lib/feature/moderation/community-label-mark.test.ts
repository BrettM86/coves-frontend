import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AtUri, CID } from '$lib/api/coves/types'
import type { CommunityActionOutcome } from './community-action'

type Item = { uri: AtUri; label: string }

const state = vi.hoisted(() => ({
  profile: { sessionExpired: false },
  modals: {
    communityAction: { open: false, request: undefined as unknown },
  },
  submit: vi.fn(),
  openCommunityAction: vi.fn(),
  toast: vi.fn(),
  logError: vi.fn(),
}))

vi.mock('$lib/api/client.svelte', () => ({ coves: () => ({}) }))
vi.mock('$lib/app/state/auth.svelte', () => ({ profile: state.profile }))
vi.mock('$lib/app/state/i18n', () => ({
  t: { get: (key: string) => `t:${key}` },
}))
vi.mock('$lib/ui/kit/toast/toasts', () => ({ toast: state.toast }))
vi.mock('$lib/app/util/log', () => ({
  log: { error: state.logError, warn: vi.fn() },
}))
vi.mock('./community-action', () => ({
  createCommunityLabelSubmission: () => ({ submit: state.submit }),
}))
vi.mock('./moderation.svelte', () => ({
  modals: state.modals,
  openCommunityAction: state.openCommunityAction,
}))

const { markCommunityNsfw } = await import('./community-label-mark')

const subject = {
  kind: 'post' as const,
  uri: 'at://did:plc:author/social.coves.community.post/one' as AtUri,
  cid: 'bafycid' as CID,
}
const item: Item = { uri: subject.uri, label: 'refreshed' }

function request() {
  return {
    authority: 'community' as const,
    mode: 'label' as const,
    subject,
    subjectOf: () => subject,
    textOf: () => 'text',
    refresh: vi.fn(async () => item),
    onRefreshed: vi.fn(),
    onSettled: vi.fn(),
    onPermissionLost: vi.fn(),
  }
}

function deferred() {
  let resolve: (outcome: CommunityActionOutcome<Item>) => void = () => {}
  const promise = new Promise<CommunityActionOutcome<Item>>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

beforeEach(() => {
  state.profile.sessionExpired = false
  state.modals.communityAction = { open: false, request: undefined }
  state.submit.mockReset()
  state.openCommunityAction.mockReset()
  state.toast.mockReset()
  state.logError.mockReset()
})

describe('markCommunityNsfw', () => {
  it('opens no dialog for SessionExpired while the expired-session banner is up', async () => {
    state.profile.sessionExpired = true
    state.submit.mockResolvedValue({
      code: 'SessionExpired',
      errorName: 'ExpiredToken',
    })

    await markCommunityNsfw<Item>(request())

    expect(state.openCommunityAction).not.toHaveBeenCalled()
    expect(state.toast).not.toHaveBeenCalled()
  })

  it('shows a late refusal as a toast instead of replacing a dialog opened meanwhile', async () => {
    const pending = deferred()
    state.submit.mockReturnValue(pending.promise)
    const marking = markCommunityNsfw<Item>(request())

    const otherDialog = { authority: 'choice' }
    state.modals.communityAction = { open: true, request: otherDialog }
    pending.resolve({ code: 'Temporary', errorName: 'UpstreamFailure' })
    await marking

    expect(state.openCommunityAction).not.toHaveBeenCalled()
    expect(state.modals.communityAction.request).toBe(otherDialog)
    expect(state.toast).toHaveBeenCalledWith({
      content: 't:moderation.adminAction.errors.temporary',
      type: 'error',
    })
  })

  it('still opens the dialog for a refusal when no dialog is open', async () => {
    state.submit.mockResolvedValue({
      code: 'Temporary',
      errorName: 'UpstreamFailure',
    })

    await markCommunityNsfw<Item>(request())

    expect(state.openCommunityAction).toHaveBeenCalledOnce()
    expect(state.toast).not.toHaveBeenCalled()
  })

  it('ignores a second tap on a subject whose mark is still in flight', async () => {
    const pending = deferred()
    state.submit.mockReturnValue(pending.promise)
    const first = request()
    const marking = markCommunityNsfw<Item>(first)

    const second = request()
    await markCommunityNsfw<Item>(second)
    expect(state.submit).toHaveBeenCalledOnce()

    const settled: CommunityActionOutcome<Item> = {
      code: 'Applied',
      item,
      result: { uri: subject.uri, version: 2, actionId: 'action-1' },
    } as CommunityActionOutcome<Item>
    pending.resolve(settled)
    await marking
    expect(first.onSettled).toHaveBeenCalledWith(settled)
    expect(second.onSettled).not.toHaveBeenCalled()
    expect(state.openCommunityAction).not.toHaveBeenCalled()

    // Once the first settles, the subject can be marked again.
    state.submit.mockResolvedValue(settled)
    await markCommunityNsfw<Item>(request())
    expect(state.submit).toHaveBeenCalledTimes(2)
  })

  it('releases the subject when the mark throws', async () => {
    state.submit.mockRejectedValueOnce(new TypeError('boom'))
    await markCommunityNsfw<Item>(request())

    state.submit.mockResolvedValue({
      code: 'Temporary',
      errorName: 'UpstreamFailure',
    })
    await markCommunityNsfw<Item>(request())
    expect(state.submit).toHaveBeenCalledTimes(2)
  })

  it('logs only the error name and toasts actionFailed when the mark throws', async () => {
    const thrown = new TypeError('crypto.randomUUID is not a function')
    state.submit.mockRejectedValue(thrown)

    await expect(markCommunityNsfw<Item>(request())).resolves.toBeUndefined()

    expect(state.logError).toHaveBeenCalledOnce()
    const [message, ...rest] = state.logError.mock.calls[0] ?? []
    expect(String(message)).toContain('TypeError')
    expect(String(message)).not.toContain('randomUUID')
    expect(rest.some((argument) => argument === thrown)).toBe(false)
    expect(state.toast).toHaveBeenCalledWith({
      content: 't:moderation.adminAction.errors.actionFailed',
      type: 'error',
    })
  })

  it('toasts actionFailed when onSettled throws', async () => {
    state.submit.mockResolvedValue({
      code: 'Applied',
      item,
      result: { uri: subject.uri, version: 2, actionId: 'action-1' },
    })
    const throwing = request()
    throwing.onSettled.mockImplementation(() => {
      throw new RangeError('bad')
    })

    await expect(markCommunityNsfw<Item>(throwing)).resolves.toBeUndefined()

    expect(state.toast).toHaveBeenCalledWith({
      content: 't:moderation.adminAction.errors.actionFailed',
      type: 'error',
    })
  })
})
