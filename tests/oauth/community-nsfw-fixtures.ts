/**
 * Shared real-stack setup for the community nsfw specs: account files, the
 * en.json reader, OAuth sign-in, XRPC through the web proxy, and the post,
 * mark and queue helpers. Not a spec; Playwright does not collect it.
 */
import { readFile } from 'node:fs/promises'
import { expect, type Browser, type Page } from '@playwright/test'

export type LocalAccount = { handle: string; password: string; did: string }
export type StrongRef = { uri: string; cid: string }

// Generous timeouts for real-stack OAuth, Jetstream indexing, and polling.
export const ADMISSION_TIMEOUT = 60_000
export const STEP_TIMEOUT = 30_000
// Polls stay sparse: every request from both browsers and the SSR server
// shares the local backend's per-IP rate limit (100 a minute).
export const POLL_INTERVALS = [5_000, 10_000]

export const NSID = {
  getCommunity: 'social.coves.community.get',
  createPost: 'social.coves.community.post.create',
  getPosts: 'social.coves.community.post.get',
  getCommunityState: 'social.coves.moderation.getCommunityState',
  labelContent: 'social.coves.community.labelContent',
  appealContentLabel: 'social.coves.community.appealContentLabel',
  listReports: 'social.coves.community.listReports',
  denyAppeal: 'social.coves.community.denyAppeal',
  retractContentLabel: 'social.coves.community.retractContentLabel',
  createComment: 'social.coves.community.comment.create',
  getComments: 'social.coves.community.comment.getComments',
} as const

export function isRecord(data: unknown): data is Record<string, unknown> {
  return !!data && typeof data === 'object' && !Array.isArray(data)
}

export function hasStrings<K extends string>(
  data: unknown,
  keys: readonly K[],
): data is Record<string, unknown> & Record<K, string> {
  return isRecord(data) && keys.every((key) => typeof data[key] === 'string')
}

function stringArray(data: unknown): string[] {
  return Array.isArray(data)
    ? data.filter((item): item is string => typeof item === 'string')
    : []
}

/**
 * The en.json value for a dotted key. Throws when the key is missing or not a
 * plain string, so a renamed or absent label fails the spec instead of
 * matching nothing.
 */
let english: unknown
export async function enString(key: string): Promise<string> {
  english ??= JSON.parse(
    await readFile(
      new URL('../../src/lib/app/state/i18n/en.json', import.meta.url),
      'utf8',
    ),
  )
  const value = key
    .split('.')
    .reduce<unknown>(
      (node, part) => (isRecord(node) ? node[part] : undefined),
      english,
    )
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`en.json has no string at ${key}.`)
  }
  return value
}

async function readAccountFile(
  variable: 'OAUTH_TEST_ACCOUNT_FILE' | 'OAUTH_SECOND_ACCOUNT_FILE',
): Promise<unknown> {
  const file = process.env[variable]
  if (!file) {
    throw new Error(
      `Set ${variable} to a private local account file from the coves dev seed; see docs/QA_LOOP.md.`,
    )
  }
  try {
    return JSON.parse(await readFile(file, 'utf8'))
  } catch {
    throw new Error(`Could not read the private account file in ${variable}.`)
  }
}

/** B, the moderator: the seed's mari. */
export async function accountB(): Promise<LocalAccount> {
  const data = await readAccountFile('OAUTH_TEST_ACCOUNT_FILE')
  if (!hasStrings(data, ['handle', 'password', 'did'])) {
    throw new Error(
      'OAUTH_TEST_ACCOUNT_FILE must contain handle, password, and did strings.',
    )
  }
  return { handle: data.handle, password: data.password, did: data.did }
}

/** A, the author and appellant: a fresh dev-seed fixture post actor. */
export async function accountA(): Promise<{
  account: LocalAccount
  run: string
}> {
  const data = await readAccountFile('OAUTH_SECOND_ACCOUNT_FILE')
  const actor = isRecord(data) ? data.actor : undefined
  if (
    !hasStrings(actor, ['handle', 'password', 'did']) ||
    !hasStrings(data, ['run'])
  ) {
    throw new Error(
      'OAUTH_SECOND_ACCOUNT_FILE must be a dev-seed fixture post success file with run and actor.{handle, password, did}.',
    )
  }
  return {
    account: { handle: actor.handle, password: actor.password, did: actor.did },
    run: data.run,
  }
}

