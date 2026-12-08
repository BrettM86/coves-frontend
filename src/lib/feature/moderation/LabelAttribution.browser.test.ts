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
import type { CovesClient } from '$lib/api/coves/client'
import type {
  AtUri,
  CID,
  CommunityRef,
  CommunityViewDetailed,
  ModerationContentLabel,
  ModerationView,
} from '$lib/api/coves/types'
import type { DID } from '$lib/types/atproto'
import english from '$lib/app/state/i18n/en.json'
import { XrpcError } from '$lib/api/coves/xrpc'
import { reactiveProps } from './fixtures/reactive-props.svelte'

vi.mock('$app/environment', () => ({
  browser: true,
  building: false,
  dev: true,
  version: 'test',
}))
vi.mock('$env/dynamic/public', () => ({
  env: { PUBLIC_INSTANCE_DOMAIN: 'coves.test' },
}))
const state = vi.hoisted(() => ({ openModals: [] as string[] }))
vi.mock('$app/state', () => ({
  page: { state, url: new URL('http://localhost/') },
}))
vi.mock('$app/navigation', () => ({
  goto: vi.fn().mockResolvedValue(undefined),
  invalidateAll: vi.fn().mockResolvedValue(undefined),
  pushState: (_url: string, next: typeof state) => Object.assign(state, next),
  replaceState: (_url: string, next: typeof state) =>
    Object.assign(state, next),
}))
type ProfileFixture = {
  isAuthenticated: boolean
  sessionExpired: boolean
  meta: { profile: string }
  current:
    | { type: 'authenticated'; did: string; handle: string; jwt: string }
    | { type: 'anonymous' }
}
const profile = vi.hoisted((): ProfileFixture => ({
  isAuthenticated: true,
  sessionExpired: false,
  meta: { profile: 'author' },
  current: {
    type: 'authenticated',
    did: 'did:plc:author',
    handle: 'author.test',
    jwt: 'authenticated',
  },
}))
vi.mock('$lib/app/state/auth.svelte', () => ({ profile }))
const createReport = vi.hoisted(() => vi.fn<CovesClient['createReport']>())
const getCommunity = vi.hoisted(() => vi.fn<CovesClient['getCommunity']>())
const appealCommunityContentLabel = vi.hoisted(() =>
  vi.fn<CovesClient['appealCommunityContentLabel']>(),
)
vi.mock('$lib/api/client.svelte', () => ({
  coves: () => ({ createReport, getCommunity, appealCommunityContentLabel }),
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
  fade: () => ({ duration: 0 }),
  scale: () => ({ duration: 0 }),
}))

// ---------------------------------------------------------------------------
// Copy: the attribution lines are fixed by the PRD; the dialog wording is read
// from the real en dictionary under moderation.labelAttribution.
// ---------------------------------------------------------------------------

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

/** A copy string with its `{{name}}` placeholders filled. */
function filled(path: string, values: Record<string, string>): string {
  let text = copy(path)
  for (const [name, value] of Object.entries(values))
    text = text.replaceAll(`{{${name}}}`, value)
  return text
}

const AUTHOR_LINE = 'Labeled by the author.'
const INSTANCE_LINE = 'Labeled by Coves moderation.'
const COMMUNITY_LINE = 'Labeled by community moderators.'
const LEARN_MORE = 'Learn more'

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const subjectUri =
  'at://did:plc:author/social.coves.community.postv2/p1' as AtUri
const subjectCid = 'bafy-onscreen' as CID
const selfNsfw = {
  $type: 'com.atproto.label.defs#selfLabels',
  values: [{ val: 'nsfw' }],
}
const instanceLabel: ModerationContentLabel = {
  value: 'nsfw',
  sources: [
    { authorityDid: 'did:web:coves.test' as DID, scope: { kind: 'instance' } },
  ],
}

/** A community-source nsfw label; no `communityDid` when it is omitted. */
function communitySourceLabel(communityDid?: string): ModerationContentLabel {
  return {
    value: 'nsfw',
    sources: [
      {
        authorityDid: (communityDid ?? 'did:plc:community') as DID,
        scope: communityDid
          ? { kind: 'community', communityDid: communityDid as DID }
          : { kind: 'community' },
      },
    ],
  }
}

const communityLabel = communitySourceLabel('did:plc:community')
/** Restricted-subject projections omit `scope.communityDid`. */
const communityLabelWithoutDid = communitySourceLabel()

const localScience: CommunityRef = {
  did: 'did:plc:community' as DID,
  name: 'science',
  origin: 'coves.test',
}
const remoteScience: CommunityRef = {
  did: 'did:plc:community' as DID,
  name: 'science',
  origin: 'lemmy.world',
}

/** A `getCommunity` answer; `origin` is left out when passed undefined. */
function communityView(fields: {
  did: string
  name: string
  displayName?: string
  origin?: string
}): CommunityViewDetailed {
  return {
    did: fields.did as DID,
    name: fields.name,
    ...(fields.displayName ? { displayName: fields.displayName } : {}),
    ...(fields.origin ? { origin: fields.origin } : {}),
    subscriberCount: 0,
    memberCount: 0,
    postCount: 0,
    createdAt: '2026-11-01T00:00:00.000Z',
    allowExternalDiscovery: true,
  }
}

