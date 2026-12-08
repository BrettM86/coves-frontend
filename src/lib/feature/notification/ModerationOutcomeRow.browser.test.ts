// @vitest-environment jsdom
import {
  afterAll,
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
  ListNotificationsResponse,
  NotificationSubject,
} from '$lib/api/coves/types'
import type { DID, Handle } from '$lib/types/atproto'
import english from '$lib/app/state/i18n/en.json'
import { loadTranslations, locale } from '$lib/app/state/i18n'
import { settings } from '$lib/app/state/settings.svelte'
import { XrpcError } from '$lib/api/coves/xrpc'
import { accessibleName } from './notification-test-harness'
import {
  notificationIdentity,
  parseNotificationRows,
  type ModerationOutcomeNotificationRow,
} from './rows'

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
  page: {
    state,
    url: new URL('http://localhost/notifications'),
    route: { id: '/notifications' },
  },
}))
vi.mock('$app/navigation', () => ({
  goto: vi.fn().mockResolvedValue(undefined),
  invalidateAll: vi.fn().mockResolvedValue(undefined),
  pushState: (_url: string, next: typeof state) => Object.assign(state, next),
  replaceState: (_url: string, next: typeof state) =>
    Object.assign(state, next),
}))
const createReport = vi.hoisted(() => vi.fn<CovesClient['createReport']>())
const appealCommunityContentLabel = vi.hoisted(() =>
  vi.fn<CovesClient['appealCommunityContentLabel']>(),
)
vi.mock('$lib/api/client.svelte', () => ({
  coves: () => ({ createReport, appealCommunityContentLabel }),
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

// ---------------------------------------------------------------------------
// Copy: the row sentences are fixed by the plan; the appeal dialog wording is
// read from the real en dictionary, as LabelAttribution's tests do.
// ---------------------------------------------------------------------------

const appealCopy = english.moderation.labelAttribution.appeal

const LABELED_POST = 'Coves moderation labeled your post NSFW.'
const LABELED_COMMENT = 'Coves moderation labeled your comment NSFW.'
const GRANTED_POST =
  'Your appeal was granted. The NSFW label was removed from your post.'
const GRANTED_COMMENT =
  'Your appeal was granted. The NSFW label was removed from your comment.'
const DENIED_POST = 'Your appeal was denied. The NSFW label stays on your post.'
const DENIED_COMMENT =
  'Your appeal was denied. The NSFW label stays on your comment.'
const APPEAL = 'Appeal'

// ---------------------------------------------------------------------------
// Fixtures: contract-shaped rows. A post subject has no rootPost, author or
// record; a comment subject has its thread as rootPost, whose cid differs
// from the subject's (the labelled) cid.
// ---------------------------------------------------------------------------

/** Pinned "now"; each row was sorted 3 h before. */
const now = '2026-11-30T12:00:00.000Z'
const threeHoursAgo = '2026-11-30T09:00:00.000Z'

const viewerDid = 'did:plc:viewer7f3kq2' as DID

const gardening: CommunityRef = {
  did: 'did:plc:gardening' as DID,
  handle: 'c-gardening.local.coves.dev' as Handle,
  name: 'gardening',
}

const postSubjectUri =
  `at://${viewerDid}/social.coves.community.post/3kpostbeach1` as AtUri
const postSubjectCid = 'bafyreiblabeledpost1' as CID
const postPreview = 'Beach day with friends'
const postHref =
  '/c/did:plc:viewer7f3kq2/post/did:plc:viewer7f3kq2/3kpostbeach1'

const commentSubjectUri =
  `at://${viewerDid}/social.coves.community.comment/3kcommentsun1` as AtUri
const commentSubjectCid = 'bafyreiblabeledcomment1' as CID
const commentPreview = 'Sunburn photo from the pier'
const threadUri =
  'at://did:plc:opsun1/social.coves.community.post/3kthreadsun1' as AtUri
const threadCid = 'bafyreibthreadsun1' as CID
const commentHref =
  '/c/gardening.local.coves.dev/post/did:plc:opsun1/3kthreadsun1/comment/did:plc:viewer7f3kq2/3kcommentsun1'

const thumbnailUrl = 'https://cdn.coves.social/thumb/beach.jpg'
const thumbnailAlt = 'Three people on a beach'

const nsfwSelfLabels = {
  $type: 'com.atproto.label.defs#selfLabels',
  values: [{ val: 'nsfw' }],
}

type Kind = 'post' | 'comment'
type Outcome =
  | { reason: 'contentLabeled' }
  | { reason: 'appealResolved'; appealOutcome: 'granted' | 'denied' }

const labeled: Outcome = { reason: 'contentLabeled' }
const granted: Outcome = { reason: 'appealResolved', appealOutcome: 'granted' }
const denied: Outcome = { reason: 'appealResolved', appealOutcome: 'denied' }

function moderationRow(
  kind: Kind,
  outcome: Outcome,
  subject: Partial<NotificationSubject> = {},
  rootLabels?: unknown,
): ModerationOutcomeNotificationRow {
  const base = {
    sortAt: threeHoursAgo,
    isRead: false,
    ...outcome,
  }
  if (kind === 'post') {
    return {
      ...base,
      subject: {
        uri: postSubjectUri,
        cid: postSubjectCid,
        preview: postPreview,
        thumbnail: thumbnailUrl,
        thumbnailAlt,
        ...subject,
      },
    } as unknown as ModerationOutcomeNotificationRow
  }
  return {
    ...base,
    rootPost: {
      uri: threadUri,
      cid: threadCid,
      title: 'Pier sunsets',
      community: gardening,
      ...(rootLabels === undefined ? {} : { labels: rootLabels }),
    },
    subject: {
      uri: commentSubjectUri,
      cid: commentSubjectCid,
      preview: commentPreview,
      thumbnail: thumbnailUrl,
      thumbnailAlt,
      ...subject,
    },
  } as unknown as ModerationOutcomeNotificationRow
}

// ---------------------------------------------------------------------------
// Mounting
// ---------------------------------------------------------------------------

let target: HTMLDivElement
let client: typeof import('svelte')
let ModerationOutcomeRow: typeof import('./ModerationOutcomeRow.svelte').default
let mounted: ReturnType<(typeof import('svelte'))['mount']> | undefined

/** The setting's value at import (its default comes from env). */
const initialNsfwBlur = settings.nsfwBlur

beforeAll(async () => {
  client = await import('svelte')
  ModerationOutcomeRow = (await import('./ModerationOutcomeRow.svelte')).default
}, 60_000)

beforeEach(async () => {
  localStorage.clear()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(now))
  locale.set('en')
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
  createReport.mockReset().mockResolvedValue({
    id: 1,
    reasonType: 'com.atproto.moderation.defs#reasonAppeal',
    subject: {
      $type: 'com.atproto.repo.strongRef',
      uri: postSubjectUri,
      cid: postSubjectCid,
    },
    reportedBy: viewerDid,
    createdAt: now,
  })
  appealCommunityContentLabel.mockReset().mockResolvedValue({
    appealId: 'appeal-1',
    createdAt: now,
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
  settings.nsfwBlur = initialNsfwBlur
  locale.set('en')
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function mountRow(
  row: ModerationOutcomeNotificationRow,
  revealed = false,
  onreveal: (identity: string) => void = () => {},
  onconceal: (identity: string) => void = () => {},
): void {
  mounted = client.mount(ModerationOutcomeRow, {
    target,
    intro: false,
    props: { row, revealed, onreveal, onconceal },
  })
  client.flushSync()
}

const text = () => target.textContent?.replace(/\s+/g, ' ') ?? ''

function rowLink(href: string): HTMLAnchorElement | null {
  return target.querySelector<HTMLAnchorElement>(`a[href="${href}"]`)
}

function appealButton(): HTMLButtonElement | undefined {
  return [...target.querySelectorAll('button')].find(
    (button) => button.textContent?.trim() === APPEAL,
  )
}

function showButton(): HTMLButtonElement | null {
  return target.querySelector('button[aria-controls]')
}

function thumbnail(): HTMLImageElement | null {
  return target.querySelector<HTMLImageElement>(`img[src="${thumbnailUrl}"]`)
}

function openAppealDialog(): HTMLElement {
  const button = appealButton()
  expect(button, 'Appeal button').toBeDefined()
  button?.click()
  client.flushSync()
  const dialog = document.body.querySelector<HTMLElement>('[role="dialog"]')
  expect(dialog, 'appeal dialog').not.toBeNull()
  if (!dialog) throw new Error('Missing appeal dialog')
  return dialog
}

function typeReason(dialog: HTMLElement, value: string) {
  const field = dialog.querySelector('textarea')
  expect(field, 'appeal reason textarea').not.toBeNull()
  if (!field) throw new Error('Missing reason field')
  field.value = value
  field.dispatchEvent(new Event('input', { bubbles: true }))
  client.flushSync()
}

function submitButton(dialog: HTMLElement): HTMLButtonElement {
  const button = [...dialog.querySelectorAll('button')].find(
    (candidate) => candidate.textContent?.trim() === appealCopy.submit,
  )
  expect(button, 'appeal submit button').toBeDefined()
  if (!button) throw new Error('Missing submit button')
  return button
}

async function settle() {
  for (let round = 0; round < 5; round++) {
    await Promise.resolve()
    await client.tick()
  }
  client.flushSync()
}

// ---------------------------------------------------------------------------
// C3: sentences, link, Appeal
// ---------------------------------------------------------------------------

describe('ModerationOutcomeRow sentence and link', () => {
  it.each<[string, Kind, Outcome, string, string, string]>([
    ['a labelled post', 'post', labeled, LABELED_POST, postHref, postPreview],
    [
      'a labelled comment',
      'comment',
      labeled,
      LABELED_COMMENT,
      commentHref,
      commentPreview,
    ],
    [
      'a granted appeal on a post',
      'post',
      granted,
      GRANTED_POST,
      postHref,
      postPreview,
    ],
    [
      'a granted appeal on a comment',
      'comment',
      granted,
      GRANTED_COMMENT,
      commentHref,
      commentPreview,
    ],
    [
      'a denied appeal on a post',
      'post',
      denied,
      DENIED_POST,
      postHref,
      postPreview,
    ],
    [
      'a denied appeal on a comment',
      'comment',
      denied,
      DENIED_COMMENT,
      commentHref,
      commentPreview,
    ],
  ])(
    'shows the sentence for %s with the subject preview, linked to the subject',
    (_title, kind, outcome, sentence, href, preview) => {
      settings.nsfwBlur = false
      mountRow(moderationRow(kind, outcome))

      expect(text()).toContain(sentence)
      const link = rowLink(href)
      expect(link, `link to ${href}`).not.toBeNull()
      expect(link?.textContent).toContain(preview)
    },
  )

  it('offers an Appeal button outside the row link on a labelled row', () => {
    settings.nsfwBlur = false
    mountRow(moderationRow('post', labeled))

    const button = appealButton()
    expect(button, 'Appeal button').toBeDefined()
    expect(button?.closest('a')).toBeNull()
  })

  it.each<[string, Kind, Outcome]>([
    ['a granted appeal on a post', 'post', granted],
    ['a denied appeal on a post', 'post', denied],
    ['a granted appeal on a comment', 'comment', granted],
    ['a denied appeal on a comment', 'comment', denied],
  ])('offers no Appeal button on %s', (_title, kind, outcome) => {
    settings.nsfwBlur = false
    mountRow(moderationRow(kind, outcome))

    expect(
      target.querySelector('a'),
      'precondition: the row renders its link',
    ).not.toBeNull()
    expect(appealButton()).toBeUndefined()
  })
})

describe('ModerationOutcomeRow Appeal', () => {
  it.each<[string, Kind, AtUri, CID]>([
    ['post', 'post', postSubjectUri, postSubjectCid],
    ['comment', 'comment', commentSubjectUri, commentSubjectCid],
  ])(
    'opens the appeal dialog and appeals the labelled %s at the labelled cid',
    async (_title, kind, uri, cid) => {
      settings.nsfwBlur = false
      mountRow(moderationRow(kind, labeled))

      const dialog = openAppealDialog()
      typeReason(dialog, '  It is a beach photo.  ')
      submitButton(dialog).click()
      await settle()

      expect(createReport).toHaveBeenCalledWith({
        reasonType: 'com.atproto.moderation.defs#reasonAppeal',
        subject: { $type: 'com.atproto.repo.strongRef', uri, cid },
        reason: 'It is a beach photo.',
      })
      expect(dialog.textContent).toContain(appealCopy.submitted)
    },
  )
})

describe('ModerationOutcomeRow Appeal of a community mark', () => {
  /** A community mark on the viewer's `kind`, from gardening at `origin`. */
  function communityMarkRow(
    kind: Kind,
    origin: string | undefined,
  ): ModerationOutcomeNotificationRow {
    return {
      ...moderationRow(kind, labeled),
      labelScope: 'community',
      community: origin === undefined ? gardening : { ...gardening, origin },
    } as unknown as ModerationOutcomeNotificationRow
  }

  it.each<[string, Kind, AtUri, CID]>([
    ['post', 'post', postSubjectUri, postSubjectCid],
    ['comment', 'comment', commentSubjectUri, commentSubjectCid],
  ])(
    'appeals a local community mark on a %s to the community, naming it',
    async (_title, kind, uri, cid) => {
      settings.nsfwBlur = false
      mountRow(communityMarkRow(kind, 'coves.test'))

      const dialog = openAppealDialog()
      typeReason(dialog, '  It is a beach photo.  ')
      submitButton(dialog).click()
      await settle()

      expect(appealCommunityContentLabel).toHaveBeenCalledWith({
        subject: { uri, cid },
        reason: 'It is a beach photo.',
      })
      expect(createReport).not.toHaveBeenCalled()
      expect(dialog.textContent).toContain(
        'Moderators of gardening marked this NSFW.',
      )
    },
  )

  it('appeals a community mark whose hosting is unknown to the community', async () => {
    settings.nsfwBlur = false
    mountRow(communityMarkRow('post', undefined))

    const dialog = openAppealDialog()
    typeReason(dialog, 'It is a beach photo.')
    submitButton(dialog).click()
    await settle()

    expect(appealCommunityContentLabel).toHaveBeenCalledWith({
      subject: { uri: postSubjectUri, cid: postSubjectCid },
      reason: 'It is a beach photo.',
    })
    expect(createReport).not.toHaveBeenCalled()
  })

  it('renders a parsed community mark whose wire origin is not a string, offering Appeal', () => {
    settings.nsfwBlur = false
    const wire = {
      ...communityMarkRow('post', undefined),
      community: { ...gardening, origin: 42 },
    }
    const [row] = parseNotificationRows({
      notifications: [wire],
    } as unknown as ListNotificationsResponse)
    expect(row, 'precondition: the row is kept').toBeDefined()

    mountRow(row as ModerationOutcomeNotificationRow)

    expect(text()).toContain('marked your post NSFW')
    expect(appealButton(), 'Appeal button').toBeDefined()
  })

  it('offers no Appeal on a community mark from a remote community', () => {
    settings.nsfwBlur = false
    mountRow(communityMarkRow('post', 'other.example'))

    expect(
      target.querySelector('a'),
      'precondition: the row renders its link',
    ).not.toBeNull()
    expect(appealButton()).toBeUndefined()
  })
})

describe('ModerationOutcomeRow Appeal after the subject was edited', () => {
  const EDITED_SINCE_LABEL =
    'This was edited after it was labeled. Open it to appeal the current version.'

  it.each<[string, Kind, string]>([
    ['post', 'post', postHref],
    ['comment', 'comment', commentHref],
  ])(
    'answers SubjectChanged on a %s with the edited message and a link to it',
    async (_title, kind, href) => {
      settings.nsfwBlur = false
      createReport
        .mockReset()
        .mockRejectedValue(new XrpcError(400, 'SubjectChanged', 'changed'))
      mountRow(moderationRow(kind, labeled))

      const dialog = openAppealDialog()
      submitButton(dialog).click()
      await settle()

      expect(dialog.textContent?.replace(/\s+/g, ' ')).toContain(
        EDITED_SINCE_LABEL,
      )
      expect(dialog.textContent).not.toContain(appealCopy.errors.SubjectChanged)
      expect(
        dialog.querySelector(`a[href="${href}"]`),
        `link to ${href} inside the dialog`,
      ).not.toBeNull()
    },
  )
})

// ---------------------------------------------------------------------------
// C4: concealment and status placeholders
// ---------------------------------------------------------------------------

describe('ModerationOutcomeRow concealment', () => {
  it.each<[string, Kind, Outcome, string, string]>([
    ['a labelled post', 'post', labeled, postPreview, postHref],
    ['a labelled comment', 'comment', labeled, commentPreview, commentHref],
    ['a denied appeal on a post', 'post', denied, postPreview, postHref],
    [
      'a denied appeal on a comment',
      'comment',
      denied,
      commentPreview,
      commentHref,
    ],
  ])(
    'conceals the preview and thumbnail of %s under the blur setting, though the subject has no self-label',
    (_title, kind, outcome, preview, href) => {
      settings.nsfwBlur = true
      mountRow(moderationRow(kind, outcome))

      expect(showButton(), 'Show button').not.toBeNull()
      expect(showButton()?.getAttribute('aria-expanded')).toBe('false')
      expect(target.innerHTML).not.toContain(preview)
      expect(target.innerHTML).not.toContain(thumbnailUrl)
      expect(target.innerHTML).not.toContain(thumbnailAlt)
      const link = rowLink(href)
      expect(link, `link to ${href}`).not.toBeNull()
      if (link) expect(accessibleName(link)).not.toContain(preview)
    },
  )

  it('asks the list to reveal the row by its identity and stays concealed until revealed', () => {
    settings.nsfwBlur = true
    const row = moderationRow('post', labeled)
    const onreveal = vi.fn<(identity: string) => void>()
    mountRow(row, false, onreveal)

    showButton()?.click()
    client.flushSync()

    expect(onreveal).toHaveBeenCalledWith(notificationIdentity(row))
    expect(target.innerHTML).not.toContain(postPreview)
  })

  it('asks the list to conceal a revealed row by its identity, and not to reveal it', () => {
    settings.nsfwBlur = true
    const row = moderationRow('post', labeled)
    const onreveal = vi.fn<(identity: string) => void>()
    const onconceal = vi.fn<(identity: string) => void>()
    mountRow(row, true, onreveal, onconceal)

    showButton()?.click()
    client.flushSync()

    expect(onconceal).toHaveBeenCalledTimes(1)
    expect(onconceal).toHaveBeenCalledWith(notificationIdentity(row))
    expect(onreveal).not.toHaveBeenCalled()
  })

  it.each<[string, Outcome]>([
    ['a labelled row', labeled],
    ['a denied row', denied],
  ])(
    'shows the preview and thumbnail of %s once the list reveals it',
    (_title, outcome) => {
      settings.nsfwBlur = true
      mountRow(moderationRow('post', outcome), true)

      expect(text()).toContain(postPreview)
      expect(thumbnail()?.getAttribute('alt')).toBe(thumbnailAlt)
      expect(showButton()?.getAttribute('aria-expanded')).toBe('true')
    },
  )

  it.each<[string, Outcome]>([
    ['a labelled row', labeled],
    ['a denied row', denied],
  ])(
    'shows the preview and thumbnail of %s and no Show button with the blur setting off',
    (_title, outcome) => {
      settings.nsfwBlur = false
      mountRow(moderationRow('post', outcome))

      expect(text()).toContain(postPreview)
      expect(thumbnail()).not.toBeNull()
      expect(showButton()).toBeNull()
    },
  )

  it('shows a granted row whose subject has no nsfw self-label under the blur setting', () => {
    settings.nsfwBlur = true
    mountRow(moderationRow('post', granted))

    expect(text()).toContain(postPreview)
    expect(thumbnail()).not.toBeNull()
    expect(showButton()).toBeNull()
  })

  it('conceals a granted row whose subject self-labels nsfw under the blur setting', () => {
    settings.nsfwBlur = true
    mountRow(moderationRow('post', granted, { labels: nsfwSelfLabels }))

    expect(showButton(), 'Show button').not.toBeNull()
    expect(target.innerHTML).not.toContain(postPreview)
    expect(target.innerHTML).not.toContain(thumbnailUrl)
  })

  it('shows a granted comment whose thread post self-labels nsfw but the comment does not', () => {
    settings.nsfwBlur = true
    mountRow(moderationRow('comment', granted, {}, nsfwSelfLabels))

    expect(text()).toContain(commentPreview)
    expect(thumbnail()).not.toBeNull()
    expect(showButton()).toBeNull()
  })
})

describe('ModerationOutcomeRow subject status', () => {
  it.each<[string, string, string]>([
    ['deleted', 'deleted', '[Deleted by user]'],
    [
      'removed by a moderator',
      'removedByModerator',
      '[Removed by community moderator]',
    ],
    [
      'removed by a server admin',
      'removedByServerAdmin',
      '[Removed by server admin]',
    ],
  ])(
    'shows the placeholder and no Appeal button for a labelled subject %s',
    (_title, status, placeholder) => {
      settings.nsfwBlur = false
      mountRow(moderationRow('post', labeled, { status }))

      expect(text()).toContain(LABELED_POST)
      expect(text()).toContain(placeholder)
      expect(text()).not.toContain(postPreview)
      expect(appealButton()).toBeUndefined()
    },
  )
})

// ---------------------------------------------------------------------------
// B6: communityBanned, communityUnbanned, contentRemoved and contentRestored.
// Wire shapes match rows.test.ts: a ban row has no subject key at all (the
// real listNotifications sends none) and no rootPost; a removal
// row carries its community and removalScope. A row draws at most one box,
// `[data-part="preview-quote"]`, and only for the viewer's own comment. A ban
// or removal reason is one inline `[data-part="reason"]` line that starts
// with a decorative MessageSquare icon. Every row here carries a moderator,
// and no sentence names them.
// ---------------------------------------------------------------------------

const moderator = {
  did: 'did:plc:moderator9',
  handle: 'mod.example',
  displayName: 'Moderator',
}
const communityHref = '/c/gardening.local.coves.dev'
const removedPostHref =
  '/c/gardening.local.coves.dev/post/did:plc:viewer7f3kq2/3kpostbeach1'
const banExpiresAt = '2027-01-05T12:00:00.000Z'
const banReason = 'Repeated spam links'
const removalReason = 'Selling followers'
const instanceSpamToken = 'social.coves.moderation.defs#reasonSpam'

const BANNED_UNTIL =
  'You have been banned from !gardening@local.coves.dev until Jan 5, 2027.'
const BANNED = 'You have been banned from !gardening@local.coves.dev.'
const UNBANNED = 'You have been unbanned from !gardening@local.coves.dev.'
const REMOVED_POST =
  'Your post “Beach day with friends” was removed from !gardening@local.coves.dev.'
const REMOVED_POST_CONCEALED =
  'Your post was removed from !gardening@local.coves.dev.'
const REMOVED_COMMENT =
  'Your comment was removed from !gardening@local.coves.dev.'
const INSTANCE_REMOVED_POST =
  'Your post “Beach day with friends” was removed by Coves admins.'
const RESTORED_COMMENT =
  '!gardening@local.coves.dev lifted its removal of your comment.'
const MODERATOR_PLACEHOLDER = '[Removed by community moderator]'

function banRow(
  reason: 'communityBanned' | 'communityUnbanned',
  extra: Record<string, unknown> = {},
): ModerationOutcomeNotificationRow {
  return {
    reason,
    sortAt: threeHoursAgo,
    isRead: false,
    community: gardening,
    ...extra,
  } as unknown as ModerationOutcomeNotificationRow
}

/** A community-scope removal or restore of the viewer's post or comment. */
function removalRow(
  kind: Kind,
  reason: 'contentRemoved' | 'contentRestored',
  extra: Record<string, unknown> = {},
  subject: Partial<NotificationSubject> = {},
): ModerationOutcomeNotificationRow {
  return {
    ...moderationRow(kind, labeled, subject),
    reason,
    community: gardening,
    removalScope: 'community',
    moderator,
    ...extra,
  } as unknown as ModerationOutcomeNotificationRow
}

/** Withheld content (doxing, illegal content): no preview or thumbnail. */
function withheld(
  row: ModerationOutcomeNotificationRow,
): ModerationOutcomeNotificationRow {
  delete row.subject.preview
  delete row.subject.thumbnail
  delete row.subject.thumbnailAlt
  return row
}

const quoteBlocks = () => [
  ...target.querySelectorAll<HTMLElement>('[data-part$="quote"]'),
]
const normalized = (element: Element) =>
  element.textContent?.replace(/\s+/g, ' ').trim()
const reasonLines = () => [
  ...target.querySelectorAll<HTMLElement>('[data-part="reason"]'),
]
const reasonBoxes = () => [
  ...target.querySelectorAll<HTMLElement>('[data-part="reason-quote"]'),
]
const previewBoxes = () => [
  ...target.querySelectorAll<HTMLElement>('[data-part="preview-quote"]'),
]

/**
 * The row has exactly one reason line, reading `expected`, whose first child
 * is the decorative MessageSquare icon, and no boxed reason.
 */
function expectReasonLine(expected: string) {
  const lines = reasonLines()
  expect(lines.map(normalized)).toEqual([expected])
  const icon = lines[0]?.firstElementChild
  expect(icon?.tagName.toLowerCase(), 'reason icon').toBe('svg')
  expect(icon?.getAttribute('aria-hidden')).toBe('true')
  expect(icon?.classList.contains('lucide-message-square')).toBe(true)
  expect(reasonBoxes()).toEqual([])
}

describe('ModerationOutcomeRow bans', () => {
  // The ban-until date is the viewer's local day: pin the zone, as
  // rows.test.ts does. The instant is 12:00Z.
  const originalTimeZone = process.env.TZ
  beforeAll(() => {
    process.env.TZ = 'UTC'
  })
  afterAll(() => {
    if (originalTimeZone === undefined) delete process.env.TZ
    else process.env.TZ = originalTimeZone
  })

  it('B5: shows the ban sentence and the ban reason as one quoted reason line, with no box, linked to the community', () => {
    mountRow(banRow('communityBanned', { moderator, banExpiresAt, banReason }))

    expect(text()).toContain(BANNED_UNTIL)
    expectReasonLine('“Repeated spam links”')
    expect(quoteBlocks()).toEqual([])
    expect(rowLink(communityHref), `link to ${communityHref}`).not.toBeNull()
  })

  it('B5: shows no reason line and no box on a ban without a reason', () => {
    mountRow(banRow('communityBanned', { moderator }))

    expect(text()).toContain(BANNED)
    expect(reasonLines()).toEqual([])
    expect(quoteBlocks()).toEqual([])
  })

  it('B6: writes the ban-until date in the new locale when the locale changes', async () => {
    mountRow(banRow('communityBanned', { moderator, banExpiresAt }))
    expect(text()).toContain(BANNED_UNTIL)

    await loadTranslations('de')
    locale.set('de')
    client.flushSync()

    expect(text()).toContain('5. Jan. 2027')
    expect(text()).not.toContain('Jan 5, 2027')
  })

  it("B6: starts the link's accessible name with the sentence", () => {
    mountRow(banRow('communityUnbanned', { moderator }))

    const link = rowLink(communityHref)
    expect(link, `link to ${communityHref}`).not.toBeNull()
    if (link) expect(accessibleName(link).startsWith(UNBANNED)).toBe(true)
  })
})

describe('ModerationOutcomeRow removals', () => {
  it("B6: shows a removed post's preview only in the sentence, with its thumbnail, linked to the post", () => {
    settings.nsfwBlur = false
    mountRow(removalRow('post', 'contentRemoved', { removalCode: 'spam' }))

    expect(text()).toContain(REMOVED_POST)
    expect(quoteBlocks()).toEqual([])
    expectReasonLine('Reason: Spam.')
    expect(thumbnail()?.getAttribute('alt')).toBe(thumbnailAlt)
    expect(
      rowLink(removedPostHref),
      `link to ${removedPostHref}`,
    ).not.toBeNull()
  })

  it('B5: shows the community code label and the removal reason on one reason line', () => {
    settings.nsfwBlur = false
    mountRow(
      removalRow('post', 'contentRemoved', {
        removalCode: 'spam',
        removalReason,
      }),
    )

    expectReasonLine('Reason: Spam. “Selling followers”')
  })

  it("B5: shows a community removal's free text alone on the reason line when it has no code", () => {
    settings.nsfwBlur = false
    mountRow(removalRow('post', 'contentRemoved', { removalReason }))

    expectReasonLine('“Selling followers”')
  })

  it("names the link with the code label and the community's removal reason", () => {
    settings.nsfwBlur = false
    mountRow(
      removalRow('post', 'contentRemoved', {
        removalCode: 'spam',
        removalReason,
      }),
    )

    const link = rowLink(removedPostHref)
    expect(link, `link to ${removedPostHref}`).not.toBeNull()
    const name = link ? accessibleName(link) : ''
    expect(name).toContain('Reason: Spam')
    expect(name).toContain(removalReason)
  })

  it('B6: shows an instance reason token as its label and never the raw token', () => {
    settings.nsfwBlur = false
    mountRow(
      removalRow('post', 'contentRemoved', {
        removalScope: 'instance',
        removalCode: instanceSpamToken,
        removalReason: instanceSpamToken,
      }),
    )

    expect(text()).toContain(INSTANCE_REMOVED_POST)
    expectReasonLine('Reason: Spam.')
    expect(target.innerHTML).not.toContain('reasonSpam')
    const link = rowLink(removedPostHref)
    expect(link, `link to ${removedPostHref}`).not.toBeNull()
    if (link) {
      expect(accessibleName(link)).not.toContain('reasonSpam')
      expect(accessibleName(link)).toContain('Reason: Spam')
    }
  })

  it('B6: shows the comment preview of a removal whose subject is removedByModerator, not the placeholder', () => {
    settings.nsfwBlur = false
    mountRow(
      removalRow(
        'comment',
        'contentRemoved',
        { removalCode: 'spam' },
        { status: 'removedByModerator' },
      ),
    )

    expect(text()).toContain(REMOVED_COMMENT)
    expect(previewBoxes().map(normalized)).toEqual([commentPreview])
    expect(reasonBoxes()).toEqual([])
    expect(text()).not.toContain(MODERATOR_PLACEHOLDER)
  })

  it.each<[string, Partial<NotificationSubject>]>([
    ['without a status', {}],
    ['whose subject is removedByModerator', { status: 'removedByModerator' }],
  ])(
    'B6: shows a withheld comment removal %s with its sentence and label, and no quote, image text or placeholder',
    (_title, subject) => {
      settings.nsfwBlur = false
      mountRow(
        withheld(
          removalRow(
            'comment',
            'contentRemoved',
            { removalCode: 'doxing' },
            subject,
          ),
        ),
      )

      expect(text()).toContain(REMOVED_COMMENT)
      expectReasonLine('Reason: Doxing.')
      expect(quoteBlocks()).toEqual([])
      const link = rowLink(commentHref)
      expect(link, `link to ${commentHref}`).not.toBeNull()
      const name = link ? accessibleName(link) : ''
      for (const shown of [text(), name]) {
        expect(shown).not.toContain('Image')
        expect(shown).not.toContain(MODERATOR_PLACEHOLDER)
      }
    },
  )

  it("B6: conceals a self-labelled NSFW post removal's title and thumbnail until revealed", async () => {
    settings.nsfwBlur = true
    const row = removalRow(
      'post',
      'contentRemoved',
      { removalCode: 'spam', removalReason },
      { labels: nsfwSelfLabels },
    )
    mountRow(row)

    expect(text()).toContain(REMOVED_POST_CONCEALED)
    expectReasonLine('Reason: Spam.')
    expect(target.innerHTML).not.toContain(removalReason)
    expect(showButton(), 'Show button').not.toBeNull()
    expect(target.innerHTML).not.toContain(postPreview)
    expect(target.innerHTML).not.toContain(thumbnailUrl)
    expect(target.innerHTML).not.toContain(thumbnailAlt)
    const link = rowLink(removedPostHref)
    expect(link, `link to ${removedPostHref}`).not.toBeNull()
    if (link) expect(accessibleName(link)).not.toContain(postPreview)

    if (mounted) await client.unmount(mounted, { outro: false })
    mounted = undefined
    mountRow(row, true)

    expect(text()).toContain(REMOVED_POST)
    expect(thumbnail()?.getAttribute('alt')).toBe(thumbnailAlt)
  })
})

describe('ModerationOutcomeRow restores', () => {
  it('B6: shows the preview and the status note of a restore whose subject is still removed, and no code or reason', () => {
    settings.nsfwBlur = false
    mountRow(
      removalRow(
        'comment',
        'contentRestored',
        { removalCode: 'spam', removalReason },
        { status: 'removedByModerator' },
      ),
    )

    expect(text()).toContain(RESTORED_COMMENT)
    expect(previewBoxes().map(normalized)).toEqual([commentPreview])
    expect(reasonLines()).toEqual([])
    expect(reasonBoxes()).toEqual([])
    expect(text()).toContain(MODERATOR_PLACEHOLDER)
    expect(text()).not.toContain('Reason:')
    expect(text()).not.toContain('Spam')
    expect(text()).not.toContain(removalReason)
  })

  it('shows no status note on a restore whose subject has no status', () => {
    settings.nsfwBlur = false
    mountRow(removalRow('comment', 'contentRestored'))

    expect(text()).toContain(RESTORED_COMMENT)
    expect(target.querySelector('[data-part="status-note"]')).toBeNull()
    expect(text()).not.toContain(MODERATOR_PLACEHOLDER)
  })

  it('names the link with the status note of a restore whose subject is still removed', () => {
    settings.nsfwBlur = false
    mountRow(
      removalRow(
        'comment',
        'contentRestored',
        {},
        { status: 'removedByModerator' },
      ),
    )

    const link = rowLink(commentHref)
    expect(link, `link to ${commentHref}`).not.toBeNull()
    if (link) expect(accessibleName(link)).toContain(MODERATOR_PLACEHOLDER)
  })
})
