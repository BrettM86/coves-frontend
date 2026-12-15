import { env } from '$env/dynamic/public'
import { log } from '$lib/app/util/log'
import { parseThemeImport } from './colors'
import type { Theme, ThemeColors } from './theme.svelte'

/** The original Kelp palette, kept as the Mono preset (id -10). */
const MONO_COLORS = {
  slate: {
    25: '252 253 254',
    50: '248 250 252',
    100: '241 245 249',
    200: '226 232 240',
    300: '203 213 225',
    400: '148 163 184',
    500: '100 116 139',
    600: '71 85 105',
    700: '51 65 85',
    800: '30 41 59',
    900: '15 23 42',
    950: '2 6 23',
  },
  zinc: {
    '50': '252 252 254',
    '100': '248 248 251',
    '200': '235 235 240',
    '300': '222 222 228',
    '400': '175 175 185',
    '500': '128 128 138',
    '600': '98 98 108',
    '700': '68 68 76',
    '800': '47 47 54',
    '900': '34 34 39',
    '925': '28 28 32',
    '950': '25 25 29',
  },
  primary: {
    100: '241 245 249',
    900: '15 23 42',
  },
  other: {
    black: '0 0 0',
    white: '255 255 255',
  },
}

/** The original Coves page and ink, retained as Coves Classic. */
const COVES_COLORS = {
  ...MONO_COLORS,
  slate: { ...MONO_COLORS.slate, 50: '253 252 250', 900: '26 26 28' },
  zinc: { ...MONO_COLORS.zinc, '100': '255 248 240', '950': '15 15 16' },
}

/** Coastal Paper and Coastal Night share one preset and the appearance switch. */
const COASTAL_COLORS: ThemeColors = {
  slate: {
    25: '255 252 244',
    50: '251 244 227',
    100: '241 232 210',
    200: '228 222 201',
    300: '193 196 174',
    400: '123 132 112',
    500: '93 116 109',
    600: '69 96 90',
    700: '49 83 77',
    800: '24 71 68',
    900: '10 46 44',
    950: '11 38 38',
  },
  zinc: {
    50: '255 252 244',
    100: '234 230 217',
    200: '213 225 212',
    300: '189 200 201',
    400: '142 170 160',
    500: '134 154 155',
    600: '103 134 124',
    700: '89 103 107',
    800: '51 85 80',
    900: '36 42 44',
    925: '26 31 33',
    950: '20 22 24',
  },
  primary: { 100: '156 217 204', 900: '10 46 44' },
  other: { black: '0 0 0', white: '255 252 244' },
  light: {
    community: '29 111 106',
    column: '251 244 227',
    inset: '255 252 244',
    recessed: '241 232 210',
    border: '228 222 201',
    rule: '193 196 174',
    meta: '93 116 109',
    muted: '69 96 90',
    brand: '196 62 18',
    heart: '229 53 43',
    count: '198 40 34',
    inputborder: '123 132 112',
    nav: '244 231 207',
    link: '29 111 106',
    button: '10 46 44',
  },
  dark: {
    community: '235 193 99',
    column: '20 22 24',
    inset: '36 42 44',
    recessed: '16 19 21',
    border: '48 56 59',
    rule: '89 103 107',
    meta: '134 154 155',
    muted: '189 200 201',
    brand: '240 106 53',
    heart: '255 77 66',
    count: '255 77 66',
    inputborder: '119 150 139',
    nav: '37 53 54',
    link: '156 217 204',
    button: '156 217 204',
  },
}

/** A fresh deep copy, so callers never mutate the palette constants. */
function copyColors(colors: ThemeColors): ThemeColors {
  return JSON.parse(JSON.stringify(colors))
}

/**
 * PUBLIC_THEME takes either format the theme page exports or imports — the
 * named `{ name, colors }` export or the legacy colours-only object — filled
 * in from Mono. Parsed once at import; an invalid value falls back to Coastal
 * rather than throwing, since this runs at module init.
 */
function parseInstanceColors(text: string | undefined): ThemeColors | null {
  if (!text) return null
  const result = parseThemeImport(text, copyColors(MONO_COLORS))
  if (result.ok) return result.colors
  log.warn(
    '[theme] ignoring invalid PUBLIC_THEME, using the Coastal default',
    undefined,
    { error: result.error },
  )
  return null
}

const instanceColors = parseInstanceColors(env.PUBLIC_THEME)