function content(options: {
  self?: boolean
  labels?: ModerationContentLabel[]
  /** The post's community; comments have none. */
  community?: CommunityRef
  authorDid?: string
}): {
  uri: AtUri
  cid: CID
  author: { did: DID }
  record: { labels?: unknown }
  moderation?: ModerationView
  community?: CommunityRef
} {
  return {
    uri: subjectUri,
    cid: subjectCid,
    author: { did: (options.authorDid ?? 'did:plc:author') as DID },
    record: options.self ? { labels: selfNsfw } : {},
    moderation: options.labels
      ? { state: 'clear', contentLabels: options.labels }
      : undefined,
    ...(options.community ? { community: options.community } : {}),
  }
}

function signInAs(did: string) {
  profile.isAuthenticated = true
  profile.current = {
    type: 'authenticated',
    did,
    handle: 'viewer.test',
    jwt: 'authenticated',
  }
}

function signOut() {
  profile.isAuthenticated = false
  profile.current = { type: 'anonymous' }
}

// ---------------------------------------------------------------------------
// Harness
// ---------------------------------------------------------------------------

let target: HTMLDivElement
let client: typeof import('svelte')
let LabelAttribution: (typeof import('./LabelAttribution.svelte'))['default']
let mounted: ReturnType<(typeof import('svelte'))['mount']> | undefined