export function moderationCommunity(): string {
  const community = process.env.OAUTH_MODERATION_COMMUNITY
  if (!community) {
    throw new Error(
      'Set OAUTH_MODERATION_COMMUNITY to the handle of a community the OAUTH_TEST_ACCOUNT_FILE account owns or moderates.',
    )
  }
  return community
}

export async function openHydrated(page: Page, path: string) {
  try {
    await page.goto(path)
    await page.waitForLoadState('networkidle')
  } catch {
    throw new Error(
      'Local web app unavailable or did not hydrate; start the frontend/backend pair and configure OAUTH_WEB_BASE_URL.',
    )
  }
}

async function reachConsent(page: Page, account: LocalAccount) {
  // Catch provider automation errors: Playwright's call log can print filled
  // credentials and callback URLs, which must never become test artifacts.
  try {
    await page.getByLabel('Handle', { exact: true }).fill(account.handle)
    await page
      .getByRole('button', { name: 'Continue to log in', exact: true })
      .click()
    await page.locator('input[name="password"]').waitFor()
    const configuredProvider = new URL(
      process.env.PDS_URL ?? 'http://localhost:3001',
    )
    const provider = new URL(new URL(page.url()).origin)
    const localAliases = new Set(['localhost', '127.0.0.1'])
    if (
      provider.port !== configuredProvider.port ||
      !(
        provider.hostname === configuredProvider.hostname ||
        (localAliases.has(provider.hostname) &&
          localAliases.has(configuredProvider.hostname))
      )
    ) {
      throw new Error('Unexpected provider origin')
    }
    await page.locator('input[name="password"]').fill(account.password)
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
    await page.getByRole('button', { name: 'Authorize', exact: true }).click()
  } catch {
    throw new Error(
      'Local PDS login did not reach consent; verify the account, configured PDS/PLC, and the OAuth rate limit.',
    )
  }
}

/**
 * Signs one fresh browser context in through the web app's Log in link and the
 * real local provider, then returns to the configured web origin.
 */
export async function signIn(
  browser: Browser,
  baseURL: string,
  account: LocalAccount,
): Promise<Page> {
  const context = await browser.newContext({ baseURL })
  context.setDefaultTimeout(STEP_TIMEOUT)
  const page = await context.newPage()
  await openHydrated(page, '/')
  await page.getByRole('link', { name: 'Log in', exact: true }).first().click()
  await expect
    .poll(() => new URL(page.url()).pathname, { timeout: STEP_TIMEOUT })
    .toBe('/login')
  await reachConsent(page, account)
  // Compare a boolean so a timeout on the provider cannot print its OAuth URL.
  await expect
    .poll(
      () => {
        const url = new URL(page.url())
        return url.port === '8080' && url.pathname === '/'
      },
      {
        timeout: STEP_TIMEOUT,
        intervals: [100],
        message: 'OAuth must return to the backend public origin',
      },
    )
    .toBe(true)
  await openHydrated(page, '/')
  const me = await page.request.get('/api/me').catch(() => {
    // Playwright request errors can include the authenticated Cookie header.
    throw new Error(
      'Could not verify the browser session with the local backend.',
    )
  })
  expect(me.status(), 'Web origin must carry an authenticated session').toBe(
    200,
  )
  const body: unknown = await me.json().catch(() => {
    throw new Error('Local backend returned an unreadable session response.')
  })
  // Compare booleans so a failed assertion never prints local account identity.
  expect(
    hasStrings(body, ['did']) && body.did === account.did,
    'Session must belong to the consenting local account',
  ).toBe(true)
  return page
}

