import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { PostView } from '$lib/api/coves/types'
import { settings } from '$lib/app/state/settings.svelte'
import { linkPost } from './Post.feed-card.fixture'
import { renderPost } from './Post.feed-card.render'

vi.mock('$env/dynamic/public', () => ({ env: {} }))

const NOTICE = '[data-testid="community-removal-notice"]'
const MESSAGE = '[data-testid="community-removal-message"]'

const placements = [
  { name: 'feed card', props: { view: 'cozy' as const } },
  { name: 'compact feed row', props: { view: 'compact' as const } },
  { name: 'post page', props: { view: 'cozy' as const, expandBody: true } },
]

function removedPost(communityRemoval: {
  code: string
  reason?: string
}): PostView {
  return { ...linkPost(), communityRemoval }
}

function notice(article: Element): Element {
  const element = article.querySelector(NOTICE)
  if (!element) throw new Error('community removal notice not rendered')
  return element
}

beforeEach(() => {
  settings.nsfwBlur = true
})

describe('community removal notice', () => {
  it.each(placements)(
    'shows the removal notice with the code label in the $name',
    ({ props }) => {
      const article = renderPost(removedPost({ code: 'spam' }), props)
      const text = notice(article).textContent ?? ''
      expect(text).toContain("Removed by the community's moderators")
      expect(text).toContain('Spam')
      expect(article.querySelector(MESSAGE)).toBeNull()
    },
  )

  it("renders the moderators' reason as plain text", () => {
    const reason = '**Bold** [link](https://evil.test)\n<b>tag</b> _em_'
    const article = renderPost(removedPost({ code: 'spam', reason }), {
      view: 'cozy',
    })
    notice(article)
    const message = article.querySelector(MESSAGE)
    expect(message?.textContent?.trim()).toBe(
      '**Bold** [link](https://evil.test)\n<b>tag</b> _em_',
    )
    expect(message?.querySelector('a, strong, b, em')).toBeNull()
  })

  it.each([
    { code: 'author-banned', label: 'Author banned' },
    { code: 'brand-new-code', label: 'Other reason' },
    { code: 'toString', label: 'Other reason' },
  ])('labels code $code as "$label"', ({ code, label }) => {
    const article = renderPost(removedPost({ code }), { view: 'cozy' })
    expect(notice(article).textContent).toContain(label)
  })

  it.each(placements)(
    'shows no removal notice on a post without a removal in the $name',
    ({ props }) => {
      const article = renderPost(linkPost(), props)
      expect(article.querySelector(NOTICE)).toBeNull()
    },
  )

  it('keeps the notice and reason visible on a concealed NSFW post', () => {
    const base = linkPost()
    const post: PostView = {
      ...base,
      record: {
        $type: 'social.coves.community.post',
        community: 'did:plc:cats',
        author: 'did:plc:mayalin',
        createdAt: '2026-10-01T00:00:00Z',
        title: 'nap time',
        content: base.record?.content,
        labels: { values: [{ val: 'nsfw' }] },
      },
      communityRemoval: { code: 'spam', reason: 'Repeated advertising' },
    }
    const article = renderPost(post, { view: 'cozy' })
    expect(notice(article).textContent).toContain(
      "Removed by the community's moderators",
    )
    expect(article.querySelector(MESSAGE)?.textContent?.trim()).toBe(
      'Repeated advertising',
    )
  })
})
