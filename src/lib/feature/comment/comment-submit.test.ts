/**
 * The comment write paths. The load-bearing case is the edit: the editor is
 * seeded from the stored facets, and saving recompiles from what the author
 * left in the box. Reusing the record's old facets after an edit would
 * annotate byte ranges that no longer describe the text.
 */
import { describe, expect, it, vi } from 'vitest'
import type {
  AtUri,
  CID,
  CommentRecord,
  ImagesEmbedRecord,
  StrongRef,
} from '$lib/api/coves/types'
import { parseMarkup } from '$lib/feature/richtext/compose'
import {
  byteLength,
  byteRange,
  facetOver,
} from '$lib/feature/richtext/test-helpers'
import {
  buildCommentCreate,
  buildCommentUpdate,
  CommentContentEmptyError,
  commentImageCount,
  editorSourceFor,
} from './comment-submit'

const NS = 'social.coves.richtext.facet'
const bold = { $type: `${NS}#bold` }
const code = { $type: `${NS}#code` }
const codeBlock = { $type: `${NS}#codeBlock` }
const italic = { $type: `${NS}#italic` }
const blockquote = { $type: `${NS}#blockquote` }
const spoiler = { $type: `${NS}#spoiler` }

const HANDLE = 'alice.coves.social'
const USER = `@${HANDLE}`
const ALICE = 'did:plc:alice'
const mentionFeature = { $type: `${NS}#mention`, did: ALICE }

const POST_REF: StrongRef = {
  uri: 'at://did:plc:author/social.coves.community.post/one' as AtUri,
  cid: 'bafypost' as CID,
}
const PARENT_REF: StrongRef = {
  uri: 'at://did:plc:other/social.coves.community.comment/two' as AtUri,
  cid: 'bafyparent' as CID,
}
const COMMENT_URI =
  'at://did:plc:me/social.coves.community.comment/three' as AtUri

function fakeResolver() {
  return {
    resolveHandle: vi.fn(async (_params: { handle: string }) => ({
      did: ALICE,
    })),
    getCommunity: vi.fn(async (_params: { community: string }) => ({
      did: 'did:plc:gaming',
    })),
  }
}

function record(overrides: Partial<CommentRecord> = {}): CommentRecord {
  return {
    $type: 'social.coves.community.comment',
    content: 'say loud now',
    reply: { root: POST_REF, parent: POST_REF },
    createdAt: '2026-09-01T00:00:00Z',
    ...overrides,
  }
}

describe('editorSourceFor', () => {
  it('seeds the editor with markup that recompiles to the stored record', () => {
    const stored = record({
      content: 'say loud now',
      facets: [{ index: byteRange('say loud now', 'loud'), features: [bold] }],
    })

    const source = editorSourceFor(stored, 0).source

    // The markup carries markers the plain content does not.
    expect(source).not.toBe(stored.content)
    const reparsed = parseMarkup(source)
    expect(reparsed.content).toBe(stored.content)
    expect(reparsed.facets).toEqual(stored.facets)
  })

  it('returns the plain content when the record has no facets', () => {
    expect(editorSourceFor({ content: 'just words' }, 0).source).toBe(
      'just words',
    )
  })
})

describe('buildCommentCreate', () => {
  it('replies to the given parent under the post root', async () => {
    const input = await buildCommentCreate({
      source: 'a reply',
      postRef: POST_REF,
      parentRef: PARENT_REF,
      resolver: fakeResolver(),
    })

    expect(input.reply).toEqual({ root: POST_REF, parent: PARENT_REF })
    expect(input.content).toBe('a reply')
  })

  it('uses the post as its own parent for a top-level comment', async () => {
    const input = await buildCommentCreate({
      source: 'a reply',
      postRef: POST_REF,
      resolver: fakeResolver(),
    })

    expect(input.reply).toEqual({ root: POST_REF, parent: POST_REF })
  })

  it('sends canonical content with the compiled facets', async () => {
    const resolver = fakeResolver()

    const input = await buildCommentCreate({
      source: `**hi** ${USER}`,
      postRef: POST_REF,
      resolver,
    })

    expect(input.content).toBe(`hi ${USER}`)
    expect(input.facets).toEqual([
      { index: byteRange(input.content, 'hi'), features: [bold] },
      {
        index: byteRange(input.content, USER),
        features: [{ $type: `${NS}#mention`, did: ALICE }],
      },
    ])
  })

  it('omits the facets key when the comment has nothing to annotate', async () => {
    const input = await buildCommentCreate({
      source: 'just words',
      postRef: POST_REF,
      resolver: fakeResolver(),
    })

    expect(Object.keys(input)).not.toContain('facets')
  })

  it('self-labels the comment nsfw when asked', async () => {
    const input = await buildCommentCreate({
      source: 'a reply',
      postRef: POST_REF,
      resolver: fakeResolver(),
      nsfw: true,
    })

    expect(input.labels).toEqual({
      $type: 'com.atproto.label.defs#selfLabels',
      values: [{ val: 'nsfw' }],
    })
  })

  it.each([
    { name: 'nsfw is false', nsfw: false },
    { name: 'nsfw is omitted', nsfw: undefined },
  ])('omits the labels key when $name', async ({ nsfw }) => {
    const input = await buildCommentCreate({
      source: 'a reply',
      postRef: POST_REF,
      resolver: fakeResolver(),
      ...(nsfw === undefined ? {} : { nsfw }),
    })

    expect(Object.keys(input)).not.toContain('labels')
  })
})

