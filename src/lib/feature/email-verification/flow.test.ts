import { inspect } from 'node:util'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { XrpcError } from '$lib/api/coves'
import { EmailVerificationFlow } from './flow.svelte'

const logError = vi.hoisted(() => vi.fn())
const logWarn = vi.hoisted(() => vi.fn())
vi.mock('$lib/app/util/log', () => ({
  log: { error: logError, warn: logWarn },
}))

beforeEach(() => {
  logError.mockReset()
  logWarn.mockReset()
})

function setup() {
  const request = vi.fn<() => Promise<void>>(async () => {})
  const confirm = vi.fn<(code: string) => Promise<void>>(async () => {})
  const onVerified = vi.fn<() => void>()
  const flow = new EmailVerificationFlow({ request, confirm, onVerified })
  return { flow, request, confirm, onVerified }
}

/** A flow already past "Send code", waiting for the user's code. */
async function atCodeStep() {
  const deps = setup()
  await deps.flow.requestCode()
  return deps
}

function deferred() {
  let resolve: () => void = () => {}
  const promise = new Promise<void>((r) => {
    resolve = r
  })
  return { promise, resolve }
}

describe('EmailVerificationFlow — requesting a code', () => {
  it('moves from start to the code step when the code is sent', async () => {
    const { flow } = setup()
    expect(flow.step).toBe('start')

    await flow.requestCode()

    expect(flow.step).toBe('code')
    expect(flow.error).toBeNull()
  })

  it('stays on start with the mapped error when sending fails, and a retry succeeds', async () => {
    const { flow, request } = setup()
    request.mockRejectedValueOnce(
      new XrpcError(429, 'EmailBudgetExhausted', 'budget spent'),
    )

    await flow.requestCode()

    expect(flow.step).toBe('start')
    expect(flow.error).toBe('budgetExhausted')
    expect(flow.busy).toBe(false)

    await flow.requestCode()

    expect(flow.step).toBe('code')
    expect(flow.error).toBeNull()
  })

  it('finishes and reports verified when the account is already verified', async () => {
    const { flow, request, onVerified } = setup()
    request.mockRejectedValueOnce(
      new XrpcError(400, 'EmailAlreadyVerified', 'already verified'),
    )

    await flow.requestCode()

    expect(flow.step).toBe('done')
    expect(flow.error).toBeNull()
    expect(onVerified).toHaveBeenCalledTimes(1)
  })

  it('sends one request when Send code is pressed twice while the first is in flight', async () => {
    const { flow, request } = setup()
    const pending = deferred()
    request.mockReturnValueOnce(pending.promise)

    const first = flow.requestCode()
    expect(flow.busy).toBe(true)
    const second = flow.requestCode()
    pending.resolve()
    await Promise.all([first, second])

    expect(request).toHaveBeenCalledTimes(1)
    expect(flow.step).toBe('code')
    expect(flow.busy).toBe(false)
  })
})

describe('EmailVerificationFlow — code validation', () => {
  it.each([
    { code: '123456', expected: true },
    { code: ' 123 456 ', expected: true },
    { code: '12345', expected: false },
    { code: '1234567', expected: false },
    { code: '12a456', expected: false },
    { code: '', expected: false },
  ])('canConfirm is $expected for "$code"', async ({ code, expected }) => {
    const { flow } = await atCodeStep()

    flow.code = code

    expect(flow.canConfirm).toBe(expected)
  })

  it.each([{ code: '12345' }, { code: '1234567' }, { code: '12a456' }])(
    'confirmCode sends nothing for "$code"',
    async ({ code }) => {
      const { flow, confirm, onVerified } = await atCodeStep()
      flow.code = code

      await flow.confirmCode()

      expect(confirm).not.toHaveBeenCalled()
      expect(onVerified).not.toHaveBeenCalled()
      expect(flow.step).toBe('code')
    },
  )
})

