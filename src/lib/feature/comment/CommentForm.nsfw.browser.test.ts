// @vitest-environment jsdom
/**
 * The NSFW self-label switch on the comment form: a new comment can be marked
 * NSFW, the create request and the optimistic comment carry the nsfw
 * self-label, and the switch resets after a successful submit. Editing a
 * comment offers no switch.
 */
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import type { AtUri, CID, CreateCommentInput } from '$lib/api/coves/types'
import type { NormalizedCommentView } from './comments.svelte'

vi.mock('$app/environment', () => ({
  browser: true,
  building: false,
  dev: true,
  version: 'test',
}))
vi.mock('$env/dynamic/public', () => ({ env: {} }))
vi.mock('$app/state', () => ({
  page: {
    state: {},
    url: new URL('http://localhost/c/community.test/post/author.test/one'),
    route: { id: '/c/[handle=handle]/post/[owner=actor]/[rkey]' },
  },
}))
vi.mock('$app/navigation', () => ({
  goto: vi.fn(),
  pushState: vi.fn(),
  replaceState: vi.fn(),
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

const { createComment, profile } = vi.hoisted(() => ({
  createComment: vi.fn(),
  profile: {
    isAuthenticated: true,
    meta: {},
    sessionExpired: false,
    current: {
      type: 'authenticated',
      did: 'did:plc:viewer',
      handle: 'viewer.test',
      jwt: 'authenticated',
    },
  },
}))
vi.mock('$lib/api/client.svelte', () => ({
  coves: () => ({
    createComment,
    resolveHandle: async () => ({ did: 'did:plc:mentioned' }),
    getCommunity: async () => ({ did: 'did:plc:community' }),
  }),
}))
vi.mock('$lib/app/state/auth.svelte', () => ({ profile }))

const postRef = {
  uri: 'at://did:plc:author/social.coves.community.post/one' as AtUri,
  cid: 'bafypost' as CID,
}
const CREATED = {
  uri: 'at://did:plc:viewer/social.coves.community.comment/c1' as AtUri,
  cid: 'bafycomment' as CID,
}
const NSFW_SELF_LABELS = {
  $type: 'com.atproto.label.defs#selfLabels',
  values: [{ val: 'nsfw' }],
}

let target: HTMLDivElement
let client: typeof import('svelte')
let CommentForm: typeof import('./CommentForm.svelte').default
let mounted: ReturnType<(typeof import('svelte'))['mount']> | undefined
let created: NormalizedCommentView[]

beforeAll(async () => {
  client = await import('svelte')
  CommentForm = (await import('./CommentForm.svelte')).default
}, 60_000)

beforeEach(() => {
  createComment.mockReset()
  createComment.mockResolvedValue(CREATED)
  created = []
  target = document.createElement('div')
  document.body.appendChild(target)
})
afterEach(async () => {
  if (mounted) await client.unmount(mounted, { outro: false })
  mounted = undefined
  target.remove()
})

function mountForm(props: { editing?: boolean } = {}): void {
  mounted = client.mount(CommentForm, {
    target,
    intro: false,
    props: {
      postRef,
      oncomment: (comment: NormalizedCommentView) => created.push(comment),
      ...props,
    },
  })
  client.flushSync()
}

function form(): HTMLFormElement {
  const found = target.querySelector('form')
  if (!found) throw new Error('Missing comment form')
  return found
}

function bodyTextarea(): HTMLTextAreaElement {
  const textarea = form().querySelector('textarea')
  if (!textarea) throw new Error('The comment form has no textarea')
  return textarea
}

function typeBody(value: string): void {
  const textarea = bodyTextarea()
  textarea.value = value
  textarea.dispatchEvent(new Event('input', { bubbles: true }))
  client.flushSync()
}

/** A checkbox's accessible name from aria-label, aria-labelledby or its label. */
function accessibleName(input: HTMLInputElement): string {
  const ariaLabel = input.getAttribute('aria-label')
  if (ariaLabel) return ariaLabel.trim()
  const labelledBy = input.getAttribute('aria-labelledby')
  if (labelledBy)
    return labelledBy
      .split(/\s+/)
      .map((id) => document.getElementById(id)?.textContent ?? '')
      .join(' ')
      .trim()
  return [...(input.labels ?? [])]
    .map((label) => label.textContent ?? '')
    .join(' ')
    .trim()
}

function nsfwCheckboxes(): HTMLInputElement[] {
  return [
    ...form().querySelectorAll<HTMLInputElement>('input[type="checkbox"]'),
  ].filter((input) => /nsfw/i.test(accessibleName(input)))
}

function nsfwCheckbox(): HTMLInputElement {
  const found = nsfwCheckboxes()
  expect(found, 'one NSFW checkbox').toHaveLength(1)
  const [checkbox] = found
  if (!checkbox) throw new Error('Missing NSFW checkbox')
  return checkbox
}

function toggle(checkbox: HTMLInputElement): void {
  checkbox.click()
  client.flushSync()
}

/** Lets pending promise chains and queued work run, then renders. */
async function settle(): Promise<void> {
  for (let round = 0; round < 5; round++) {
    await new Promise((resolve) => setTimeout(resolve, 0))
    client.flushSync()
  }
}

async function submit(): Promise<void> {
  form().dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  await settle()
}

function sentInput(call: number): CreateCommentInput {
  return createComment.mock.calls[call][0] as CreateCommentInput
}

it('restores the initial composer height after posting a long comment', async () => {
  mountForm()
  const textarea = bodyTextarea()
  const initialHeight = textarea.style.height
  vi.spyOn(textarea, 'scrollHeight', 'get').mockReturnValue(420)
  typeBody('long comment\n'.repeat(20))
  await settle()
  expect(textarea.style.height).toBe('420px')

  await submit()

  expect(created).toHaveLength(1)
  expect(textarea.value).toBe('')
  expect(textarea.style.height).toBe(initialHeight)
})

describe('CommentForm NSFW switch', () => {
  it('starts unchecked on a new comment', () => {
    mountForm()

    expect(nsfwCheckbox().checked).toBe(false)
  })

  it('sends the nsfw self-label and puts it on the created comment, then resets for the next comment', async () => {
    mountForm()
    typeBody('a flagged comment')
    toggle(nsfwCheckbox())

    await submit()

    expect(createComment).toHaveBeenCalledTimes(1)
    expect(sentInput(0).labels).toEqual(NSFW_SELF_LABELS)
    expect(created).toHaveLength(1)
    expect(created[0].record.labels).toEqual(NSFW_SELF_LABELS)
    expect(nsfwCheckbox().checked).toBe(false)

    typeBody('a plain comment')
    await submit()

    expect(createComment).toHaveBeenCalledTimes(2)
    expect(Object.keys(sentInput(1))).not.toContain('labels')
    expect(created).toHaveLength(2)
    expect(Object.keys(created[1].record)).not.toContain('labels')
  })

  it('sends no labels when the switch is turned on and off again', async () => {
    mountForm()
    typeBody('changed my mind')
    toggle(nsfwCheckbox())
    toggle(nsfwCheckbox())

    await submit()

    expect(createComment).toHaveBeenCalledTimes(1)
    expect(Object.keys(sentInput(0))).not.toContain('labels')
    expect(created).toHaveLength(1)
    expect(Object.keys(created[0].record)).not.toContain('labels')
  })

  it('offers no NSFW switch while editing a comment', () => {
    mountForm({ editing: true })

    expect(nsfwCheckboxes()).toHaveLength(0)
  })
})