describe('buildCommentUpdate', () => {
  it('recompiles from the edited source instead of reusing stale facets', async () => {
    // The stored facet marks "loud" at bytes 4..8. After the edit those bytes
    // are "quie", so carrying it over would bold the wrong text.
    const stored = record({
      content: 'say loud now',
      facets: [{ index: byteRange('say loud now', 'loud'), features: [bold] }],
    })

    const input = await buildCommentUpdate({
      source: 'say **quiet** now',
      uri: COMMENT_URI,
      record: stored,
      resolver: fakeResolver(),
    })

    expect(input.content).toBe('say quiet now')
    expect(input.facets).toEqual([
      { index: byteRange('say quiet now', 'quiet'), features: [bold] },
    ])
  })

  it('addresses the update at the comment uri', async () => {
    const input = await buildCommentUpdate({
      source: 'edited',
      uri: COMMENT_URI,
      record: record(),
      resolver: fakeResolver(),
    })

    expect(input.uri).toBe(COMMENT_URI)
  })

  it('passes embed, langs and labels through from the record', async () => {
    // An update is a full record replacement, so anything not re-sent is
    // cleared on the server.
    const embed: CommentRecord['embed'] = {
      $type: 'social.coves.embed.post',
      post: POST_REF,
    }
    const labels = {
      $type: 'com.atproto.label.defs#selfLabels',
      values: [{ val: 'nsfw' }],
    }
    const stored = record({ embed, langs: ['en'], labels })

    const input = await buildCommentUpdate({
      source: 'edited',
      uri: COMMENT_URI,
      record: stored,
      resolver: fakeResolver(),
    })

    expect(input.embed).toEqual(embed)
    expect(input.langs).toEqual(['en'])
    expect(input.labels).toEqual(labels)
  })

  it('omits the facets key when the edited source has nothing to annotate', async () => {
    const stored = record({
      content: 'say loud now',
      facets: [{ index: byteRange('say loud now', 'loud'), features: [bold] }],
    })

    const input = await buildCommentUpdate({
      source: 'plain now',
      uri: COMMENT_URI,
      record: stored,
      resolver: fakeResolver(),
    })

    expect(input.content).toBe('plain now')
    expect(Object.keys(input)).not.toContain('facets')
  })
})

describe('comment content trimming', () => {
  it('trims the source before measuring facets on create', async () => {
    // The backend trims content and then validates facets against the trimmed
    // text, so offsets measured before the trim point past the end of it.
    const input = await buildCommentCreate({
      source: '**hi**\n',
      postRef: POST_REF,
      resolver: fakeResolver(),
    })

    expect(input.content).toBe('hi')
    expect(input.facets).toEqual([
      { index: byteRange('hi', 'hi'), features: [bold] },
    ])
  })

  it('trims surrounding whitespace from a plain create', async () => {
    const input = await buildCommentCreate({
      source: '\n  text  \n',
      postRef: POST_REF,
      resolver: fakeResolver(),
    })

    expect(input.content).toBe('text')
    expect(Object.keys(input)).not.toContain('facets')
  })

  it('trims the source before measuring facets on update', async () => {
    const input = await buildCommentUpdate({
      source: '**hi**\n',
      uri: COMMENT_URI,
      record: record(),
      resolver: fakeResolver(),
    })

    expect(input.content).toBe('hi')
    expect(input.facets).toEqual([
      { index: byteRange('hi', 'hi'), features: [bold] },
    ])
  })
})

