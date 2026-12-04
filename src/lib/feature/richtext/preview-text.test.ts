import { describe, expect, it } from 'vitest'
import type { PostEmbed } from '$lib/api/coves/types'
import { previewText } from './preview-text'
import { facetOver } from './test-helpers'

const NS = 'social.coves.richtext.facet'

const facet = (
  byteStart: number,
  byteEnd: number,
  feature: Record<string, unknown>,
) => ({ index: { byteStart, byteEnd }, features: [feature] })

const spoiler = { $type: `${NS}#spoiler` }
const link = { $type: `${NS}#link`, uri: 'https://example.com' }
const image = (index: number) => ({ $type: `${NS}#image`, index })

const oneImage: PostEmbed = {
  $type: 'social.coves.embed.images#view',
  images: [
    {
      thumb: 'https://img.coves.test/img/content_preview/plain/did:plc:a/kite',
      fullsize: 'https://img.coves.test/img/content_full/plain/did:plc:a/kite',
      alt: 'Kite over the dunes',
    },
  ],
}

describe('previewText', () => {
  it.each([
    {
      name: 'a spoiler over the first line',
      content: 'Snape kills Dumbledore\nThe rest of the review',
      facets: [facet(0, 22, spoiler)],
      expected: '[spoiler]\nThe rest of the review',
    },
    {
      // "🎉" is 4 UTF-8 bytes but 2 UTF-16 code units.
      name: 'a mid-line spoiler after a multi-byte character',
      content: '🎉 Party: Snape kills Dumbledore, sorry',
      facets: [facet(12, 34, spoiler)],
      expected: '🎉 Party: [spoiler], sorry',
    },
    {
      name: 'no facets, with literal markup characters',
      content: 'a *b* _c_ ~d~ `e`',
      facets: undefined,
      expected: 'a *b* _c_ ~d~ `e`',
    },
    {
      name: 'a link facet only',
      content: 'Read example.com today',
      facets: [facet(5, 16, link)],
      expected: 'Read example.com today',
    },
    {
      name: 'two disjoint spoilers whose facets are out of order',
      content: 'Snape kills Dumbledore. Also Vader is the father.',
      facets: [
        facetOver(
          'Snape kills Dumbledore. Also Vader is the father.',
          'Vader is the father',
          spoiler,
        ),
        facetOver(
          'Snape kills Dumbledore. Also Vader is the father.',
          'Snape kills Dumbledore',
          spoiler,
        ),
      ],
      expected: '[spoiler]. Also [spoiler].',
    },
    {
      name: 'two overlapping spoilers',
      content: 'Ending: Snape kills Dumbledore, sorry',
      facets: [facet(8, 19, spoiler), facet(14, 30, spoiler)],
      expected: 'Ending: [spoiler], sorry',
    },
    {
      name: 'two abutting spoilers',
      content: 'Ending: Snape kills Dumbledore, sorry',
      facets: [facet(8, 19, spoiler), facet(19, 30, spoiler)],
      expected: 'Ending: [spoiler], sorry',
    },
    {
      name: 'a spoiler that is not the first feature of its facet',
      content: 'Read example.com today',
      facets: [
        {
          index: { byteStart: 5, byteEnd: 16 },
          features: [link, spoiler],
        },
      ],
      expected: 'Read [spoiler] today',
    },
  ])('$name', ({ content, facets, expected }) => {
    expect(previewText(undefined, content, facets)).toBe(expected)
  })

  describe('with a placed image', () => {
    it.each([
      {
        name: 'a spoiler before the placement',
        content: 'Snape kills Dumbledore\n\n[image]\n\nAfter',
        spoilerOver: 'Snape kills Dumbledore',
        expected: '[spoiler]\n\nAfter',
      },
      {
        name: 'a spoiler nested inside the placement',
        content: 'Intro\n\n[image]\n\nAfter',
        spoilerOver: 'mag',
        expected: 'Intro\n\nAfter',
      },
      {
        name: 'a spoiler that starts inside the placement and runs past it',
        content: 'Intro\n\n[image]\n\nAfter',
        spoilerOver: 'image]\n\nAft',
        expected: 'Intro\n\n[spoiler]er',
      },
    ])('$name', ({ content, spoilerOver, expected }) => {
      const facets = [
        facetOver(content, '[image]', image(0)),
        facetOver(content, spoilerOver, spoiler),
      ]
      expect(previewText(oneImage, content, facets)).toBe(expected)
    })
  })
})
