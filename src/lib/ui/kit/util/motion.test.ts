import { afterEach, expect, it, vi } from 'vitest'
import { motionDuration } from './motion'

afterEach(() => {
  vi.unstubAllGlobals()
})

it('keeps the duration when matchMedia is unavailable', () => {
  vi.stubGlobal('matchMedia', undefined)
  expect(motionDuration(240)).toBe(240)
})

it('follows changes to the reduced motion preference', () => {
  let reduce = false
  vi.stubGlobal('matchMedia', (query: string) => ({
    get matches() {
      return query === '(prefers-reduced-motion: reduce)' && reduce
    },
  }))

  expect(motionDuration(320)).toBe(320)
  reduce = true
  expect(motionDuration(320)).toBe(0)
  reduce = false
  expect(motionDuration(320)).toBe(320)
})