describe('editorSourceFor — content that looks like markup', () => {
  it.each([{ content: 'use *args* and _kwargs_' }, { content: 'a *b* c' }])(
    'escapes $content so editing does not rewrite it',
    ({ content }) => {
      // The record has no facets, so every marker in it is literal text. Seeding
      // the editor with it unescaped would compile those markers into formatting
      // on the next save and delete the characters.
      const reparsed = parseMarkup(editorSourceFor({ content }, 0).source)

      expect(reparsed.content).toBe(content)
      expect(reparsed.facets).toEqual([])
    },
  )

  it('still recompiles to identical content when a facet cannot round-trip', () => {
    // A mention facet over text that is not a handle cannot be expressed in
    // markup. Falling back to the escaped raw content is fine; changing the
    // author's characters is not.
    const stored = record({
      content: 'Alice *smith*',
      facets: [
        {
          index: byteRange('Alice *smith*', 'Alice'),
          features: [{ $type: `${NS}#mention`, did: ALICE }],
        },
      ],
    })

    const reparsed = parseMarkup(editorSourceFor(stored, 0).source)

    expect(reparsed.content).toBe(stored.content)
  })
})

describe('editorSourceFor — spoilers', () => {
  /** The slices of `content` its spoiler facets cover, in order. */
  function concealedText({
    content,
    facets,
  }: Pick<ReturnType<typeof parseMarkup>, 'content' | 'facets'>): string {
    const bytes = new TextEncoder().encode(content)
    return facets
      .filter(({ features }) =>
        features.some(({ $type }) => $type === spoiler.$type),
      )
      .map(({ index }) =>
        new TextDecoder().decode(bytes.slice(index.byteStart, index.byteEnd)),
      )
      .join('')
  }

  const link = { $type: `${NS}#link`, uri: 'https://example.com/docs' }

  // Saving an unchanged edit must never publish hidden text. The web markup
  // has no mid-line spoiler, so there the whole line is concealed instead.
  it.each([
    {
      name: 'a spoiler before a line of adjacent emphasis',
      content: 'secret\nxy',
      facets: [
        facetOver('secret\nxy', 'secret', { ...spoiler, reason: 'the ending' }),
        facetOver('secret\nxy', 'x', italic),
        facetOver('secret\nxy', 'y', bold),
      ],
      concealed: 'secret',
      kept: [
        facetOver('secret\nxy', 'secret', { ...spoiler, reason: 'the ending' }),
      ],
    },
    {
      name: 'adjacent emphasis inside a spoiler',
      content: 'xy secret',
      facets: [
        facetOver('xy secret', 'xy secret', spoiler),
        facetOver('xy secret', 'x', italic),
        facetOver('xy secret', 'y', bold),
      ],
      concealed: 'xy secret',
    },
    {
      name: 'a mid-line spoiler',
      content: 'The killer is Bob!',
      facets: [facetOver('The killer is Bob!', 'Bob', spoiler)],
      concealed: 'The killer is Bob!',
    },
    {
      name: 'a spoiler across part of two lines',
      content: 'line one\nsecret two\nthree',
      facets: [
        facetOver('line one\nsecret two\nthree', 'one\nsecret', spoiler),
      ],
      concealed: 'line one\nsecret two',
    },
    {
      name: 'two spoilers on one line',
      content: 'a and b',
      facets: [
        facetOver('a and b', 'a', spoiler),
        facetOver('a and b', 'b', spoiler),
      ],
      concealed: 'a and b',
    },
    {
      name: 'a spoiler inside a blockquote',
      content: 'quote Bob\nafter',
      facets: [
        facetOver('quote Bob\nafter', 'quote Bob', blockquote),
        facetOver('quote Bob\nafter', 'Bob', spoiler),
      ],
      concealed: 'quote Bob',
    },
    {
      name: 'a mid-line spoiler between multi-byte characters',
      content: 'é ü ñ\nend',
      facets: [facetOver('é ü ñ\nend', 'ü', spoiler)],
      concealed: 'é ü ñ',
    },
    {
      name: 'a spoiler whose reason holds a line break',
      content: 'secret\nafter',
      facets: [
        facetOver('secret\nafter', 'secret', {
          ...spoiler,
          reason: 'the\nending',
        }),
      ],
      concealed: 'secret',
    },
    {
      name: 'a mid-line spoiler with a link on another line',
      content: 'It was Bob!\nsee docs',
      facets: [
        facetOver('It was Bob!\nsee docs', 'Bob', spoiler),
        facetOver('It was Bob!\nsee docs', 'docs', link),
      ],
      concealed: 'It was Bob!',
      kept: [facetOver('It was Bob!\nsee docs', 'docs', link)],
    },
    {
      name: 'a whole-line spoiler and a mid-line spoiler',
      content: 'secret\nThe killer is Bob',
      facets: [
        facetOver('secret\nThe killer is Bob', 'secret', spoiler),
        facetOver('secret\nThe killer is Bob', 'Bob', spoiler),
      ],
      concealed: 'secretThe killer is Bob',
    },
    {
      name: 'a quoted spoiler above a link and bold',
      content: 'quote Bob\nsee docs loud',
      facets: [
        facetOver('quote Bob\nsee docs loud', 'quote Bob', blockquote),
        facetOver('quote Bob\nsee docs loud', 'Bob', spoiler),
        facetOver('quote Bob\nsee docs loud', 'docs', link),
        facetOver('quote Bob\nsee docs loud', 'loud', bold),
      ],
      concealed: 'quote Bob',
      kept: [
        facetOver('quote Bob\nsee docs loud', 'docs', link),
        facetOver('quote Bob\nsee docs loud', 'loud', bold),
      ],
    },
    {
      name: 'a quoted spoiler above a handle in code',
      content: 'quote Bob\n@alice.test',
      facets: [
        facetOver('quote Bob\n@alice.test', 'quote Bob', blockquote),
        facetOver('quote Bob\n@alice.test', 'Bob', spoiler),
        facetOver('quote Bob\n@alice.test', '@alice.test', code),
      ],
      concealed: 'quote Bob',
      kept: [facetOver('quote Bob\n@alice.test', '@alice.test', code)],
    },
  ])(
    'keeps the text of $name concealed',
    ({ content, facets, concealed, kept = [] }) => {
      const reparsed = parseMarkup(
        editorSourceFor({ content, facets }, 0).source,
      )

      expect(reparsed.content).toBe(content)
      expect(concealedText(reparsed)).toBe(concealed)
      expect(reparsed.facets).toEqual(expect.arrayContaining(kept))
    },
  )

  // Saving trims the text, which moves the spoiler and can turn a literal first
  // line into markup. The whole comment is hidden instead. Only records from
  // other clients have outer whitespace.
  it.each([
    {
      name: 'a literal spoiler fence',
      content: ' ::: spoiler\n:::\nsecret',
      facets: [
        { index: { byteStart: 13, byteEnd: 16 }, features: [codeBlock] },
      ],
      saved: '::: spoiler\n:::\nsecret',
    },
    {
      name: 'a literal code fence',
      content: ' ```\nsecret',
      facets: [
        { index: { byteStart: 0, byteEnd: 4 }, features: [mentionFeature] },
      ],
      saved: '```\nsecret',
    },
    {
      name: 'a literal heading marker',
      content: '  # title\nsecret',
      facets: [],
      saved: '# title\nsecret',
    },
    {
      name: 'ordinary text',
      content: ' see secret\nafter ',
      facets: [],
      saved: 'see secret\nafter',
    },
  ])(
    'keeps the text and hides all of it when $name follows leading whitespace',
    async ({ content, facets: others, saved }) => {
      const stored = record({
        content,
        facets: [...others, facetOver(content, 'secret', spoiler)],
      })

      const input = await buildCommentUpdate({
        source: editorSourceFor(stored, 0).source,
        uri: COMMENT_URI,
        record: stored,
        resolver: fakeResolver(),
      })

      // Soft, so a failure reports both the text and what is hidden.
      expect.soft(input.content).toBe(saved)
      const facets = input.facets as ReturnType<typeof parseMarkup>['facets']
      expect.soft(concealedText({ ...input, facets })).toBe(saved)
    },
  )

  // No markup compiles back to these characters, so the stored text cannot be
  // kept exactly. The editor then opens with the whole comment hidden.
  it.each([
    {
      name: 'a carriage return',
      content: 'secret\r\nafter',
      reparsedContent: 'secret\nafter',
    },
    {
      name: 'a literal spoiler fence between CRLF line ends',
      content: 'a\r\n:::\r\nsecret',
      reparsedContent: 'a\n:::\nsecret',
    },
    {
      name: 'a literal spoiler fence between lone carriage returns',
      content: 'a\r:::\rsecret',
      reparsedContent: 'a\n:::\nsecret',
    },
    {
      name: 'an unpaired surrogate',
      content: 'a \uD800 secret',
      reparsedContent: expect.stringContaining('secret'),
    },
    {
      name: 'a leading byte order mark',
      content: '\uFEFFsecret\nafter',
      reparsedContent: expect.stringMatching(/secret\nafter$/),
    },
  ])(
    'hides the entire comment when it holds $name',
    ({ content, reparsedContent }) => {
      const facets = [facetOver(content, 'secret', spoiler)]

      const reparsed = parseMarkup(
        editorSourceFor({ content, facets }, 0).source,
      )

      expect(reparsed.content).toEqual(reparsedContent)
      expect(reparsed.facets).toEqual([
        {
          index: { byteStart: 0, byteEnd: byteLength(reparsed.content) },
          features: [spoiler],
        },
      ])
    },
  )

  it.each([
    {
      name: 'adjacent emphasis without a spoiler',
      content: 'xy',
      facets: [facetOver('xy', 'x', italic), facetOver('xy', 'y', bold)],
      source: 'xy',
    },
    {
      name: 'a spoiler that ends in a blank line',
      content: 'secret\n\nafter',
      facets: [facetOver('secret\n\nafter', 'secret\n', spoiler)],
      source: '::: spoiler\nsecret\n\n:::\nafter',
    },
    {
      name: 'a spoiler that starts on a line break',
      content: 'a\nb',
      facets: [
        facetOver('a\nb', 'a', blockquote),
        facetOver('a\nb', '\nb', spoiler),
      ],
      source: '> a\n::: spoiler\nb\n:::',
    },
  ])('leaves the source of $name unchanged', ({ content, facets, source }) => {
    expect(editorSourceFor({ content, facets }, 0).source).toBe(source)
  })
})

