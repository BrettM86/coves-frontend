// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import type { CovesClient } from '$lib/api/coves/client'
import type {
  AtUri,
  CID,
  CommentView,
  ModerationSourceView,
} from '$lib/api/coves/types'
import type { DID, Handle } from '$lib/types/atproto'
import english from '$lib/app/state/i18n/en.json'

vi.mock('$app/environment', () => ({
  browser: true,
  building: false,
  dev: true,
  version: 'test',
}))
vi.mock('$env/dynamic/public', () => ({ env: {} }))
const state = vi.hoisted(() => ({ openModals: [] as string[] }))
vi.mock('$app/state', () => ({
  page: {
    state,
    url: new URL('http://localhost/c/community.test/post/author.test/one'),
    route: { id: '/c/[handle=handle]/post/[owner=actor]/[rkey]' },
  },
}))
vi.mock('$app/navigation', () => ({
  goto: vi.fn().mockResolvedValue(undefined),
  invalidateAll: vi.fn().mockResolvedValue(undefined),
  pushState: (_url: string, next: typeof state) => Object.assign(state, next),
  replaceState: (_url: string, next: typeof state) =>
    Object.assign(state, next),
}))
const profile = vi.hoisted(() => ({
  isAuthenticated: true,
  sessionExpired: false,
  meta: {},
  current: {
    type: 'authenticated',
    did: 'did:plc:reader',
    handle: 'reader.test',
    jwt: 'authenticated',
  },
}))
vi.mock('$lib/app/state/auth.svelte', () => ({ profile }))
const createReport = vi.hoisted(() => vi.fn<CovesClient['createReport']>())
vi.mock('$lib/api/client.svelte', () => ({
  coves: () => ({ createReport }),
}))
const svelteClientEntry = async (subpath: string): Promise<unknown> => {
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
  slide: () => ({ duration: 0 }),
  fly: () => ({ duration: 0 }),
  fade: () => ({ duration: 0 }),
  scale: () => ({ duration: 0 }),
}))

const AUTHOR_LINE = 'Labeled by the author.'
const INSTANCE_LINE = 'Labeled by Coves moderation.'
const LEARN_MORE = 'Learn more'
const BODY = 'Sensitive comment body'

type CopyTree = { [key: string]: string | CopyTree | undefined }

function copy(path: string): string {
  const root = (english.moderation as unknown as CopyTree).labelAttribution
  let node: string | CopyTree | undefined = root
  for (const part of path.split('.')) {
    node = typeof node === 'object' ? node[part] : undefined
  }
  expect(node, `en.json moderation.labelAttribution.${path}`).toEqual(
    expect.any(String),
  )
  return node as string
}

const postRef = {
  uri: 'at://did:plc:author/social.coves.community.post/one' as AtUri,
  cid: 'bafypost' as CID,
}
const commentUri =
  'at://did:plc:commenter/social.coves.community.comment/c1' as AtUri
const commentCid = 'bafycomment' as CID

const instanceSource: ModerationSourceView = {
  authorityDid: 'did:plc:instance' as DID,
  scope: { kind: 'instance' },
}

function comment(options: { self?: boolean; instance?: boolean }): CommentView {
  return {
    uri: commentUri,
    cid: commentCid,
    createdAt: '2026-09-01T00:00:00Z',
    indexedAt: '2026-09-01T00:00:00Z',
    author: {
      did: 'did:plc:commenter' as DID,
      handle: 'commenter.test' as Handle,
    },
    post: postRef,
    parent: postRef,
    record: {
      $type: 'social.coves.community.comment',
      content: BODY,
      reply: { root: postRef, parent: postRef },
      createdAt: '2026-09-01T00:00:00Z',
      ...(options.self
        ? {
            labels: {
              $type: 'com.atproto.label.defs#selfLabels',
              values: [{ val: 'nsfw' }],
            },
          }
        : {}),
    },
    stats: { upvotes: 1, downvotes: 0, score: 1, replyCount: 0 },
    ...(options.instance
      ? {
          moderation: {
            state: 'clear',
            contentLabels: [{ value: 'nsfw', sources: [instanceSource] }],
          },
        }
      : {}),
  }
}

let target: HTMLDivElement
let client: typeof import('svelte')
let settings: (typeof import('$lib/app/state/settings.svelte'))['settings']
let Harness: typeof import('./Comment.test-harness.svelte').default
let mounted: ReturnType<(typeof import('svelte'))['mount']> | undefined
let previousBlur: boolean

beforeAll(async () => {
  client = await import('svelte')
  settings = (await import('$lib/app/state/settings.svelte')).settings
  Harness = (await import('./Comment.test-harness.svelte')).default
}, 60_000)

