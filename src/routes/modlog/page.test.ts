import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { XrpcError } from '$lib/api/coves/xrpc'
import { log } from '$lib/app/util/log'
import type {
  AtUri,
  CID,
  ListActionsOutput,
  ListActionsParams,
  ListAdminActionsParams,
  ModerationActionView,
  ModerationAdminActionView,
  ModerationContentSnapshot,
} from '$lib/api/coves/types'
import type { DID } from '$lib/types/atproto'

const mockCovesMethods = vi.hoisted(() => ({
  listActions: vi.fn(),
  listAdminActions: vi.fn(),
  getViewerAuthority: vi.fn(),
  getProfile: vi.fn(),
  getCommunity: vi.fn(),
}))

vi.mock('$lib/api/client.svelte', () => ({ coves: () => mockCovesMethods }))

import { load } from './+page'

function makeArgs(
  path = '/modlog',
  session: {
    authenticated: boolean
    did: string
    handle: string
  } | null = null,
): Parameters<typeof load>[0] {
  return {
    url: new URL(path, 'http://localhost'),
    fetch: globalThis.fetch,
    params: {},
    parent: vi.fn().mockResolvedValue({ session }),
  } as unknown as Parameters<typeof load>[0]
}

const signedInSession = {
  authenticated: true,
  did: 'did:plc:viewer',
  handle: 'viewer.test',
}

const adminEntry: ModerationAdminActionView = {
  action: {
    ref: { serviceDid: 'did:web:coves.test' as DID, actionId: 'adm-1' },
    action: 'label',
    authorityDid: 'did:web:coves.test' as DID,
    scope: { kind: 'instance' },
    origin: 'local',
    createdAt: '2026-10-08T09:00:00.000Z',
  },
}

const adminDetailsEntries: ModerationAdminActionView[] = [
  {
    action: {
      ...adminEntry.action,
      ref: { ...adminEntry.action.ref, actionId: 'adm-1' },
      actor: { did: 'did:plc:mod1' as DID },
    },
    actorDid: 'did:plc:mod1' as DID,
  },
  {
    action: {
      ...adminEntry.action,
      ref: { ...adminEntry.action.ref, actionId: 'adm-2' },
    },
    actorDid: 'did:plc:admin2' as DID,
  },
  {
    action: {
      ...adminEntry.action,
      ref: { ...adminEntry.action.ref, actionId: 'adm-3' },
    },
    privateSubject: {
      uri: 'at://did:plc:author/social.coves.community.postv2/hidden' as AtUri,
      communityDid: 'did:plc:hiddencomm' as DID,
    },
  },
]

const snapshotR5: ModerationContentSnapshot = {
  text: 'Removed text r5',
  capturedCid: 'bafyr5' as CID,
}

const snapshotR7: ModerationContentSnapshot = {
  title: 'Removed title r7',
  capturedCid: 'bafyr7' as CID,
}

function restoreSnapshotAction(
  actionId: string,
  action: 'remove' | 'restore',
  reversesActionId?: string,
): ModerationActionView {
  return {
    ref: { serviceDid: 'did:web:coves.test' as DID, actionId },
    action,
    authorityDid: 'did:web:coves.test' as DID,
    scope: { kind: 'instance' },
    origin: 'local',
    createdAt: '2026-10-14T09:00:00.000Z',
    subject: {
      uri: 'at://did:plc:author/social.coves.community.postv2/p5' as AtUri,
    },
    ...(reversesActionId
      ? {
          reverses: {
            serviceDid: 'did:web:coves.test' as DID,
            actionId: reversesActionId,
          },
        }
      : {}),
  }
}

