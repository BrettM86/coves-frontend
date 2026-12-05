import { expect, vi } from 'vitest'
import type { ComponentProps } from 'svelte'
import type {
  CommunityModerationToken,
  CommunityModeratorsOutput,
  CommunityRoleView,
  InvitationView,
} from '$lib/api/coves/types'
import type { DID } from '$lib/types/atproto'
import { COMMUNITY_DID, collapsed, community } from '../bans/bans.test-helpers'
import type TeamPage from './+page.svelte'

// Shared fixtures and DOM lookups for the Team page tests. Each test file
// keeps its own vi.mock calls, which Vitest hoists per file.

export type TeamPageData = ComponentProps<typeof TeamPage>['data']

export const ALICE_DID = 'did:plc:teamowneraliceaaaaaaaaaa' as DID
export const BOB_DID = 'did:plc:teammodbobbbbbbbbbbbbbbb' as DID
export const CAROL_DID = 'did:plc:teammodcarolcccccccccccc' as DID
export const DAVE_DID = 'did:plc:teammoddaveddddddddddddd' as DID
/** E: an account whose profile lookup fails (absent from `teamHandles`). */
export const ERIN_DID = 'did:plc:teamunresolvederineeeeee' as DID

/** Every fixture account's handle; leave one out to make its lookup fail. */
export const teamHandles: Partial<Record<DID, string>> = {
  [ALICE_DID]: 'alice.test',
  [BOB_DID]: 'bob.test',
  [CAROL_DID]: 'carol.test',
  [DAVE_DID]: 'dave.test',
}

export function roleView(
  subject: DID,
  role: CommunityRoleView['role'],
): CommunityRoleView {
  return { subject, role, createdAt: '2026-10-02T12:00:00.000Z' }
}

/** A getModerators answer with the given owner (or none) and moderators. */
export function roster(
  owner: DID | undefined,
  moderators: DID[],
): CommunityModeratorsOutput {
  return {
    community: COMMUNITY_DID,
    ...(owner ? { owner: roleView(owner, 'owner') } : {}),
    moderators: moderators.map((subject) => roleView(subject, 'moderator')),
  }
}

/** Owner A (alice.test), moderators B (bob.test) and C (carol.test). */
export const TEAM_ROSTER = roster(ALICE_DID, [BOB_DID, CAROL_DID])

/** The area viewer: an instance admin has tokens but no role. */
export type TeamViewer = {
  role?: 'owner' | 'moderator'
  communityModeration: readonly CommunityModerationToken[]
}

export function teamPageData(
  viewer: TeamViewer,
  options: { instanceAdmin?: boolean } = {},
): TeamPageData {
  return {
    instanceAdmin: options.instanceAdmin ?? false,
    sessionExpired: false,
    sessionGeneration: undefined,
    lang: 'en',
    session: null,
    authError: null,
    community: {
      ...community,
      viewer: {
        ...(viewer.role ? { role: viewer.role } : {}),
        communityModeration: [...viewer.communityModeration],
      },
    },
    tabs: [
      {
        href: '/c/c-modarea.coves.social/settings/bans',
        labelKey: 'routes.community.settings.bans',
      },
      {
        href: '/c/c-modarea.coves.social/settings/team',
        labelKey: 'routes.community.settings.team',
      },
    ],
    modlogHref: '/modlog?community=c-modarea.coves.social',
  } as unknown as TeamPageData
}

/** A pending invitation from owner A; expires 2026-12-05 12:00 UTC by default. */
export function invitationView(
  subject: DID,
  role: InvitationView['role'],
  fields: Partial<Omit<InvitationView, 'subject' | 'role'>> = {},
): InvitationView {
  return {
    id: `invitation-${subject.slice(-6)}-${role}`,
    community: COMMUNITY_DID,
    subject,
    role,
    inviter: ALICE_DID,
    createdAt: '2026-11-28T12:00:00.000Z',
    expiresAt: '2026-12-05T12:00:00.000Z',
    ...fields,
  }
}

/** Lookups bound to the page's mount target. */
export function teamDom(context: {
  target: () => HTMLElement
  flush: () => void
}) {
  /** Links into /profile/, in document order. */
  function profileLinks(): HTMLAnchorElement[] {
    return [
      ...context.target().querySelectorAll<HTMLAnchorElement>('a[href]'),
    ].filter((anchor) =>
      decodeURIComponent(anchor.getAttribute('href') ?? '').startsWith(
        '/profile/',
      ),
    )
  }

  function hrefOf(anchor: HTMLAnchorElement): string {
    return decodeURIComponent(anchor.getAttribute('href') ?? '')
  }

  /** The profile link whose href is exactly `href`. */
  function profileLinkTo(href: string): HTMLAnchorElement | undefined {
    return profileLinks().find((anchor) => hrefOf(anchor) === href)
  }

  /** The nearest ancestor of `element` that carries a role label. */
  function rowOf(element: Element | undefined): HTMLElement | undefined {
    let current = element?.parentElement ?? null
    while (current && current !== context.target().parentElement) {
      const text = collapsed(current)
      if (text.includes('Owner') || text.includes('Moderator')) return current
      current = current.parentElement
    }
    return undefined
  }

  async function waitForProfileLinkTo(
    href: string,
  ): Promise<HTMLAnchorElement> {
    let found: HTMLAnchorElement | undefined
    await vi.waitFor(() => {
      context.flush()
      found = profileLinkTo(href)
      expect(found, `profile link to "${href}"`).toBeDefined()
    })
    if (!found) throw new Error(`profile link to "${href}" not found`)
    return found
  }

  async function waitForText(text: string): Promise<void> {
    await vi.waitFor(() => {
      context.flush()
      expect(collapsed(context.target())).toContain(text)
    })
  }

  return {
    profileLinks,
    profileLinkTo,
    hrefOf,
    rowOf,
    waitForProfileLinkTo,
    waitForText,
  }
}