describe('canonical content trimming', () => {
  /*
   * The trim has to happen to the COMPILED content, not the source. Markup
   * strips characters, so whitespace can only be found once the content is
   * canonical — and every facet measured before the trim then points at the
   * wrong bytes. Facets shift by what was removed from the front and clip to
   * what is left at the back.
   */
  const CASES = [
    {
      name: 'padding inside a code span',
      source: '` x `',
      content: 'x',
      facets: [{ index: { byteStart: 0, byteEnd: 1 }, features: [code] }],
    },
    {
      name: 'a trailing blank line inside a fence',
      source: '```\ncode\n\n```',
      content: 'code',
      facets: [{ index: { byteStart: 0, byteEnd: 4 }, features: [codeBlock] }],
    },
    {
      name: 'trailing spaces after a bold run',
      source: '**a**  ',
      content: 'a',
      facets: [{ index: { byteStart: 0, byteEnd: 1 }, features: [bold] }],
    },
    {
      name: 'leading padding inside a leading code span',
      source: '`  y` z',
      content: 'y z',
      facets: [{ index: { byteStart: 0, byteEnd: 1 }, features: [code] }],
    },
    {
      name: 'a mention pushed to the start by the trim',
      source: ` ${USER} hi`,
      content: `${USER} hi`,
      facets: [
        {
          index: { byteStart: 0, byteEnd: byteLength(USER) },
          features: [mentionFeature],
        },
      ],
    },
  ]

  it.each(CASES)(
    'trims $name on create',
    async ({ source, content, facets }) => {
      const input = await buildCommentCreate({
        source,
        postRef: POST_REF,
        resolver: fakeResolver(),
      })

      expect(input.content).toBe(content)
      expect(input.facets).toEqual(facets)
    },
  )

  it.each(CASES)(
    'trims $name on update',
    async ({ source, content, facets }) => {
      const input = await buildCommentUpdate({
        source,
        uri: COMMENT_URI,
        record: record(),
        resolver: fakeResolver(),
      })

      expect(input.content).toBe(content)
      expect(input.facets).toEqual(facets)
    },
  )
})