describe('EmailVerificationFlow — confirming', () => {
  it('confirms the code with whitespace removed, finishes and reports verified once', async () => {
    const { flow, confirm, onVerified } = await atCodeStep()
    flow.code = ' 123 456 '

    await flow.confirmCode()

    expect(confirm).toHaveBeenCalledWith('123456')
    expect(flow.step).toBe('done')
    expect(flow.error).toBeNull()
    expect(onVerified).toHaveBeenCalledTimes(1)
  })

  it('stays on the code step with invalidCode when the code is wrong', async () => {
    const { flow, confirm, onVerified } = await atCodeStep()
    confirm.mockRejectedValueOnce(
      new XrpcError(400, 'InvalidEmailCode', 'wrong code'),
    )
    flow.code = '123456'

    await flow.confirmCode()

    expect(flow.step).toBe('code')
    expect(flow.error).toBe('invalidCode')
    expect(flow.busy).toBe(false)
    expect(onVerified).not.toHaveBeenCalled()
  })

  it('finishes and reports verified when confirm says the email is already verified', async () => {
    const { flow, confirm, onVerified } = await atCodeStep()
    confirm.mockRejectedValueOnce(
      new XrpcError(400, 'EmailAlreadyVerified', 'already verified'),
    )
    flow.code = '123456'

    await flow.confirmCode()

    expect(flow.step).toBe('done')
    expect(flow.error).toBeNull()
    expect(onVerified).toHaveBeenCalledTimes(1)
  })

  it('sends one confirmation when Confirm is pressed twice while the first is in flight', async () => {
    const { flow, confirm } = await atCodeStep()
    const pending = deferred()
    confirm.mockReturnValueOnce(pending.promise)
    flow.code = '123456'

    const first = flow.confirmCode()
    expect(flow.busy).toBe(true)
    const second = flow.confirmCode()
    pending.resolve()
    await Promise.all([first, second])

    expect(confirm).toHaveBeenCalledTimes(1)
    expect(flow.step).toBe('done')
  })
})

describe('EmailVerificationFlow — resending', () => {
  it('requests a new code, clears the error and stays on the code step', async () => {
    const { flow, request, confirm } = await atCodeStep()
    confirm.mockRejectedValueOnce(
      new XrpcError(400, 'ExpiredEmailCode', 'expired'),
    )
    flow.code = '123456'
    await flow.confirmCode()
    expect(flow.error).toBe('expiredCode')

    await flow.resend()

    expect(request).toHaveBeenCalledTimes(2)
    expect(flow.error).toBeNull()
    expect(flow.step).toBe('code')
  })
})

describe('EmailVerificationFlow — logging unexpected failures', () => {
  const TYPED_CODE = '482913'

  /** Everything handed to log.warn, rendered so nested values are searchable. */
  function loggedText(): string {
    return inspect(logWarn.mock.calls, { depth: 10 })
  }

  it('warns once when sending a code fails with a network error', async () => {
    const { flow, request } = setup()
    request.mockRejectedValueOnce(new TypeError('fetch failed'))

    await flow.requestCode()

    expect(flow.error).toBe('generic')
    expect(logWarn).toHaveBeenCalledTimes(1)
  })

  it('warns once when sending a code fails with an unexpected server error', async () => {
    const { flow, request } = setup()
    request.mockRejectedValueOnce(
      new XrpcError(500, 'InternalServerError', 'server broke'),
    )

    await flow.requestCode()

    expect(flow.error).toBe('generic')
    expect(logWarn).toHaveBeenCalledTimes(1)
  })

  it('warns once on an unexpected confirm failure without logging the typed code', async () => {
    const { flow, confirm } = await atCodeStep()
    confirm.mockRejectedValueOnce(
      new XrpcError(500, 'InternalServerError', 'server broke'),
    )
    flow.code = TYPED_CODE

    await flow.confirmCode()

    expect(flow.error).toBe('generic')
    expect(logWarn).toHaveBeenCalledTimes(1)
    expect(loggedText()).not.toContain(TYPED_CODE)
  })

  it('warns once on a confirm network error without logging the typed code', async () => {
    const { flow, confirm } = await atCodeStep()
    confirm.mockRejectedValueOnce(new TypeError('fetch failed'))
    flow.code = TYPED_CODE

    await flow.confirmCode()

    expect(flow.error).toBe('generic')
    expect(logWarn).toHaveBeenCalledTimes(1)
    expect(loggedText()).not.toContain(TYPED_CODE)
  })

  it.each([
    { status: 400, errorName: 'InvalidEmailCode' },
    { status: 400, errorName: 'ExpiredEmailCode' },
    { status: 429, errorName: 'RateLimitExceeded' },
  ])(
    'does not log a confirm failure the dialog explains ($errorName)',
    async ({ status, errorName }) => {
      const { flow, confirm } = await atCodeStep()
      confirm.mockRejectedValueOnce(new XrpcError(status, errorName, 'known'))
      flow.code = TYPED_CODE

      await flow.confirmCode()

      expect(flow.error).not.toBe('generic')
      expect(logWarn).not.toHaveBeenCalled()
      expect(logError).not.toHaveBeenCalled()
    },
  )

  it('does not log a send failure the dialog explains (EmailBudgetExhausted)', async () => {
    const { flow, request } = setup()
    request.mockRejectedValueOnce(
      new XrpcError(429, 'EmailBudgetExhausted', 'budget spent'),
    )

    await flow.requestCode()

    expect(flow.error).toBe('budgetExhausted')
    expect(logWarn).not.toHaveBeenCalled()
    expect(logError).not.toHaveBeenCalled()
  })
})
