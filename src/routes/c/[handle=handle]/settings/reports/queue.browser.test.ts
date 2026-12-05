// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CovesClient } from '$lib/api/coves/client'
import type { AtUri, ReportQueueEntry } from '$lib/api/coves/types'
import { XrpcError } from '$lib/api/coves/xrpc'
import { log } from '$lib/app/util/log'
import { mockDefaultTimezone } from '$lib/feature/post/media/bluesky-time.fixture'
import {
  actAsGroup,
  chooseRadio,
  dialogButton,
  expectDialogClosed,
  openDialog,
} from '$lib/feature/post/community-moderation.test-helpers'
import {
  COMMUNITY_DID,
  buttonIn,
  collapsed,
  control,
  installInstantAnimations,
  stubObservers,
} from '../bans/bans.test-helpers'
import {
  commentEntry,
  commentUriOf,
  confirmQueueRemove,
  deletedComment,
  liveSubjectState,
  postEntry,
  postUriOf,
  removalResult,
  reportedComment,
  reportedPost,
  reportsDom,
  reportsPageData,
  viewlessEntry,
} from './reports.test-helpers'

vi.mock('$app/environment', () => ({
  browser: true,
  building: false,
  dev: true,
  version: 'test',
}))
vi.mock('$env/dynamic/public', () => ({ env: {} }))
type PageState = { openModals?: string[] }
const pageState = vi.hoisted(() => ({ openModals: [] as string[] }))
vi.mock('$app/state', () => ({
  page: {
    get state(): PageState {
      return pageState
    },
    url: new URL('http://localhost/c/modarea.coves.social/settings/reports'),
  },
  navigating: { to: null },
}))
const navigation = vi.hoisted(() => ({
  invalidateAll: vi.fn(),
}))
vi.mock('$app/navigation', () => ({
  goto: vi.fn().mockResolvedValue(undefined),
  invalidateAll: navigation.invalidateAll,
  afterNavigate: vi.fn(),
  beforeNavigate: vi.fn(),
  pushState: (_url: string, next: PageState) => {
    Object.assign(pageState, next)
  },
  replaceState: (_url: string, next: PageState) => {
    Object.assign(pageState, next)
  },
}))
// Every method the queue may reach. The admin procedures are here so a test
// can prove the queue never calls them.
const api = vi.hoisted(() => ({
  listReports: vi.fn<CovesClient['listReports']>(),
  dismissReports: vi.fn<CovesClient['dismissReports']>(),
  getCommunityState: vi.fn<CovesClient['getCommunityState']>(),
  removePost: vi.fn<CovesClient['removePost']>(),
  removeComment: vi.fn<CovesClient['removeComment']>(),
  getPost: vi.fn<CovesClient['getPost']>(),
  getComments: vi.fn<CovesClient['getComments']>(),
  getSubjectState: vi.fn<CovesClient['getSubjectState']>(),
  removeContent: vi.fn<CovesClient['removeContent']>(),
  labelContent: vi.fn<CovesClient['labelContent']>(),
}))
vi.mock('$lib/api/client.svelte', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  coves: () => api,
}))
vi.mock('$lib/app/state/auth.svelte', () => ({
  profile: {
    current: {
      type: 'authenticated',
      did: 'did:plc:viewer',
      handle: 'viewer.test',
      jwt: 'authenticated',
    },
    isAuthenticated: true,
    meta: { profile: 'viewer' },
    sessionExpired: false,
    isMod: () => false,
  },
}))
const toast = vi.hoisted(() => vi.fn())
vi.mock('$lib/ui/kit', async (importOriginal) => ({
  ...(await importOriginal<typeof import('$lib/ui/kit')>()),
  toast,
}))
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
  slide: () => ({ duration: 0 }),
  fly: () => ({ duration: 0 }),
  fade: () => ({ duration: 0 }),
  scale: () => ({ duration: 0 }),
}))

import ReportsPage from './+page.svelte'

installInstantAnimations()

const POST_HREF = '/c/modarea.coves.social/post/alice.test/3reportpost1'
const COMMENT_HREF =
  '/c/modarea.coves.social/post/did:plc:reportrootownerccccccccc/3rootpost1/comment/bob.test/3reportcmt1'
const THIRD_HREF = '/c/modarea.coves.social/post/alice.test/3reportpost3'

const reportedPostEntry = postEntry(
  reportedPost('3reportpost1', 'Buy cheap watches here'),
  {
    reasons: ['harassment', 'other', 'spam'],
    reportCount: 3,
    lastReportedAt: '2026-11-27T08:30:00.000Z',
  },
)
const reportedCommentEntry = commentEntry(
  reportedComment('3reportcmt1', 'Everyone here is a fool', '3rootpost1'),
  {
    reasons: ['brigading'],
    reportCount: 1,
    lastReportedAt: '2026-11-28T09:45:00.000Z',
  },
)
const thirdPostEntry = postEntry(
  reportedPost('3reportpost3', 'Third page post'),
)