/**
 * One XRPC call through the web app's own proxy from the signed-in page, as
 * the app makes it: the session cookie authenticates, and a POST carries the
 * page's Origin. Returns the status and parsed body; no headers are read.
 */
export async function xrpc(
  page: Page,
  nsid: string,
  options:
    | { query: Record<string, string | string[]> }
    | { input: Record<string, unknown> },
): Promise<{ status: number; body: unknown }> {
  return page.evaluate(
    async ({ nsid, options }) => {
      let response: Response
      if ('query' in options) {
        const params = new URLSearchParams()
        for (const [key, value] of Object.entries(options.query)) {
          for (const item of Array.isArray(value) ? value : [value]) {
            params.append(key, item)
          }
        }
        response = await fetch(`/api/proxy/xrpc/${nsid}?${params}`)
      } else {
        response = await fetch(`/api/proxy/xrpc/${nsid}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(options.input),
        })
      }
      const text = await response.text()
      let body: unknown = undefined
      try {
        body = text ? JSON.parse(text) : undefined
      } catch {
        body = undefined
      }
      return { status: response.status, body }
    },
    { nsid, options },
  )
}

/** An XRPC call that must return 200; the failure names the call and status. */
export async function xrpcOk(
  page: Page,
  nsid: string,
  options: Parameters<typeof xrpc>[2],
  what: string,
): Promise<unknown> {
  const { status, body } = await xrpc(page, nsid, options)
  const error = isRecord(body) ? body.error : undefined
  expect(
    status,
    `${what} (${nsid}) must succeed${typeof error === 'string' ? `; got ${error}` : ''}`,
  ).toBe(200)
  return body
}

/**
 * The community's DID and its served name and origin (undefined when the view
 * has none), after confirming B holds a role there.
 */
export async function moderatedCommunity(
  page: Page,
  community: string,
): Promise<{
  did: string
  name: string | undefined
  origin: string | undefined
}> {
  const { status, body } = await xrpc(page, NSID.getCommunity, {
    query: { community },
  })
  if (status !== 200 || !hasStrings(body, ['did'])) {
    throw new Error(
      `OAUTH_MODERATION_COMMUNITY does not resolve to a community on the local stack (status ${status}).`,
    )
  }
  const actions = stringArray(
    isRecord(body.viewer) ? body.viewer.communityModeration : undefined,
  )
  // Moderators and owners both may ban; a viewer with no role has no actions.
  if (!actions.includes('ban-account')) {
    throw new Error(
      'The OAUTH_TEST_ACCOUNT_FILE account holds no role in OAUTH_MODERATION_COMMUNITY: viewer.communityModeration lacks ban-account.',
    )
  }
  return {
    did: body.did,
    name: typeof body.name === 'string' ? body.name : undefined,
    origin: typeof body.origin === 'string' ? body.origin : undefined,
  }
}

/** A's post in the community, created through the API; returns its URI. */
export async function createPost(
  page: Page,
  communityDid: string,
  title: string,
  content: string,
): Promise<string> {
  const body = await xrpcOk(
    page,
    NSID.createPost,
    { input: { community: communityDid, title, content } },
    `Creating "${title}"`,
  )
  if (!hasStrings(body, ['uri', 'cid'])) {
    throw new Error('createPost returned no uri and cid.')
  }
  return body.uri
}

/** The post view the page's viewer is served, or undefined when none. */
export async function postView(
  page: Page,
  uri: string,
): Promise<Record<string, unknown> | undefined> {
  const body = await xrpcOk(
    page,
    NSID.getPosts,
    { query: { uris: [uri] } },
    'Reading a post',
  )
  const posts = isRecord(body) && Array.isArray(body.posts) ? body.posts : []
  const view: unknown = posts[0]
  return hasStrings(view, ['uri', 'cid']) && view.uri === uri ? view : undefined
}

function viewerActions(view: Record<string, unknown>): string[] {
  return stringArray(
    isRecord(view.viewer) ? view.viewer.communityModeration : undefined,
  )
}

/**
 * Polls until B is served the post with `label` among its community actions,
 * and returns the strongRef B viewed. Fails when the post never indexes or B
 * is never offered `label` on it.
 */
export async function viewedMarkableRef(
  page: Page,
  uri: string,
): Promise<StrongRef> {
  let ref: StrongRef | undefined
  await expect(async () => {
    const view = await postView(page, uri)
    expect(view, 'The post must be indexed and served to B').toBeDefined()
    if (!view) return
    expect(
      viewerActions(view),
      'B must be offered label on the post (viewer.communityModeration)',
    ).toContain('label')
    ref = { uri: String(view.uri), cid: String(view.cid) }
  }).toPass({ timeout: ADMISSION_TIMEOUT, intervals: POLL_INTERVALS })
  if (!ref) throw new Error('No markable post view was served to B.')
  return ref
}

/** The record key of an AT-URI: its last path segment. */
export function recordKey(uri: string): string {
  const match = /^at:\/\/[^/]+\/[^/]+\/([^/]+)$/.exec(uri)
  if (!match?.[1]) throw new Error(`${uri} is not an AT-URI.`)
  return match[1]
}

/** A top-level comment on the post `root`, created through the API. */
export async function createComment(
  page: Page,
  root: StrongRef,
  content: string,
): Promise<StrongRef> {
  const body = await xrpcOk(
    page,
    NSID.createComment,
    { input: { reply: { root, parent: root }, content } },
    'Creating a comment',
  )
  if (!hasStrings(body, ['uri', 'cid'])) {
    throw new Error('createComment returned no uri and cid.')
  }
  return { uri: body.uri, cid: body.cid }
}

/**
 * The comment view the page's viewer is served, or undefined while the
 * backend has not indexed it yet (404 ParentNotFound). Any other failure
 * throws.
 */
export async function commentView(
  page: Page,
  postUri: string,
  commentUri: string,
): Promise<Record<string, unknown> | undefined> {
  const { status, body } = await xrpc(page, NSID.getComments, {
    query: { post: postUri, parentRkey: recordKey(commentUri), depth: '0' },
  })
  if (status === 404) return undefined
  if (status !== 200) {
    const error = isRecord(body) ? body.error : undefined
    throw new Error(
      `Reading a comment (${NSID.getComments}) failed with ${status}${typeof error === 'string' ? `; got ${error}` : ''}.`,
    )
  }
  const comments =
    isRecord(body) && Array.isArray(body.comments) ? body.comments : []
  const thread: unknown = comments[0]
  const view = isRecord(thread) ? thread.comment : undefined
  return hasStrings(view, ['uri', 'cid']) && view.uri === commentUri
    ? view
    : undefined
}

/**
 * Polls until B is served the comment with `label` among its community
 * actions. Fails when the comment never indexes or B is never offered
 * `label` on it.
 */
export async function viewedMarkableComment(
  page: Page,
  postUri: string,
  commentUri: string,
): Promise<void> {
  await expect(async () => {
    const view = await commentView(page, postUri, commentUri)
    expect(view, 'The comment must be indexed and served to B').toBeDefined()
    if (!view) return
    expect(
      viewerActions(view),
      'B must be offered label on the comment (viewer.communityModeration)',
    ).toContain('label')
  }).toPass({ timeout: ADMISSION_TIMEOUT, intervals: POLL_INTERVALS })
}

async function subjectVersion(page: Page, uri: string): Promise<number> {
  const body = await xrpcOk(
    page,
    NSID.getCommunityState,
    { query: { subject: uri } },
    'Reading the subject community state',
  )
  const version = isRecord(body) ? body.version : undefined
  if (typeof version !== 'number') {
    throw new Error('getCommunityState returned no version.')
  }
  return version
}

/**
 * B marks the viewed version of the post nsfw for the community; returns the
 * logged moderation action's ID.
 */
export async function markNsfw(
  page: Page,
  ref: StrongRef,
  idempotencyKey: string,
): Promise<string> {
  const body = await xrpcOk(
    page,
    NSID.labelContent,
    {
      input: {
        subject: ref.uri,
        cid: ref.cid,
        labelValue: 'nsfw',
        expectedVersion: await subjectVersion(page, ref.uri),
        idempotencyKey,
      },
    },
    'Marking a post nsfw',
  )
  expect(
    isRecord(body) && body.alreadyApplied === false,
    'The mark must be newly applied',
  ).toBe(true)
  if (!hasStrings(body, ['actionId'])) {
    throw new Error('labelContent returned no actionId for a new mark.')
  }
  return body.actionId
}

/**
 * B removes the community's nsfw mark from the post or comment through the
 * community API; returns the logged moderation action's ID.
 */
export async function retractNsfw(
  page: Page,
  uri: string,
  idempotencyKey: string,
): Promise<string> {
  const body = await xrpcOk(
    page,
    NSID.retractContentLabel,
    {
      input: {
        subject: uri,
        labelValue: 'nsfw',
        expectedVersion: await subjectVersion(page, uri),
        idempotencyKey,
      },
    },
    'Removing the community nsfw mark',
  )
  expect(
    isRecord(body) && body.alreadyApplied === false,
    'The mark removal must be newly applied',
  ).toBe(true)
  if (!hasStrings(body, ['actionId'])) {
    throw new Error('retractContentLabel returned no actionId for a removal.')
  }
  return body.actionId
}

/** A appeals the community mark on the post's current version; returns the appeal id. */
export async function appealCommunityMark(
  page: Page,
  uri: string,
  reason: string,
): Promise<string> {
  const view = await postView(page, uri)
  if (!view) throw new Error('The appellant is not served its own post.')
  const body = await xrpcOk(
    page,
    NSID.appealContentLabel,
    {
      input: {
        subject: { uri, cid: String(view.cid) },
        reason,
      },
    },
    'Appealing the community mark',
  )
  if (!hasStrings(body, ['appealId'])) {
    throw new Error('appealContentLabel returned no appealId.')
  }
  return body.appealId
}

/** B denies the community appeal `appealId`. */
export async function denyCommunityAppeal(
  page: Page,
  appealId: string,
  idempotencyKey: string,
) {
  await xrpcOk(
    page,
    NSID.denyAppeal,
    { input: { appealId, idempotencyKey } },
    'Denying the community appeal',
  )
}

export type AppealEntry = {
  subject: string
  appealId: string
  appellant: string
  reason: string | undefined
}

/** The open appeal entries on the first page of the community's queue. */
export async function listedAppeals(
  page: Page,
  communityDid: string,
): Promise<AppealEntry[]> {
  const body = await xrpcOk(
    page,
    NSID.listReports,
    { query: { community: communityDid, limit: '100' } },
    'Listing the community queue',
  )
  if (!isRecord(body) || !Array.isArray(body.reports)) {
    throw new Error('listReports returned no reports array.')
  }
  return body.reports.flatMap((entry: unknown): AppealEntry[] => {
    if (!isRecord(entry) || entry.entryType !== 'appeal') return []
    const appealView = entry.appeal
    if (
      typeof entry.subject !== 'string' ||
      !hasStrings(appealView, ['appealId', 'appellant'])
    ) {
      return []
    }
    return [
      {
        subject: entry.subject,
        appealId: appealView.appealId,
        appellant: appealView.appellant,
        reason:
          typeof appealView.reason === 'string' ? appealView.reason : undefined,
      },
    ]
  })
}

/** Community-scoped sources on a post or comment view's effective nsfw content label. */
export function communityNsfwSources(view: Record<string, unknown>): unknown[] {
  const moderation = isRecord(view.moderation) ? view.moderation : undefined
  const labels = Array.isArray(moderation?.contentLabels)
    ? moderation.contentLabels
    : []
  return labels.flatMap((label: unknown) => {
    if (!isRecord(label) || label.value !== 'nsfw') return []
    const sources = Array.isArray(label.sources) ? label.sources : []
    return sources.filter(
      (source: unknown) =>
        isRecord(source) &&
        isRecord(source.scope) &&
        source.scope.kind === 'community',
    )
  })
}
