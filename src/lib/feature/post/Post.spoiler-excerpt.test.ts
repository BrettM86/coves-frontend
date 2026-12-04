import { describe, expect, it, vi } from 'vitest'
import { render } from 'svelte/server'
import { JSDOM } from 'jsdom'
import type { AtUri, CID, PostView } from '$lib/api/coves/types'
import type { DID, Handle } from '$lib/types/atproto'
import Post from './Post.svelte'

vi.mock('$env/dynamic/public', () => ({ env: {} }))

// An untitled post whose first line, bytes 0-22, is a spoiler.
const post: PostView = {
  uri: 'at://did:plc:author/social.coves.community.post/root' as AtUri,
  rkey: 'root',
  cid: 'bafyreicoves' as CID,
  indexedAt: '2026-09-18T15:00:00Z',
  createdAt: '2026-09-18T15:00:00Z',
  author: {
    did: 'did:plc:author' as DID,
    handle: 'author.example' as Handle,
  },
  community: { did: 'did:plc:community' as DID, name: 'Community' },
  record: {
    $type: 'social.coves.community.post',
    author: 'did:plc:author',
    community: 'did:plc:community',
    createdAt: '2026-09-18T15:00:00Z',
    content: 'Snape kills Dumbledore\nThe rest of the review',
    facets: [
      {
        index: { byteStart: 0, byteEnd: 22 },
        features: [{ $type: 'social.coves.richtext.facet#spoiler' }],
      },
    ],
  },
}

describe('compact post excerpt', () => {
  it('shows a spoiler on the first line as [spoiler], not its text', () => {
    const html = render(Post, {
      props: { post, view: 'compact', actions: false },
    }).body
    const main = new JSDOM(
      `<main>${html}</main>`,
    ).window.document.querySelector('main')

    expect(main?.textContent).not.toContain('Snape kills Dumbledore')
    expect(main?.querySelector('h2')?.textContent?.trim()).toBe('[spoiler]')
  })
})
