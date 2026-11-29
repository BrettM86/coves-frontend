import { afterEach, describe, expect, it, vi } from 'vitest'
import type {
  AtUri,
  CID,
  ModerationActionView,
  ModerationAdminActionView,
  ModerationContentSnapshot,
} from '$lib/api/coves/types'
import { XrpcError } from '$lib/api/coves/xrpc'
import { log } from '$lib/app/util/log'
import type { DID } from '$lib/types/atproto'
import type { RestoreSnapshotClient } from './snapshots'
import { resolveRestoreSnapshots } from './snapshots'

const serviceDid = 'did:web:coves.test' as DID
const otherServiceDid = 'did:web:other.test' as DID

const subjectR1 =
  'at://did:plc:author1/social.coves.community.postv2/p1' as AtUri
const subjectR5 =
  'at://did:plc:author5/social.coves.community.postv2/p5' as AtUri
const subjectRA =
  'at://did:plc:authora/social.coves.community.postv2/pa' as AtUri
const subjectRB =
  'at://did:plc:authorb/social.coves.community.comment/cb' as AtUri

const snapshotR1: ModerationContentSnapshot = {
  title: 'Removed title r1',
  text: 'Removed text r1',
  capturedCid: 'bafyr1' as CID,
}
const snapshotR5: ModerationContentSnapshot = {
  text: 'Removed text r5',
  linkUrl: 'https://example.test/r5',
  capturedCid: 'bafyr5' as CID,
}
const snapshotR6: ModerationContentSnapshot = {
  text: 'Removed text r6',
  capturedCid: 'bafyr6' as CID,
}
const snapshotR7: ModerationContentSnapshot = {
  title: 'Removed title r7',
  capturedCid: 'bafyr7' as CID,
}
const snapshotRB: ModerationContentSnapshot = {
  text: 'Removed text rb',
  capturedCid: 'bafyrb' as CID,
}
const decoySnapshot: ModerationContentSnapshot = {
  text: 'Decoy text from another service',
  capturedCid: 'bafydecoy' as CID,
}

function removal(
  actionId: string,
  options: {
    contentSnapshot?: ModerationContentSnapshot
    refServiceDid?: DID
    subject?: AtUri
  } = {},
): ModerationActionView {
  return {
    ref: { serviceDid: options.refServiceDid ?? serviceDid, actionId },
    action: 'remove',
    authorityDid: serviceDid,
    scope: { kind: 'instance' },
    origin: 'local',
    createdAt: '2026-10-13T09:00:00.000Z',
    ...(options.subject ? { subject: { uri: options.subject } } : {}),
    ...(options.contentSnapshot
      ? { contentSnapshot: options.contentSnapshot }
      : {}),
  }
}

function restore(
  actionId: string,
  reversesActionId: string,
  options: { subject?: AtUri; reversesServiceDid?: DID } = {},
): ModerationActionView {
  return {
    ref: { serviceDid, actionId },
    action: 'restore',
    authorityDid: serviceDid,
    scope: { kind: 'instance' },
    origin: 'local',
    createdAt: '2026-10-14T09:00:00.000Z',
    reverses: {
      serviceDid: options.reversesServiceDid ?? serviceDid,
      actionId: reversesActionId,
    },
    ...(options.subject ? { subject: { uri: options.subject } } : {}),
  }
}

function fakeClient() {
  const listActions = vi.fn<RestoreSnapshotClient['listActions']>(async () => ({
    actions: [],
  }))
  const listAdminActions = vi.fn<RestoreSnapshotClient['listAdminActions']>(
    async () => ({ actions: [] }),
  )
  return { listActions, listAdminActions }
}

function flattenValues(value: unknown, seen = new Set<object>()): unknown[] {
  if (value === null || typeof value !== 'object') return [value]
  if (seen.has(value)) return []
  seen.add(value)
  return [
    value,
    ...Object.values(value).flatMap((nested) => flattenValues(nested, seen)),
  ]
}

