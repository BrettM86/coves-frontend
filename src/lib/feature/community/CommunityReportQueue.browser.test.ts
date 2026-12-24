// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CovesClient } from '$lib/api/coves/client'
import type {
  AtUri,
  CommunityContentMutationOutput,
  CommunityViewDetailed,
  PostView,
  ReportQueueEntry,
} from '$lib/api/coves/types'
import { XrpcError } from '$lib/api/coves/xrpc'
import en from '$lib/app/state/i18n/en.json'
import type { CommunityActionRequest } from '$lib/feature/moderation/moderation.svelte'
import type { DID } from '$lib/types/atproto'

vi.mock('$app/environment', () => ({
  browser: true,
  building: false,
  dev: true,
  version: 'test',
}))
vi.mock('$env/dynamic/public', () => ({ env: {} }))
vi.mock('$app/state', () => ({
  page: { state: {}, url: new URL('http://localhost/') },
  navigating: { to: null },
}))
vi.mock('$app/navigation', () => ({
  goto: vi.fn().mockResolvedValue(undefined),
  invalidateAll: vi.fn().mockResolvedValue(undefined),
  afterNavigate: vi.fn(),
  beforeNavigate: vi.fn(),
  pushState: vi.fn(),
  replaceState: vi.fn(),
}))
// Every procedure the queue might read; a Grant's refresh must touch none.
const api = vi.hoisted(() => ({
  listReports: vi.fn<CovesClient['listReports']>(),
  dismissReports: vi.fn<CovesClient['dismissReports']>(),
  denyCommunityAppeal: vi.fn<CovesClient['denyCommunityAppeal']>(),
  getCommunityState: vi.fn<CovesClient['getCommunityState']>(),
  retractCommunityContentLabel:
    vi.fn<CovesClient['retractCommunityContentLabel']>(),
  getPost: vi.fn(),
  getPosts: vi.fn(),
  getComments: vi.fn(),
  getComment: vi.fn(),
}))
vi.mock('$lib/api/client.svelte', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  coves: () => api,
}))
const profile = vi.hoisted(() => ({
  current: {
    type: 'authenticated',
    did: 'did:plc:moderator',
    handle: 'moderator.test',
    jwt: 'authenticated',
  },
  isAuthenticated: true,
  meta: { profile: 'moderator' },
  sessionExpired: false,
  isMod: () => false,
}))
vi.mock('$lib/app/state/auth.svelte', () => ({ profile }))
const toast = vi.hoisted(() => vi.fn())
vi.mock('$lib/ui/kit', async (importOriginal) => ({
  ...(await importOriginal<typeof import('$lib/ui/kit')>()),
  toast,
}))
const log = vi.hoisted(() => ({ error: vi.fn(), warn: vi.fn() }))
vi.mock('$lib/app/util/log', () => ({ log }))
const openCommunityAction = vi.hoisted(() => vi.fn())
vi.mock(
  '$lib/feature/moderation/moderation.svelte',
  async (importOriginal) => ({
    ...(await importOriginal<object>()),
    openCommunityAction,
  }),
)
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
  slide: () => ({ duration: 0 }),
  fly: () => ({ duration: 0 }),
}))

/** The English value of `key`; a missing key fails the test. */
function english(key: string): string {
  const value = key
    .split('.')
    .reduce<unknown>(
      (node, part) =>
        typeof node === 'object' && node !== null
          ? Reflect.get(node, part)
          : undefined,
      en,
    )
  expect(value, `Missing English translation for ${key}`).toEqual(
    expect.any(String),
  )
  return String(value)
}

/** The appellant line for `appellant`, from `community.reports.appeal.appellant`. */
function appellantLine(appellant: string): string {
  const template = english('community.reports.appeal.appellant')
  const placeholder = /\{\{\s*appellant(?::[^}]*)?\s*\}\}/
  expect(template, 'the appellant line names {{appellant}}').toMatch(
    placeholder,
  )
  return template.replace(placeholder, appellant).replace(/\s+/g, ' ').trim()
}

