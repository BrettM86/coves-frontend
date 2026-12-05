import { afterEach, describe, expect, it, vi } from 'vitest'
import type {
  AtUri,
  CommunityViewDetailed,
  ModerationActionView,
  ModerationAdminActionView,
  ProfileViewDetailed,
} from '$lib/api/coves/types'
import { XrpcError } from '$lib/api/coves/xrpc'
import { log } from '$lib/app/util/log'
import type { DID, Handle } from '$lib/types/atproto'
import type { ModlogNameClient } from './names'
import { resolveModlogNames } from './names'

const actorA = 'did:plc:alice' as DID
const actorB = 'did:plc:bob' as DID
const communityA = 'did:plc:gaming' as DID
const communityB = 'did:plc:reading' as DID

function action(actorDid: DID, communityDid: DID): ModerationActionView {
  return {
    ref: { serviceDid: 'did:web:coves.test' as DID, actionId: 'act-1' },
    action: 'remove',
    authorityDid: 'did:web:coves.test' as DID,
    scope: { kind: 'instance' },
    origin: 'local',
    createdAt: '2026-10-08T09:00:00.000Z',
    actor: { did: actorDid },
    subject: {
      uri: 'at://did:plc:author/social.coves.community.postv2/r1' as AtUri,
      communityDid,
    },
  }
}

function profile(did: DID, handle?: Handle): ProfileViewDetailed {
  return { did, createdAt: '2026-10-08T09:00:00.000Z', handle }
}

function community(
  did: DID,
  name: string,
  displayName?: string,
): CommunityViewDetailed {
  return {
    did,
    name,
    displayName,
    subscriberCount: 0,
    memberCount: 0,
    postCount: 0,
    createdAt: '2026-10-08T09:00:00.000Z',
    allowExternalDiscovery: true,
  }
}

function fakeClient() {
  const getProfile = vi.fn<ModlogNameClient['getProfile']>(async ({ actor }) =>
    actor === actorA
      ? profile(actorA, 'alice.test' as Handle)
      : profile(actorB, 'bob.test' as Handle),
  )
  const getCommunity = vi.fn<ModlogNameClient['getCommunity']>(
    async ({ community: did }) =>
      did === communityA
        ? community(communityA, 'gaming', 'Gaming')
        : community(communityB, 'reading'),
  )
  return { getProfile, getCommunity }
}

