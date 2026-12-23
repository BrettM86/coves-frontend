// @vitest-environment jsdom
import { Lexer } from 'marked'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { ReactiveState } from '$lib/app/util/reactive.svelte'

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

let mounted: ReturnType<(typeof import('svelte'))['mount']> | undefined
let client: typeof import('svelte')
let Markdown: (typeof import('./Markdown.svelte'))['default']

beforeAll(async () => {
  client = await import('svelte')
  Markdown = (await import('./Markdown.svelte')).default
}, 60_000)

afterEach(async () => {
  if (mounted) await client.unmount(mounted, { outro: false })
  mounted = undefined
  document.body.replaceChildren()
})

it('closes an opened plain-text spoiler when the source changes to another one', () => {
  const spoiler = (secret: string) =>
    `::: spoiler Ending\n${secret} ${'x'.repeat(2100)}\n:::`
  const source = new ReactiveState(spoiler('Snape kills Dumbledore'))
  mounted = client.mount(Markdown, {
    target: document.body,
    props: {
      get source() {
        return source.value
      },
    },
  })
  client.flushSync()
  // jsdom doesn't reflect the inert property into an attribute.
  const openText = () =>
    Array.from(document.querySelectorAll<HTMLElement>('.expand'))
      .filter((element) => !element.inert)
      .map((element) => element.textContent)
      .join('')

  expect(openText()).toBe('')
  document.querySelector<HTMLInputElement>('input[type="checkbox"]')?.click()
  client.flushSync()
  expect(openText()).toContain('Snape kills Dumbledore')

  source.value = spoiler('Harry survives')
  client.flushSync()
  expect(document.body.textContent).toContain('Harry survives')
  expect(openText()).toBe('')
})

it('closes a failed preview for a different body with the same prefix', () => {
  vi.spyOn(Lexer.prototype, 'lex').mockImplementation(() => {
    throw new Error('parser failure')
  })
  const prefix = '::: spoiler Ending\nShared secret'
  const source = new ReactiveState(`${prefix} first\n:::`)
  mounted = client.mount(Markdown, {
    target: document.body,
    props: {
      previewLength: prefix.length,
      get source() {
        return source.value
      },
    },
  })
  client.flushSync()
  document.querySelector<HTMLInputElement>('input[type="checkbox"]')?.click()
  client.flushSync()
  const preview = () => document.querySelector<HTMLElement>('.expand')
  expect(preview()?.textContent?.trim()).toBe(prefix)
  expect(preview()?.inert).toBe(false)

  source.value = `${prefix} second\n:::`
  client.flushSync()
  expect(preview()?.inert).toBe(true)
})
