import type { ModerationView } from '$lib/api/coves/types'

/** Self-label attached to a post or comment the author marked NSFW. */
export const NSFW_SELF_LABELS = {
  $type: 'com.atproto.label.defs#selfLabels',
  values: [{ val: 'nsfw' }],
}

/** Read self-labels at the API boundary; federated records may be malformed. */
export function hasNSFWLabel(labels: unknown): boolean {
  if (!labels || typeof labels !== 'object' || !('values' in labels))
    return false
  if (!Array.isArray(labels.values)) return false

  return labels.values.some(
    (label: unknown) =>
      label !== null &&
      typeof label === 'object' &&
      'val' in label &&
      label.val === 'nsfw' &&
      (!('neg' in label) || label.neg === false),
  )
}

/**
 * Whether a post or comment is concealed as sensitive: the author self-labelled
 * it nsfw, or a moderator applied an nsfw content label.
 */
export function isSensitivePost(content: {
  record?: { labels?: unknown } | null
  moderation?: ModerationView
}): boolean {
  // Moderation data arrives unchecked, so tolerate malformed content labels.
  const contentLabels: unknown = content.moderation?.contentLabels
  return (
    hasNSFWLabel(content.record?.labels) ||
    (Array.isArray(contentLabels) &&
      contentLabels.some(
        (label: unknown) =>
          label !== null &&
          typeof label === 'object' &&
          'value' in label &&
          label.value === 'nsfw',
      ))
  )
}

export type LabelOrigin = 'author' | 'instance' | 'community'

/**
 * Who applied the nsfw label, in display order: the author's self-label first,
 * then each distinct moderation scope among the nsfw content label sources.
 * An nsfw content label with no source of a known kind was applied by the
 * instance.
 */
export function labelAttribution(content: {
  record?: { labels?: unknown } | null
  moderation?: ModerationView
}): LabelOrigin[] {
  const origins = new Set<LabelOrigin>()
  if (hasNSFWLabel(content.record?.labels)) origins.add('author')
  // Moderation data arrives unchecked, so tolerate malformed content labels.
  const contentLabels: unknown = content.moderation?.contentLabels
  if (!Array.isArray(contentLabels)) return [...origins]
  for (const label of contentLabels) {
    if (label?.value !== 'nsfw') continue
    const sources: unknown = label.sources
    const kinds = Array.isArray(sources)
      ? sources
          .map((source): unknown => source?.scope?.kind)
          .filter((kind) => kind === 'instance' || kind === 'community')
      : []
    // A label with no recognisable source still conceals the content, so it
    // is attributed to the instance and stays appealable.
    if (kinds.length === 0) origins.add('instance')
    for (const kind of kinds) origins.add(kind)
  }
  return [...origins]
}