describe('modlog names', () => {
  it('M12-B2: looks up each distinct actor DID once across repeated actions', async () => {
    const client = fakeClient()
    const names = await resolveModlogNames(client, [
      action(actorA, communityA),
      action(actorB, communityA),
      action(actorA, communityA),
    ])

    expect(names).toEqual({
      actorHandles: {
        'did:plc:alice': 'alice.test',
        'did:plc:bob': 'bob.test',
      },
      communityNames: { 'did:plc:gaming': 'Gaming' },
    })
    expect(client.getProfile).toHaveBeenCalledTimes(2)
    expect(client.getProfile).toHaveBeenCalledWith({ actor: actorA })
    expect(client.getProfile).toHaveBeenCalledWith({ actor: actorB })
  })

  it.each([
    { description: 'missing handle', unresolvedHandle: undefined },
    {
      description: 'handle.invalid',
      unresolvedHandle: 'handle.invalid' as Handle,
    },
  ])(
    'M12-B2: $description is absent while another actor resolves',
    async ({ unresolvedHandle }) => {
      const client = fakeClient()
      client.getProfile.mockImplementation(async ({ actor }) =>
        actor === actorA
          ? profile(actorA, 'alice.test' as Handle)
          : profile(actorB, unresolvedHandle),
      )

      const names = await resolveModlogNames(client, [
        action(actorA, communityA),
        action(actorB, communityA),
      ])

      expect(names).toEqual({
        actorHandles: { 'did:plc:alice': 'alice.test' },
        communityNames: { 'did:plc:gaming': 'Gaming' },
      })
      expect(client.getProfile).toHaveBeenCalledTimes(2)
      expect(client.getProfile).toHaveBeenCalledWith({ actor: actorA })
      expect(client.getProfile).toHaveBeenCalledWith({ actor: actorB })
    },
  )

  it('M12-B3: a rejected actor lookup leaves that DID absent and preserves the other actor', async () => {
    const client = fakeClient()
    client.getProfile.mockImplementation(async ({ actor }) => {
      if (actor === actorB) throw new Error('profile unavailable')
      return profile(actorA, 'alice.test' as Handle)
    })

    const names = await resolveModlogNames(client, [
      action(actorA, communityA),
      action(actorB, communityA),
    ])

    expect(names).toEqual({
      actorHandles: { 'did:plc:alice': 'alice.test' },
      communityNames: { 'did:plc:gaming': 'Gaming' },
    })
    expect(client.getProfile).toHaveBeenCalledTimes(2)
    expect(client.getProfile).toHaveBeenCalledWith({ actor: actorA })
    expect(client.getProfile).toHaveBeenCalledWith({ actor: actorB })
  })

  it('M12-B4: looks up each distinct community DID once, preferring displayName then name', async () => {
    const client = fakeClient()
    const names = await resolveModlogNames(client, [
      action(actorA, communityA),
      action(actorA, communityB),
      action(actorA, communityA),
    ])

    expect(names).toEqual({
      actorHandles: { 'did:plc:alice': 'alice.test' },
      communityNames: {
        'did:plc:gaming': 'Gaming',
        'did:plc:reading': 'reading',
      },
    })
    expect(client.getCommunity).toHaveBeenCalledTimes(2)
    expect(client.getCommunity).toHaveBeenCalledWith({ community: communityA })
    expect(client.getCommunity).toHaveBeenCalledWith({ community: communityB })
  })

  it('M12-B5: a rejected community lookup leaves that DID absent and preserves the other community', async () => {
    const client = fakeClient()
    client.getCommunity.mockImplementation(async ({ community: did }) => {
      if (did === communityB) throw new Error('community unavailable')
      return community(communityA, 'gaming', 'Gaming')
    })

    const names = await resolveModlogNames(client, [
      action(actorA, communityA),
      action(actorA, communityB),
    ])

    expect(names).toEqual({
      actorHandles: { 'did:plc:alice': 'alice.test' },
      communityNames: { 'did:plc:gaming': 'Gaming' },
    })
    expect(client.getCommunity).toHaveBeenCalledTimes(2)
    expect(client.getCommunity).toHaveBeenCalledWith({ community: communityA })
    expect(client.getCommunity).toHaveBeenCalledWith({ community: communityB })
  })
})

describe('modlog subject author names', () => {
  it('U4: resolves the author of each admin subject, preferring the private subject, once per DID', async () => {
    const getProfile = vi.fn<ModlogNameClient['getProfile']>(
      async ({ actor }) =>
        profile(actor as DID, `${actor.slice(8)}.test` as Handle),
    )
    const getCommunity = vi.fn<ModlogNameClient['getCommunity']>(async () =>
      community(communityA, 'gaming', 'Gaming'),
    )
    const base = action(actorA, communityA)
    const adminActions: ModerationAdminActionView[] = [
      {
        action: {
          ...base,
          subject: {
            uri: 'at://did:plc:publicrepo/social.coves.community.postv2/p1' as AtUri,
          },
        },
        actorDid: 'did:plc:mod1' as DID,
        privateSubject: {
          uri: 'at://did:plc:author1/social.coves.community.postv2/p1' as AtUri,
        },
      },
      {
        action: {
          ...base,
          subject: {
            uri: 'at://did:plc:author2/social.coves.community.comment/c1' as AtUri,
          },
        },
        actorDid: 'did:plc:mod1' as DID,
      },
      {
        action: {
          ...base,
          subject: {
            uri: 'at://did:plc:author2/social.coves.community.postv2/p2' as AtUri,
          },
        },
      },
    ]

    const names = await resolveModlogNames(
      { getProfile, getCommunity },
      adminActions.map((entry) => entry.action),
      adminActions,
    )

    expect(names.actorHandles).toEqual({
      'did:plc:alice': 'alice.test',
      'did:plc:mod1': 'mod1.test',
      'did:plc:author1': 'author1.test',
      'did:plc:author2': 'author2.test',
    })
    expect(getProfile).toHaveBeenCalledTimes(4)
    expect(getProfile).not.toHaveBeenCalledWith({
      actor: 'did:plc:publicrepo',
    })
  })
  it('F7: a legacy community-owned post subject has no author to look up', async () => {
    const getProfile = vi.fn<ModlogNameClient['getProfile']>(
      async ({ actor }) =>
        profile(actor as DID, `${actor.slice(8)}.test` as Handle),
    )
    const getCommunity = vi.fn<ModlogNameClient['getCommunity']>(async () =>
      community(communityA, 'gaming', 'Gaming'),
    )
    const base = action(actorA, communityA)
    const adminActions: ModerationAdminActionView[] = [
      {
        action: { ...base, subject: undefined },
        actorDid: 'did:plc:mod1' as DID,
        privateSubject: {
          uri: 'at://did:plc:community/social.coves.community.post/x' as AtUri,
        },
      },
    ]

    const names = await resolveModlogNames(
      { getProfile, getCommunity },
      adminActions.map((entry) => entry.action),
      adminActions,
    )

    expect(names.actorHandles).toEqual({
      'did:plc:alice': 'alice.test',
      'did:plc:mod1': 'mod1.test',
    })
    expect(getProfile).not.toHaveBeenCalledWith({
      actor: 'did:plc:community',
    })
  })
})

