import { expect, vi } from 'vitest'
import type { ComponentProps } from 'svelte'
import type {
  AtUri,
  CID,
  CommentView,
  CommunityContentMutationOutput,
  CommunityModerationState,
  CommunityModerationToken,
  CommunityRef,
  PostView,
  ReportQueueEntry,
} from '$lib/api/coves/types'
import {
  dialogButton,
  openDialog,
} from '$lib/feature/post/community-moderation.test-helpers'
import type { DID, Handle } from '$lib/types/atproto'
import {
  COMMUNITY_DID,
  buttonIn,
  collapsed,
  community,
} from '../bans/bans.test-helpers'
import type ReportsPage from './+page.svelte'

// Report-queue fixtures and DOM lookups for the Reports page tests. Shared
// mounting helpers (animations, observers, button lookups) live in
// bans.test-helpers.ts; each test file keeps its own vi.mock calls.

export type ReportsPageData = ComponentProps<typeof ReportsPage>['data']

export const AUTHOR_DID = 'did:plc:reportauthoraaaaaaaaaaaa' as DID
export const COMMENTER_DID = 'did:plc:reportcommenterbbbbbbbbb' as DID
export const ROOT_OWNER_DID = 'did:plc:reportrootownerccccccccc' as DID

/** The community ref a served post carries; no origin, so links use the handle slug. */
export const communityRef: CommunityRef = {
  did: COMMUNITY_DID,
  handle: 'c-modarea.coves.social' as Handle,
  name: 'modarea',
}

export function postUriOf(rkey: string): AtUri {
  return `at://${AUTHOR_DID}/social.coves.community.post/${rkey}` as AtUri
}

export function commentUriOf(rkey: string): AtUri {
  return `at://${COMMENTER_DID}/social.coves.community.comment/${rkey}` as AtUri
}

export function rootPostUriOf(rkey: string): AtUri {
  return `at://${ROOT_OWNER_DID}/social.coves.community.post/${rkey}` as AtUri
}

/** A served post by alice.test in the community. */
export function reportedPost(
  rkey: string,
  title: string,
  viewer: PostView['viewer'] = { saved: false },
): PostView {
  return {
    uri: postUriOf(rkey),
    cid: `bafy${rkey}` as CID,
    rkey,
    indexedAt: '2026-11-20T10:00:00.000Z',
    createdAt: '2026-11-20T10:00:00.000Z',
    author: { did: AUTHOR_DID, handle: 'alice.test' as Handle },
    community: communityRef,
    record: {
      $type: 'social.coves.community.post',
      author: AUTHOR_DID,
      community: COMMUNITY_DID,
      title,
      content: 'Reported post body',
      createdAt: '2026-11-20T10:00:00.000Z',
    },
    viewer,
  }
}

/**
 * A served comment by bob.test under the root post `rootRkey`. The parent is
 * a different comment unless `parentUri` says otherwise. A CommentView names
 * no community, so its permalink takes the layout's community.
 */
export function reportedComment(
  rkey: string,
  content: string,
  rootRkey: string,
  {
    parentUri = `at://${ROOT_OWNER_DID}/social.coves.community.comment/parent${rkey}` as AtUri,
    viewer = {},
  }: { parentUri?: AtUri; viewer?: CommentView['viewer'] } = {},
): CommentView {
  const root = { uri: rootPostUriOf(rootRkey), cid: `bafy${rootRkey}` as CID }
  const parent = { uri: parentUri, cid: `bafyparent${rkey}` as CID }
  return {
    uri: commentUriOf(rkey),
    cid: `bafy${rkey}` as CID,
    createdAt: '2026-11-21T10:00:00.000Z',
    indexedAt: '2026-11-21T10:00:00.000Z',
    record: {
      $type: 'social.coves.community.comment',
      content,
      reply: { root, parent },
      createdAt: '2026-11-21T10:00:00.000Z',
    },
    author: { did: COMMENTER_DID, handle: 'bob.test' as Handle },
    post: root,
    parent,
    stats: { upvotes: 0, downvotes: 0, score: 0, replyCount: 0 },
    viewer,
  }
}

/**
 * A deleted-comment tombstone as served: `isDeleted` with no record and no
 * author, under the root post `rootRkey`.
 */
export function deletedComment(rkey: string, rootRkey: string): CommentView {
  const {
    record: _record,
    author: _author,
    ...served
  } = reportedComment(rkey, '', rootRkey)
  return {
    ...served,
    isDeleted: true,
    deletionReason: 'moderator',
    deletedAt: '2026-11-22T10:00:00.000Z',
  }
}

/** The community's moderation state for a live, unremoved `subject`. */
export function liveSubjectState(
  subject: AtUri,
  kind: 'post' | 'comment',
): CommunityModerationState {
  return {
    community: COMMUNITY_DID,
    subject,
    kind,
    version: 4,
    ...(kind === 'post'
      ? { post: { status: 'active' } }
      : { comment: { removed: false } }),
  }
}

/** A removePost/removeComment result for `subject`. */
export function removalResult(
  subject: AtUri,
  alreadyApplied = false,
): CommunityContentMutationOutput {
  return { uri: subject, version: 5, alreadyApplied }
}

const entryDefaults = {
  reasons: ['spam'],
  reportCount: 1,
  firstReportedAt: '2026-11-25T08:00:00.000Z',
  lastReportedAt: '2026-11-26T08:00:00.000Z',
}