const COMMUNITY = {
  did: 'did:plc:community',
  handle: 'c-gardening.local.coves.dev',
  name: 'gardening',
} as unknown as CommunityViewDetailed

const ALICE = 'did:plc:alice' as DID
const BOB = 'did:plc:bob' as DID
const POST_URI = 'at://did:plc:alice/social.coves.community.post/a' as AtUri
const OTHER_POST_URI =
  'at://did:plc:alice/social.coves.community.post/b' as AtUri
const COMMENT_URI =
  'at://did:plc:alice/social.coves.community.comment/c' as AtUri
const POST_TITLE = 'Tomato harvest'
const APPEAL_REASON = 'It is a photo of tomatoes, nothing more.'

function postView(
  uri: AtUri = POST_URI,
  author: { did: DID; handle: string } = { did: ALICE, handle: 'alice.test' },
): PostView {
  return {
    uri,
    cid: 'cid-post',
    rkey: uri.split('/').pop(),
    indexedAt: '2026-12-01T12:00:00.000Z',
    createdAt: '2026-12-01T12:00:00.000Z',
    author,
    community: {
      did: COMMUNITY.did,
      handle: 'c-gardening.local.coves.dev',
      name: 'gardening',
    },
    record: { title: POST_TITLE },
  } as unknown as PostView
}

function report(overrides: Partial<ReportQueueEntry> = {}): ReportQueueEntry {
  return {
    subject: POST_URI,
    subjectType: 'post',
    post: postView(),
    reasons: ['spam'],
    reportCount: 2,
    firstReportedAt: '2026-12-01T12:00:00.000Z',
    lastReportedAt: '2026-12-02T12:00:00.000Z',
    ...overrides,
  }
}

function appeal(overrides: Partial<ReportQueueEntry> = {}): ReportQueueEntry {
  return {
    subject: POST_URI,
    subjectType: 'post',
    post: postView(),
    reasons: [],
    reportCount: 0,
    firstReportedAt: '2026-12-03T12:00:00.000Z',
    lastReportedAt: '2026-12-03T12:00:00.000Z',
    entryType: 'appeal',
    appeal: {
      appealId: 'appeal-1',
      appellant: ALICE,
      reason: APPEAL_REASON,
      createdAt: '2026-12-03T12:00:00.000Z',
    },
    ...overrides,
  }
}

let target: HTMLDivElement
let client: typeof import('svelte')
let mounted: ReturnType<(typeof import('svelte'))['mount']> | undefined

beforeEach(async () => {
  profile.sessionExpired = false
  for (const procedure of Object.values(api)) procedure.mockReset()
  api.dismissReports.mockResolvedValue({ dismissedCount: 2 })
  api.denyCommunityAppeal.mockResolvedValue({
    appealId: 'appeal-1',
    status: 'resolved',
    outcome: 'denied',
    resolvedAt: '2026-12-04T12:00:00.000Z',
  })
  toast.mockReset()
  log.error.mockReset()
  log.warn.mockReset()
  openCommunityAction.mockReset()
  client = await import('svelte')
  target = document.createElement('div')
  document.body.appendChild(target)
})

afterEach(async () => {
  if (mounted) await client.unmount(mounted, { outro: false })
  mounted = undefined
  target.remove()
})

async function settle() {
  for (let i = 0; i < 10; i++) await Promise.resolve()
  client.flushSync()
}

async function render(
  ...pages: { reports: ReportQueueEntry[]; cursor?: string }[]
) {
  for (const page of pages) api.listReports.mockResolvedValueOnce(page)
  const Queue = (await import('./CommunityReportQueue.svelte')).default
  mounted = client.mount(Queue, {
    target,
    props: { community: COMMUNITY },
    intro: false,
  })
  await settle()
}

function textOf(element: Element): string {
  return (element.textContent ?? '').replace(/\s+/g, ' ').trim()
}

