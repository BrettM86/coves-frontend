// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { calculateVars } from './colors'
import { presets } from './presets'

// The same preset list is used before paint and after hydration.
vi.mock('$env/dynamic/public', () => ({ env: {} }))

/**
 * theme-boot.js runs before first paint, outside the bundle, so the test
 * executes the shipped file text against jsdom's window/document/localStorage.
 * Vite rewrites `new URL(path, import.meta.url)` into an http asset URL, so the
 * path is resolved with node:path from this file's location instead.
 */
const bootSource = readFileSync(
  resolve(dirname(fileURLToPath(import.meta.url)), 'theme-boot.js'),
  'utf8',
)

function runBootScript() {
  new Function(bootSource)()
}

function mockPrefersDark(matches: boolean) {
  window.matchMedia = (query: string) =>
    ({ matches, media: query }) as MediaQueryList
}

const html = () => document.documentElement

beforeEach(() => {
  localStorage.clear()
  html().className = ''
  html().removeAttribute('style')
  delete html().dataset.defaultColorScheme
  html().removeAttribute('data-grain')
  mockPrefersDark(false)
})

describe('theme-boot.js colour scheme', () => {
  it.each([
    { stored: 'dark', prefersDark: false, startDark: false, dark: true },
    { stored: 'light', prefersDark: false, startDark: true, dark: false },
    { stored: 'system', prefersDark: true, startDark: false, dark: true },
    { stored: 'system', prefersDark: false, startDark: true, dark: false },
    { stored: null, prefersDark: false, startDark: true, dark: true },
  ])(
    'stored $stored, prefers dark $prefersDark, starting dark $startDark → dark $dark',
    ({ stored, prefersDark, startDark, dark }) => {
      if (stored !== null) localStorage.setItem('colorScheme', stored)
      if (startDark) html().classList.add('dark')
      mockPrefersDark(prefersDark)

      runBootScript()

      expect(html().classList.contains('dark')).toBe(dark)
    },
  )
})

describe('theme-boot.js first-visit colour scheme', () => {
  it.each([
    { fallback: 'light', prefersDark: false, startDark: true, dark: false },
    { fallback: 'system', prefersDark: false, startDark: true, dark: false },
    { fallback: 'system', prefersDark: true, startDark: false, dark: true },
    { fallback: 'dark', prefersDark: false, startDark: false, dark: true },
    { fallback: undefined, prefersDark: false, startDark: true, dark: true },
  ])(
    'no stored scheme, default $fallback, prefers dark $prefersDark, starting dark $startDark → dark $dark',
    ({ fallback, prefersDark, startDark, dark }) => {
      if (fallback !== undefined) html().dataset.defaultColorScheme = fallback
      if (startDark) html().classList.add('dark')
      mockPrefersDark(prefersDark)

      runBootScript()

      expect(html().classList.contains('dark')).toBe(dark)
    },
  )
})

describe('theme-boot.js colour variables', () => {
  it('applies stored theme.vars to the root element', () => {
    localStorage.setItem(
      'theme.data',
      JSON.stringify({
        currentTheme: 1,
        themes: [{ id: 1, name: 'Custom', colors: {} }],
      }),
    )
    localStorage.setItem(
      'theme.vars',
      '--color-zinc-900:rgb(1 2 3); --color-slate-50:rgb(4 5 6);',
    )

    runBootScript()

    expect(html().style.getPropertyValue('--color-zinc-900')).toBe('rgb(1 2 3)')
  })

  it('keeps the new server default instead of stale cached variables for theme id 0', () => {
    html().setAttribute('style', '--color-slate-50:rgb(251 244 227);')
    localStorage.setItem(
      'theme.data',
      JSON.stringify({ currentTheme: 0, themes: [] }),
    )
    localStorage.setItem('theme.vars', '--color-slate-50:rgb(253 252 250);')

    runBootScript()

    expect(html().style.getPropertyValue('--color-slate-50')).toBe(
      'rgb(251 244 227)',
    )
  })

  it.each([['background:url(x)'], ['--color-slate-50:red']])(
    'does not apply stored theme.vars %j',
    (vars) => {
      localStorage.setItem('theme.vars', vars)

      runBootScript()

      expect(html().getAttribute('style')).toBeNull()
    },
  )

  it('does not throw when localStorage access is denied', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied')
    })

    expect(() => runBootScript()).not.toThrow()
  })
})

describe('theme-boot.js with storage access denied', () => {
  it.each([
    { fallback: 'system', prefersDark: false, startDark: true, dark: false },
    { fallback: 'light', prefersDark: false, startDark: true, dark: false },
  ])(
    'default $fallback, prefers dark $prefersDark, starting dark $startDark → dark $dark',
    ({ fallback, prefersDark, startDark, dark }) => {
      vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
        throw new Error('denied')
      })
      html().dataset.defaultColorScheme = fallback
      if (startDark) html().classList.add('dark')
      mockPrefersDark(prefersDark)

      runBootScript()

      expect(html().classList.contains('dark')).toBe(dark)
    },
  )
})

/** Grain belongs to the optional Coves Classic preset, never the Coastal default. */
describe('theme-boot.js grain marker', () => {
  const customOne = { id: 1, name: 'Custom 1', colors: {} }
  const themeData = (currentTheme: unknown, themes: unknown = []) =>
    JSON.stringify({ scheme: 'system', currentTheme, themes })

  it.each([
    { selection: 'nothing stored', stored: null, grain: false },
    { selection: 'Coastal (id 0)', stored: themeData(0), grain: false },
    {
      selection: 'Coves Classic (id -11)',
      stored: themeData(-11),
      grain: true,
    },
    { selection: 'Mono (id -10)', stored: themeData(-10), grain: false },
    { selection: 'Classic (id -1)', stored: themeData(-1), grain: false },
    { selection: 'AMOLED (id -2)', stored: themeData(-2), grain: false },
    { selection: 'Catppuccin (id -3)', stored: themeData(-3), grain: false },
    { selection: 'Neutral (id -4)', stored: themeData(-4), grain: false },
    { selection: 'an unknown preset', stored: themeData(-99), grain: false },
    {
      selection: 'a custom theme',
      stored: themeData(1, [customOne]),
      grain: false,
    },
    {
      selection: 'a missing custom id',
      stored: themeData(2, [customOne]),
      grain: false,
    },
    {
      selection: 'a malformed custom entry',
      stored: themeData(1, [{ id: 1, colors: {} }]),
      grain: false,
    },
    {
      selection: 'a noninteger selection',
      stored: themeData('-11'),
      grain: false,
    },
    {
      selection: 'Classic without a themes list',
      stored: JSON.stringify({ currentTheme: -11 }),
      grain: false,
    },
    { selection: 'unparseable theme.data', stored: '{', grain: false },
  ])('stored $selection → grain $grain', ({ stored, grain }) => {
    if (stored !== null) localStorage.setItem('theme.data', stored)
    runBootScript()
    expect(html().hasAttribute('data-grain')).toBe(grain)
  })

  it.each(presets.filter((preset) => preset.id !== 0))(
    'applies cached vars and grain flag for every non-default preset: $name ($id)',
    (preset) => {
      const vars = calculateVars(preset)
      localStorage.setItem(
        'theme.data',
        JSON.stringify({
          scheme: 'system',
          currentTheme: preset.id,
          themes: [],
        }),
      )
      localStorage.setItem('theme.vars', vars)

      runBootScript()

      expect(html().getAttribute('style')).toBe(vars)
      expect(html().hasAttribute('data-grain')).toBe(preset.id === -11)
    },
  )
})
