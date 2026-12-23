import type { Token, Tokens, TokensList } from 'marked'
import { browser } from '$app/environment'
import { log } from '$lib/app/util/log'
import { LruCache } from '$lib/app/util/lru'
import { truncate } from '$lib/app/util/text'
import { tokenize } from './pipeline'

/** Longest source parsed as Markdown, in UTF-16 units. */
const MAX_SOURCE_LENGTH = 2048
const MAX_TOKEN_DEPTH = 64

/** Text to show as written, because it was not parsed as Markdown. */
export interface PlainMarkdown {
  kind: 'plain'
  /** The whole source; a preview's `text` is only the start of it. */
  source: string
  text: string
  /** `cut-container`: a preview that may end inside a `:::` container. */
  reason: 'oversize' | 'parse-error' | 'cut-container' | 'too-deep'
  /** The source may hold a `:::` spoiler, so it must not show unasked. */
  mayHaveSpoiler: boolean
}

export type ParsedMarkdown =
  { kind: 'tokens'; tokens: TokensList } | PlainMarkdown

/** Whether `source` is too long to parse as Markdown. */
export function isOversizeMarkdown(source: string): boolean {
  return source.length > MAX_SOURCE_LENGTH
}

/**
 * Whether unparsed `source` may hold a spoiler. Any `:::` counts: telling a
 * container from literal colons would take the parser.
 */
export function mayHaveSpoiler(source: string): boolean {
  return source.includes(':::')
}

function plain(
  source: string,
  reason: PlainMarkdown['reason'],
  text = source,
): PlainMarkdown {
  return {
    kind: 'plain',
    source,
    text,
    reason,
    mayHaveSpoiler: mayHaveSpoiler(source),
  }
}

const FAILURE_LOG_INTERVAL_MS = 60_000
let lastFailureLoggedAt = -Infinity

/**
 * Logs at most one parser failure a minute. The error itself stays out: its
 * message can quote the source.
 */
function logParseFailure(source: string): void {
  const now = Date.now()
  if (now - lastFailureLoggedAt < FAILURE_LOG_INTERVAL_MS) return
  lastFailureLoggedAt = now
  log.warn('[markdown] parser failed, showing plain text', undefined, {
    length: source.length,
  })
}

// Lexing is the costly half of rendering Markdown, and the same sources come
// round again and again: the virtual feed re-mounts rows as they scroll back
// into view, and every mount lexed its title and body from scratch. The
// renderers only read tokens, so one lexed copy serves every instance;
// lex-cache.test.ts fails if a renderer starts changing them.
// Browser only, bounded, least recently used out first; failures are not kept.
const cache = new LruCache<string, TokensList>(500)

/** Bound recursion before either renderer walks the tree. */
function tooDeep(tokens: Token[], depth = 1): boolean {
  if (depth > MAX_TOKEN_DEPTH) return tokens.length > 0
  for (const token of tokens) {
    if (token.type === 'list') {
      if (tooDeep((token as Tokens.List).items, depth + 1)) return true
    } else if (token.type === 'table') {
      const table = token as Tokens.Table
      const deepCell = (cell: Tokens.TableCell) =>
        tooDeep(cell.tokens, depth + 1)
      if (
        table.header.some(deepCell) ||
        table.rows.some((row) => row.some(deepCell))
      )
        return true
    } else if (
      'tokens' in token &&
      token.tokens &&
      tooDeep(token.tokens, depth + 1)
    ) {
      return true
    }
  }
  return false
}

/**
 * Parses user text. Text over the size limit, or that the parser fails on,
 * comes back whole as plain text.
 */
export function parseMarkdown(source: string): ParsedMarkdown {
  if (isOversizeMarkdown(source)) return plain(source, 'oversize')
  const cached = browser ? cache.get(source) : undefined
  if (cached) return { kind: 'tokens', tokens: cached }
  let tokens: TokensList
  try {
    tokens = tokenize(source)
    if (tooDeep(tokens)) return plain(source, 'too-deep')
  } catch {
    logParseFailure(source)
    return plain(source, 'parse-error')
  }
  if (browser) cache.set(source, tokens)
  return { kind: 'tokens', tokens }
}

/**
 * Whether the text behind `tokens` may end inside a container. One without
 * its closing fence parses as ordinary text, so any `:::` outside a closed
 * top-level container counts.
 */
function mayCutContainer(tokens: TokensList): boolean {
  return tokens.some(
    ({ type, raw }) => type !== 'spoiler' && mayHaveSpoiler(raw),
  )
}

/**
 * Parses only the first `maxLength` UTF-16 units of `source`. The size limit
 * applies to the whole source, so a preview never formats what the full text
 * would not, and a cut that may land inside a spoiler shows as plain text.
 */
export function parseMarkdownPreview(
  source: string,
  maxLength: number,
): ParsedMarkdown {
  if (source.length <= maxLength) return parseMarkdown(source)
  const text = truncate(source, maxLength)
  if (isOversizeMarkdown(source)) return plain(source, 'oversize', text)
  const parsed = parseMarkdown(text)
  if (parsed.kind === 'plain') return plain(source, parsed.reason, text)
  return mayCutContainer(parsed.tokens)
    ? plain(source, 'cut-container', text)
    : parsed
}