function rows(): HTMLElement[] {
  return [...target.querySelectorAll<HTMLElement>('ul > li')]
}

function buttonIn(scope: ParentNode, text: string) {
  return [...scope.querySelectorAll('button')].find(
    (element) => textOf(element) === text,
  )
}

/** Rows quoting the appellant's reason: appeal rows. */
function appealRows(): HTMLElement[] {
  return rows().filter((row) => textOf(row).includes(APPEAL_REASON))
}

/** Rows offering Dismiss: report rows. */
function reportRows(): HTMLElement[] {
  const dismiss = english('community.reports.dismiss')
  return rows().filter((row) => buttonIn(row, dismiss))
}

function onlyAppealRow(): HTMLElement {
  const found = appealRows()
  expect(found, 'exactly one appeal row').toHaveLength(1)
  const [row] = found
  if (!row) throw new Error('no appeal row')
  return row
}

async function press(scope: ParentNode, key: string) {
  const button = buttonIn(scope, english(key))
  expect(button, `a ${key} button`).toBeDefined()
  button?.click()
  await settle()
}

function capturedRequest(): CommunityActionRequest<unknown> {
  expect(openCommunityAction).toHaveBeenCalledTimes(1)
  return openCommunityAction.mock
    .calls[0]?.[0] as CommunityActionRequest<unknown>
}

function apiCallsBesidesList(): string[] {
  return Object.entries(api)
    .filter(
      ([name, procedure]) =>
        name !== 'listReports' && procedure.mock.calls.length > 0,
    )
    .map(([name]) => name)
}

const retracted: CommunityContentMutationOutput = {
  uri: 'at://did:plc:community/social.coves.community.contentLabel/l1' as AtUri,
  version: 5,
  alreadyApplied: false,
}

describe('CommunityReportQueue report and appeal entries', () => {
  it('B7: keeps a report and an appeal on one subject as separate rows; Dismiss removes only the report row', async () => {
    await render({ reports: [report(), appeal()] })

    expect(rows(), 'both entries render').toHaveLength(2)
    const appealRow = onlyAppealRow()
    expect(textOf(appealRow)).toContain(
      english('community.reports.appeal.badge'),
    )
    expect(
      buttonIn(appealRow, english('community.reports.appeal.grant')),
    ).toBeDefined()
    expect(
      buttonIn(appealRow, english('community.reports.appeal.deny')),
    ).toBeDefined()
    expect(
      buttonIn(appealRow, english('community.reports.dismiss')),
      'an appeal row offers no Dismiss',
    ).toBeUndefined()
    const [reportRow] = reportRows()
    expect(reportRows()).toHaveLength(1)
    if (!reportRow) return

    await press(reportRow, 'community.reports.dismiss')

    await vi.waitFor(() => {
      expect(api.dismissReports).toHaveBeenCalledWith(
        expect.objectContaining({
          community: COMMUNITY.did,
          subject: POST_URI,
        }),
      )
      expect(reportRows()).toHaveLength(0)
    })
    expect(rows()).toHaveLength(1)
    expect(appealRows(), 'the appeal row stays').toHaveLength(1)
  })

  it('B8: an entry with no entryType is a report row; entryType other and an appeal with no appeal view render nothing', async () => {
    await render({
      reports: [
        report({ entryType: undefined }),
        report({
          subject: OTHER_POST_URI,
          post: postView(OTHER_POST_URI),
          entryType: 'other',
        }),
        appeal({
          subject: COMMENT_URI,
          subjectType: 'comment',
          post: undefined,
          commentState: 'blocked',
          appeal: undefined,
        }),
      ],
    })

    expect(rows(), 'only the report row renders').toHaveLength(1)
    const [row] = rows()
    if (!row) return
    expect(textOf(row)).toContain('2 reports')
    expect(buttonIn(row, english('community.reports.dismiss'))).toBeDefined()
  })

  it('B9: a later page drops a repeated (entryType, subject), reading a missing entryType as report, and keeps the other type', async () => {
    await render(
      { reports: [report({ entryType: undefined })], cursor: 'c1' },
      { reports: [report({ entryType: 'report' }), appeal()] },
    )
    expect(rows()).toHaveLength(1)

    await press(target, 'common.next')

    await vi.waitFor(() => expect(api.listReports).toHaveBeenCalledTimes(2))
    await settle()
    expect(
      rows(),
      'the repeated report is dropped, the appeal kept',
    ).toHaveLength(2)
    expect(reportRows()).toHaveLength(1)
    expect(appealRows()).toHaveLength(1)
  })
})