function imagesEmbed(...names: string[]): ImagesEmbedRecord {
  return {
    $type: 'social.coves.embed.images',
    images: names.map((name) => ({
      image: {
        $type: 'blob',
        ref: { $link: `bafy-${name}` },
        mimeType: 'image/png',
        size: 1024,
      },
      aspectRatio: { width: 300, height: 200 },
    })),
  }
}

describe('buildCommentCreate with images', () => {
  // Only a comment with images may be sent with no text. The code-span row
  // compiles to a one-byte content that the trim removes entirely; the facet
  // over it would be zero-length, which is never valid, so none is sent.
  it.each([
    ['an empty source', ''],
    ['a whitespace-only source', '  \n '],
    ['a source that compiles to empty content', '` `'],
  ])(
    'sends an image comment with %s as empty content and no facets',
    async (_title, source) => {
      const embed = imagesEmbed('a.png')

      const input = await buildCommentCreate({
        source,
        postRef: POST_REF,
        resolver: fakeResolver(),
        embed,
      })

      expect(input.content).toBe('')
      expect(Object.keys(input)).not.toContain('facets')
      expect(input.embed).toEqual({
        $type: 'social.coves.embed.images',
        images: [
          {
            image: {
              $type: 'blob',
              ref: { $link: 'bafy-a.png' },
              mimeType: 'image/png',
              size: 1024,
            },
            aspectRatio: { width: 300, height: 200 },
          },
        ],
      })
    },
  )

  it.each([
    ['an empty source', ''],
    ['a whitespace-only source', '  \n '],
    ['a source that compiles to empty content', '` `'],
  ])(
    'rejects a comment with %s and no images as ContentEmpty',
    async (_title, source) => {
      await expect(
        buildCommentCreate({
          source,
          postRef: POST_REF,
          resolver: fakeResolver(),
        }),
      ).rejects.toMatchObject({ code: 'ContentEmpty' })
    },
  )

  it('sends text with both images as a plain images embed', async () => {
    const input = await buildCommentCreate({
      source: 'two kites',
      postRef: POST_REF,
      resolver: fakeResolver(),
      embed: imagesEmbed('a.png', 'b.png'),
    })

    expect(input.content).toBe('two kites')
    expect(input.embed).toEqual({
      $type: 'social.coves.embed.images',
      images: [
        {
          image: {
            $type: 'blob',
            ref: { $link: 'bafy-a.png' },
            mimeType: 'image/png',
            size: 1024,
          },
          aspectRatio: { width: 300, height: 200 },
        },
        {
          image: {
            $type: 'blob',
            ref: { $link: 'bafy-b.png' },
            mimeType: 'image/png',
            size: 1024,
          },
          aspectRatio: { width: 300, height: 200 },
        },
      ],
    })
  })
})

