import type { ModerationView } from '$lib/api/coves/types'
import type { DID } from '$lib/types/atproto'

/** Where a community is hosted relative to this deployment. */
export type CommunityHosting = 'local' | 'remote' | 'unknown'

/**
 * Classifies a community by its `origin` against the deployment's local
 * domain, with the comparison `canonicalCommunityParam` uses. Without an
 * origin or a configured local domain the hosting is unknown.
 */
export function communityHosting(
  origin: string | undefined,
  localDomain: string | null,
): CommunityHosting {
  const normalized = origin?.trim().toLowerCase()
  if (!normalized || localDomain === null) return 'unknown'
  return normalized === localDomain ? 'local' : 'remote'
}

/**
 * The `scope.communityDid` of the first community source of an nsfw content
 * label. Moderation data arrives unchecked, so malformed shapes yield
 * undefined.
 */
export function communityLabelSourceDid(content: {
  moderation?: ModerationView
}): DID | undefined {
  const contentLabels: unknown = content.moderation?.contentLabels
  if (!Array.isArray(contentLabels)) return undefined
  for (const label of contentLabels) {
    if (label?.value !== 'nsfw' || !Array.isArray(label.sources)) continue
    for (const source of label.sources) {
      if (source?.scope?.kind !== 'community') continue
      const communityDid: unknown = source.scope.communityDid
      return typeof communityDid === 'string'
        ? (communityDid as DID)
        : undefined
    }
  }
  return undefined
}
