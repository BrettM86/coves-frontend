// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ComponentProps } from 'svelte'
import type { DID } from '$lib/types/atproto'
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
vi.mock('svelte/transition', async (importOriginal) => ({
  ...(await importOriginal<typeof import('svelte/transition')>()),
  fade: () => ({ duration: 0 }),
  scale: () => ({ duration: 0 }),
}))

import PostUnavailable from './PostUnavailable.svelte'

const community = {
  did: 'did:plc:community' as DID,
  name: 'gardening',
  displayName: 'The Garden Club',
}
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

function mountCard(moderation?: ('restore' | 'remove' | 'label')[]) {
  const onRestore = vi.fn()
  mounted = client.mount(PostUnavailable, {
    target,
    intro: false,
    props: {
      kind: 'moderated',
      community,
      ...(moderation ? { moderation } : {}),
      onRestore,
    } as ComponentProps<typeof PostUnavailable>,
  })
  client.flushSync()
  return onRestore
}

describe('PostUnavailable restore menu', () => {
  it('B2: offers only Restore and invokes the callback', async () => {
    const onRestore = mountCard(['restore'])
    const label = english.post.actions.more.label
    const restore = english.moderation.adminAction.restore.menu
    expect(label).toEqual(expect.any(String))
    expect(restore).toEqual(expect.any(String))
    const trigger = target.querySelector<HTMLButtonElement>(
      `button[title="${label}"]`,
    )
    expect(trigger, 'moderated tombstone has an actions button').not.toBeNull()
    trigger?.click()
    await vi.waitFor(() => {
      client.flushSync()
      expect(
        [
          ...document.querySelectorAll<HTMLButtonElement>(
            '.portal-mount button[role="menuitem"]',
          ),
        ].map((item) => item.textContent?.trim()),
      ).toEqual([restore])
    })
    const item = document.querySelector<HTMLButtonElement>(
      '.portal-mount button[role="menuitem"]',
    )
    item?.click()
    expect(onRestore).toHaveBeenCalled()
  })

  it.each([
    { case: 'omitted moderation', moderation: undefined },
    {
      case: 'empty moderation',
      moderation: [] as ('restore' | 'remove' | 'label')[],
    },
    {
      case: 'non-restore permissions',
      moderation: ['remove', 'label'] as ('restore' | 'remove' | 'label')[],
    },
  ])(
    'B2: $case has no actions while preserving the tombstone',
    ({ moderation }) => {
      mountCard(moderation)
      const label = english.post.actions.more.label
      const reason = english.post.unavailable.moderated
      const communityText = english.post.unavailable.community
      expect(label).toEqual(expect.any(String))
      expect(reason).toEqual(expect.any(String))
      expect(communityText).toEqual(expect.any(String))
      expect(target.querySelector(`button[title="${label}"]`)).toBeNull()
      expect(target.textContent).toContain(reason)
      expect(target.textContent).toContain(
        communityText.replace('{{default}}', 'The Garden Club'),
      )
    },
  )
})

describe('PostUnavailable community restore menu', () => {
  it.each([
    { case: 'the restore token', tokens: ['restore' as const], restore: true },
    { case: 'no tokens', tokens: undefined, restore: false },
  ])(
    'B13: a community-removed tombstone with $case shows Restore: $restore',
    async ({ tokens, restore }) => {
      const onRestore = vi.fn()
      mounted = client.mount(PostUnavailable, {
        target,
        intro: false,
        props: {
          kind: 'removed',
          ...(tokens ? { communityModeration: tokens } : {}),
          onRestore,
        },
      })
      client.flushSync()
      expect(target.textContent).toContain(
        "Removed by the community's moderators.",
      )
      const trigger = target.querySelector<HTMLButtonElement>(
        'button[title="More actions"]',
      )
      if (!restore) {
        expect(trigger).toBeNull()
        return
      }
      expect(trigger, 'removed tombstone has an actions button').not.toBeNull()
      trigger?.click()
      await vi.waitFor(() => {
        client.flushSync()
        expect(
          [
            ...document.querySelectorAll<HTMLButtonElement>(
              '.portal-mount button[role="menuitem"]',
            ),
          ].map((item) => item.textContent?.trim()),
        ).toEqual(['Restore'])
      })
      document
        .querySelector<HTMLButtonElement>(
          '.portal-mount button[role="menuitem"]',
        )
        ?.click()
      expect(onRestore).toHaveBeenCalled()
    },
  )
})