describe('modlog loader', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  beforeEach(() => {
    mockCovesMethods.listActions.mockReset()
    mockCovesMethods.listActions.mockResolvedValue({ actions: [] })
    mockCovesMethods.listAdminActions.mockReset()
    mockCovesMethods.getViewerAuthority.mockReset()
    mockCovesMethods.getProfile.mockReset()
    mockCovesMethods.getProfile.mockResolvedValue({
      did: 'did:plc:alice',
      handle: 'alice.test',
    })
    mockCovesMethods.getCommunity.mockReset()
    mockCovesMethods.getCommunity.mockResolvedValue({
      did: 'did:plc:gaming',
      name: 'gaming',
      displayName: 'Gaming',
    })
  })

  it('B1: requests the first 50 public actions and returns the actions and cursor', async () => {
    const upstream: ListActionsOutput = {
      actions: [
        {
          ref: { serviceDid: 'did:web:coves.test' as DID, actionId: 'act-2' },
          action: 'remove',
          reason: 'social.coves.moderation.defs#reasonSpam',
          createdAt: '2026-10-07T12:00:00.000Z',
          authorityDid: 'did:web:coves.test' as DID,
          scope: { kind: 'instance' },
          origin: 'local',
          subject: {
            uri: 'at://did:plc:author/social.coves.community.postv2/p1' as AtUri,
            cid: 'bafyp1' as CID,
          },
        },
      ],
      cursor: 'next-1',
    }
    mockCovesMethods.listActions.mockResolvedValue(upstream)

    const result = await load(makeArgs())

    expect(mockCovesMethods.listActions).toHaveBeenCalledTimes(1)
    expect(mockCovesMethods.listActions).toHaveBeenCalledWith({ limit: 50 })
    expect(result).toEqual({
      view: 'public',
      adminViewAllowed: false,
      actions: upstream.actions,
      cursor: 'next-1',
      names: { actorHandles: {}, communityNames: {} },
      restoreSnapshots: {},
    })
  })

  it('B1: forwards the public URL filters and cursor as exact listActions parameters', async () => {
    mockCovesMethods.listActions.mockResolvedValue({ actions: [] })

    await load(
      makeArgs(
        '/modlog?action=remove&type=comment&community=gaming&actor=alice.test&since=2026-10-01T00:00:00Z&until=2026-10-04T00:00:00Z&cursor=c1',
      ),
    )

    expect(mockCovesMethods.listActions).toHaveBeenCalledTimes(1)
    expect(mockCovesMethods.listActions).toHaveBeenCalledWith({
      limit: 50,
      cursor: 'c1',
      action: 'remove',
      collection: 'social.coves.community.comment',
      community: 'gaming',
      actor: 'alice.test',
      since: '2026-10-01T00:00:00Z',
      until: '2026-10-04T00:00:00Z',
    })
  })

  it.each([
    {
      path: '/modlog?community=gaming&action=label',
      expected: { limit: 50, community: 'gaming', action: 'label' },
    },
    { path: '/modlog?action=label', expected: { limit: 50 } },
  ])(
    'B2: $path requests listActions with a label action only alongside a community',
    async ({ path, expected }) => {
      await load(makeArgs(path))

      expect(mockCovesMethods.listActions).toHaveBeenCalledWith(expected)
    },
  )

  it('C14-B6: retries an invalid cursor without it and returns the replacement page with a notice', async () => {
    const secondPage: ListActionsOutput = {
      actions: [
        {
          ref: {
            serviceDid: 'did:web:coves.test' as DID,
            actionId: 'act-reset',
          },
          action: 'remove',
          authorityDid: 'did:web:coves.test' as DID,
          scope: { kind: 'instance' },
          origin: 'local',
          createdAt: '2026-10-08T09:00:00.000Z',
          actor: { did: 'did:plc:alice' as DID },
          subject: {
            uri: 'at://did:plc:author/social.coves.community.postv2/r1' as AtUri,
            communityDid: 'did:plc:gaming' as DID,
          },
        },
      ],
      cursor: 'after-reset',
    }
    mockCovesMethods.listActions
      .mockRejectedValueOnce(new XrpcError(400, 'InvalidCursor', 'bad cursor'))
      .mockResolvedValueOnce(secondPage)
    mockCovesMethods.getProfile.mockResolvedValue({
      did: 'did:plc:alice',
      handle: 'alice.test',
    })
    mockCovesMethods.getCommunity.mockResolvedValue({
      did: 'did:plc:gaming',
      name: 'gaming',
      displayName: 'Gaming',
    })

    await expect(
      load(makeArgs('/modlog?cursor=bad&actor=x')),
    ).resolves.toMatchObject({
      actions: secondPage.actions,
      cursor: 'after-reset',
      noticeCode: 'CursorReset',
    })
    expect(mockCovesMethods.listActions).toHaveBeenCalledTimes(2)
    expect(mockCovesMethods.listActions).toHaveBeenNthCalledWith(2, {
      limit: 50,
      actor: 'x',
    })
  })

  it('C14-B6: does not retry a moderation outage on a cursor page', async () => {
    // A retry would succeed, so a wrongly retried outage shows up as a page.
    mockCovesMethods.listActions
      .mockRejectedValueOnce(
        new XrpcError(503, 'ModerationUnavailable', 'down'),
      )
      .mockResolvedValueOnce({ actions: [] })

    const result = await load(makeArgs('/modlog?cursor=c1'))

    expect(mockCovesMethods.listActions).toHaveBeenCalledTimes(1)
    expect(result).toEqual({
      view: 'public',
      adminViewAllowed: false,
      actions: [],
      errorCode: 'ModerationUnavailable',
    })
  })

  it.each([
    {
      name: 'invalid origin on the first request',
      path: '/modlog?origin=bogus',
      firstErrorName: 'InvalidRequest',
      retryErrorName: undefined,
    },
    {
      name: 'invalid filters on a retry after an invalid cursor',
      path: '/modlog?cursor=bad&actor=x',
      firstErrorName: 'InvalidCursor',
      retryErrorName: 'InvalidRequest',
    },
  ])(
    'C14-B7: resolves $name to InvalidFilters',
    async ({ path, firstErrorName, retryErrorName }) => {
      mockCovesMethods.listActions.mockRejectedValueOnce(
        new XrpcError(400, firstErrorName, 'invalid request'),
      )
      if (retryErrorName) {
        mockCovesMethods.listActions.mockRejectedValueOnce(
          new XrpcError(400, retryErrorName, 'invalid request'),
        )
      }

      await expect(load(makeArgs(path))).resolves.toMatchObject({
        errorCode: 'InvalidFilters',
        actions: [],
      })
    },
  )

  it('B7: resolves a moderation outage to the named error state but rethrows other errors unchanged', async () => {
    mockCovesMethods.listActions.mockImplementationOnce(async () => {
      throw new XrpcError(503, 'ModerationUnavailable', 'down')
    })
    const outageResult = await load(makeArgs())

    const unexpected = new XrpcError(500, 'InternalServerError', 'boom')
    mockCovesMethods.listActions
      .mockReset()
      .mockImplementationOnce(async () => {
        throw unexpected
      })
    let rejected: unknown
    try {
      await load(makeArgs())
    } catch (error) {
      rejected = error
    }
    mockCovesMethods.listActions.mockReset()

    expect(outageResult).toEqual({
      view: 'public',
      adminViewAllowed: false,
      actions: [],
      errorCode: 'ModerationUnavailable',
    })
    expect(rejected).toBe(unexpected)
  })

  it('B7: a public moderation outage is logged by error name only', async () => {
    const logWarn = vi.spyOn(log, 'warn').mockImplementation(() => {})
    mockCovesMethods.listActions.mockRejectedValueOnce(
      new XrpcError(503, 'ModerationUnavailable', 'down did:plc:viewer'),
    )

    await load(makeArgs())

    expect(logWarn).toHaveBeenCalledWith(
      '[modlog] public log unavailable',
      'ModerationUnavailable',
    )
    expect(JSON.stringify(logWarn.mock.calls)).not.toContain('did:plc:viewer')
  })

  it('B7: an admin moderation outage is logged by error name only', async () => {
    const logWarn = vi.spyOn(log, 'warn').mockImplementation(() => {})
    mockCovesMethods.getViewerAuthority.mockResolvedValue({
      instanceAdmin: true,
    })
    mockCovesMethods.listAdminActions.mockRejectedValueOnce(
      new XrpcError(503, 'ModerationUnavailable', 'down did:plc:viewer'),
    )

    const result = await load(makeArgs('/modlog?view=admin', signedInSession))

    expect(result).toMatchObject({
      view: 'admin',
      errorCode: 'ModerationUnavailable',
    })
    expect(logWarn).toHaveBeenCalledWith(
      '[modlog] admin log unavailable',
      'ModerationUnavailable',
    )
    expect(JSON.stringify(logWarn.mock.calls)).not.toContain('did:plc:viewer')
  })

  it('B7: rethrows a 503 that is not the named moderation outage', async () => {
    const otherUnavailable = new XrpcError(503, 'ServiceUnavailable', 'busy')
    mockCovesMethods.listActions.mockImplementationOnce(async () => {
      throw otherUnavailable
    })

    await expect(load(makeArgs())).rejects.toBe(otherUnavailable)
  })

  it('U6: resolves the filtered community name even when no loaded entry is in it', async () => {
    mockCovesMethods.listActions.mockResolvedValue({ actions: [] })

    const result = await load(makeArgs('/modlog?community=did:plc:gaming'))

    expect(mockCovesMethods.getCommunity).toHaveBeenCalledWith({
      community: 'did:plc:gaming',
    })
    expect(result.names).toEqual({
      actorHandles: {},
      communityNames: { 'did:plc:gaming': 'Gaming' },
    })
  })

  it('R7: a ?community that is neither a DID nor a handle is not looked up', async () => {
    mockCovesMethods.listActions.mockResolvedValue({ actions: [] })

    await load(makeArgs('/modlog?community=!bad%20name'))

    expect(mockCovesMethods.getCommunity).not.toHaveBeenCalledWith({
      community: '!bad name',
    })
  })

  describe('modlog loader: admin access', () => {
    it('U6: admin view resolves the filtered community name even when no loaded entry is in it', async () => {
      mockCovesMethods.getViewerAuthority.mockResolvedValue({
        instanceAdmin: true,
      })
      mockCovesMethods.listAdminActions.mockResolvedValue({ actions: [] })

      const result = await load(
        makeArgs(
          '/modlog?view=admin&community=did:plc:gaming',
          signedInSession,
        ),
      )

      expect(result).toMatchObject({
        view: 'admin',
        names: {
          actorHandles: {},
          communityNames: { 'did:plc:gaming': 'Gaming' },
        },
      })
    })

    it.each([
      {
        name: 'instance admin',
        authority: { instanceAdmin: true, extra: 1 },
        allowed: true,
      },
      {
        name: 'non-admin',
        authority: { instanceAdmin: false },
        allowed: false,
      },
    ])(
      'L1: $name can load the public view with the right admin access',
      async ({ authority, allowed }) => {
        mockCovesMethods.getViewerAuthority.mockResolvedValue(authority)

        const result = await load(makeArgs('/modlog', signedInSession))

        expect(result).toMatchObject({
          view: 'public',
          adminViewAllowed: allowed,
        })
      },
    )

    it('L2: signed-out admin URL stays public without checking authority or listing admin actions', async () => {
      const result = await load(makeArgs('/modlog?view=admin'))

      expect(mockCovesMethods.getViewerAuthority).not.toHaveBeenCalled()
      expect(mockCovesMethods.listAdminActions).not.toHaveBeenCalled()
      expect(result).toMatchObject({ view: 'public', adminViewAllowed: false })
    })

    it.each([
      {
        name: 'unauthorized',
        error: new XrpcError(401, 'AuthRequired', 'sign in'),
        noticeCode: 'AdminAccessLost',
      },
      {
        name: 'unavailable',
        error: new XrpcError(503, 'ModerationUnavailable', 'down'),
        noticeCode: 'AdminViewUnavailable',
      },
      {
        name: 'server error',
        error: new XrpcError(500, 'InternalServerError', 'boom'),
        noticeCode: 'AdminViewUnavailable',
      },
      {
        name: 'network failure',
        error: new TypeError('fetch failed'),
        noticeCode: 'AdminViewUnavailable',
      },
    ])(
      'L3: $name authority check on an admin URL falls back to public with a notice',
      async ({ error, noticeCode }) => {
        vi.spyOn(log, 'error').mockImplementation(() => {})
        vi.spyOn(log, 'warn').mockImplementation(() => {})
        mockCovesMethods.getViewerAuthority.mockRejectedValue(error)

        const result = await load(
          makeArgs('/modlog?view=admin&actor=x&cursor=c1', signedInSession),
        )

        expect(mockCovesMethods.listActions).toHaveBeenCalledTimes(1)
        expect(mockCovesMethods.listActions).toHaveBeenCalledWith({
          actor: 'x',
          limit: 50,
        })
        expect(mockCovesMethods.listAdminActions).not.toHaveBeenCalled()
        expect(result).toMatchObject({
          view: 'public',
          adminViewAllowed: false,
          noticeCode,
        })
      },
    )

    it('L3: a confirmed non-admin on an admin URL gets the public log without a notice', async () => {
      mockCovesMethods.getViewerAuthority.mockResolvedValue({
        instanceAdmin: false,
      })

      const result = await load(makeArgs('/modlog?view=admin', signedInSession))

      expect(mockCovesMethods.listAdminActions).not.toHaveBeenCalled()
      expect(result).toMatchObject({ view: 'public', adminViewAllowed: false })
      expect(result.noticeCode).toBeUndefined()
    })

    it('L3: AuthRequired authority failure on an admin URL logs only the error name', async () => {
      const logWarn = vi.spyOn(log, 'warn').mockImplementation(() => {})
      mockCovesMethods.getViewerAuthority.mockRejectedValue(
        new XrpcError(401, 'AuthRequired', 'sign in did:plc:viewer'),
      )

      await load(makeArgs('/modlog?view=admin', signedInSession))

      expect(logWarn).toHaveBeenCalledWith(
        '[modlog] viewer authority read failed on the admin view',
        'AuthRequired',
      )
      expect(JSON.stringify(logWarn.mock.calls)).not.toContain('did:plc:viewer')
    })

    it.each([
      {
        name: 'network TypeError',
        error: new TypeError('fetch failed for did:plc:viewer token=abc123'),
        errorName: 'TypeError',
      },
      {
        name: 'client ParseError',
        error: new XrpcError(500, 'ParseError', 'bad body did:plc:viewer'),
        errorName: 'ParseError',
      },
    ])(
      'L3: $name authority failure denies admin view and logs only the error name',
      async ({ error, errorName }) => {
        const logError = vi.spyOn(log, 'error').mockImplementation(() => {})
        mockCovesMethods.getViewerAuthority.mockRejectedValue(error)

        const result = await load(makeArgs('/modlog', signedInSession))

        expect(result).toMatchObject({
          view: 'public',
          adminViewAllowed: false,
        })
        expect(logError).toHaveBeenCalledTimes(1)
        expect(logError).toHaveBeenCalledWith(
          '[modlog] viewer authority read failed',
          errorName,
        )
        const logged = JSON.stringify(logError.mock.calls)
        expect(logged).not.toContain('did:plc:viewer')
        expect(logged).not.toContain('abc123')
        expect(logged).not.toContain(error.message)
      },
    )

    it('L3: AuthRequired authority failure denies admin view without logging', async () => {
      const logError = vi.spyOn(log, 'error').mockImplementation(() => {})
      mockCovesMethods.getViewerAuthority.mockRejectedValue(
        new XrpcError(401, 'AuthRequired', 'sign in'),
      )

      const result = await load(makeArgs('/modlog', signedInSession))

      expect(result).toMatchObject({ view: 'public', adminViewAllowed: false })
      expect(logError).not.toHaveBeenCalled()
    })

    it.each([
      {
        name: 'label by actor, ignoring a stale action ID',
        path: '/modlog?view=admin&action=label&actionId=a9&actor=x',
        params: { action: 'label', actor: 'x', limit: 50 },
      },
      {
        name: 'retracted label by community and cursor',
        path: '/modlog?view=admin&action=retract-label&community=gaming&cursor=c2',
        params: {
          action: 'retract-label',
          community: 'gaming',
          cursor: 'c2',
          limit: 50,
        },
      },
    ])(
      'L4: admin view lists $name with exact admin filters',
      async ({ path, params }) => {
        mockCovesMethods.getViewerAuthority.mockResolvedValue({
          instanceAdmin: true,
        })
        mockCovesMethods.listAdminActions.mockResolvedValue({
          actions: [adminEntry],
          cursor: 'adm-next',
        })

        const result = await load(makeArgs(path, signedInSession))

        expect(mockCovesMethods.listAdminActions).toHaveBeenCalledTimes(1)
        expect(mockCovesMethods.listAdminActions).toHaveBeenCalledWith(params)
        expect(mockCovesMethods.listActions).not.toHaveBeenCalled()
        expect(result).toMatchObject({
          view: 'admin',
          adminViewAllowed: true,
          adminActions: [adminEntry],
          cursor: 'adm-next',
        })
      },
    )

    it('C16-B6/U4: resolves each distinct admin actor and subject author once and the private subject community', async () => {
      mockCovesMethods.getViewerAuthority.mockResolvedValue({
        instanceAdmin: true,
      })
      mockCovesMethods.listAdminActions.mockResolvedValue({
        actions: adminDetailsEntries,
      })
      mockCovesMethods.getProfile.mockImplementation(async ({ actor }) => ({
        did: actor,
        handle:
          actor === 'did:plc:mod1'
            ? 'first.admin'
            : actor === 'did:plc:admin2'
              ? 'second.admin'
              : 'post.author',
      }))
      mockCovesMethods.getCommunity.mockResolvedValue({
        did: 'did:plc:hiddencomm',
        name: 'hidden',
        displayName: 'Hidden Community',
      })

      const result = await load(makeArgs('/modlog?view=admin', signedInSession))

      expect(mockCovesMethods.getProfile).toHaveBeenCalledTimes(3)
      expect(mockCovesMethods.getProfile).toHaveBeenCalledWith({
        actor: 'did:plc:author',
      })
      expect(mockCovesMethods.getProfile).toHaveBeenCalledWith({
        actor: 'did:plc:mod1',
      })
      expect(mockCovesMethods.getProfile).toHaveBeenCalledWith({
        actor: 'did:plc:admin2',
      })
      expect(mockCovesMethods.getCommunity).toHaveBeenCalledWith({
        community: 'did:plc:hiddencomm',
      })
      expect(result).toMatchObject({
        view: 'admin',
        names: {
          actorHandles: {
            'did:plc:mod1': 'first.admin',
            'did:plc:admin2': 'second.admin',
            'did:plc:author': 'post.author',
          },
          communityNames: { 'did:plc:hiddencomm': 'Hidden Community' },
        },
      })
    })

    it('C16-B6: a failed private actor lookup leaves its DID absent without losing the admin page', async () => {
      mockCovesMethods.getViewerAuthority.mockResolvedValue({
        instanceAdmin: true,
      })
      mockCovesMethods.listAdminActions.mockResolvedValue({
        actions: adminDetailsEntries,
      })
      mockCovesMethods.getProfile.mockImplementation(async ({ actor }) => {
        if (actor === 'did:plc:admin2') throw new Error('lookup failed')
        return { did: actor, handle: 'first.admin' }
      })

      const result = await load(makeArgs('/modlog?view=admin', signedInSession))

      expect(result.view).toBe('admin')
      expect(mockCovesMethods.getProfile).toHaveBeenCalledWith({
        actor: 'did:plc:admin2',
      })
      expect(result.names?.actorHandles).toMatchObject({
        'did:plc:mod1': 'first.admin',
      })
      expect(result.names?.actorHandles).not.toHaveProperty('did:plc:admin2')
    })

    it('C16-B7: an expired admin cursor retries with the action filter and returns a reset notice', async () => {
      mockCovesMethods.getViewerAuthority.mockResolvedValue({
        instanceAdmin: true,
      })
      mockCovesMethods.listAdminActions
        .mockRejectedValueOnce(
          new XrpcError(400, 'InvalidCursor', 'bad cursor'),
        )
        .mockResolvedValueOnce({ actions: [adminEntry], cursor: 'adm-next' })

      await expect(
        load(
          makeArgs(
            '/modlog?view=admin&cursor=c1&action=label',
            signedInSession,
          ),
        ),
      ).resolves.toMatchObject({
        view: 'admin',
        noticeCode: 'CursorReset',
        adminActions: [adminEntry],
      })

      expect(mockCovesMethods.listAdminActions).toHaveBeenCalledTimes(2)
      expect(mockCovesMethods.listAdminActions).toHaveBeenNthCalledWith(1, {
        action: 'label',
        cursor: 'c1',
        limit: 50,
      })
      expect(mockCovesMethods.listAdminActions).toHaveBeenNthCalledWith(2, {
        action: 'label',
        limit: 50,
      })
    })

    it.each([
      {
        name: 'invalid filters on the first request',
        path: '/modlog?view=admin&action=label',
        first: new XrpcError(400, 'InvalidRequest', 'bad filters'),
        retry: undefined,
        errorCode: 'InvalidFilters',
        calls: 1,
      },
      {
        name: 'moderation outage on the first request',
        path: '/modlog?view=admin&action=label',
        first: new XrpcError(503, 'ModerationUnavailable', 'down'),
        retry: undefined,
        errorCode: 'ModerationUnavailable',
        calls: 1,
      },
      {
        name: 'invalid filters after an expired cursor',
        path: '/modlog?view=admin&cursor=c1&action=label',
        first: new XrpcError(400, 'InvalidCursor', 'bad cursor'),
        retry: new XrpcError(400, 'InvalidRequest', 'bad filters'),
        errorCode: 'InvalidFilters',
        calls: 2,
      },
      {
        name: 'moderation outage after an expired cursor',
        path: '/modlog?view=admin&cursor=c1&action=label',
        first: new XrpcError(400, 'InvalidCursor', 'bad cursor'),
        retry: new XrpcError(503, 'ModerationUnavailable', 'down'),
        errorCode: 'ModerationUnavailable',
        calls: 2,
      },
    ])(
      'C16-B8: $name returns the admin error state without loading public actions',
      async ({ path, first, retry, errorCode, calls }) => {
        mockCovesMethods.getViewerAuthority.mockResolvedValue({
          instanceAdmin: true,
        })
        mockCovesMethods.listAdminActions.mockRejectedValueOnce(first)
        if (retry)
          mockCovesMethods.listAdminActions.mockRejectedValueOnce(retry)

        await expect(
          load(makeArgs(path, signedInSession)),
        ).resolves.toMatchObject({
          view: 'admin',
          adminActions: [],
          errorCode,
        })
        expect(mockCovesMethods.listActions).not.toHaveBeenCalled()
        expect(mockCovesMethods.listAdminActions).toHaveBeenCalledTimes(calls)
      },
    )

    it('C17-W1: public view of an admin resolves restore snapshots from public listActions only', async () => {
      mockCovesMethods.getViewerAuthority.mockResolvedValue({
        instanceAdmin: true,
      })
      mockCovesMethods.listActions.mockImplementation(
        async (params: ListActionsParams) =>
          params.action === 'remove'
            ? {
                actions: [
                  {
                    ...restoreSnapshotAction('r5', 'remove'),
                    contentSnapshot: snapshotR5,
                  },
                ],
              }
            : { actions: [restoreSnapshotAction('rs5', 'restore', 'r5')] },
      )

      const result = await load(makeArgs('/modlog', signedInSession))

      expect(result.restoreSnapshots).toEqual({
        'did:web:coves.test rs5': {
          text: 'Removed text r5',
          capturedCid: 'bafyr5',
        },
      })
      expect(mockCovesMethods.listAdminActions).not.toHaveBeenCalled()
    })

    it('C17-W1: admin view resolves restore snapshots from listAdminActions by action ID', async () => {
      mockCovesMethods.getViewerAuthority.mockResolvedValue({
        instanceAdmin: true,
      })
      mockCovesMethods.listAdminActions.mockImplementation(
        async (
          params: ListAdminActionsParams,
        ): Promise<{ actions: ModerationAdminActionView[] }> =>
          params.actionId === 'r7'
            ? {
                actions: [
                  {
                    action: restoreSnapshotAction('r7', 'remove'),
                    contentSnapshot: snapshotR7,
                  },
                ],
              }
            : {
                actions: [
                  { action: restoreSnapshotAction('rs7', 'restore', 'r7') },
                ],
              },
      )

      const result = await load(makeArgs('/modlog?view=admin', signedInSession))

      expect(result.restoreSnapshots).toEqual({
        'did:web:coves.test rs7': {
          title: 'Removed title r7',
          capturedCid: 'bafyr7',
        },
      })
    })

    it('L5: denied admin view drops private filters and cursor but keeps a community label action on public fallback', async () => {
      mockCovesMethods.getViewerAuthority.mockResolvedValue({
        instanceAdmin: false,
      })

      const result = await load(
        makeArgs(
          '/modlog?view=admin&action=label&actionId=a9&community=gaming&cursor=c1',
          signedInSession,
        ),
      )

      expect(mockCovesMethods.listAdminActions).not.toHaveBeenCalled()
      expect(mockCovesMethods.listActions).toHaveBeenCalledTimes(1)
      expect(mockCovesMethods.listActions).toHaveBeenCalledWith({
        action: 'label',
        community: 'gaming',
        limit: 50,
      })
      expect(result).toMatchObject({ view: 'public', adminViewAllowed: false })
      expect(result.noticeCode).toBeUndefined()
    })

    it.each([
      {
        name: 'forbidden',
        error: new XrpcError(403, 'Forbidden', 'forbidden'),
      },
      {
        name: 'expired authentication',
        error: new XrpcError(401, 'AuthRequired', 'sign in'),
      },
    ])(
      'L6: $name admin listing falls back to public with an access-lost notice',
      async ({ error }) => {
        mockCovesMethods.getViewerAuthority.mockResolvedValue({
          instanceAdmin: true,
        })
        mockCovesMethods.listAdminActions.mockRejectedValue(error)

        const result = await load(
          makeArgs(
            '/modlog?view=admin&action=retract-label&actor=x&cursor=c1',
            signedInSession,
          ),
        )

        expect(mockCovesMethods.listActions).toHaveBeenCalledTimes(1)
        expect(mockCovesMethods.listActions).toHaveBeenCalledWith({
          actor: 'x',
          limit: 50,
        })
        expect(result).toMatchObject({
          view: 'public',
          adminViewAllowed: false,
          noticeCode: 'AdminAccessLost',
        })
      },
    )
  })
})
