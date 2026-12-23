export function fuzzySearch(text: string, pattern: string): number {
  const textLower = text.toLowerCase()
  const patternLower = pattern.toLowerCase()
  let score = 0
  let lastIndex = -1
  let consecutiveBonus = 0

  for (let i = 0; i < patternLower.length; i++) {
    const index = textLower.indexOf(patternLower[i], lastIndex + 1)
    if (index === -1) return 0

    score += 1
    if (index === lastIndex + 1) {
      consecutiveBonus++
      score += consecutiveBonus
    } else {
      consecutiveBonus = 0
    }

    lastIndex = index
  }

  // Bonus for matching start of words
  if (textLower.startsWith(patternLower)) {
    score += 2
  } else if (textLower.includes(' ' + patternLower)) {
    score += 1
  }

  return score
}

/**
 * The first `max` UTF-16 units of `text`, or one fewer when the cut would
 * split a surrogate pair. Empty when `max` is not positive.
 */
export function truncate(text: string, max: number): string {
  if (max <= 0) return ''
  const splitsPair = (text.codePointAt(max - 1) ?? 0) > 0xffff
  return text.slice(0, splitsPair ? max - 1 : max)
}