describe('CommunityReportQueue report with an unfamiliar subject type', () => {
  it.each(['toString', 'constructor'])(
    'a report with subjectType %s and no view shows the unknown-state placeholder',
    async (subjectType) => {
      await render({
        reports: [
          report({ subjectType, post: undefined, postState: 'blocked' }),
        ],
      })

      expect(textOf(target)).toContain('This item cannot be shown.')
    },
  )
})

describe('CommunityReportQueue Grant on an appeal entry', () => {
  it.each([
    {
      code: 'Applied' as const,
      type: 'success',
      key: 'community.reports.appeal.granted.post',
    },
    {
      code: 'AlreadyApplied' as const,
      type: 'success',
      key: 'moderation.communityAction.retractLabel.post.alreadyApplied',
    },
    {
      code: 'AppliedRefreshFailed' as const,
      type: 'warning',
      key: 'moderation.communityAction.retractLabel.post.refreshFailed',
    },
  ])(
    'B10: Grant opens the community retract for the subject; $code removes the appeal row with its toast and keeps the report row',
    async ({ code, type, key }) => {
      await render({ reports: [report(), appeal()] })

      await press(onlyAppealRow(), 'community.reports.appeal.grant')

      const request = capturedRequest()
      expect(request).toMatchObject({
        authority: 'community',
        mode: 'retract-label',
        subject: { kind: 'post', uri: POST_URI },
      })
      const item = await request.refresh(request.subject)
      expect(apiCallsBesidesList(), 'the Grant refresh reads nothing').toEqual(
        [],
      )

      request.onSettled(
        code === 'AppliedRefreshFailed'
          ? { code, result: retracted }
          : { code, item, result: retracted },
      )
      await settle()

      expect(toast).toHaveBeenCalledWith({ type, content: english(key) })
      expect(appealRows(), 'the appeal row leaves').toHaveLength(0)
      expect(reportRows(), 'the same-subject report row stays').toHaveLength(1)
    },
  )

  it('B10: a blocked comment appeal with no view shows the placeholder with Grant and Deny, and Grant works from the URI alone', async () => {
    await render({
      reports: [
        appeal({
          subject: COMMENT_URI,
          subjectType: 'comment',
          post: undefined,
          commentState: 'blocked',
        }),
      ],
    })

    const row = onlyAppealRow()
    expect(textOf(row)).toContain(english('community.reports.states.blocked'))
    expect(
      buttonIn(row, english('community.reports.appeal.deny')),
    ).toBeDefined()

    await press(row, 'community.reports.appeal.grant')

    const request = capturedRequest()
    expect(request).toMatchObject({
      authority: 'community',
      mode: 'retract-label',
      subject: { kind: 'comment', uri: COMMENT_URI },
    })
    await request.refresh(request.subject)
    expect(apiCallsBesidesList(), 'the Grant refresh reads nothing').toEqual([])

    request.onSettled({ code: 'AppliedRefreshFailed', result: retracted })
    await settle()

    expect(toast).toHaveBeenCalledWith({
      type: 'warning',
      content: english(
        'moderation.communityAction.retractLabel.comment.refreshFailed',
      ),
    })
    expect(rows(), 'the entry leaves; Grant is no longer offered').toHaveLength(
      0,
    )
  })
})

