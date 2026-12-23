import { getContext, setContext } from 'svelte'

export interface MarkdownContext {
  inline: boolean
}

const markdownContextKey = Symbol('markdown context')

export function setMarkdownContext(value: MarkdownContext) {
  setContext(markdownContextKey, value)
}

export function getMarkdownContext(): MarkdownContext {
  return getContext<MarkdownContext>(markdownContextKey)
}
