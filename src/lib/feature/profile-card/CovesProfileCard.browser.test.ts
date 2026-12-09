// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ComponentProps } from 'svelte'
import english from '$lib/app/state/i18n/en.json'

vi.mock('$app/environment', () => ({
  browser: true,
  building: false,
  dev: true,
  version: 'test',
}))
vi.mock('$env/dynamic/public', () => ({ env: {} }))
async function svelteClientEntry(subpath: string): Promise<unknown> {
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

import CovesProfileCard from './CovesProfileCard.svelte'

let target: HTMLDivElement
let client: typeof import('svelte')
let mounted: ReturnType<(typeof import('svelte'))['mount']> | undefined

beforeEach(async () => {
  client = await import('svelte')
  target = document.createElement('div')
  document.body.appendChild(target)
})
afterEach(async () => {
  if (mounted) await client.unmount(mounted, { outro: false })
  mounted = undefined
  target.remove()
})

function mountCard(props: Partial<ComponentProps<typeof CovesProfileCard>>) {
  mounted = client.mount(CovesProfileCard, {
    target,
    intro: false,
    props: {
      label: 'Coves',
      emptyFields: 'default',
      handle: 'alice.coves.social',
      ...props,
    } as ComponentProps<typeof CovesProfileCard>,
  })
  client.flushSync()
}

describe('CovesProfileCard empty bio', () => {
  it('shows no bio text on a read-only card by default, as the profile header does', () => {
    mountCard({})
    expect(target.textContent).not.toContain(english.profileCard.noBio)
  })

  it('says there is no bio yet when the card asks for it', () => {
    mountCard({ showEmptyBio: true })
    expect(target.textContent).toContain(english.profileCard.noBio)
  })

  it('shows the bio instead of the empty text when there is one', () => {
    mountCard({ showEmptyBio: true, bio: 'Orchid grower' })
    expect(target.textContent).toContain('Orchid grower')
    expect(target.textContent).not.toContain(english.profileCard.noBio)
  })
})