describe('restore snapshots', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it.each<{
    view: string
    run: (
      client: RestoreSnapshotClient,
    ) => ReturnType<typeof resolveRestoreSnapshots>
  }>([
    {
      view: 'public',
      run: (client) =>
        resolveRestoreSnapshots(client, 'public', [
          removal('r1', { contentSnapshot: snapshotR1, subject: subjectR1 }),
          restore('rs1', 'r1', { subject: subjectR1 }),
        ]),
    },
    {
      view: 'admin',
      run: (client) =>
        resolveRestoreSnapshots(client, 'admin', [
          {
            action: removal('r1', { subject: subjectR1 }),
            contentSnapshot: snapshotR1,
          },
          { action: restore('rs1', 'r1', { subject: subjectR1 }) },
        ]),
    },
  ])(
    'C17-R1: $view restore uses the same-page removal snapshot without a request',
    async ({ run }) => {
      const client = fakeClient()

      const snapshots = await run(client)

      expect(snapshots).toEqual({ 'did:web:coves.test rs1': snapshotR1 })
      expect(client.listActions).not.toHaveBeenCalled()
      expect(client.listAdminActions).not.toHaveBeenCalled()
    },
  )

  it('C17-R2: public off-page restore looks up its subject removals once and takes the snapshot of the matching ref', async () => {
    const client = fakeClient()
    client.listActions.mockResolvedValue({
      actions: [
        removal('r5', {
          refServiceDid: otherServiceDid,
          contentSnapshot: decoySnapshot,
          subject: subjectR5,
        }),
        removal('r5', { contentSnapshot: snapshotR5, subject: subjectR5 }),
      ],
    })

    const snapshots = await resolveRestoreSnapshots(client, 'public', [
      restore('rs5', 'r5', { subject: subjectR5 }),
    ])

    expect(client.listActions).toHaveBeenCalledTimes(1)
    expect(client.listActions).toHaveBeenCalledWith({
      subject: 'at://did:plc:author5/social.coves.community.postv2/p5',
      action: 'remove',
      limit: 100,
    })
    expect(snapshots).toEqual({ 'did:web:coves.test rs5': snapshotR5 })
  })

  it.each<{ name: string; actions: ModerationActionView[] }>([
    {
      name: 'only a removal from another service',
      actions: [
        removal('r5', {
          refServiceDid: otherServiceDid,
          contentSnapshot: decoySnapshot,
          subject: subjectR5,
        }),
      ],
    },
    {
      name: 'no removal r5',
      actions: [
        removal('r6', { contentSnapshot: snapshotR6, subject: subjectR5 }),
      ],
    },
    {
      name: 'the matching removal without a snapshot',
      actions: [removal('r5', { subject: subjectR5 })],
    },
  ])(
    'C17-R2: a public lookup returning $name leaves the restore without a snapshot',
    async ({ actions }) => {
      const client = fakeClient()
      client.listActions.mockResolvedValue({ actions })

      const snapshots = await resolveRestoreSnapshots(client, 'public', [
        restore('rs5', 'r5', { subject: subjectR5 }),
      ])

      expect(client.listActions).toHaveBeenCalledTimes(1)
      expect(client.listActions).toHaveBeenCalledWith({
        subject: 'at://did:plc:author5/social.coves.community.postv2/p5',
        action: 'remove',
        limit: 100,
      })
      expect(snapshots).toEqual({})
    },
  )

  it.each<{ name: string; entries: ModerationActionView[] }>([
    {
      name: 'a public restore without a subject',
      entries: [restore('rs3', 'r3')],
    },
    {
      name: 'a restore reversing an action of another service',
      entries: [
        removal('r4', {
          refServiceDid: otherServiceDid,
          contentSnapshot: decoySnapshot,
          subject: subjectR5,
        }),
        restore('rs4', 'r4', {
          subject: subjectR5,
          reversesServiceDid: otherServiceDid,
        }),
      ],
    },
  ])(
    'C17-R3: $name is not resolved and makes no request',
    async ({ entries }) => {
      const client = fakeClient()

      const snapshots = await resolveRestoreSnapshots(client, 'public', [
        removal('r1', { contentSnapshot: snapshotR1, subject: subjectR1 }),
        restore('rs1', 'r1', { subject: subjectR1 }),
        ...entries,
      ])

      expect(snapshots).toEqual({ 'did:web:coves.test rs1': snapshotR1 })
      expect(client.listActions).not.toHaveBeenCalled()
      expect(client.listAdminActions).not.toHaveBeenCalled()
    },
  )

  it('C17-R3: a rejected lookup leaves only that restore without a snapshot and warns once with the error name only', async () => {
    const warn = vi.spyOn(log, 'warn').mockImplementation(() => {})
    const client = fakeClient()
    client.listActions.mockImplementation(async ({ subject }) => {
      if (subject === subjectRA) {
        throw new XrpcError(
          502,
          'UpstreamFailure',
          `lookup failed for ${subjectRA}`,
        )
      }
      return {
        actions: [
          removal('rb', { contentSnapshot: snapshotRB, subject: subjectRB }),
        ],
      }
    })

    await expect(
      resolveRestoreSnapshots(client, 'public', [
        restore('rsa', 'ra', { subject: subjectRA }),
        restore('rsb', 'rb', { subject: subjectRB }),
      ]),
    ).resolves.toEqual({ 'did:web:coves.test rsb': snapshotRB })

    expect(warn).toHaveBeenCalledTimes(1)
    const logged = JSON.stringify(warn.mock.calls)
    expect(logged).toContain('UpstreamFailure')
    for (const forbidden of [
      'at://did:plc:authora/social.coves.community.postv2/pa',
      'at://did:plc:authorb/social.coves.community.comment/cb',
      'did:plc:authora',
      'did:plc:authorb',
    ]) {
      expect(logged).not.toContain(forbidden)
    }
    const loggedValues = warn.mock.calls
      .flat()
      .flatMap((argument) => flattenValues(argument))
    expect(loggedValues.some((value) => value instanceof Error)).toBe(false)
  })

  it('C17-R4: admin off-page restore looks up its removal by action ID and takes the top-level snapshot of the matching ref', async () => {
    const client = fakeClient()
    const decoyEntry: ModerationAdminActionView = {
      action: removal('r7', { refServiceDid: otherServiceDid }),
      contentSnapshot: decoySnapshot,
    }
    const matchingEntry: ModerationAdminActionView = {
      action: removal('r7'),
      contentSnapshot: snapshotR7,
    }
    client.listAdminActions.mockResolvedValue({
      actions: [decoyEntry, matchingEntry],
    })

    const snapshots = await resolveRestoreSnapshots(client, 'admin', [
      { action: restore('rs7', 'r7', { subject: subjectR1 }) },
    ])

    expect(client.listAdminActions).toHaveBeenCalledWith(
      expect.objectContaining({ actionId: 'r7' }),
    )
    expect(client.listActions).not.toHaveBeenCalled()
    expect(snapshots).toEqual({ 'did:web:coves.test rs7': snapshotR7 })
  })
})
