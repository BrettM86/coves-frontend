import type { CovesClient } from '$lib/api/coves/client'
import type {
  AtUri,
  ModerationActionRef,
  ModerationActionView,
  ModerationAdminActionView,
  ModerationContentSnapshot,
} from '$lib/api/coves/types'
import { log } from '$lib/app/util/log'
import { runLookupBatches } from './names'

export type RestoreSnapshotClient = Pick<
  CovesClient,
  'listActions' | 'listAdminActions'
>

/** Restore entry key `${ref.serviceDid} ${ref.actionId}` → reversed removal's snapshot. */
export type RestoreSnapshots = Record<string, ModerationContentSnapshot>

export function resolveRestoreSnapshots(
  client: RestoreSnapshotClient,
  view: 'public',
  entries: readonly ModerationActionView[],
): Promise<RestoreSnapshots>
export function resolveRestoreSnapshots(
  client: RestoreSnapshotClient,
  view: 'admin',
  entries: readonly ModerationAdminActionView[],
): Promise<RestoreSnapshots>
export async function resolveRestoreSnapshots(
  client: RestoreSnapshotClient,
  view: 'public' | 'admin',
  entries:
    readonly ModerationActionView[] | readonly ModerationAdminActionView[],
): Promise<RestoreSnapshots> {
  const list: ReadonlyArray<ModerationActionView | ModerationAdminActionView> =
    entries
  // Public view: the action's own snapshot; admin view: the entry's
  // top-level snapshot.
  const pageEntries = list.map((entry) =>
    'ref' in entry
      ? { action: entry, snapshot: entry.contentSnapshot }
      : { action: entry.action, snapshot: entry.contentSnapshot },
  )
  const pageByRef = new Map(
    pageEntries.map((entry) => [refKey(entry.action.ref), entry]),
  )

  const snapshots: RestoreSnapshots = {}
  // Reversed action key → the off-page lookup and the restores it serves.
  const pending = new Map<
    string,
    { reverses: ModerationActionRef; subject?: AtUri; restoreKeys: string[] }
  >()
  for (const { action } of pageEntries) {
    const reverses = action.reverses
    if (action.action !== 'restore' || !reverses) continue
    // A removal recorded by another service cannot be looked up here.
    if (reverses.serviceDid !== action.ref.serviceDid) continue
    const restoreKey = refKey(action.ref)
    const reversedKey = refKey(reverses)
    const onPage = pageByRef.get(reversedKey)
    if (onPage) {
      if (onPage.snapshot) snapshots[restoreKey] = onPage.snapshot
      continue
    }
    // The public lookup is by subject; a restore without one has none.
    if (view === 'public' && !action.subject) continue
    const lookup = pending.get(reversedKey)
    if (lookup) lookup.restoreKeys.push(restoreKey)
    else {
      pending.set(reversedKey, {
        reverses,
        subject: action.subject?.uri,
        restoreKeys: [restoreKey],
      })
    }
  }

  const lookups = [...pending.values()].map(
    ({ reverses, subject, restoreKeys }) =>
      async () => {
        const matches = (ref: ModerationActionRef) =>
          ref.serviceDid === reverses.serviceDid &&
          ref.actionId === reverses.actionId
        let snapshot: ModerationContentSnapshot | undefined
        if (view === 'admin') {
          const { actions } = await client.listAdminActions({
            actionId: reverses.actionId,
          })
          snapshot = actions.find((entry) =>
            matches(entry.action.ref),
          )?.contentSnapshot
        } else if (subject) {
          const { actions } = await client.listActions({
            subject,
            action: 'remove',
            limit: 100,
          })
          snapshot = actions.find((action) =>
            matches(action.ref),
          )?.contentSnapshot
        }
        if (!snapshot) return
        for (const restoreKey of restoreKeys) snapshots[restoreKey] = snapshot
      },
  )
  // A failed lookup leaves its restores without a snapshot.
  const { failed, reasons } = await runLookupBatches(lookups)
  if (failed > 0) {
    log.warn('[modlog] restore snapshot lookups failed', undefined, {
      failed,
      total: lookups.length,
      reasons: reasons.join(', '),
    })
  }
  return snapshots
}

function refKey(ref: ModerationActionRef): string {
  return `${ref.serviceDid} ${ref.actionId}`
}
