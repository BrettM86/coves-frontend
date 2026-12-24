import { describe, expect, it } from 'vitest'
import { isSecretKey, scrub } from './scrub'

/**
 * Secret shapes that carry no `key=value` at all. `scrub` keys off names, so a
 * credential that never names itself is exactly the case it can miss.
 */
describe('scrub on credentials with no key name', () => {
  it('redacts userinfo in a URL while keeping the host', () => {
    const result = scrub('fetch https://user:hunter2@api.example/x failed')

    // A password in the userinfo segment is announced by the `:`/`@` shape
    // alone. The host and path are the diagnostic and must survive.
    expect(result).not.toContain('hunter2')
    expect(result).toContain('api.example')
  })
})

describe('scrub URL userinfo rule on untrusted text', () => {
  it.each([
    ['1https://user:pw@host', '1https://[REDACTED]@host'],
    ['x_https://user:pw@host', 'x_https://[REDACTED]@host'],
    ['s3://k:p@h', 's3://[REDACTED]@h'],
    ['HTTPS://u:p@h', 'HTTPS://[REDACTED]@h'],
    [
      'postgres://u:p@h and redis://u:p@h',
      'postgres://[REDACTED]@h and redis://[REDACTED]@h',
    ],
    ['x://a&code=abc@def', 'x://[REDACTED]@def'],
    // No scheme before `://`, so only the OAuth parameter rule applies.
    ['://a&code=abc@def', '://a&code=[REDACTED]'],
  ])('scrubs %s to %s', (input, expected) => {
    expect(scrub(input)).toBe(expected)
  })

  it.each([
    ['a', 200_000],
    ['a.', 100_000],
    ['a://', 50_000],
  ])(
    'scrubs 200,000 characters of repeated %s quickly',
    (unit, count) => {
      const input = unit.repeat(count)
      const start = performance.now()
      const result = scrub(input)
      const elapsed = performance.now() - start

      expect(result === input).toBe(true)
      expect(elapsed).toBeLessThan(1500)
    },
    60_000,
  )
})

describe('key-name rules on untrusted text', () => {
  it('does not reuse a redacted value as the key of the next pair', () => {
    expect(scrub('secret:Cookie": "state": "hunter2"')).toBe(
      'secret:[REDACTED]": "state": "[REDACTED]"',
    )
  })

  const repeated = (unit: string) =>
    unit.repeat(Math.ceil(200_000 / unit.length))

  it.each([
    ['token-', repeated('token-')],
    ['token_', repeated('token_')],
    ['code_ after an opening quote', `"${repeated('code_')}`],
    ['code_ before a quoted pair', `${repeated('code_')}x":"x`],
    [
      'code_ in a quoted key',
      `"${repeated('code_')}x":"x`,
      `"${repeated('code_')}x":"[REDACTED]`,
    ],
  ])(
    'scrubs 200,000 characters of repeated %s quickly',
    (_name, input, expected = input) => {
      const start = performance.now()
      const result = scrub(input)
      const elapsed = performance.now() - start

      expect(result === expected).toBe(true)
      expect(elapsed).toBeLessThan(1500)
    },
    60_000,
  )

  it('checks a 200,000 character name of repeated token_ quickly', () => {
    const name = repeated('token_')
    const start = performance.now()
    const result = isSecretKey(name)
    const elapsed = performance.now() - start

    expect(result).toBe(false)
    expect(elapsed).toBeLessThan(1500)
  }, 60_000)
})