describe('modlog name lookup budget', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  const actorDids = Array.from(
    { length: 20 },
    (_, index) => `did:plc:actor${index}` as DID,
  )
  const communityDids = Array.from(
    { length: 20 },
    (_, index) => `did:plc:community${index}` as DID,
  )
  const manyActions = actorDids.map((actorDid, index) =>
    action(actorDid, communityDids[index] ?? communityA),
  )

  it('keeps at most 8 actor and community lookups in flight while still resolving every distinct DID once', async () => {
    let inFlight = 0
    let maxInFlight = 0
    const pending: Array<() => void> = []
    function deferred<T>(value: T): Promise<T> {
      inFlight += 1
      maxInFlight = Math.max(maxInFlight, inFlight)
      return new Promise<T>((resolve) => {
        pending.push(() => {
          inFlight -= 1
          resolve(value)
        })
      })
    }
    const getProfile = vi.fn<ModlogNameClient['getProfile']>(({ actor }) =>
      deferred(profile(actor as DID, `${actor.slice(8)}.test` as Handle)),
    )
    const getCommunity = vi.fn<ModlogNameClient['getCommunity']>(
      ({ community: did }) =>
        deferred(community(did as DID, did.slice(8), `Name ${did.slice(8)}`)),
    )

    let settled = false
    const result = resolveModlogNames(
      { getProfile, getCommunity },
      manyActions,
    ).finally(() => {
      settled = true
    })
    while (!settled) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      pending.splice(0).forEach((resolve) => resolve())
    }
    const names = await result

    expect(maxInFlight).toBeLessThanOrEqual(8)
    expect(getProfile).toHaveBeenCalledTimes(20)
    expect(getCommunity).toHaveBeenCalledTimes(20)
    for (const did of actorDids) {
      expect(getProfile).toHaveBeenCalledWith({ actor: did })
      expect(names.actorHandles[did]).toBe(`${did.slice(8)}.test`)
    }
    for (const did of communityDids) {
      expect(getCommunity).toHaveBeenCalledWith({ community: did })
      expect(names.communityNames[did]).toBe(`Name ${did.slice(8)}`)
    }
  })

  it('logs one summary warning with failed and total counts and distinct failure kinds, without DIDs', async () => {
    const warn = vi.spyOn(log, 'warn').mockImplementation(() => {})
    const client = fakeClient()
    client.getProfile.mockImplementation(async ({ actor }) => {
      if (actor === actorB) {
        throw new XrpcError(429, 'RateLimitExceeded', 'slow down')
      }
      return profile(actorA, 'alice.test' as Handle)
    })
    client.getCommunity.mockImplementation(async ({ community: did }) => {
      if (did === communityA) {
        throw new XrpcError(429, 'RateLimitExceeded', 'slow down')
      }
      throw new Error('network down')
    })

    const names = await resolveModlogNames(client, [
      action(actorA, communityA),
      action(actorB, communityB),
    ])

    expect(names).toEqual({
      actorHandles: { 'did:plc:alice': 'alice.test' },
      communityNames: {},
    })
    expect(warn).toHaveBeenCalledTimes(1)
    const [message, error, fields] = warn.mock.calls[0] ?? []
    expect(typeof message).toBe('string')
    expect(error).toBeUndefined()
    expect(fields).toEqual({
      failed: 3,
      total: 4,
      reasons: '429 RateLimitExceeded, Error',
    })
    const logged = JSON.stringify(warn.mock.calls)
    for (const did of [actorA, actorB, communityA, communityB]) {
      expect(logged).not.toContain(did)
    }
  })

  it('does not warn when every lookup succeeds', async () => {
    const warn = vi.spyOn(log, 'warn').mockImplementation(() => {})

    await resolveModlogNames(fakeClient(), [
      action(actorA, communityA),
      action(actorB, communityB),
    ])

    expect(warn).not.toHaveBeenCalled()
  })

  it.each([
    {
      caseName: 'public entry, community in the scope',
      scope: { kind: 'community', communityDid: communityA },
      authorityDid: 'did:web:coves.test' as DID,
      admin: false,
    },
    {
      caseName: 'admin entry, community only as the authority',
      scope: { kind: 'community' },
      authorityDid: communityA,
      admin: true,
    },
  ] satisfies Array<{
    caseName: string
    scope: ModerationActionView['scope']
    authorityDid: DID
    admin: boolean
  }>)(
    'resolves the community of a community-scope entry with no actor and a withheld subject ($caseName)',
    async ({ scope, authorityDid, admin }) => {
      const entry: ModerationActionView = {
        ref: { serviceDid: 'did:web:coves.test' as DID, actionId: 'act-1' },
        action: 'remove',
        authorityDid,
        scope,
        origin: 'local',
        createdAt: '2026-10-08T09:00:00.000Z',
      }
      const client = fakeClient()

      const names = await resolveModlogNames(
        client,
        [entry],
        admin ? [{ action: entry }] : [],
      )

      expect(client.getCommunity).toHaveBeenCalledTimes(1)
      expect(client.getCommunity).toHaveBeenCalledWith({
        community: communityA,
      })
      expect(names.communityNames).toEqual({ 'did:plc:gaming': 'Gaming' })
    },
  )

  it.each([
    {
      caseName: 'public entry with the community in its scope',
      entry: {
        action: {
          ...action(actorA, communityA),
          scope: { kind: 'community', communityDid: communityA },
          subject: { uri: `at://${actorB}` as AtUri },
        },
      },
      admin: false,
    },
    {
      caseName:
        'admin entry with the account on the private subject and the community only as the authority',
      entry: {
        action: {
          ref: { serviceDid: 'did:web:coves.test' as DID, actionId: 'act-1' },
          action: 'remove',
          authorityDid: communityA,
          scope: { kind: 'community' },
          origin: 'local',
          createdAt: '2026-10-08T09:00:00.000Z',
        },
        actorDid: actorA,
        privateSubject: { uri: `at://${actorB}` as AtUri },
      },
      admin: true,
    },
  ] satisfies Array<{
    caseName: string
    entry: ModerationAdminActionView
    admin: boolean
  }>)(
    "B7: resolves an account subject's handle and its scope community ($caseName)",
    async ({ entry, admin }) => {
      const names = await resolveModlogNames(
        fakeClient(),
        [entry.action],
        admin ? [entry] : [],
      )

      expect(names).toEqual({
        actorHandles: {
          'did:plc:alice': 'alice.test',
          'did:plc:bob': 'bob.test',
        },
        communityNames: { 'did:plc:gaming': 'Gaming' },
      })
    },
  )
})