beforeAll(async () => {
  client = await import('svelte')
  LabelAttribution = (await import('./LabelAttribution.svelte')).default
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
  profile.sessionExpired = false
  signInAs('did:plc:author')
  createReport.mockReset().mockResolvedValue({
    id: 1,
    reasonType: 'com.atproto.moderation.defs#reasonAppeal',
    subject: {
      $type: 'com.atproto.repo.strongRef',
      uri: subjectUri,
      cid: subjectCid,
    },
    reportedBy: 'did:plc:author' as DID,
    createdAt: '2026-11-30T12:00:00.000Z',
  })
  getCommunity
    .mockReset()
    .mockRejectedValue(new Error('getCommunity was not arranged'))
  appealCommunityContentLabel.mockReset().mockResolvedValue({
    appealId: 'appeal-1',
    createdAt: '2026-12-07T12:00:00.000Z',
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
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function mountAttribution(props: ReturnType<typeof content>) {
  mounted = client.mount(LabelAttribution, {
    target,
    props: { content: props },
    intro: false,
  })
  client.flushSync()
}

function learnMoreButtons(): HTMLButtonElement[] {
  return [...target.querySelectorAll<HTMLButtonElement>('button')].filter(
    (button) => button.textContent?.trim() === LEARN_MORE,
  )
}

/** The "Learn more" button on the line that reads `line`. */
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

function openDialog(line: string): HTMLElement {
  learnMoreFor(line).click()
  client.flushSync()
  const dialog = document.body.querySelector<HTMLElement>('[role="dialog"]')
  expect(dialog, 'label dialog').not.toBeNull()
  if (!dialog) throw new Error('Missing dialog')
  return dialog
}

function reasonField(dialog: HTMLElement): HTMLTextAreaElement {
  const field = dialog.querySelector('textarea')
  expect(field, 'appeal reason textarea').not.toBeNull()
  if (!field) throw new Error('Missing reason field')
  return field
}

function submitButton(dialog: HTMLElement): HTMLButtonElement {
  const button = [...dialog.querySelectorAll('button')].find(
    (candidate) => candidate.textContent?.trim() === copy('appeal.submit'),
  )
  expect(button, 'appeal submit button').toBeDefined()
  if (!button) throw new Error('Missing submit button')
  return button
}

function typeReason(dialog: HTMLElement, value: string) {
  const field = reasonField(dialog)
  field.value = value
  field.dispatchEvent(new Event('input', { bubbles: true }))
  client.flushSync()
}

async function settle() {
  for (let round = 0; round < 5; round++) {
    await Promise.resolve()
    await client.tick()
  }
  client.flushSync()
}

// ---------------------------------------------------------------------------
// Attribution lines
// ---------------------------------------------------------------------------

describe('attribution lines', () => {
  it.each([
    ['a self-label', { self: true }, [AUTHOR_LINE]],
    ['an instance label', { labels: [instanceLabel] }, [INSTANCE_LINE]],
    [
      'both a self-label and an instance label',
      { self: true, labels: [instanceLabel] },
      [AUTHOR_LINE, INSTANCE_LINE],
    ],
  ])(
    'shows one line with a Learn more button for %s',
    (_case, options, lines) => {
      mountAttribution(content(options))
      const text = target.textContent ?? ''
      for (const line of lines) expect(text).toContain(line)
      expect(learnMoreButtons()).toHaveLength(lines.length)
      if (lines.length === 2)
        expect(text.indexOf(AUTHOR_LINE)).toBeLessThan(
          text.indexOf(INSTANCE_LINE),
        )
    },
  )

  it('shows nothing for unlabelled content', () => {
    mountAttribution(content({}))
    expect(target.textContent).not.toContain('Labeled by')
    expect(learnMoreButtons()).toHaveLength(0)
  })
})

// ---------------------------------------------------------------------------
// Learn more dialog
// ---------------------------------------------------------------------------

describe('Learn more dialog', () => {
  it.each<['author' | 'instance', string, Parameters<typeof content>[0]]>([
    ['author', AUTHOR_LINE, { self: true }],
    ['instance', INSTANCE_LINE, { labels: [instanceLabel] }],
  ])('opens a dialog explaining the %s label', (origin, line, options) => {
    signInAs('did:plc:reader')
    mountAttribution(content(options))
    const dialog = openDialog(line)
    expect(dialog.textContent).toContain(copy(`explanation.${origin}`))
  })

  it('offers the author an Appeal form for an instance label', () => {
    mountAttribution(content({ labels: [instanceLabel] }))
    const dialog = openDialog(INSTANCE_LINE)
    expect(reasonField(dialog).value).toBe('')
    expect(submitButton(dialog).disabled).toBe(false)
  })

  it.each<[string, () => void, Parameters<typeof content>[0], string]>([
    [
      'the viewer is not the author',
      () => signInAs('did:plc:reader'),
      { labels: [instanceLabel] },
      INSTANCE_LINE,
    ],
    [
      'the viewer is signed out',
      signOut,
      { labels: [instanceLabel] },
      INSTANCE_LINE,
    ],
    ['the only label is a self-label', () => {}, { self: true }, AUTHOR_LINE],
  ])('offers no Appeal form when %s', (_case, arrange, options, line) => {
    arrange()
    mountAttribution(content(options))
    const dialog = openDialog(line)
    expect(dialog.querySelector('textarea')).toBeNull()
    expect(dialog.textContent).not.toContain(copy('appeal.submit'))
  })
})

// ---------------------------------------------------------------------------
// Appeal submission
// ---------------------------------------------------------------------------

describe('Appeal submission', () => {
  const subject = {
    $type: 'com.atproto.repo.strongRef',
    uri: subjectUri,
    cid: subjectCid,
  }

  it('sends the trimmed reason and shows a confirmation in place of the form', async () => {
    mountAttribution(content({ labels: [instanceLabel] }))
    const dialog = openDialog(INSTANCE_LINE)
    typeReason(dialog, '  It is a landscape photo.  ')
    submitButton(dialog).click()
    await settle()

    expect(createReport).toHaveBeenCalledWith({
      reasonType: 'com.atproto.moderation.defs#reasonAppeal',
      subject,
      reason: 'It is a landscape photo.',
    })
    expect(dialog.textContent).toContain(copy('appeal.submitted'))
    expect(dialog.querySelector('textarea')).toBeNull()
  })

  it('omits the reason when it is blank', async () => {
    mountAttribution(content({ labels: [instanceLabel] }))
    const dialog = openDialog(INSTANCE_LINE)
    typeReason(dialog, '   ')
    submitButton(dialog).click()
    await settle()

    const [input] = createReport.mock.calls[0] ?? []
    expect(input).toEqual({
      reasonType: 'com.atproto.moderation.defs#reasonAppeal',
      subject,
    })
    expect(input && 'reason' in input).toBe(false)
  })

  // 'e' + U+0301 is one grapheme in two UTF-16 code units, so a length check
  // in code units would reject a reason the backend accepts.
  const grapheme = 'é'

  it('accepts a reason of exactly 2000 graphemes', async () => {
    mountAttribution(content({ labels: [instanceLabel] }))
    const dialog = openDialog(INSTANCE_LINE)
    typeReason(dialog, grapheme.repeat(2000))
    submitButton(dialog).click()
    await settle()

    expect(createReport).toHaveBeenCalledWith({
      reasonType: 'com.atproto.moderation.defs#reasonAppeal',
      subject,
      reason: grapheme.repeat(2000),
    })
    expect(dialog.textContent).not.toContain(
      copy('appeal.errors.reasonTooLong'),
    )
  })

  it('refuses a reason of 2001 graphemes with a visible error and sends nothing', async () => {
    mountAttribution(content({ labels: [instanceLabel] }))
    const dialog = openDialog(INSTANCE_LINE)
    typeReason(dialog, grapheme.repeat(2001))
    submitButton(dialog).click()
    await settle()

    expect(createReport).not.toHaveBeenCalled()
    expect(dialog.textContent).toContain(copy('appeal.errors.reasonTooLong'))
  })

  it.each<[string, unknown, string]>([
    [
      'AppealAlreadyOpen',
      new XrpcError(400, 'AppealAlreadyOpen', 'open'),
      'appeal.errors.AppealAlreadyOpen',
    ],
    [
      'AlreadyAppealed',
      new XrpcError(400, 'AlreadyAppealed', 'appealed'),
      'appeal.errors.AlreadyAppealed',
    ],
    [
      'NoActiveLabel',
      new XrpcError(400, 'NoActiveLabel', 'none'),
      'appeal.errors.NoActiveLabel',
    ],
    [
      'SubjectChanged',
      new XrpcError(400, 'SubjectChanged', 'changed'),
      'appeal.errors.SubjectChanged',
    ],
    [
      'RateLimitExceeded',
      new XrpcError(429, 'RateLimitExceeded', 'slow down'),
      'appeal.errors.RateLimitExceeded',
    ],
    [
      'an unexpected server error',
      new XrpcError(500, 'InternalServerError', 'boom'),
      'appeal.errors.generic',
    ],
    [
      'a network failure',
      new TypeError('Failed to fetch'),
      'appeal.errors.generic',
    ],
  ])('shows the message for %s', async (code, error, key) => {
    createReport.mockReset().mockRejectedValue(error)
    mountAttribution(content({ labels: [instanceLabel] }))
    const dialog = openDialog(INSTANCE_LINE)
    submitButton(dialog).click()
    await settle()

    expect(dialog.textContent).toContain(copy(key))
    if (key !== 'appeal.errors.generic')
      expect(
        dialog.textContent,
        `${code} has its own message, not the generic one`,
      ).not.toContain(copy('appeal.errors.generic'))
    expect(dialog.textContent).not.toContain(copy('appeal.submitted'))
  })

  it.each<[string, XrpcError, string]>([
    [
      'NotSubjectAuthor',
      new XrpcError(403, 'NotSubjectAuthor', 'not yours'),
      'Only the author can appeal this label.',
    ],
    [
      'InvalidRequest',
      new XrpcError(400, 'InvalidRequest', 'not indexed'),
      'Coves cannot accept an appeal for this.',
    ],
  ])(
    'shows its own message, not the retry one, for %s',
    async (_code, error, message) => {
      createReport.mockReset().mockRejectedValue(error)
      mountAttribution(content({ labels: [instanceLabel] }))
      const dialog = openDialog(INSTANCE_LINE)
      submitButton(dialog).click()
      await settle()

      expect(dialog.textContent).toContain(message)
      expect(dialog.textContent).not.toContain(copy('appeal.errors.generic'))
    },
  )

  it('asks the author to sign in again when the session expired, keeping the typed reason', async () => {
    createReport.mockReset().mockImplementation(() => {
      // The transport expires the session on a 401 before the call rejects.
      profile.sessionExpired = true
      signOut()
      return Promise.reject(new XrpcError(401, 'AuthRequired', 'expired'))
    })
    mountAttribution(content({ labels: [instanceLabel] }))
    const dialog = openDialog(INSTANCE_LINE)
    typeReason(dialog, 'It is a landscape photo.')
    submitButton(dialog).click()
    await settle()

    expect(dialog.textContent).toContain(
      'Your session expired. Sign in again to send the appeal.',
    )
    expect(dialog.textContent).not.toContain(copy('appeal.errors.generic'))
    expect(dialog.querySelector('textarea')?.value).toBe(
      'It is a landscape photo.',
    )
  })

  // Each family emoji is one grapheme of 25 UTF-8 bytes: 801 of them are
  // under the 2000-grapheme limit but over the backend's 20,000-byte one.
  it('refuses a reason over 20,000 UTF-8 bytes though under 2000 graphemes, and sends nothing', async () => {
    mountAttribution(content({ labels: [instanceLabel] }))
    const dialog = openDialog(INSTANCE_LINE)
    typeReason(dialog, '👨‍👩‍👧‍👦'.repeat(801))
    submitButton(dialog).click()
    await settle()

    expect(createReport).not.toHaveBeenCalled()
    expect(dialog.textContent).toContain(copy('appeal.errors.reasonTooLong'))
  })

  it('locks the reason and keeps the dialog open while the appeal is sending', async () => {
    createReport.mockReset().mockReturnValue(new Promise(() => {}))
    mountAttribution(content({ labels: [instanceLabel] }))
    const dialog = openDialog(INSTANCE_LINE)
    typeReason(dialog, 'It is a landscape photo.')
    expect(
      dialog.querySelector('button[aria-label="Close"]'),
      'precondition: the idle dialog has a close button',
    ).not.toBeNull()
    submitButton(dialog).click()
    await settle()

    expect(reasonField(dialog).disabled).toBe(true)
    expect(dialog.querySelector('button[aria-label="Close"]')).toBeNull()
    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    )
    client.flushSync()
    expect(dialog.isConnected).toBe(true)
    expect(document.body.querySelector('[role="dialog"]')).toBe(dialog)
  })
})

// ---------------------------------------------------------------------------
// Community label: naming, hosting and the community appeal
// ---------------------------------------------------------------------------

function expectNoAppealForm(dialog: HTMLElement) {
  expect(dialog.querySelector('textarea'), 'no appeal reason field').toBeNull()
  expect(dialog.textContent).not.toContain(copy('appeal.submit'))
}

function deferred<T>() {
  let resolve: (value: T) => void = () => {}
  const promise = new Promise<T>((settlePromise) => {
    resolve = settlePromise
  })
  return { promise, resolve }
}

/** The author's post in the local community `science`, marked by it. */
function localCommunityPost() {
  return content({ labels: [communityLabel], community: localScience })
}

describe('community label dialog', () => {
  it("names the post's community, offers the author Appeal without a community read, and sends the community appeal", async () => {
    mountAttribution(localCommunityPost())
    const dialog = openDialog(COMMUNITY_LINE)
    await settle()

    expect(dialog.textContent).toContain('science')
    expect(getCommunity).not.toHaveBeenCalled()
    expect(dialog.textContent).toContain(
      filled('communityAppeal.explanation.named', { community: 'science' }),
    )
    expect(dialog.textContent).toContain(
      filled('communityAppeal.appealDescription.named', {
        community: 'science',
      }),
    )
    expect(dialog.textContent).not.toContain('home instance')

    typeReason(dialog, 'It is a landscape photo.')
    submitButton(dialog).click()
    await settle()

    expect(appealCommunityContentLabel).toHaveBeenCalledWith({
      subject: { uri: subjectUri, cid: subjectCid },
      reason: 'It is a landscape photo.',
    })
    expect(createReport).not.toHaveBeenCalled()
    expect(dialog.textContent).toContain(copy('communityAppeal.submitted'))
    expect(copy('communityAppeal.submitted')).toContain(
      "community's moderators",
    )
    expect(copy('communityAppeal.submitted')).not.toContain('Coves moderators')
  })

  it("reads the community of the author's comment from the source's communityDid and names it", async () => {
    getCommunity.mockReset().mockResolvedValue(
      communityView({
        did: 'did:plc:community',
        name: 'science',
        displayName: 'Science Club',
        origin: 'coves.test',
      }),
    )
    mountAttribution(content({ labels: [communityLabel] }))
    const dialog = openDialog(COMMUNITY_LINE)
    await settle()

    expect(getCommunity).toHaveBeenCalledWith({
      community: 'did:plc:community',
    })
    expect(dialog.textContent).toContain('Science Club')
    expect(dialog.textContent).toContain(
      filled('communityAppeal.explanation.named', {
        community: 'Science Club',
      }),
    )
  })

  it.each<[string, string, Parameters<typeof content>[0], boolean]>([
    [
      'a non-author on a post in a remote community',
      'did:plc:reader',
      { labels: [communityLabel], community: remoteScience },
      false,
    ],
    [
      'the author of a post in a remote community',
      'did:plc:author',
      { labels: [communityLabel], community: remoteScience },
      false,
    ],
    [
      'a non-author on a comment whose community resolves as remote',
      'did:plc:reader',
      { labels: [communityLabel] },
      true,
    ],
  ])(
    'tells %s the community is moderated on its home instance, with no Appeal',
    async (_case, viewer, options, reads) => {
      getCommunity.mockReset().mockResolvedValue(
        communityView({
          did: 'did:plc:community',
          name: 'science',
          origin: 'lemmy.world',
        }),
      )
      signInAs(viewer)
      mountAttribution(content(options))
      const dialog = openDialog(COMMUNITY_LINE)
      await settle()

      expect(dialog.textContent).toContain('science')
      expect(dialog.textContent).toContain('lemmy.world')
      expect(dialog.textContent).toContain('home instance')
      expect(dialog.textContent).toContain(
        filled('communityAppeal.homeInstance', {
          community: 'science',
          origin: 'lemmy.world',
        }),
      )
      expectNoAppealForm(dialog)
      if (reads)
        expect(getCommunity).toHaveBeenCalledWith({
          community: 'did:plc:community',
        })
      else expect(getCommunity).not.toHaveBeenCalled()
    },
  )

  it("shows the author no Appeal while the comment's community is being read, nor after it resolves as remote", async () => {
    const read = deferred<CommunityViewDetailed>()
    getCommunity.mockReset().mockReturnValue(read.promise)
    mountAttribution(content({ labels: [communityLabel] }))
    const dialog = openDialog(COMMUNITY_LINE)
    await settle()

    expect(getCommunity).toHaveBeenCalledWith({
      community: 'did:plc:community',
    })
    expectNoAppealForm(dialog)

    read.resolve(
      communityView({
        did: 'did:plc:community',
        name: 'science',
        origin: 'lemmy.world',
      }),
    )
    await settle()

    expect(dialog.textContent).toContain('science')
    expect(dialog.textContent).toContain('home instance')
    expect(dialog.textContent).toContain(
      filled('communityAppeal.homeInstance', {
        community: 'science',
        origin: 'lemmy.world',
      }),
    )
    expectNoAppealForm(dialog)
  })

  it('names the community behind the mark, not the post community, when they differ', async () => {
    getCommunity.mockReset().mockResolvedValue(
      communityView({
        did: 'did:plc:remote-b',
        name: 'linux',
        origin: 'lemmy.world',
      }),
    )
    mountAttribution(
      content({
        labels: [communitySourceLabel('did:plc:remote-b')],
        community: {
          did: 'did:plc:local-a' as DID,
          name: 'gardening',
          origin: 'coves.test',
        },
      }),
    )
    const dialog = openDialog(COMMUNITY_LINE)
    await settle()

    expect(getCommunity).toHaveBeenCalledWith({ community: 'did:plc:remote-b' })
    expect(dialog.textContent).toContain('linux')
    expect(dialog.textContent).not.toContain('gardening')
    expect(dialog.textContent).toContain(
      filled('communityAppeal.homeInstance', {
        community: 'linux',
        origin: 'lemmy.world',
      }),
    )
    expectNoAppealForm(dialog)
  })

  describe('community reads across reopens', () => {
    function closeDialog(dialog: HTMLElement) {
      const close = dialog.querySelector<HTMLButtonElement>(
        'button[aria-label="Close"]',
      )
      expect(close, 'dialog close button').not.toBeNull()
      close?.click()
      client.flushSync()
      expect(document.body.querySelector('[role="dialog"]')).toBeNull()
    }

    function mountReusable(initial: ReturnType<typeof content>) {
      const props = reactiveProps({ content: initial })
      mounted = client.mount(LabelAttribution, {
        target,
        props,
        intro: false,
      })
      client.flushSync()
      return props
    }

    const linuxRemote = communityView({
      did: 'did:plc:remote-b',
      name: 'linux',
      origin: 'lemmy.world',
    })
    const gardeningLocal = communityView({
      did: 'did:plc:local-c',
      name: 'gardening',
      origin: 'coves.test',
    })

    it('reads and names the new community when the component is reused for content marked by another community', async () => {
      getCommunity
        .mockReset()
        .mockImplementation(({ community }) =>
          Promise.resolve(
            community === 'did:plc:remote-b' ? linuxRemote : gardeningLocal,
          ),
        )
      const props = mountReusable(
        content({ labels: [communitySourceLabel('did:plc:remote-b')] }),
      )
      let dialog = openDialog(COMMUNITY_LINE)
      await settle()
      expect(dialog.textContent).toContain('linux')
      expectNoAppealForm(dialog)
      closeDialog(dialog)

      props.content = content({
        labels: [communitySourceLabel('did:plc:local-c')],
      })
      client.flushSync()
      dialog = openDialog(COMMUNITY_LINE)
      await settle()

      expect(getCommunity).toHaveBeenLastCalledWith({
        community: 'did:plc:local-c',
      })
      expect(dialog.textContent).toContain('gardening')
      expect(dialog.textContent).not.toContain('linux')
      expect(dialog.textContent).not.toContain('home instance')
      expect(reasonField(dialog).value).toBe('')
    })

    it('ignores a late read for the previous community once the dialog shows another', async () => {
      const lateRead = deferred<CommunityViewDetailed>()
      getCommunity
        .mockReset()
        .mockImplementation(({ community }) =>
          community === 'did:plc:remote-b'
            ? lateRead.promise
            : Promise.resolve(gardeningLocal),
        )
      const props = mountReusable(
        content({ labels: [communitySourceLabel('did:plc:remote-b')] }),
      )
      let dialog = openDialog(COMMUNITY_LINE)
      await settle()
      closeDialog(dialog)

      props.content = content({
        labels: [communitySourceLabel('did:plc:local-c')],
      })
      client.flushSync()
      dialog = openDialog(COMMUNITY_LINE)
      await settle()
      lateRead.resolve(linuxRemote)
      await settle()

      expect(dialog.textContent).toContain('gardening')
      expect(dialog.textContent).not.toContain('linux')
      expect(reasonField(dialog).value).toBe('')
    })

    it('reads the community again on reopen after a failed read', async () => {
      getCommunity
        .mockReset()
        .mockRejectedValueOnce(
          new XrpcError(503, 'ServiceUnavailable', 'try later'),
        )
        .mockResolvedValueOnce(
          communityView({
            did: 'did:plc:community',
            name: 'science',
            origin: 'coves.test',
          }),
        )
      mountAttribution(content({ labels: [communityLabel] }))
      let dialog = openDialog(COMMUNITY_LINE)
      await settle()
      expect(dialog.textContent).toContain(copy('explanation.community'))
      closeDialog(dialog)

      dialog = openDialog(COMMUNITY_LINE)
      await settle()

      expect(getCommunity).toHaveBeenCalledTimes(2)
      expect(dialog.textContent).toContain(
        filled('communityAppeal.explanation.named', { community: 'science' }),
      )
    })

    it('keeps the instance appeal form when a community read started earlier resolves as remote', async () => {
      const read = deferred<CommunityViewDetailed>()
      getCommunity.mockReset().mockReturnValue(read.promise)
      mountAttribution(content({ labels: [instanceLabel, communityLabel] }))
      closeDialog(openDialog(COMMUNITY_LINE))
      const dialog = openDialog(INSTANCE_LINE)
      read.resolve(
        communityView({
          did: 'did:plc:community',
          name: 'science',
          origin: 'lemmy.world',
        }),
      )
      await settle()

      expect(dialog.textContent).not.toContain('home instance')
      typeReason(dialog, 'It is a landscape photo.')
      submitButton(dialog).click()
      await settle()
      expect(createReport).toHaveBeenCalledTimes(1)
      expect(appealCommunityContentLabel).not.toHaveBeenCalled()
    })
  })

  describe('unknown hosting', () => {
    it('says "this community" and offers the author Appeal when the source has no communityDid, without a read', async () => {
      mountAttribution(content({ labels: [communityLabelWithoutDid] }))
      const dialog = openDialog(COMMUNITY_LINE)
      await settle()

      expect(reasonField(dialog).value).toBe('')
      expect(getCommunity).not.toHaveBeenCalled()
      expect(dialog.textContent).toContain(copy('explanation.community'))
      expect(dialog.textContent).toContain(
        copy('communityAppeal.appealDescription.unnamed'),
      )
      expect(dialog.textContent).not.toContain('home instance')
    })

    it('names a community resolved without an origin and offers the author Appeal', async () => {
      getCommunity
        .mockReset()
        .mockResolvedValue(
          communityView({ did: 'did:plc:community', name: 'science' }),
        )
      mountAttribution(content({ labels: [communityLabel] }))
      const dialog = openDialog(COMMUNITY_LINE)
      await settle()

      expect(getCommunity).toHaveBeenCalledWith({
        community: 'did:plc:community',
      })
      expect(dialog.textContent).toContain('science')
      expect(dialog.textContent).toContain(
        filled('communityAppeal.explanation.named', { community: 'science' }),
      )
      expect(dialog.textContent).not.toContain('home instance')
      expect(reasonField(dialog).value).toBe('')
    })

    it('says "this community" and offers the author Appeal when the community read fails', async () => {
      getCommunity
        .mockReset()
        .mockRejectedValue(new XrpcError(500, 'InternalServerError', 'boom'))
      mountAttribution(content({ labels: [communityLabel] }))
      const dialog = openDialog(COMMUNITY_LINE)
      await settle()

      expect(reasonField(dialog).value).toBe('')
      expect(getCommunity).toHaveBeenCalledWith({
        community: 'did:plc:community',
      })
      expect(dialog.textContent).toContain(copy('explanation.community'))
      expect(dialog.textContent).toContain(
        copy('communityAppeal.appealDescription.unnamed'),
      )
      expect(dialog.textContent).not.toContain('home instance')
    })
  })

  it.each<[string, Parameters<typeof content>[0]]>([
    [
      'a local community (the instance removed it)',
      { labels: [communityLabel], community: localScience },
    ],
    ['a community of unknown hosting', { labels: [communityLabelWithoutDid] }],
  ])(
    'replaces the form with neutral unavailable-appeal copy on NotAppealable for %s',
    async (_case, options) => {
      appealCommunityContentLabel
        .mockReset()
        .mockRejectedValue(
          new XrpcError(400, 'NotAppealable', 'not appealable here'),
        )
      mountAttribution(content(options))
      const dialog = openDialog(COMMUNITY_LINE)
      await settle()
      submitButton(dialog).click()
      await settle()

      expect(appealCommunityContentLabel).toHaveBeenCalledWith({
        subject: { uri: subjectUri, cid: subjectCid },
      })
      expectNoAppealForm(dialog)
      expect(dialog.textContent).not.toContain('home instance')
      expect(dialog.textContent).toContain(
        copy('communityAppeal.errors.NotAppealable'),
      )
      expect(copy('communityAppeal.errors.NotAppealable')).not.toContain(
        'home instance',
      )
    },
  )

  it('keeps the instance line on the same post appealing through createReport', async () => {
    mountAttribution(
      content({
        labels: [instanceLabel, communityLabel],
        community: localScience,
      }),
    )
    const dialog = openDialog(INSTANCE_LINE)
    typeReason(dialog, 'It is a landscape photo.')
    submitButton(dialog).click()
    await settle()

    expect(createReport).toHaveBeenCalledWith({
      reasonType: 'com.atproto.moderation.defs#reasonAppeal',
      subject: {
        $type: 'com.atproto.repo.strongRef',
        uri: subjectUri,
        cid: subjectCid,
      },
      reason: 'It is a landscape photo.',
    })
    expect(appealCommunityContentLabel).not.toHaveBeenCalled()
  })

  it.each<[string, string, Parameters<typeof content>[0], boolean]>([
    [
      'a local community',
      'did:plc:reader',
      { labels: [communityLabel], community: localScience },
      false,
    ],
    [
      'a community resolved without an origin',
      'did:plc:reader',
      { labels: [communityLabel] },
      true,
    ],
  ])(
    'shows a non-author on %s the named explanation and no Appeal',
    async (_case, viewer, options, reads) => {
      getCommunity
        .mockReset()
        .mockResolvedValue(
          communityView({ did: 'did:plc:community', name: 'science' }),
        )
      signInAs(viewer)
      mountAttribution(content(options))
      const dialog = openDialog(COMMUNITY_LINE)
      await settle()

      expect(dialog.textContent).toContain('science')
      expect(dialog.textContent).toContain(
        filled('communityAppeal.explanation.named', { community: 'science' }),
      )
      expectNoAppealForm(dialog)
      if (reads)
        expect(getCommunity).toHaveBeenCalledWith({
          community: 'did:plc:community',
        })
    },
  )

  it('shows a non-author on an unnamed community mark the explanation and no Appeal', async () => {
    signInAs('did:plc:reader')
    mountAttribution(content({ labels: [communityLabelWithoutDid] }))
    const dialog = openDialog(COMMUNITY_LINE)
    await settle()

    expect(dialog.textContent).toContain(copy('explanation.community'))
    expectNoAppealForm(dialog)
  })
})

describe('Community appeal submission', () => {
  const grapheme = 'é'

  it.each<[string, XrpcError, string]>([
    [
      'AppealAlreadyOpen',
      new XrpcError(400, 'AppealAlreadyOpen', 'open'),
      'appeal.errors.AppealAlreadyOpen',
    ],
    [
      'AlreadyAppealed',
      new XrpcError(400, 'AlreadyAppealed', 'appealed'),
      'appeal.errors.AlreadyAppealed',
    ],
    [
      'SubjectChanged',
      new XrpcError(400, 'SubjectChanged', 'changed'),
      'appeal.errors.SubjectChanged',
    ],
    [
      'RateLimitExceeded',
      new XrpcError(429, 'RateLimitExceeded', 'slow down'),
      'appeal.errors.RateLimitExceeded',
    ],
    [
      'a bare 429',
      new XrpcError(429, 'UnknownError', 'XRPC request failed with status 429'),
      'appeal.errors.RateLimitExceeded',
    ],
    [
      'NoActiveLabel',
      new XrpcError(400, 'NoActiveLabel', 'none'),
      'communityAppeal.errors.NoActiveLabel',
    ],
    [
      'NotSubjectAuthor',
      new XrpcError(403, 'NotSubjectAuthor', 'not yours'),
      'communityAppeal.errors.NotSubjectAuthor',
    ],
    [
      'InvalidRequest',
      new XrpcError(400, 'InvalidRequest', 'not indexed'),
      'appeal.errors.generic',
    ],
  ])('shows the message for %s', async (code, error, key) => {
    appealCommunityContentLabel.mockReset().mockRejectedValue(error)
    mountAttribution(localCommunityPost())
    const dialog = openDialog(COMMUNITY_LINE)
    await settle()
    submitButton(dialog).click()
    await settle()

    expect(appealCommunityContentLabel).toHaveBeenCalledWith({
      subject: { uri: subjectUri, cid: subjectCid },
    })
    expect(dialog.textContent).toContain(copy(key))
    if (key !== 'appeal.errors.generic')
      expect(
        dialog.textContent,
        `${code} has its own message, not the generic one`,
      ).not.toContain(copy('appeal.errors.generic'))
    expect(dialog.textContent).not.toContain(copy('communityAppeal.submitted'))
  })

  it('asks the author to sign in again when the session expired, keeping the typed reason', async () => {
    appealCommunityContentLabel.mockReset().mockImplementation(() => {
      profile.sessionExpired = true
      signOut()
      return Promise.reject(new XrpcError(401, 'AuthRequired', 'expired'))
    })
    mountAttribution(localCommunityPost())
    const dialog = openDialog(COMMUNITY_LINE)
    await settle()
    typeReason(dialog, 'It is a landscape photo.')
    submitButton(dialog).click()
    await settle()

    expect(appealCommunityContentLabel).toHaveBeenCalledWith({
      subject: { uri: subjectUri, cid: subjectCid },
      reason: 'It is a landscape photo.',
    })
    expect(dialog.textContent).toContain(copy('appeal.errors.sessionExpired'))
    expect(dialog.textContent).not.toContain(copy('appeal.errors.generic'))
    expect(dialog.querySelector('textarea')?.value).toBe(
      'It is a landscape photo.',
    )
  })

  it('sends a reason of exactly 2000 graphemes', async () => {
    mountAttribution(localCommunityPost())
    const dialog = openDialog(COMMUNITY_LINE)
    await settle()
    typeReason(dialog, grapheme.repeat(2000))
    submitButton(dialog).click()
    await settle()

    expect(appealCommunityContentLabel).toHaveBeenCalledWith({
      subject: { uri: subjectUri, cid: subjectCid },
      reason: grapheme.repeat(2000),
    })
  })

  it.each<[string, string]>([
    ['2001 graphemes', grapheme.repeat(2001)],
    ['over 20,000 UTF-8 bytes under 2000 graphemes', '👨‍👩‍👧‍👦'.repeat(801)],
  ])('refuses a reason of %s and sends nothing', async (_case, reason) => {
    mountAttribution(localCommunityPost())
    const dialog = openDialog(COMMUNITY_LINE)
    await settle()
    typeReason(dialog, reason)
    submitButton(dialog).click()
    await settle()

    expect(dialog.textContent).toContain(copy('appeal.errors.reasonTooLong'))
    expect(appealCommunityContentLabel).not.toHaveBeenCalled()
    expect(createReport).not.toHaveBeenCalled()
  })
})
