import type { PostEmbed } from '$lib/api/coves/types'
import {
  FEATURE_TYPE,
  MAX_FACETS,
  MAX_FEATURES_PER_FACET,
  facetByteRange,
  hasFacets,
  snapToCodepoints,
  type Range,
} from './facets'
import { removePlacedText } from './image-layout'

function isSpoilerFacet(facet: unknown): boolean {
  if (typeof facet !== 'object' || facet === null) return false
  const features: unknown = (facet as Record<string, unknown>).features
  return (
    Array.isArray(features) &&
    features
      .slice(0, MAX_FEATURES_PER_FACET)
      .some(
        (feature: unknown) =>
          typeof feature === 'object' &&
          feature !== null &&
          (feature as Record<string, unknown>).$type === FEATURE_TYPE.spoiler,
      )
  )
}

/** The `#spoiler` byte ranges, clamped and snapped as the renderer does,
 * merged into a sorted disjoint list. */
function spoilerRanges(bytes: Uint8Array, facets: unknown[]): Range[] {
  const ranges = facets
    .slice(0, MAX_FACETS)
    .filter(isSpoilerFacet)
    .flatMap((facet) => {
      const range = facetByteRange(facet)
      if (!range) return []
      return (
        snapToCodepoints(
          bytes,
          range.start,
          Math.min(range.end, bytes.length),
        ) ?? []
      )
    })
    .sort((a, b) => a.start - b.start)
  const merged: Range[] = []
  for (const range of ranges) {
    const last = merged[merged.length - 1]
    if (last && range.start <= last.end)
      last.end = Math.max(last.end, range.end)
    else merged.push({ ...range })
  }
  return merged
}

/**
 * `content` as plain preview text: the text of accepted image placements
 * removed and each spoiler replaced by `[spoiler]`, so excerpts, titles and
 * descriptions never show what the reader hides. Markdown is left as is.
 */
export function previewText(
  embed: PostEmbed | undefined,
  content: string,
  facets: unknown[] | undefined,
): string {
  if (!hasFacets(facets)) return content
  const bytes = new TextEncoder().encode(content)
  return removePlacedText(embed, content, facets, spoilerRanges(bytes, facets))
}