/** A fresh copy on every call: themes built from it must not share objects. */
export function getDefaultColors(): ThemeColors {
  return copyColors(instanceColors ?? COASTAL_COLORS)
}

export function getDefaultTheme(): Theme {
  return {
    id: 0,
    colors: getDefaultColors(),
    name: instanceColors ? 'Instance Default' : 'Coastal',
  }
}

export const presets: Theme[] = [
  getDefaultTheme(),
  { colors: copyColors(COVES_COLORS), id: -11, name: 'Coves Classic' },
  { colors: copyColors(MONO_COLORS), id: -10, name: 'Mono' },
  {
    colors: {
      slate: {
        25: '252 253 254',
        50: '248 250 252',
        100: '241 245 249',
        200: '226 232 240',
        300: '203 213 225',
        400: '148 163 184',
        500: '100 116 139',
        600: '71 85 105',
        700: '51 65 85',
        800: '30 41 59',
        900: '15 23 42',
        950: '2 6 23',
      },
      zinc: {
        50: '250 250 250',
        100: '244 244 245',
        200: '228 228 231',
        300: '212 212 216',
        400: '161 161 170',
        500: '113 113 122',
        600: '82 82 91',
        700: '52 52 59',
        800: '31 31 36',
        900: '18 18 21',
        925: '12 12 14',
        950: '9 9 11',
      },
      primary: {
        100: '241 245 249',
        900: '15 23 42',
      },
      other: {
        black: '0 0 0',
        white: '255 255 255',
      },
    },
    id: -1,
    name: 'Classic',
  },
  {
    colors: {
      slate: {
        25: '252 253 254',
        50: '248 250 252',
        100: '241 245 249',
        200: '226 232 240',
        300: '203 213 225',
        400: '148 163 184',
        500: '100 116 139',
        600: '71 85 105',
        700: '51 65 85',
        800: '30 41 59',
        900: '15 23 42',
        950: '2 6 23',
      },
      zinc: {
        50: `249 250 251`,
        100: `243 244 246`,
        200: `229 231 235`,
        300: `209 213 219`,
        400: `156 163 175`,
        500: `107 114 128`,
        600: `75 85 99`,
        700: '30 30 30',
        800: '22 22 22',
        900: '10 10 10',
        925: '0 0 0',
        950: `0 0 0`,
      },
      primary: {
        100: '241 245 249',
        900: '15 23 42',
      },
      other: {
        black: `0 0 0`,
        white: `255 255 255`,
      },
    },
    id: -2,
    name: 'AMOLED',
  },
  {
    colors: {
      zinc: {
        '50': '205 214 244',
        '100': '186 194 222',
        '200': '166 173 200',
        '300': '147 153 178',
        '400': '127 132 156',
        '500': '108 112 134',
        '600': '88 91 112',
        '700': '69 71 90',
        '800': '49 50 68',
        '900': '30 30 46',
        '925': '24 24 37',
        '950': '17 17 27',
      },
      primary: { '100': '166 227 161', '900': '114 135 253' },
      other: { white: '239 241 245' },
      slate: {
        '25': '239 241 245',
        '50': '230 233 239',
        '100': '220 224 232',
        '200': '204 208 218',
        '300': '188 192 204',
        '400': '172 176 190',
        '500': '140 143 161',
        '600': '124 127 147',
        '700': '108 111 133',
        '800': '92 95 119',
        '900': '76 79 105',
        '950': '76 79 105',
      },
    },
    id: -3,
    name: 'Catppuccin',
  },
  {
    colors: {
      slate: {
        25: '251 251 251',
        50: '242 242 242',
        100: '229 229 229',
        200: '226 226 226',
        300: '222 222 222',
        400: '154 153 150',
        500: '102 102 102',
        600: '51 51 51',
        700: '85 85 85',
        800: '51 51 51',
        900: '51 51 51',
        950: '7 7 7',
      },
      zinc: {
        50: '253 253 253',
        100: '244 244 244',
        200: '226 226 226',
        300: '213 213 213',
        400: '163 163 163',
        500: '114 114 114',
        600: '85 85 85',
        700: '78 78 78',
        800: '59 59 59',
        900: '42 42 42',
        925: '34 34 34',
        950: '29 29 29',
      },
      primary: {
        100: '241 245 249',
        900: '15 23 42',
      },
      other: {
        black: '0 0 0',
        white: '255 255 255',
      },
    },
    id: -4,
    name: 'Neutral',
  },
]