let target: HTMLDivElement
let modalsTarget: HTMLDivElement
let client: typeof import('svelte')
let mounted: ReturnType<(typeof import('svelte'))['mount']>[] = []

const {
  linkTo,
  waitForEntryLinkedTo,
  waitForEntryWithText,
  waitForNoLinkTo,
  waitForText,
} = reportsDom({
  target: () => target,
  flush: () => client.flushSync(),
})

beforeEach(async () => {
  stubObservers()
  mockDefaultTimezone('UTC')
  for (const method of Object.values(api)) method.mockReset()
  navigation.invalidateAll.mockReset()
  navigation.invalidateAll.mockResolvedValue(undefined)
  toast.mockReset()
  pageState.openModals = []
  api.listReports.mockResolvedValue({ reports: [] })
  client = await import('svelte')
  target = document.createElement('div')
  modalsTarget = document.createElement('div')
  document.body.append(target, modalsTarget)
})

afterEach(async () => {
  for (const component of mounted) {
    await client.unmount(component, { outro: false })
  }
  mounted = []
  const { modals } = await import('$lib/feature/moderation/moderation.svelte')
  for (const slot of Object.values(modals) as { open: boolean }[]) {
    slot.open = false
  }
  target.remove()
  modalsTarget.remove()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/** Mounts the Reports page and the real moderation modals beside it. */
async function mountPage(): Promise<void> {
  const ModerationModals = (
    await import('$lib/feature/moderation/ModerationModals.svelte')
  ).default
  mounted.push(
    client.mount(ReportsPage, {
      target,
      props: { data: reportsPageData() },
      intro: false,
    }),
    client.mount(ModerationModals, { target: modalsTarget, intro: false }),
  )
  client.flushSync()
}

describe('report queue', () => {
  it('B2: lists the community reports with previews, reasons, counts and last-reported time, and pages with Next', async () => {
    api.listReports.mockResolvedValueOnce({
      reports: [reportedPostEntry, reportedCommentEntry],
      cursor: 'c1',
    })
    api.listReports.mockResolvedValueOnce({ reports: [thirdPostEntry] })
    await mountPage()

    const postItem = await waitForEntryLinkedTo(POST_HREF)
    expect(api.listReports).toHaveBeenCalledWith(
      expect.objectContaining({ community: 'did:plc:modareacommunityabcdefg' }),
    )
    expect(api.listReports.mock.calls[0]?.[0].cursor).toBeUndefined()
    const postText = collapsed(postItem)
    expect(postText).toContain('Buy cheap watches here')
    expect(postText).toContain('Harassment')
    expect(postText).toContain('Other')
    expect(postText).toContain('Spam')
    expect(postText).not.toContain('Other reason')
    expect(postText).toContain('3 reports')
    expect(postText).toContain('Last reported')
    expect(
      postItem.querySelector('time[datetime="2026-11-27T08:30:00.000Z"]'),
    ).not.toBeNull()

    const commentItem = await waitForEntryLinkedTo(COMMENT_HREF)
    const commentText = collapsed(commentItem)
    expect(commentText).toContain('Everyone here is a fool')
    expect(commentText).toContain('Other reason')
    expect(commentText).not.toContain('Harassment')
    expect(commentText).toContain('1 report')
    expect(commentText).not.toContain('1 reports')
    expect(
      commentItem.querySelector('time[datetime="2026-11-28T09:45:00.000Z"]'),
    ).not.toBeNull()

    const next = control('Next')
    expect(next, 'Next control').toBeDefined()
    next?.click()
    client.flushSync()

    const thirdItem = await waitForEntryLinkedTo(THIRD_HREF)
    expect(api.listReports).toHaveBeenLastCalledWith(
      expect.objectContaining({
        community: 'did:plc:modareacommunityabcdefg',
        cursor: 'c1',
      }),
    )
    expect(collapsed(thirdItem)).toContain('Third page post')
    expect(collapsed(target)).toContain('Buy cheap watches here')
    expect(collapsed(target)).toContain('Everyone here is a fool')
  })

  it.each<{ label: string; entry: ReportQueueEntry; message: string }>([
    {
      label: 'postState blocked',
      entry: viewlessEntry(postUriOf('3gone1'), 'post', {
        postState: 'blocked',
      }),
      message: 'You blocked this author.',
    },
    {
      label: 'postState removed',
      entry: viewlessEntry(postUriOf('3gone2'), 'post', {
        postState: 'removed',
      }),
      message: 'Removed by the community.',
    },
    {
      label: 'postState moderated',
      entry: viewlessEntry(postUriOf('3gone3'), 'post', {
        postState: 'moderated',
      }),
      message: 'Removed by Coves moderators.',
    },
    {
      label: 'postState notFound',
      entry: viewlessEntry(postUriOf('3gone4'), 'post', {
        postState: 'notFound',
      }),
      message: 'This post is not available.',
    },
    {
      label: 'commentState blocked',
      entry: viewlessEntry(commentUriOf('3gonecmt'), 'comment', {
        commentState: 'blocked',
      }),
      message: 'You blocked this author.',
    },
    {
      label: 'an unfamiliar postState',
      entry: viewlessEntry(postUriOf('3gone5'), 'post', {
        postState: 'quarantined',
      }),
      message: 'This item cannot be shown.',
    },
  ])(
    'B3: an entry with $label and no view shows its message, Dismiss and no Remove',
    async ({ entry, message }) => {
      api.listReports.mockResolvedValue({ reports: [entry] })
      await mountPage()

      const item = await waitForEntryWithText(message)
      expect(buttonIn(item, 'Dismiss')).toBeDefined()
      expect(buttonIn(item, 'Remove')).toBeUndefined()
    },
  )

  it('B11: an empty queue says there are no open reports', async () => {
    api.listReports.mockResolvedValue({ reports: [] })
    await mountPage()

    await waitForText('No open reports.')
  })

  it('B12: a ModerationUnavailable list failure shows its message and Retry reloads the queue', async () => {
    api.listReports.mockRejectedValueOnce(
      new XrpcError(503, 'ModerationUnavailable', 'down'),
    )
    api.listReports.mockResolvedValueOnce({ reports: [reportedPostEntry] })
    await mountPage()
    await waitForText('The reports could not be loaded.')

    const retry = control('Retry')
    expect(retry, 'Retry button').toBeDefined()
    retry?.click()
    client.flushSync()

    const item = await waitForEntryLinkedTo(POST_HREF)
    expect(collapsed(item)).toContain('Buy cheap watches here')
    expect(api.listReports).toHaveBeenCalledTimes(2)
    expect(collapsed(target)).not.toContain('The reports could not be loaded.')
  })

  it('B12b: an expired session on the list says to sign in again, offers no Retry and logs no error', async () => {
    const logError = vi.spyOn(log, 'error')
    api.listReports.mockRejectedValue(
      new XrpcError(401, 'AuthenticationRequired', 'expired'),
    )
    await mountPage()
    await waitForText('Your session has expired. Please log in again.')

    expect(control('Retry'), 'Retry button').toBeUndefined()
    expect(collapsed(target)).not.toContain('The reports could not be loaded.')
    expect(logError).not.toHaveBeenCalled()
  })

  it('B12c: an expired session on Next keeps the loaded entries and says to sign in again without logging an error', async () => {
    const logError = vi.spyOn(log, 'error')
    api.listReports.mockResolvedValueOnce({
      reports: [reportedPostEntry],
      cursor: 'page-2',
    })
    api.listReports.mockRejectedValueOnce(
      new XrpcError(401, 'AuthenticationRequired', 'expired'),
    )
    await mountPage()
    await waitForEntryLinkedTo(POST_HREF)

    control('Next')?.click()
    client.flushSync()

    await vi.waitFor(() => {
      expect(toast).toHaveBeenCalledWith({
        content: 'Your session has expired. Please log in again.',
        type: 'error',
      })
    })
    expect(linkTo(POST_HREF)).toBeDefined()
    expect(logError).not.toHaveBeenCalled()
  })

  it('B13: the queue names no reporter', async () => {
    api.listReports.mockResolvedValue({
      reports: [reportedPostEntry, reportedCommentEntry],
    })
    await mountPage()

    await waitForEntryLinkedTo(POST_HREF)
    await waitForEntryLinkedTo(COMMENT_HREF)
    expect(collapsed(target)).not.toContain('Reported by')
  })

  it.each<{ label: string; alreadyApplied: boolean; refreshFails: boolean }>([
    { label: 'applied', alreadyApplied: false, refreshFails: false },
    { label: 'already applied', alreadyApplied: true, refreshFails: false },
    {
      label: 'applied but the re-read fails',
      alreadyApplied: false,
      refreshFails: true,
    },
  ])(
    'B4: a confirmed Remove that settles $label drops only that entry without reloading the queue',
    async ({ alreadyApplied, refreshFails }) => {
      const keptEntry = postEntry(reportedPost('3keptpost4', 'Kept post'))
      const removableEntry = postEntry(
        reportedPost('3removepost4', 'Removable post', {
          saved: false,
          communityModeration: ['remove'],
        }),
      )
      api.listReports.mockResolvedValue({
        reports: [keptEntry, removableEntry],
      })
      api.getCommunityState.mockResolvedValue(
        liveSubjectState(
          'at://did:plc:reportauthoraaaaaaaaaaaa/social.coves.community.post/3removepost4' as AtUri,
          'post',
        ),
      )
      api.removePost.mockResolvedValue(
        removalResult(
          'at://did:plc:reportauthoraaaaaaaaaaaa/social.coves.community.post/3removepost4' as AtUri,
          alreadyApplied,
        ),
      )
      if (refreshFails) {
        api.getPost.mockRejectedValue(new TypeError('network down'))
      } else {
        api.getPost.mockResolvedValue({
          uri: 'at://did:plc:reportauthoraaaaaaaaaaaa/social.coves.community.post/3removepost4' as AtUri,
          removed: true,
          code: 'spam',
        })
      }
      await mountPage()
      await waitForEntryLinkedTo(
        '/c/modarea.coves.social/post/alice.test/3keptpost4',
      )
      const item = await waitForEntryLinkedTo(
        '/c/modarea.coves.social/post/alice.test/3removepost4',
      )

      await confirmQueueRemove(item, () => client.flushSync())

      await waitForNoLinkTo(
        '/c/modarea.coves.social/post/alice.test/3removepost4',
      )
      expect(api.getCommunityState).toHaveBeenCalledWith(
        expect.objectContaining({
          subject:
            'at://did:plc:reportauthoraaaaaaaaaaaa/social.coves.community.post/3removepost4',
        }),
      )
      expect(api.removePost).toHaveBeenCalledWith(
        expect.objectContaining({
          subject:
            'at://did:plc:reportauthoraaaaaaaaaaaa/social.coves.community.post/3removepost4',
        }),
      )
      expect(
        linkTo('/c/modarea.coves.social/post/alice.test/3keptpost4'),
      ).toBeDefined()
      expect(api.listReports).toHaveBeenCalledTimes(1)
    },
  )

  it('B5: Remove on a view that also carries admin tokens opens the community removal and calls no admin procedure', async () => {
    api.listReports.mockResolvedValue({
      reports: [
        postEntry(
          reportedPost('3bothtokens5', 'Post with both tokens', {
            saved: false,
            moderation: ['remove', 'label'],
            communityModeration: ['remove'],
          }),
        ),
      ],
    })
    api.getCommunityState.mockResolvedValue(
      liveSubjectState(
        'at://did:plc:reportauthoraaaaaaaaaaaa/social.coves.community.post/3bothtokens5' as AtUri,
        'post',
      ),
    )
    api.removePost.mockResolvedValue(
      removalResult(
        'at://did:plc:reportauthoraaaaaaaaaaaa/social.coves.community.post/3bothtokens5' as AtUri,
      ),
    )
    api.getPost.mockResolvedValue({
      uri: 'at://did:plc:reportauthoraaaaaaaaaaaa/social.coves.community.post/3bothtokens5' as AtUri,
      removed: true,
      code: 'spam',
    })
    await mountPage()
    const item = await waitForEntryLinkedTo(
      '/c/modarea.coves.social/post/alice.test/3bothtokens5',
    )

    const remove = buttonIn(item, 'Remove')
    expect(remove, 'the entry offers Remove').toBeDefined()
    remove?.click()
    client.flushSync()
    const dialog = await openDialog('Remove from community')
    expect(actAsGroup(dialog), 'an Act as authority choice').toBeUndefined()
    expect(collapsed(document.body)).not.toContain('Coves admin')

    await chooseRadio(dialog, 'Spam')
    dialogButton(dialog, 'Remove').click()
    client.flushSync()
    await vi.waitFor(() => {
      client.flushSync()
      expect(api.removePost).toHaveBeenCalled()
    })
    expect(api.getCommunityState).toHaveBeenCalledWith(
      expect.objectContaining({
        subject:
          'at://did:plc:reportauthoraaaaaaaaaaaa/social.coves.community.post/3bothtokens5',
      }),
    )
    expect(api.getSubjectState).not.toHaveBeenCalled()
    expect(api.removeContent).not.toHaveBeenCalled()
    expect(api.labelContent).not.toHaveBeenCalled()
  })

  it('B6: a view with admin tokens only still offers Remove beside Dismiss', async () => {
    api.listReports.mockResolvedValue({
      reports: [
        postEntry(
          reportedPost('3adminonly6', 'Admin only post', {
            saved: false,
            moderation: ['remove'],
          }),
        ),
      ],
    })
    await mountPage()

    const item = await waitForEntryLinkedTo(
      '/c/modarea.coves.social/post/alice.test/3adminonly6',
    )
    expect(buttonIn(item, 'Dismiss')).toBeDefined()
    expect(buttonIn(item, 'Remove')).toBeDefined()
  })

  it('B6b: a queued post served without a viewer offers Remove and removes it through the community removal', async () => {
    const subject = postUriOf('3noviewer6')
    const { viewer: _viewer, ...post } = reportedPost(
      '3noviewer6',
      'Post without viewer',
    )
    api.listReports.mockResolvedValue({ reports: [postEntry(post)] })
    api.getCommunityState.mockResolvedValue(liveSubjectState(subject, 'post'))
    api.removePost.mockResolvedValue(removalResult(subject))
    api.getPost.mockResolvedValue({ uri: subject, removed: true, code: 'spam' })
    await mountPage()
    const item = await waitForEntryLinkedTo(
      '/c/modarea.coves.social/post/alice.test/3noviewer6',
    )

    await confirmQueueRemove(item, () => client.flushSync())

    await waitForNoLinkTo('/c/modarea.coves.social/post/alice.test/3noviewer6')
    expect(api.removePost).toHaveBeenCalledWith(
      expect.objectContaining({ subject }),
    )
    expect(api.removeContent).not.toHaveBeenCalled()
  })

  it('B6c: a queued comment served without communityModeration offers Remove and removes it through the community removal', async () => {
    const subject = commentUriOf('3noviewcmt6')
    const comment = reportedComment(
      '3noviewcmt6',
      'Comment without moderation tokens',
      '3rootpost6',
    )
    api.listReports.mockResolvedValue({ reports: [commentEntry(comment)] })
    api.getCommunityState.mockResolvedValue(
      liveSubjectState(subject, 'comment'),
    )
    api.removeComment.mockResolvedValue(removalResult(subject))
    api.getComments.mockResolvedValue({
      post: reportedPost('3rootpost6', 'Root post'),
      comments: [{ comment }],
    })
    await mountPage()
    const href =
      '/c/modarea.coves.social/post/did:plc:reportrootownerccccccccc/3rootpost6/comment/bob.test/3noviewcmt6'
    const item = await waitForEntryLinkedTo(href)

    await confirmQueueRemove(item, () => client.flushSync())

    await waitForNoLinkTo(href)
    expect(api.removeComment).toHaveBeenCalledWith(
      expect.objectContaining({ subject }),
    )
    expect(api.removeContent).not.toHaveBeenCalled()
  })

  it.each<{ label: string; cancel: boolean }>([
    { label: 'the dialog is cancelled', cancel: true },
    { label: 'removePost rejects with InvalidRequest', cancel: false },
  ])('B7: the entry stays listed when $label', async ({ cancel }) => {
    api.listReports.mockResolvedValue({
      reports: [
        postEntry(
          reportedPost('3staypost7', 'Post that stays', {
            saved: false,
            communityModeration: ['remove'],
          }),
        ),
      ],
    })
    api.getCommunityState.mockResolvedValue(
      liveSubjectState(
        'at://did:plc:reportauthoraaaaaaaaaaaa/social.coves.community.post/3staypost7' as AtUri,
        'post',
      ),
    )
    api.removePost.mockRejectedValue(new XrpcError(400, 'InvalidRequest', 'x'))
    await mountPage()
    const item = await waitForEntryLinkedTo(
      '/c/modarea.coves.social/post/alice.test/3staypost7',
    )

    if (cancel) {
      const remove = buttonIn(item, 'Remove')
      expect(remove, 'the entry offers Remove').toBeDefined()
      remove?.click()
      client.flushSync()
      const dialog = await openDialog('Remove from community')
      dialogButton(dialog, 'Cancel').click()
      client.flushSync()
      await expectDialogClosed('Remove from community')
      expect(api.removePost).not.toHaveBeenCalled()
    } else {
      const dialog = await confirmQueueRemove(item, () => client.flushSync())
      await vi.waitFor(() => {
        client.flushSync()
        expect(collapsed(dialog)).toContain('Could not complete this action.')
      })
    }

    expect(
      linkTo('/c/modarea.coves.social/post/alice.test/3staypost7'),
    ).toBeDefined()
    expect(collapsed(target)).toContain('Post that stays')
  })

  it('B8: removing a reported comment sends the comment URI and re-reads it under its root post', async () => {
    const comment = reportedComment(
      '3reportcmt8',
      'Removable comment',
      '3rootpost8',
      {
        viewer: { communityModeration: ['remove'] },
      },
    )
    api.listReports.mockResolvedValue({ reports: [commentEntry(comment)] })
    api.getCommunityState.mockResolvedValue(
      liveSubjectState(
        'at://did:plc:reportcommenterbbbbbbbbb/social.coves.community.comment/3reportcmt8' as AtUri,
        'comment',
      ),
    )
    api.removeComment.mockResolvedValue(
      removalResult(
        'at://did:plc:reportcommenterbbbbbbbbb/social.coves.community.comment/3reportcmt8' as AtUri,
      ),
    )
    api.getComments.mockResolvedValue({
      post: reportedPost('3rootpost8', 'Root post'),
      comments: [{ comment }],
    })
    await mountPage()
    const item = await waitForEntryLinkedTo(
      '/c/modarea.coves.social/post/did:plc:reportrootownerccccccccc/3rootpost8/comment/bob.test/3reportcmt8',
    )

    await confirmQueueRemove(item, () => client.flushSync())

    await waitForNoLinkTo(
      '/c/modarea.coves.social/post/did:plc:reportrootownerccccccccc/3rootpost8/comment/bob.test/3reportcmt8',
    )
    expect(api.removeComment).toHaveBeenCalledWith(
      expect.objectContaining({
        subject:
          'at://did:plc:reportcommenterbbbbbbbbb/social.coves.community.comment/3reportcmt8',
      }),
    )
    expect(api.getComments).toHaveBeenCalledWith(
      expect.objectContaining({
        post: 'at://did:plc:reportrootownerccccccccc/social.coves.community.post/3rootpost8',
      }),
    )
    expect(api.removePost).not.toHaveBeenCalled()
  })

  it('B9: Dismiss sends the community, subject and a fresh key per press, and drops the entry', async () => {
    api.listReports.mockResolvedValue({
      reports: [
        postEntry(reportedPost('3dismiss91', 'First dismissed post')),
        postEntry(reportedPost('3dismiss92', 'Second dismissed post')),
      ],
    })
    api.dismissReports.mockResolvedValue({ dismissedCount: 1 })
    await mountPage()
    const first = await waitForEntryLinkedTo(
      '/c/modarea.coves.social/post/alice.test/3dismiss91',
    )

    buttonIn(first, 'Dismiss')?.click()
    client.flushSync()
    await waitForNoLinkTo('/c/modarea.coves.social/post/alice.test/3dismiss91')
    expect(api.dismissReports).toHaveBeenCalledTimes(1)
    expect(api.dismissReports.mock.calls[0]?.[0]).toEqual({
      community: COMMUNITY_DID,
      subject:
        'at://did:plc:reportauthoraaaaaaaaaaaa/social.coves.community.post/3dismiss91',
      idempotencyKey: expect.any(String),
    })
    const firstKey = api.dismissReports.mock.calls[0]?.[0].idempotencyKey
    expect(firstKey).not.toBe('')
    expect(api.getCommunityState).not.toHaveBeenCalled()

    const second = await waitForEntryLinkedTo(
      '/c/modarea.coves.social/post/alice.test/3dismiss92',
    )
    buttonIn(second, 'Dismiss')?.click()
    client.flushSync()
    await waitForNoLinkTo('/c/modarea.coves.social/post/alice.test/3dismiss92')
    expect(api.dismissReports).toHaveBeenCalledTimes(2)
    expect(api.dismissReports.mock.calls[1]?.[0]).toEqual({
      community: COMMUNITY_DID,
      subject:
        'at://did:plc:reportauthoraaaaaaaaaaaa/social.coves.community.post/3dismiss92',
      idempotencyKey: expect.any(String),
    })
    expect(api.dismissReports.mock.calls[1]?.[0].idempotencyKey).not.toBe(
      firstKey,
    )
  })

  it('B10a: after ModerationUnavailable, Retry resends the same Dismiss and the entry leaves', async () => {
    api.listReports.mockResolvedValue({
      reports: [postEntry(reportedPost('3unavail10', 'Unavailable dismiss'))],
    })
    api.dismissReports.mockRejectedValueOnce(
      new XrpcError(503, 'ModerationUnavailable', 'down'),
    )
    api.dismissReports.mockResolvedValueOnce({ dismissedCount: 1 })
    await mountPage()
    const item = await waitForEntryLinkedTo(
      '/c/modarea.coves.social/post/alice.test/3unavail10',
    )

    buttonIn(item, 'Dismiss')?.click()
    client.flushSync()
    const failed = await waitForEntryWithText(
      'Moderation is temporarily unavailable. Try again.',
    )
    expect(
      linkTo('/c/modarea.coves.social/post/alice.test/3unavail10'),
    ).toBeDefined()
    const retry = buttonIn(failed, 'Retry')
    expect(retry, 'Retry in the entry').toBeDefined()
    retry?.click()
    client.flushSync()

    await waitForNoLinkTo('/c/modarea.coves.social/post/alice.test/3unavail10')
    expect(api.dismissReports).toHaveBeenCalledTimes(2)
    expect(api.dismissReports.mock.calls[1]?.[0]).toEqual(
      api.dismissReports.mock.calls[0]?.[0],
    )
  })

  it('B10b: after IdempotencyConflict the entry stays and the next Dismiss sends a new key', async () => {
    api.listReports.mockResolvedValue({
      reports: [postEntry(reportedPost('3conflict10', 'Conflicted dismiss'))],
    })
    api.dismissReports.mockRejectedValueOnce(
      new XrpcError(409, 'IdempotencyConflict', 'conflict'),
    )
    api.dismissReports.mockResolvedValueOnce({ dismissedCount: 1 })
    await mountPage()
    const item = await waitForEntryLinkedTo(
      '/c/modarea.coves.social/post/alice.test/3conflict10',
    )

    buttonIn(item, 'Dismiss')?.click()
    client.flushSync()
    const failed = await waitForEntryWithText(
      'This request conflicted with an earlier one. Try again.',
    )
    expect(
      linkTo('/c/modarea.coves.social/post/alice.test/3conflict10'),
    ).toBeDefined()

    buttonIn(failed, 'Dismiss')?.click()
    client.flushSync()
    await vi.waitFor(() => {
      client.flushSync()
      expect(api.dismissReports).toHaveBeenCalledTimes(2)
    })
    expect(api.dismissReports.mock.calls[1]?.[0].idempotencyKey).not.toBe(
      api.dismissReports.mock.calls[0]?.[0].idempotencyKey,
    )
  })

  it('B10c: a Forbidden Dismiss says access was lost, reloads the area and keeps the entry', async () => {
    api.listReports.mockResolvedValue({
      reports: [postEntry(reportedPost('3forbid10', 'Forbidden dismiss'))],
    })
    api.dismissReports.mockRejectedValue(
      new XrpcError(403, 'Forbidden', 'forbidden'),
    )
    await mountPage()
    const item = await waitForEntryLinkedTo(
      '/c/modarea.coves.social/post/alice.test/3forbid10',
    )

    buttonIn(item, 'Dismiss')?.click()
    client.flushSync()
    await waitForText("You no longer have access to this community's reports.")
    expect(navigation.invalidateAll).toHaveBeenCalled()
    expect(
      linkTo('/c/modarea.coves.social/post/alice.test/3forbid10'),
    ).toBeDefined()
  })
  it('B10d: after ModerationUnavailable, Dismiss is locked until Retry so no second key is sent', async () => {
    api.listReports.mockResolvedValue({
      reports: [postEntry(reportedPost('3locked10', 'Locked dismiss'))],
    })
    api.dismissReports.mockRejectedValueOnce(
      new XrpcError(503, 'ModerationUnavailable', 'down'),
    )
    api.dismissReports.mockResolvedValueOnce({ dismissedCount: 1 })
    await mountPage()
    const item = await waitForEntryLinkedTo(
      '/c/modarea.coves.social/post/alice.test/3locked10',
    )

    buttonIn(item, 'Dismiss')?.click()
    client.flushSync()
    const failed = await waitForEntryWithText(
      'Moderation is temporarily unavailable. Try again.',
    )
    const dismiss = buttonIn(failed, 'Dismiss')
    expect(dismiss, 'Dismiss in the entry').toBeDefined()
    expect(dismiss?.hasAttribute('disabled')).toBe(true)
    dismiss?.click()
    client.flushSync()
    await Promise.resolve()
    client.flushSync()
    expect(api.dismissReports).toHaveBeenCalledTimes(1)

    buttonIn(failed, 'Retry')?.click()
    client.flushSync()
    await waitForNoLinkTo('/c/modarea.coves.social/post/alice.test/3locked10')
    expect(api.dismissReports).toHaveBeenCalledTimes(2)
    expect(api.dismissReports.mock.calls[1]?.[0].idempotencyKey).toBe(
      api.dismissReports.mock.calls[0]?.[0].idempotencyKey,
    )
  })

  it('B11b: settling the last loaded entry while a cursor remains loads the next page instead of the empty state', async () => {
    api.listReports.mockResolvedValueOnce({
      reports: [postEntry(reportedPost('3lastpage11', 'Only loaded post'))],
      cursor: 'c11',
    })
    let resolveNext: (page: { reports: ReportQueueEntry[] }) => void = () => {}
    api.listReports.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveNext = resolve
      }),
    )
    api.dismissReports.mockResolvedValue({ dismissedCount: 1 })
    await mountPage()
    const item = await waitForEntryLinkedTo(
      '/c/modarea.coves.social/post/alice.test/3lastpage11',
    )

    buttonIn(item, 'Dismiss')?.click()
    client.flushSync()
    await waitForNoLinkTo('/c/modarea.coves.social/post/alice.test/3lastpage11')
    await vi.waitFor(() => {
      client.flushSync()
      expect(api.listReports).toHaveBeenCalledTimes(2)
    })
    expect(api.listReports).toHaveBeenLastCalledWith(
      expect.objectContaining({ community: COMMUNITY_DID, cursor: 'c11' }),
    )
    expect(collapsed(target)).not.toContain('No open reports.')

    resolveNext({ reports: [thirdPostEntry] })
    const third = await waitForEntryLinkedTo(THIRD_HREF)
    expect(collapsed(third)).toContain('Third page post')
    expect(collapsed(target)).not.toContain('No open reports.')
    expect(control('Next')).toBeUndefined()
  })

  it('B4c: a Forbidden queue Remove says access was lost, reloads the area and keeps the entry', async () => {
    const subject =
      'at://did:plc:reportauthoraaaaaaaaaaaa/social.coves.community.post/3forbidrm4' as AtUri
    api.listReports.mockResolvedValue({
      reports: [postEntry(reportedPost('3forbidrm4', 'Forbidden remove'))],
    })
    api.getCommunityState.mockResolvedValue(liveSubjectState(subject, 'post'))
    api.removePost.mockRejectedValue(
      new XrpcError(403, 'Forbidden', 'forbidden'),
    )
    api.getPost.mockRejectedValue(new TypeError('network down'))
    await mountPage()
    const item = await waitForEntryLinkedTo(
      '/c/modarea.coves.social/post/alice.test/3forbidrm4',
    )

    const dialog = await confirmQueueRemove(item, () => client.flushSync())

    await vi.waitFor(() => {
      client.flushSync()
      expect(collapsed(dialog)).toContain(
        'You are no longer a moderator of this community.',
      )
    })
    expect(navigation.invalidateAll).toHaveBeenCalled()
    expect(
      linkTo('/c/modarea.coves.social/post/alice.test/3forbidrm4'),
    ).toBeDefined()
  })

  it('B4b: a settled Remove clears the client feed cache', async () => {
    const { feeds } = await import('$lib/feature/feeds/feed.svelte')
    feeds.set('/c/[handle=handle]/post/[owner=actor]/[rkey]', {} as never)
    const subject =
      'at://did:plc:reportauthoraaaaaaaaaaaa/social.coves.community.post/3cachepost4' as AtUri
    api.listReports.mockResolvedValue({
      reports: [
        postEntry(
          reportedPost('3cachepost4', 'Cached post', {
            saved: false,
            communityModeration: ['remove'],
          }),
        ),
      ],
    })
    api.getCommunityState.mockResolvedValue(liveSubjectState(subject, 'post'))
    api.removePost.mockResolvedValue(removalResult(subject))
    api.getPost.mockResolvedValue({ uri: subject, removed: true, code: 'spam' })
    await mountPage()
    const item = await waitForEntryLinkedTo(
      '/c/modarea.coves.social/post/alice.test/3cachepost4',
    )
    expect(feeds.size).toBe(1)

    await confirmQueueRemove(item, () => client.flushSync())

    await waitForNoLinkTo('/c/modarea.coves.social/post/alice.test/3cachepost4')
    expect(feeds.size).toBe(0)
  })

  it.each<{ label: string; title: string; content?: string; shown: string }>([
    {
      label: 'an empty title and no body',
      title: '',
      shown: 'Post with no text',
    },
    {
      label: 'a blank title and blank body',
      title: '  ',
      content: ' ',
      shown: 'Post with no text',
    },
    {
      label: 'an empty title and a body',
      title: '',
      content: 'Body only text',
      shown: 'Body only text',
    },
  ])(
    'B2b: a post preview with $label still has link text',
    async ({ title, content, shown }) => {
      const post = reportedPost('3textless2', title)
      if (post.record) {
        if (content === undefined) delete post.record.content
        else post.record.content = content
      }
      api.listReports.mockResolvedValue({ reports: [postEntry(post)] })
      await mountPage()

      const item = await waitForEntryLinkedTo(
        '/c/modarea.coves.social/post/alice.test/3textless2',
      )
      const link = linkTo('/c/modarea.coves.social/post/alice.test/3textless2')
      expect(link && collapsed(link)).toContain(shown)
      expect(collapsed(item)).toContain(shown)
    },
  )

  it('B2c: a comment preview with empty content still has link text', async () => {
    api.listReports.mockResolvedValue({
      reports: [commentEntry(reportedComment('3emptycmt2', '', '3rootpost2'))],
    })
    await mountPage()

    await waitForEntryLinkedTo(
      '/c/modarea.coves.social/post/did:plc:reportrootownerccccccccc/3rootpost2/comment/bob.test/3emptycmt2',
    )
    const link = linkTo(
      '/c/modarea.coves.social/post/did:plc:reportrootownerccccccccc/3rootpost2/comment/bob.test/3emptycmt2',
    )
    expect(link && collapsed(link)).toContain('Comment with no text')
  })

  it('B3b: a deleted comment view shows that it cannot be shown instead of a preview link', async () => {
    const comment = deletedComment('3deletedcmt', '3rootpost3')
    api.listReports.mockResolvedValue({ reports: [commentEntry(comment)] })
    await mountPage()

    const item = await waitForEntryWithText('This item cannot be shown.')
    expect(buttonIn(item, 'Dismiss')).toBeDefined()
    expect(buttonIn(item, 'Remove')).toBeUndefined()
    expect(item.querySelector('a[href]')).toBeNull()
  })
})