describe('commentImageCount — embeds from the network', () => {
  // The record embed is whatever the AppView indexed, so a malformed or
  // unknown-typed embed must count as no images rather than throw.
  it.each([
    ['an images embed without images', { $type: 'social.coves.embed.images' }],
    [
      'an images embed whose images is not an array',
      { $type: 'social.coves.embed.images', images: 'nope' },
    ],
    [
      'images with attachment without images',
      { $type: 'social.coves.embed.imagesWithAttachment' },
    ],
    [
      'images with attachment whose inner images is not an array',
      {
        $type: 'social.coves.embed.imagesWithAttachment',
        images: { $type: 'social.coves.embed.images', images: null },
      },
    ],
    [
      'an unknown embed type',
      { $type: 'social.coves.embed.external', external: { uri: 'x' } },
    ],
    ['an object without $type', { images: [1, 2] }],
    ['undefined', undefined],
    ['null', null],
    ['a string', 'social.coves.embed.images'],
  ])('counts %s as 0 images', (_label, embed) => {
    expect(commentImageCount(embed)).toBe(0)
  })

  it('counts well-formed images and images with attachment', () => {
    expect(
      commentImageCount({ $type: 'social.coves.embed.images', images: [1, 2] }),
    ).toBe(2)
    expect(
      commentImageCount({
        $type: 'social.coves.embed.imagesWithAttachment',
        images: { images: [1, 2, 3] },
      }),
    ).toBe(3)
  })
})

describe('CommentContentEmptyError', () => {
  it('says in English that a comment cannot be empty', () => {
    expect(new CommentContentEmptyError().message).toBe(
      'Comment cannot be empty.',
    )
  })
})
