import {
  Marked,
  type TokenizerAndRendererExtension,
  type TokensList,
} from 'marked'
import {
  linkify,
  subSupscriptExtension,
  type SubSupParams,
  type SubSupToken,
} from './renderers/plugins'
import containerExtension, {
  type ContainerOptions,
  type ContainerParams,
  type ContainerToken,
} from './renderers/spoiler/spoiler'

function preprocess(src: string) {
  return src
    .replaceAll(/\[([^\]]*)\]\(\s*javascript:[^)]*\)/gim, '*link removed*')
    .replaceAll(/^\s*\[[^\]]+\]:\s*javascript:.*$/gim, '*link removed*')
}

interface SpoilerToken extends ContainerToken {
  title: ContainerOptions
}

interface SubSupTextToken extends SubSupToken {
  text: string
}

const spoilerExtension = containerExtension(
  (params: ContainerParams): SpoilerToken | undefined => {
    if (params.type == 'spoiler') {
      return {
        type: 'spoiler',
        raw: params.raw,
        title: params.options,
        tokens: [],
      }
    }
    return undefined
  },
)

const subSupExtension = subSupscriptExtension(
  (params: SubSupParams): SubSupTextToken | undefined => {
    if (params.type == 'subscript') {
      return {
        type: 'subscript',
        raw: params.raw,
        text: params.content,
      }
    }
    if (params.type == 'superscript') {
      return {
        type: 'superscript',
        raw: params.raw,
        text: params.content,
      }
    }
    return undefined
  },
)

// Both extensions assign to marked's own type with no assertion: they
// decline with `undefined` (not `null`) and type their nested-token array as
// marked's `Token[]`, which is what the lexer actually puts there.
const extensions: TokenizerAndRendererExtension[] = [
  spoilerExtension,
  subSupExtension,
]

// An instance of its own, so nothing else that imports marked shares this
// configuration or changes it.
const markdown = new Marked({ gfm: true, breaks: false }, linkify, {
  extensions,
})

/**
 * Parses `source` with no size limit. Only for `parse.ts`, which puts the
 * limit in front of user text, and `StaticMarkdown.svelte`, whose documents
 * ship with the app.
 */
export function tokenize(source: string): TokensList {
  return markdown.lexer(preprocess(source))
}
