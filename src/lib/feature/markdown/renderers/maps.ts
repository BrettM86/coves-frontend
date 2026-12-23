import MdCode from './MdCode.svelte'
import MdHeading from './MdHeading.svelte'
import MdHr from './MdHr.svelte'
import MdHtml from './MdHtml.svelte'
import MdImageAltText from './MdImageAltText.svelte'
import MdLink from './MdLink.svelte'
import MdList from './MdList.svelte'
import MdListItem from './MdListItem.svelte'
import MdParagraph from './MdParagraph.svelte'
import MdPassthrough from './MdPassthrough.svelte'
import MdQuote from './MdQuote.svelte'
import MdSpoiler from './MdSpoiler.svelte'
import MdSubscript from './MdSubscript.svelte'
import MdSuperscript from './MdSuperscript.svelte'
import MdText from './MdText.svelte'
import MdCodespan from './subtext/MdCodespan.svelte'
import MdDel from './subtext/MdDel.svelte'
import MdEm from './subtext/MdEm.svelte'
import MdStrong from './subtext/MdStrong.svelte'
import MdTable from './table/MdTable.svelte'
import MdTableBody from './table/MdTableBody.svelte'
import MdTableCell from './table/MdTableCell.svelte'
import MdTableHead from './table/MdTableHead.svelte'
import MdTableRow from './table/MdTableRow.svelte'

export const renderers = {
  heading: MdHeading,
  image: MdImageAltText,
  link: MdLink,
  blockquote: MdQuote,
  hr: MdHr,
  html: MdHtml,
  code: MdCode,
  list: MdList,
  spoiler: MdSpoiler,
  table: MdTable,
  tablebody: MdTableBody,
  tablecell: MdTableCell,
  tablehead: MdTableHead,
  tablerow: MdTableRow,
  paragraph: MdParagraph,
  listitem: MdListItem,
  subscript: MdSubscript,
  superscript: MdSuperscript,
  space: MdPassthrough,
  list_item: MdListItem,
  text: MdText,
  escape: MdText,
  em: MdEm,
  strong: MdStrong,
  del: MdDel,
  codespan: MdCodespan,
}

export const inlineRenderers = {
  paragraph: MdParagraph,
  image: MdImageAltText,
  subscript: MdSubscript,
  superscript: MdSuperscript,
  text: MdText,
  link: MdLink,
  em: MdEm,
  strong: MdStrong,
  del: MdDel,
  codespan: MdCodespan,
}

// For text rendered inside an existing <a> (e.g. post titles): links become
// plain text, since nested anchors are invalid HTML and split in browsers.
export const linklessInlineRenderers = {
  ...inlineRenderers,
  link: MdPassthrough,
}

export type Renderer = keyof typeof renderers
