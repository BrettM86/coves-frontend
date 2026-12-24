// @vitest-environment jsdom
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import type { PostEmbed } from '$lib/api/coves/types'
import { facetOver } from '$lib/feature/richtext/test-helpers'

vi.mock('$app/environment', () => ({
  browser: true,
  building: false,
  dev: true,
  version: 'test',
}))
vi.mock('$env/dynamic/public', () => ({ env: {} }))
const svelteClientEntry = async (subpath: string): Promise<unknown> => {
  const { createRequire } = await import('node:module')
  const require_ = createRequire(import.meta.url)
  return await import(
    /* @vite-ignore */
    require_.resolve('svelte/package.json').replace('package.json', subpath)
  )
}
vi.mock('svelte', () => svelteClientEntry('src/index-client.js'))
vi.mock('svelte/reactivity', () =>
  svelteClientEntry('src/reactivity/index-client.js'),
)

let target: HTMLDivElement
let mounted: ReturnType<(typeof import('svelte'))['mount']> | undefined
let client: typeof import('svelte')
let PostBody: (typeof import('./PostBody.svelte'))['default']

beforeAll(async () => {
  client = await import('svelte')
  PostBody = (await import('./PostBody.svelte')).default
}, 60_000)

beforeEach(() => {
  target = document.createElement('div')
  document.body.appendChild(target)
})
afterEach(async () => {
  if (mounted) await client.unmount(mounted, { outro: false })
  mounted = undefined
  target?.remove()
  vi.restoreAllMocks()
})

const embed: PostEmbed = {
  $type: 'social.coves.embed.images#view',
  images: [
    {
      thumb: 'https://img.coves.test/img/content_preview/plain/did:plc:a/tall',
      fullsize: 'https://img.coves.test/img/content_full/plain/did:plc:a/tall',
      alt: 'Tall cliff face',
    },
  ],
}

it('expands a cut preview even when it measures short and keeps oversize text literal', () => {
  const body = `**lead** ${'x'.repeat(2100)} **end**`
  mounted = client.mount(PostBody, { target, props: { body }, intro: false })
  client.flushSync()
  expect(target.textContent).not.toContain('end')
  target.querySelector<HTMLButtonElement>('button[title="Expand"]')?.click()
  client.flushSync()
  expect(target.textContent).toContain(body)
})

it('shows the expand control once an inline image loads and pushes the body past the collapse height', async () => {
  // jsdom has no layout: the body measures short until the image loads.
  const scrollHeight = vi
    .spyOn(Element.prototype, 'scrollHeight', 'get')
    .mockReturnValue(100)
  const content = 'Short intro\n\n[image]'
  mounted = client.mount(PostBody, {
    target,
    props: {
      body: content,
      facets: [
        facetOver(content, '[image]', {
          $type: 'social.coves.richtext.facet#image',
          index: 0,
        }),
      ],
      embed,
    },
    intro: false,
  })
  client.flushSync()

  expect(target.querySelector('button[title="Expand"]')).toBeNull()
  const inline = target.querySelector('img[alt="Tall cliff face"]')
  expect(inline, 'inline placed image').not.toBeNull()
  if (!inline) return

  scrollHeight.mockReturnValue(600)
  inline.dispatchEvent(new Event('load'))
  await client.tick()
  client.flushSync()

  expect(target.querySelector('button[title="Expand"]')).not.toBeNull()
})

describe('long faceted body', () => {
  const feature = (name: string, fields: Record<string, unknown> = {}) => ({
    $type: `social.coves.richtext.facet#${name}`,
    ...fields,
  })
  const expandButton = () =>
    target.querySelector<HTMLButtonElement>('button[title="Expand"]')
  const copyButton = () => target.querySelector('button[title="Copy code"]')
  const placedImage = () => target.querySelector('img[alt="Tall cliff face"]')
  const shownText = () => target.querySelector('article')?.textContent?.trim()

  /** Mount a collapsed body that measures short, so only its length can
   * bring the expand control. */
  function mountBody(body: string, facets: unknown[]): void {
    vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockReturnValue(100)
    mounted = client.mount(PostBody, {
      target,
      props: { body, facets, embed },
      intro: false,
    })
    client.flushSync()
  }

  function expand(): void {
    expandButton()?.click()
    client.flushSync()
  }

  it('expands to the full text with the facet and image past the cut', () => {
    const lead = 'a'.repeat(1000)
    const body = `${lead} loud[image]tail`
    mountBody(body, [
      facetOver(body, 'loud', feature('bold')),
      facetOver(body, '[image]', feature('image', { index: 0 })),
    ])

    expect(expandButton(), 'expand control').not.toBeNull()
    expect(shownText()).toBe(lead)
    expect(placedImage()).toBeNull()

    expand()
    expect(shownText()?.replace(/\s+/g, ' ')).toMatch(/^a{1000} loud ?tail$/)
    expect(target.querySelector('.font-bold')?.textContent).toBe('loud')
    expect(placedImage(), 'placed image').not.toBeNull()
  })

  it('shows the image of a placement crossing the cut and no covered text', () => {
    const lead = 'a'.repeat(990)
    // The covered text is bytes 990 to 1010.
    const covered = '[twenty-byte marker]'
    const body = `${lead}${covered}${'b'.repeat(200)}`
    mountBody(body, [facetOver(body, covered, feature('image', { index: 0 }))])

    expect(placedImage(), 'placed image').not.toBeNull()
    expect(shownText()).toBe(lead)
  })

  it('offers to copy a code block crossing the cut only once expanded', () => {
    const code = 'c'.repeat(300)
    const body = `${'a'.repeat(900)}\n${code}`
    mountBody(body, [facetOver(body, code, feature('codeBlock'))])

    expect(shownText()).toContain('c'.repeat(99))
    expect(copyButton(), 'copy control while collapsed').toBeNull()

    expand()
    expect(shownText()).toContain(code)
    expect(copyButton(), 'copy control once expanded').not.toBeNull()
  })
})