describe('CommunityReportQueue Deny on an appeal entry', () => {
  it.each([
    {
      answer: 'Applied',
      error: undefined,
      type: 'success',
      key: 'community.reports.appeal.denied',
    },
    {
      answer: 'AppealAlreadyResolved',
      error: new XrpcError(409, 'AppealAlreadyResolved', 'x'),
      type: undefined,
      key: 'community.reports.appeal.alreadyDecided',
    },
    {
      answer: 'AppealNotFound',
      error: new XrpcError(404, 'AppealNotFound', 'x'),
      type: undefined,
      key: 'community.reports.appeal.alreadyDecided',
    },
  ])(
    'B11: $answer removes the appeal row with its message and keeps the report row',
    async ({ error, type, key }) => {
      if (error) api.denyCommunityAppeal.mockRejectedValue(error)
      await render({ reports: [report(), appeal()] })

      await press(onlyAppealRow(), 'community.reports.appeal.deny')

      await vi.waitFor(() =>
        expect(appealRows(), 'the appeal row leaves').toHaveLength(0),
      )
      expect(toast).toHaveBeenCalledWith(
        type
          ? { type, content: english(key) }
          : expect.objectContaining({ content: english(key) }),
      )
      expect(reportRows(), 'the same-subject report row stays').toHaveLength(1)
    },
  )

  it.each([
    {
      answer: 'ModerationUnavailable',
      error: new XrpcError(503, 'ModerationUnavailable', 'x'),
      key: 'community.reports.appeal.errors.temporary',
      retry: true,
    },
    {
      answer: '429 RateLimitExceeded',
      error: new XrpcError(429, 'RateLimitExceeded', 'x'),
      key: 'error.rate_limit_error',
      retry: true,
    },
    {
      answer: 'Forbidden',
      error: new XrpcError(403, 'Forbidden', 'x'),
      key: 'community.reports.appeal.errors.forbidden',
      retry: false,
    },
    {
      answer: '401 AuthRequired',
      error: new XrpcError(401, 'AuthRequired', 'x'),
      key: 'toast.sessionExpired',
      retry: false,
    },
    {
      answer: 'InvalidRequest',
      error: new XrpcError(400, 'InvalidRequest', 'x'),
      key: 'moderation.adminAction.errors.actionFailed',
      retry: false,
    },
  ])(
    'B11: $answer keeps the row with its error (Retry offered: $retry)',
    async ({ error, key, retry }) => {
      api.denyCommunityAppeal.mockRejectedValue(error)
      await render({ reports: [appeal()] })

      await press(onlyAppealRow(), 'community.reports.appeal.deny')

      await vi.waitFor(() => {
        const alert = onlyAppealRow().querySelector('[role="alert"]')
        expect(alert && textOf(alert)).toBe(english(key))
      })
      expect(
        Boolean(
          buttonIn(onlyAppealRow(), english('moderation.adminAction.retry')),
        ),
      ).toBe(retry)
    },
  )

  it('B11: Retry after ModerationUnavailable calls denyCommunityAppeal again', async () => {
    api.denyCommunityAppeal.mockRejectedValueOnce(
      new XrpcError(503, 'ModerationUnavailable', 'x'),
    )
    await render({ reports: [appeal()] })
    await press(onlyAppealRow(), 'community.reports.appeal.deny')
    await vi.waitFor(() =>
      expect(
        buttonIn(onlyAppealRow(), english('moderation.adminAction.retry')),
      ).toBeDefined(),
    )

    await press(onlyAppealRow(), 'moderation.adminAction.retry')

    await vi.waitFor(() => expect(rows()).toHaveLength(0))
    expect(api.denyCommunityAppeal).toHaveBeenCalledTimes(2)
    expect(
      api.denyCommunityAppeal.mock.calls[1],
      'Retry resends the same idempotency key',
    ).toStrictEqual(api.denyCommunityAppeal.mock.calls[0])
  })

  it.each([
    {
      answer: 'ModerationUnavailable',
      error: new XrpcError(503, 'ModerationUnavailable', 'x'),
    },
    {
      answer: '429 RateLimitExceeded',
      error: new XrpcError(429, 'RateLimitExceeded', 'x'),
    },
  ])(
    'B11: after Deny answers $answer, Grant stays disabled through the same-key Retry and its failure',
    async ({ error }) => {
      let answerRetry: (error: unknown) => void = () => {}
      api.denyCommunityAppeal.mockRejectedValueOnce(error).mockReturnValueOnce(
        new Promise((_resolve, reject) => {
          answerRetry = reject
        }),
      )
      await render({ reports: [appeal()] })
      const grant = () =>
        buttonIn(onlyAppealRow(), english('community.reports.appeal.grant'))

      await press(onlyAppealRow(), 'community.reports.appeal.deny')
      await vi.waitFor(() =>
        expect(
          buttonIn(onlyAppealRow(), english('moderation.adminAction.retry')),
        ).toBeDefined(),
      )
      expect(grant()?.disabled, 'Grant waits on the Retry').toBe(true)
      grant()?.click()
      await settle()
      expect(openCommunityAction).not.toHaveBeenCalled()

      await press(onlyAppealRow(), 'moderation.adminAction.retry')
      expect(grant()?.disabled, 'Grant waits on the Retry in flight').toBe(true)

      answerRetry(new XrpcError(400, 'InvalidRequest', 'x'))
      await vi.waitFor(() => {
        const alert = onlyAppealRow().querySelector('[role="alert"]')
        expect(alert && textOf(alert)).toBe(
          english('moderation.adminAction.errors.actionFailed'),
        )
      })
      expect(grant()?.disabled, 'a failed Retry keeps Grant disabled').toBe(
        true,
      )
      expect(api.denyCommunityAppeal.mock.calls[1]).toStrictEqual(
        api.denyCommunityAppeal.mock.calls[0],
      )
    },
  )

  it('B11: after Deny answers 500 InternalServerError, Grant stays disabled', async () => {
    // The backend can commit the denial and then fail its reread with a 500;
    // granting then would remove the mark while the appeal stays denied.
    api.denyCommunityAppeal.mockRejectedValue(
      new XrpcError(500, 'InternalServerError', 'x'),
    )
    await render({ reports: [appeal()] })
    const grant = () =>
      buttonIn(onlyAppealRow(), english('community.reports.appeal.grant'))

    await press(onlyAppealRow(), 'community.reports.appeal.deny')
    await vi.waitFor(() => {
      const alert = onlyAppealRow().querySelector('[role="alert"]')
      expect(alert && textOf(alert)).toBe(
        english('moderation.adminAction.errors.actionFailed'),
      )
    })

    expect(grant()?.disabled, 'Grant stays disabled after a failed Deny').toBe(
      true,
    )
    grant()?.click()
    await settle()
    expect(openCommunityAction).not.toHaveBeenCalled()
  })
})

describe('CommunityReportQueue appeal row content', () => {
  it.each([
    {
      name: "the subject author's handle when the author is the appellant",
      entry: appeal(),
      shown: '@alice.test',
      notShown: ALICE,
    },
    {
      name: 'the DID when the subject view is absent',
      entry: appeal({ post: undefined, postState: 'blocked' }),
      shown: ALICE,
      notShown: '@alice.test',
    },
    {
      name: 'the DID when the subject author is someone else',
      entry: appeal({
        post: postView(POST_URI, { did: BOB, handle: 'bob.test' }),
      }),
      shown: ALICE,
      notShown: '@bob.test',
    },
  ])(
    'B12: names the appellant as $name, quotes the reason and shows no report count',
    async ({ entry, shown, notShown }) => {
      await render({ reports: [entry] })

      const text = textOf(onlyAppealRow())
      expect(text).toContain(appellantLine(shown))
      expect(text).not.toContain(appellantLine(notShown))
      expect(text).toContain(APPEAL_REASON)
      expect(text, 'no report count on an appeal row').not.toContain(
        '0 reports',
      )
    },
  )
})
