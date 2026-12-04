/**
 * Lemmy-era filter keys that no Coves UI can show must be gone from every
 * locale; the live sort and feed keys beside them must stay in en.json.
 * Reads the REAL json in this directory, discovered at run time so a newly
 * added locale is covered without editing this file.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const directory = import.meta.dirname
const localeFiles = readdirSync(directory).filter((name) =>
  name.endsWith('.json'),
)

const deadKeys = [
  'filter.location',
  ...[
    'active',
    'scaled',
    'old',
    'controversial',
    'mostcomments',
    'newcomments',
  ].map((sort) => `filter.sort.${sort}`),
  ...['9months', '6months', '3months', '12hours', '6hours'].map(
    (time) => `filter.sort.top.time.${time}`,
  ),
]

const liveEnglishKeys = [
  'filter.sort.label',
  'filter.sort.hot',
  'filter.sort.new',
  'filter.sort.top.label',
  ...['label', 'hour', 'day', 'week', 'month', 'year', 'all'].map(
    (time) => `filter.sort.top.time.${time}`,
  ),
  'filter.feed.label',
  'filter.feed.discover',
  'filter.feed.forYou',
]

function hasKey(dictionary: unknown, key: string): boolean {
  let node: unknown = dictionary
  for (const segment of key.split('.')) {
    if (
      typeof node !== 'object' ||
      node === null ||
      !Object.hasOwn(node, segment)
    )
      return false
    node = (node as Record<string, unknown>)[segment]
  }
  return true
}

const rows = [
  ...localeFiles.flatMap((file) =>
    deadKeys.map((key) => ({ file, key, present: false })),
  ),
  ...liveEnglishKeys.map((key) => ({ file: 'en.json', key, present: true })),
]

describe('legacy Lemmy filter keys', () => {
  it.each(rows)('$file has $key: $present', ({ file, key, present }) => {
    expect(localeFiles.length).toBeGreaterThanOrEqual(19)
    const dictionary: unknown = JSON.parse(
      readFileSync(join(directory, file), 'utf8'),
    )
    expect(
      hasKey(dictionary, key),
      `${file} ${present ? 'lacks' : 'still has'} ${key}`,
    ).toBe(present)
  })
})