type EntryFields = Partial<Omit<ReportQueueEntry, 'subject' | 'subjectType'>>

export function postEntry(
  post: PostView,
  fields: EntryFields = {},
): ReportQueueEntry {
  return {
    ...entryDefaults,
    subject: post.uri,
    subjectType: 'post',
    post,
    ...fields,
  }
}

export function commentEntry(
  comment: CommentView,
  fields: EntryFields = {},
): ReportQueueEntry {
  return {
    ...entryDefaults,
    subject: comment.uri,
    subjectType: 'comment',
    comment,
    ...fields,
  }
}

/** An entry with no served view: only its subject and `fields` (a state, usually). */
export function viewlessEntry(
  subject: AtUri,
  subjectType: ReportQueueEntry['subjectType'],
  fields: EntryFields = {},
): ReportQueueEntry {
  return { ...entryDefaults, subject, subjectType, ...fields }
}

/** The layout's data for a moderator with `communityModeration`. */
export function reportsPageData(
  communityModeration: CommunityModerationToken[] = [
    'ban-account',
    'unban-account',
  ],
): ReportsPageData {
  return {
    sessionExpired: false,
    sessionGeneration: undefined,
    lang: 'en',
    session: null,
    authError: null,
    community: {
      ...community,
      viewer: { role: 'moderator', communityModeration },
    },
    tabs: [
      {
        href: '/c/modarea.coves.social/settings/bans',
        labelKey: 'routes.community.settings.bans',
      },
      {
        href: '/c/modarea.coves.social/settings/team',
        labelKey: 'routes.community.settings.team',
      },
      {
        href: '/c/modarea.coves.social/settings/reports',
        labelKey: 'routes.community.settings.reports',
      },
    ],
    modlogHref: '/modlog?community=modarea.coves.social',
  } as unknown as ReportsPageData
}

/** Lookups bound to the page's mount target. */
export function reportsDom(context: {
  target: () => HTMLElement
  flush: () => void
}) {
  /**
   * The queue entry holding `element`: its nearest ancestor with a Dismiss
   * button, which every entry offers.
   */
  function entryOf(element: Element | undefined): HTMLElement | undefined {
    let current = element?.parentElement ?? null
    while (current && current !== context.target().parentElement) {
      if (buttonIn(current, 'Dismiss')) return current
      current = current.parentElement
    }
    return undefined
  }

  /** The link whose decoded href is exactly `href`. */
  function linkTo(href: string): HTMLAnchorElement | undefined {
    return [
      ...context.target().querySelectorAll<HTMLAnchorElement>('a[href]'),
    ].find(
      (anchor) =>
        decodeURIComponent(anchor.getAttribute('href') ?? '') === href,
    )
  }

  /** The innermost element whose text contains `text`. */
  function innermostWithText(text: string): HTMLElement | undefined {
    return [...context.target().querySelectorAll<HTMLElement>('*')]
      .filter((element) => collapsed(element).includes(text))
      .at(-1)
  }

  async function waitForText(text: string): Promise<void> {
    await vi.waitFor(() => {
      context.flush()
      expect(collapsed(context.target())).toContain(text)
    })
  }

  /** Waits for a link to `href` and returns the entry holding it. */
  async function waitForEntryLinkedTo(href: string): Promise<HTMLElement> {
    let entry: HTMLElement | undefined
    await vi.waitFor(() => {
      context.flush()
      const link = linkTo(href)
      expect(link, `link to ${href}`).toBeDefined()
      entry = entryOf(link)
      expect(entry, `entry holding the link to ${href}`).toBeDefined()
    })
    if (!entry) throw new Error(`entry linked to ${href} not found`)
    return entry
  }

  /** Waits for `text` and returns the entry holding it. */
  async function waitForEntryWithText(text: string): Promise<HTMLElement> {
    let entry: HTMLElement | undefined
    await vi.waitFor(() => {
      context.flush()
      expect(collapsed(context.target())).toContain(text)
      entry = entryOf(innermostWithText(text))
      expect(entry, `entry holding "${text}"`).toBeDefined()
    })
    if (!entry) throw new Error(`entry with "${text}" not found`)
    return entry
  }

  /** Waits until no link to `href` remains. */
  async function waitForNoLinkTo(href: string): Promise<void> {
    await vi.waitFor(() => {
      context.flush()
      expect(linkTo(href), `link to ${href}`).toBeUndefined()
    })
  }

  return {
    entryOf,
    linkTo,
    waitForNoLinkTo,
    waitForText,
    waitForEntryLinkedTo,
    waitForEntryWithText,
  }
}

/**
 * Presses `entry`'s Remove, picks the Spam code in the community removal
 * dialog and confirms it. Returns the dialog. The page's ModerationModals
 * must be mounted.
 */
export async function confirmQueueRemove(
  entry: HTMLElement,
  flush: () => void,
): Promise<HTMLElement> {
  const remove = buttonIn(entry, 'Remove')
  expect(remove, 'the entry offers Remove').toBeDefined()
  remove?.click()
  flush()
  const dialog = await openDialog('Remove from community')
  const spam = [
    ...dialog.querySelectorAll<HTMLInputElement>('input[type="radio"]'),
  ].find((input) =>
    [...(input.labels ?? [])].some((label) => collapsed(label) === 'Spam'),
  )
  expect(spam, 'a reason radio labelled Spam').toBeDefined()
  spam?.click()
  flush()
  dialogButton(dialog, 'Remove').click()
  flush()
  return dialog
}
