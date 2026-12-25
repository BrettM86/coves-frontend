/**
 * Facet sets the editor can fall back to when a record's own facets have no
 * markup that keeps its spoilers. The markup only has whole-line spoilers.
 */
import {
  FEATURE_TYPE,
  MAX_FACETS,
  MAX_FEATURES_PER_FACET,
  facetByteRange,
  isRecord,
  spoilerRanges,
  wholeLineSpoilers,
  type Range,
} from './facets'

/** Written separately from the facets that are only filtered. */
const REPLACED: readonly unknown[] = [FEATURE_TYPE.spoiler, FEATURE_TYPE.image]
const MARKS: readonly unknown[] = [
  FEATURE_TYPE.bold,
  FEATURE_TYPE.italic,
  FEATURE_TYPE.strikethrough,
  FEATURE_TYPE.code,
]
const BLOCKS: readonly unknown[] = [
  FEATURE_TYPE.blockquote,
  FEATURE_TYPE.heading,
  FEATURE_TYPE.codeBlock,
]

const encoder = new TextEncoder()

function rangedFacet(range: Range, features: unknown[]) {
  return { index: { byteStart: range.start, byteEnd: range.end }, features }
}

/** The facets the reader would read, without the features `drops` picks. */
function withoutFeatures(
  facets: unknown[],
  drops: (type: unknown, range: Range) => boolean,
): unknown[] {
  return facets.slice(0, MAX_FACETS).flatMap((facet) => {
    const range = facetByteRange(facet)
    if (!range || !isRecord(facet) || !Array.isArray(facet.features)) return []
    const features = facet.features
      .slice(0, MAX_FEATURES_PER_FACET)
      .filter((feature) => isRecord(feature) && !drops(feature.$type, range))
    return features.length > 0 ? [rangedFacet(range, features)] : []
  })
}

/**
 * Facet sets with every spoiler widened to whole lines, each set keeping less
 * than the one before it. `placed` holds the positions of the accepted image
 * placements, which every set keeps. Spoilers and placements come first, so
 * the facet cap never drops them.
 */
export function wholeLineFacetSets(
  content: string,
  facets: unknown[],
  placed: ReadonlyMap<number, number>,
): unknown[][] {
  const spoilers = wholeLineSpoilers(content, facets)
  const placements = facets.flatMap((facet, position) => {
    const range = placed.has(position) ? facetByteRange(facet) : null
    const index = placed.get(position)
    return range
      ? [rangedFacet(range, [{ $type: FEATURE_TYPE.image, index }])]
      : []
  })
  const $type = FEATURE_TYPE.spoiler
  const kept = [
    ...spoilers.map((range) =>
      rangedFacet(range, [{ $type, reason: range.reason }]),
    ),
    ...placements,
  ]
  const others = withoutFeatures(facets, (type) => REPLACED.includes(type))
  const withoutHiddenBlocks = withoutFeatures(
    others,
    (type, { start, end }) =>
      BLOCKS.includes(type) &&
      spoilers.some((spoiler) => spoiler.start < end && spoiler.end > start),
  )
  const withoutMarks = withoutFeatures(withoutHiddenBlocks, (type) =>
    MARKS.includes(type),
  )
  return [
    // For a spoiler that starts or ends mid-line.
    [...kept, ...others],
    // For a spoiler in part of a quote, heading or code block.
    [...kept, ...withoutHiddenBlocks],
    // For marks with no markup, such as italic right next to bold.
    [...kept, ...withoutMarks],
    // For any other link or block with no markup.
    kept,
    // For a reason with no markup, such as one with a line break.
    [
      ...spoilers.map((range) => rangedFacet(range, [{ $type }])),
      ...placements,
    ],
  ]
}

/** Whether `facets` conceal every byte of `ranges` except line breaks. */
export function concealsRanges(
  content: string,
  facets: unknown[],
  ranges: readonly Range[],
): boolean {
  const bytes = encoder.encode(content)
  const concealed = spoilerRanges(content, facets)
  return ranges.every(({ start, end }) =>
    bytes
      .subarray(start, end)
      .every(
        (byte, offset) =>
          byte === 0x0a ||
          concealed.some(
            (range) =>
              range.start <= start + offset && start + offset < range.end,
          ),
      ),
  )
}