beforeEach(async () => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  vi.spyOn(window.history, 'back').mockImplementation(() => {})
  state.openModals = []
  profile.current.did = 'did:plc:reader'
  previousBlur = settings.nsfwBlur
  settings.nsfwBlur = true
  createReport.mockReset().mockResolvedValue({
    id: 1,
    reasonType: 'com.atproto.moderation.defs#reasonAppeal',
    subject: {
      $type: 'com.atproto.repo.strongRef',
      uri: commentUri,
      cid: commentCid,
    },
    reportedBy: 'did:plc:commenter' as DID,
    createdAt: '2026-11-30T12:00:00.000Z',
  })
  const { shownModal } = await import('$lib/ui/kit/modal/modal')
  shownModal.set(undefined)
  target = document.createElement('div')
  document.body.appendChild(target)
})

afterEach(async () => {
  const component = mounted
  mounted = undefined
  if (component) await client.unmount(component, { outro: false })
  target.remove()
  document.body
    .querySelectorAll('[role="dialog"]')
    .forEach((dialog) => dialog.remove())
  settings.nsfwBlur = previousBlur
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function mountComment(initialComment: CommentView) {
  mounted = client.mount(Harness, {
    target,
    intro: false,
    props: { initialComment, postRef },
  })
  client.flushSync()
}

function learnMoreButtons(): HTMLButtonElement[] {
  return [...target.querySelectorAll<HTMLButtonElement>('button')].filter(
    (button) => button.textContent?.trim() === LEARN_MORE,
  )
}

function learnMoreFor(line: string): HTMLButtonElement {
  const button = learnMoreButtons().find((candidate) => {
    let element: HTMLElement | null = candidate.parentElement
    while (element && element !== target) {
      if (element.textContent?.includes('Labeled by'))
        return element.textContent.includes(line)
      element = element.parentElement
    }
    return false
  })
  expect(button, `Learn more button on "${line}"`).toBeDefined()
  if (!button) throw new Error(`Missing Learn more for ${line}`)
  return button
}

/** The region the reveal control conceals, named by its aria-controls. */
function concealedRegion(): HTMLElement {
  const control = target.querySelector<HTMLButtonElement>(
    'button[aria-expanded]',
  )
  const id = control?.getAttribute('aria-controls')
  const region = id ? document.getElementById(id) : null
  expect(region, 'concealed region').not.toBeNull()
  if (!region) throw new Error('Missing concealed region')
  return region
}

async function settle() {
  for (let round = 0; round < 5; round++) {
    await Promise.resolve()
    await client.tick()
  }
  client.flushSync()
}

it.each([
  ['a self-labelled', { self: true }, [AUTHOR_LINE]],
  ['an instance-labelled', { instance: true }, [INSTANCE_LINE]],
  [
    'a self- and instance-labelled',
    { self: true, instance: true },
    [AUTHOR_LINE, INSTANCE_LINE],
  ],
])(
  'shows the attribution lines with Learn more for %s comment, outside the concealed region',
  (_case, options, lines) => {
    mountComment(comment(options))
    expect(target.textContent).not.toContain(BODY)
    for (const line of lines) {
      const learnMore = learnMoreFor(line)
      expect(concealedRegion().contains(learnMore)).toBe(false)
    }
    expect(learnMoreButtons()).toHaveLength(lines.length)
  },
)

it('shows the attribution with nsfwBlur off', () => {
  settings.nsfwBlur = false
  mountComment(comment({ self: true, instance: true }))
  expect(target.textContent).toContain(BODY)
  expect(target.textContent).toContain(AUTHOR_LINE)
  expect(target.textContent).toContain(INSTANCE_LINE)
  expect(learnMoreButtons()).toHaveLength(2)
})

it('shows no attribution for an unflagged comment', () => {
  mountComment(comment({}))
  expect(target.textContent).toContain(BODY)
  expect(target.textContent).not.toContain('Labeled by')
  expect(learnMoreButtons()).toHaveLength(0)
})

it("lets the author appeal the instance label from the comment, sending the comment's uri and cid", async () => {
  profile.current.did = 'did:plc:commenter'
  mountComment(comment({ self: true, instance: true }))
  learnMoreFor(INSTANCE_LINE).click()
  client.flushSync()
  const dialog = document.body.querySelector<HTMLElement>('[role="dialog"]')
  expect(dialog, 'label dialog').not.toBeNull()
  if (!dialog) throw new Error('Missing dialog')

  const reason = dialog.querySelector('textarea')
  expect(reason, 'appeal reason textarea').not.toBeNull()
  if (!reason) throw new Error('Missing reason field')
  reason.value = 'Not explicit.'
  reason.dispatchEvent(new Event('input', { bubbles: true }))
  client.flushSync()
  const submit = [...dialog.querySelectorAll('button')].find(
    (button) => button.textContent?.trim() === copy('appeal.submit'),
  )
  expect(submit, 'appeal submit button').toBeDefined()
  submit?.click()
  await settle()

  expect(createReport).toHaveBeenCalledWith({
    reasonType: 'com.atproto.moderation.defs#reasonAppeal',
    subject: {
      $type: 'com.atproto.repo.strongRef',
      uri: commentUri,
      cid: commentCid,
    },
    reason: 'Not explicit.',
  })
  expect(dialog.textContent).toContain(copy('appeal.submitted'))
})
