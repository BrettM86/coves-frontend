import { describe, it, expect, vi } from 'vitest'
import type {
  CommunityRef,
  ExternalEmbed,
  ImageEmbed,
  ImagesWithAttachmentView,
  PostView,
  RecordEmbed,
  VideoEmbed,
} from '$lib/api/coves/types'
import type { AtUri, CID } from '$lib/api/coves/types'
import type { DID, Handle } from '$lib/types/atproto'
import {
  bestImageURL,
  buildLegacyPostAtUri,
  buildPostAtUri,
  canonicalCommentPath,
  canonicalPostPath,
  commentLink,
  decodeCrosspostDraft,
  encodeCrosspostDraft,
  extractEmbedAlt,
  extractEmbedThumbnail,
  extractEmbedTitle,
  extractEmbedUrl,
  galleryEmbed,
  iframeType,
  isStreamableLink,
  isYoutubeLink,
  mediaType,
  optimizeImageURL,
  postLink,
  postTextFallback,
  streamableEmbedUrl,
} from './helpers'
import { imageUrl } from '$lib/api/coves/image-proxy'
import { EMBED_FRAME_ORIGINS } from '$lib/app/util/embed-hosts'
import { INVALID_HANDLE } from '$lib/types/atproto'

vi.mock('$env/dynamic/public', () => ({
  env: { PUBLIC_INSTANCE_URL: 'https://coves.social' },
}))

// ---------------------------------------------------------------------------
// Test fixtures
// ---------------------------------------------------------------------------

const imageEmbed: ImageEmbed = {
  $type: 'social.coves.embed.images#view',
  images: [
    {
      thumb: 'https://cdn.example.com/pic-thumb.jpg',
      fullsize: 'https://cdn.example.com/pic-full.jpg',
      alt: 'A photo',
    },
  ],
}

const externalEmbed: ExternalEmbed = {
  $type: 'social.coves.embed.external#view',
  external: {
    uri: 'https://example.com/article',
    title: 'Example Article',
    thumb: 'https://cdn.example.com/thumb.jpg',
  },
}

const videoEmbed: VideoEmbed = {
  $type: 'social.coves.embed.video#view',
  video: 'https://cdn.example.com/video.mp4',
  thumbnail: 'https://cdn.example.com/video-thumb.jpg',
  alt: 'A video',
}

const recordEmbed: RecordEmbed = {
  $type: 'social.coves.embed.record#view',
  post: {
    uri: 'at://did:plc:abc/post/1' as AtUri,
    cid: 'bafyreig1' as CID,
  },
}

// The appview rewrites social.coves.embed.post to its #view form on the wire
// whenever it attaches resolved Bluesky data (blob_transform.go).
const postViewEmbed: RecordEmbed = {
  $type: 'social.coves.embed.post#view',
  post: {
    uri: 'at://did:plc:abc/app.bsky.feed.post/1' as AtUri,
    cid: 'bafyreig2' as CID,
  },
  resolved: { unavailable: false },
}

// ---------------------------------------------------------------------------
// mediaType()
// ---------------------------------------------------------------------------

describe('mediaType', () => {
  it('returns "none" for undefined embed', () => {
    expect(mediaType(undefined)).toBe('none')
  })

  it('returns "image" for image embed', () => {
    expect(mediaType(imageEmbed)).toBe('image')
  })

  it('returns "iframe" for video embed', () => {
    expect(mediaType(videoEmbed)).toBe('iframe')
  })

  it('returns "embed" for record embed', () => {
    expect(mediaType(recordEmbed)).toBe('embed')
  })

  it('returns "embed" for post#view embed', () => {
    expect(mediaType(postViewEmbed)).toBe('embed')
  })

  it('returns "image" for external embed with image URI', () => {
    const embed: ExternalEmbed = {
      $type: 'social.coves.embed.external#view',
      external: { uri: 'https://example.com/photo.png' },
    }
    expect(mediaType(embed)).toBe('image')
  })

  it('returns "iframe" for external embed with video URI', () => {
    const embed: ExternalEmbed = {
      $type: 'social.coves.embed.external#view',
      external: { uri: 'https://example.com/clip.mp4' },
    }
    expect(mediaType(embed)).toBe('iframe')
  })

  it('returns "iframe" for external embed with YouTube URI', () => {
    const embed: ExternalEmbed = {
      $type: 'social.coves.embed.external#view',
      external: { uri: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' },
    }
    expect(mediaType(embed)).toBe('iframe')
  })

  it('returns "iframe" for external embed with Streamable URI', () => {
    const embed: ExternalEmbed = {
      $type: 'social.coves.embed.external#view',
      external: { uri: 'https://streamable.com/abc123' },
    }
    expect(mediaType(embed)).toBe('iframe')
  })

  it('returns "embed" for external embed with generic URL', () => {
    const embed: ExternalEmbed = {
      $type: 'social.coves.embed.external#view',
      external: { uri: 'https://example.com/article' },
    }
    expect(mediaType(embed)).toBe('embed')
  })

  it.each([
    ['javascript:', 'javascript:alert(1)//.mp4'],
    ['data:', 'data:video/mp4;base64,AAAA#.mp4'],
    ['blob:', 'blob:https://x.test/abc'],
    ['empty', ''],
  ])('returns "none" for video embed with %s source', (_label, video) => {
    expect(
      mediaType({
        $type: 'social.coves.embed.video',
        video,
        thumbnail: 'https://cdn.example.com/thumb.jpg',
      }),
    ).toBe('none')
  })

  it('returns "none" for external embed with empty URI', () => {
    const embed: ExternalEmbed = {
      $type: 'social.coves.embed.external#view',
      external: { uri: '' },
    }
    expect(mediaType(embed)).toBe('none')
  })

  it('returns "none" for external embed with invalid URI', () => {
    const embed: ExternalEmbed = {
      $type: 'social.coves.embed.external#view',
      external: { uri: 'not a url' },
    }
    expect(mediaType(embed)).toBe('none')
  })

  it.each([
    ['javascript:', 'javascript:alert(1)'],
    ['javascript: with image extension', 'javascript:alert(1)//.png'],
    ['data: with image extension', 'data:text/html,x#.png'],
    ['data: with video extension', 'data:text/html,x#.mp4'],
    ['file:', 'file:///etc/passwd'],
    ['blob:', 'blob:https://x.test/abc'],
    ['ftp:', 'ftp://example.com/a.png'],
    ['mailto:', 'mailto:a@b.c'],
  ])('returns "none" for external embed with %s URI', (_label, uri) => {
    const embed: ExternalEmbed = {
      $type: 'social.coves.embed.external#view',
      external: { uri },
    }
    expect(mediaType(embed)).toBe('none')
  })
})

describe('native image embed with hostile image strings', () => {
  const nativeImage = (src: string) =>
    ({
      $type: 'social.coves.embed.images#view',
      images: [{ image: src, thumb: src, fullsize: src }],
    }) as unknown as ImageEmbed

  it.each([
    ['file:', 'file:///etc/passwd'],
    ['javascript:', 'javascript:alert(1)'],
    ['data:', 'data:image/png;base64,AAAA'],
    ['same-origin path', '/api/auth/logout'],
    ['single-slash https', 'https:/api/x.png'],
  ])('is text-only for a %s thumb and fullsize', (_label, src) => {
    const embed = nativeImage(src)
    expect(bestImageURL(embed, false, 'thumb')).toBeUndefined()
    expect(bestImageURL(embed, false, 'fullsize')).toBeUndefined()
    expect(extractEmbedThumbnail(embed)).toBeUndefined()
    expect(mediaType(embed)).toBe('none')
  })

  it('keeps an ordinary https image', () => {
    const embed = {
      $type: 'social.coves.embed.images#view',
      images: [
        {
          thumb: 'https://cdn.example.com/ok-thumb.jpg',
          fullsize: 'https://cdn.example.com/ok-full.jpg',
        },
      ],
    } as unknown as ImageEmbed
    expect(bestImageURL(embed, false, 'thumb')).toBe(
      'https://cdn.example.com/ok-thumb.jpg',
    )
    expect(bestImageURL(embed, false, 'fullsize')).toBe(
      'https://cdn.example.com/ok-full.jpg',
    )
    expect(mediaType(embed)).toBe('image')
  })

  it('keeps an image with only an https thumb', () => {
    const image = { thumb: 'https://cdn.example.com/only-thumb.jpg' }
    const embed = {
      $type: 'social.coves.embed.images#view',
      images: [image],
    } as unknown as ImageEmbed
    expect(imageUrl(image, 'thumb')).toBe(
      'https://cdn.example.com/only-thumb.jpg',
    )
    expect(imageUrl(image, 'fullsize')).toBeUndefined()
    expect(mediaType(embed)).toBe('image')
  })

  it('keeps an image with a hostile thumb and an https fullsize', () => {
    const embed = {
      $type: 'social.coves.embed.images#view',
      images: [
        {
          thumb: 'javascript:alert(1)',
          fullsize: 'https://cdn.example.com/only-full.jpg',
        },
      ],
    } as unknown as ImageEmbed
    expect(mediaType(embed)).toBe('image')
  })

  it('keeps the gallery when a later image is renderable', () => {
    const embed = {
      $type: 'social.coves.embed.images#view',
      images: [
        { thumb: 'file:///etc/passwd', fullsize: 'file:///etc/passwd' },
        {
          thumb: 'https://cdn.example.com/second-thumb.jpg',
          fullsize: 'https://cdn.example.com/second-full.jpg',
        },
      ],
    } as unknown as ImageEmbed
    expect(mediaType(embed)).toBe('image')
  })
})

// ---------------------------------------------------------------------------
// bestImageURL()
// ---------------------------------------------------------------------------

describe('bestImageURL', () => {
  it('returns empty string for undefined embed', () => {
    expect(bestImageURL(undefined)).toBe('')
  })

  it('returns the thumb URL for image embed by default', () => {
    const result = bestImageURL(imageEmbed)
    expect(result).toBe('https://cdn.example.com/pic-thumb.jpg')
  })

  it('returns thumb by default when thumb field is present', () => {
    const embedWithThumb = {
      $type: 'social.coves.embed.images#view' as const,
      images: [
        {
          thumb: 'https://cdn.example.com/pic-thumb.jpg',
          alt: 'A photo',
        },
      ],
    } satisfies import('$lib/api/coves/types').ImageEmbed
    // default variant (no 3rd arg) should use 'thumb'
    expect(bestImageURL(embedWithThumb)).toBe(
      'https://cdn.example.com/pic-thumb.jpg',
    )
  })

  it('returns thumb field when available for image embed', () => {
    const embedWithThumb: ImageEmbed = {
      $type: 'social.coves.embed.images#view',
      images: [
        {
          thumb: 'https://cdn.example.com/pic-thumb.jpg',
          alt: 'A photo',
        },
      ],
    }
    expect(bestImageURL(embedWithThumb, true, 'thumb')).toBe(
      'https://cdn.example.com/pic-thumb.jpg',
    )
  })

  it('returns fullsize field when variant is fullsize', () => {
    const embedWithFullsize: ImageEmbed = {
      $type: 'social.coves.embed.images#view',
      images: [
        {
          fullsize: 'https://cdn.example.com/pic-full.jpg',
          alt: 'A photo',
        },
      ],
    }
    expect(bestImageURL(embedWithFullsize, true, 'fullsize')).toBe(
      'https://cdn.example.com/pic-full.jpg',
    )
  })

  it('returns thumbnail for external embed when thumbnail=true', () => {
    const result = bestImageURL(externalEmbed, true)
    expect(result).toBe('https://cdn.example.com/thumb.jpg')
  })

  it('returns external URI when no thumb and thumbnail=false', () => {
    const noThumbEmbed: ExternalEmbed = {
      $type: 'social.coves.embed.external#view',
      external: { uri: 'https://example.com/article' },
    }
    const result = bestImageURL(noThumbEmbed, false)
    expect(result).toBe('https://example.com/article')
  })

  it('returns thumbnail for video embed', () => {
    const result = bestImageURL(videoEmbed)
    expect(result).toBe('https://cdn.example.com/video-thumb.jpg')
  })

  it('returns empty string for video embed with no thumbnail', () => {
    const noThumbVideo: VideoEmbed = {
      $type: 'social.coves.embed.video#view',
      video: 'https://cdn.example.com/video.mp4',
    }
    expect(bestImageURL(noThumbVideo)).toBe('')
  })

  it('returns empty string for record embed', () => {
    expect(bestImageURL(recordEmbed)).toBe('')
  })

  it('returns empty string for post#view embed', () => {
    expect(bestImageURL(postViewEmbed)).toBe('')
  })

  it('returns undefined for image embed with empty images (type-cast edge case)', () => {
    const emptyImages = {
      $type: 'social.coves.embed.images#view' as const,
      images: [] as unknown as [
        import('$lib/api/coves/types').EmbedImage,
        ...import('$lib/api/coves/types').EmbedImage[],
      ],
    }
    expect(bestImageURL(emptyImages)).toBeUndefined()
  })

  it('returns external URI (not thumb) when thumbnail=false', () => {
    const result = bestImageURL(externalEmbed, false)
    expect(result).toBe('https://example.com/article')
  })

  it.each<[string, Record<string, unknown>, 'thumb' | 'fullsize']>([
    [
      'javascript: fullsize',
      {
        thumb: 'https://cdn.example.com/pic-thumb.jpg',
        fullsize: 'javascript:alert(1)',
      },
      'fullsize',
    ],
    [
      'javascript: fullsize with a stray raw image',
      {
        image: 'https://cdn.example.com/pic.jpg',
        thumb: 'https://cdn.example.com/pic-thumb.jpg',
        fullsize: 'javascript:alert(1)',
      },
      'fullsize',
    ],
    [
      'data: thumb with a stray raw image',
      {
        image: 'https://cdn.example.com/pic.jpg',
        thumb: 'data:image/png;base64,AAAA',
        fullsize: 'https://cdn.example.com/pic-full.jpg',
      },
      'thumb',
    ],
    [
      'blob: fullsize',
      {
        thumb: 'https://cdn.example.com/pic-thumb.jpg',
        fullsize: 'blob:https://coves.test/uuid',
      },
      'fullsize',
    ],
    [
      'only a valid thumb, fullsize requested',
      { thumb: 'https://cdn.example.com/pic-thumb.jpg' },
      'fullsize',
    ],
  ])(
    'returns undefined for an image embed with %s',
    (_label, rawImage, variant) => {
      const embed = {
        $type: 'social.coves.embed.images#view',
        images: [rawImage],
      } as unknown as ImageEmbed
      expect(bestImageURL(embed, false, variant)).toBeUndefined()
    },
  )
})

// ---------------------------------------------------------------------------
// optimizeImageURL()
// ---------------------------------------------------------------------------

describe('optimizeImageURL', () => {
  it('swaps preset in proxy URLs', () => {
    const result = optimizeImageURL(
      'https://cdn.example.com/img/content_preview/plain/did:plc:abc/bafyreig1',
      'content_full',
    )
    expect(result).toBe(
      'https://cdn.example.com/img/content_full/plain/did:plc:abc/bafyreig1',
    )
  })

  it('returns non-proxy URLs unchanged', () => {
    expect(optimizeImageURL('https://cdn.example.com/pic.jpg')).toBe(
      'https://cdn.example.com/pic.jpg',
    )
  })

  it('returns non-URL strings unchanged', () => {
    expect(optimizeImageURL('not-a-url')).toBe('not-a-url')
  })

  it('uses content_preview as default preset', () => {
    const proxyUrl =
      'https://cdn.example.com/img/avatar/plain/did:plc:abc/bafyreig1'
    const result = optimizeImageURL(proxyUrl)
    expect(result).toBe(
      'https://cdn.example.com/img/content_preview/plain/did:plc:abc/bafyreig1',
    )
  })
})

// ---------------------------------------------------------------------------
// isYoutubeLink()
// ---------------------------------------------------------------------------

describe('isYoutubeLink', () => {
  it('returns null for undefined', () => {
    expect(isYoutubeLink(undefined)).toBeNull()
  })

  it('matches standard YouTube watch URL', () => {
    expect(
      isYoutubeLink('https://www.youtube.com/watch?v=dQw4w9WgXcQ'),
    ).not.toBeNull()
  })

  it('matches youtu.be short URL', () => {
    expect(isYoutubeLink('https://youtu.be/dQw4w9WgXcQ')).not.toBeNull()
  })

  it('matches YouTube shorts URL', () => {
    expect(
      isYoutubeLink('https://youtube.com/shorts/dQw4w9WgXcQ'),
    ).not.toBeNull()
  })

  it('does not match non-YouTube URL', () => {
    expect(isYoutubeLink('https://example.com/video')).toBeNull()
  })

  it('returns null for empty string', () => {
    expect(isYoutubeLink('')).toBeNull()
  })
})

// ---------------------------------------------------------------------------
// isStreamableLink() / streamableEmbedUrl()
// ---------------------------------------------------------------------------

describe('isStreamableLink', () => {
  it.each([
    ['plain', 'https://streamable.com/abc123'],
    ['www', 'https://www.streamable.com/abc123'],
    ['http', 'http://streamable.com/abc123'],
    ['scheme-less', 'streamable.com/abc123'],
    ['embed form', 'https://streamable.com/e/abc123'],
    ['share form', 'https://streamable.com/s/abc123/xyzzy'],
    ['with query', 'https://streamable.com/abc123?t=5'],
    ['with fragment', 'https://streamable.com/abc123#top'],
    ['trailing slash', 'https://streamable.com/abc123/'],
    ['uppercase host', 'https://STREAMABLE.com/abc123'],
  ])('matches the %s URL and captures the id', (_label, url) => {
    expect(isStreamableLink(url)?.[1]).toBe('abc123')
  })

  it.each([
    ['undefined', undefined],
    ['empty string', ''],
    ['suffixed lookalike host', 'https://streamable.com.evil.test/abc123'],
    ['prefixed lookalike host', 'https://notstreamable.com/abc123'],
    ['subdomain lookalike', 'https://streamable.com.co/abc123'],
    ['path-embedded host', 'https://example.com/streamable.com/abc123'],
    ['bare host', 'https://streamable.com'],
    ['bare host with slash', 'https://streamable.com/'],
    ['non-alphanumeric id', 'https://streamable.com/abc-123'],
  ])('does not match %s', (_label, url) => {
    expect(isStreamableLink(url)).toBeNull()
  })
})

describe('streamableEmbedUrl', () => {
  it.each([
    'https://streamable.com/abc123',
    'https://www.streamable.com/abc123',
    'streamable.com/abc123',
    'https://streamable.com/e/abc123',
    'https://streamable.com/s/abc123/xyzzy',
    'https://streamable.com/abc123?t=5',
  ])('builds the player URL for %j', (url) => {
    expect(streamableEmbedUrl(url)).toBe('https://streamable.com/e/abc123')
  })

  it('returns null for a non-Streamable URL', () => {
    expect(streamableEmbedUrl('https://example.com/abc123')).toBeNull()
  })

  it('emits an origin the CSP frame-src allows', () => {
    const embed = streamableEmbedUrl('https://streamable.com/abc123')
    expect(embed).not.toBeNull()
    expect(EMBED_FRAME_ORIGINS).toContain(new URL(embed ?? '').origin)
  })
})

// ---------------------------------------------------------------------------
// iframeType()
// ---------------------------------------------------------------------------

describe('iframeType', () => {
  it('returns "video" for video URL', () => {
    expect(iframeType('https://example.com/clip.mp4')).toBe('video')
  })

  it('returns "youtube" for YouTube URL', () => {
    expect(iframeType('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBe(
      'youtube',
    )
  })

  it('returns "streamable" for Streamable URL', () => {
    expect(iframeType('https://streamable.com/abc123')).toBe('streamable')
  })

  it('returns "none" for generic URL', () => {
    expect(iframeType('https://example.com/page')).toBe('none')
  })
})

// ---------------------------------------------------------------------------
// extractEmbedUrl()
// ---------------------------------------------------------------------------

describe('extractEmbedUrl', () => {
  it('returns undefined for undefined embed', () => {
    expect(extractEmbedUrl(undefined)).toBeUndefined()
  })

  it('returns undefined for image embed', () => {
    expect(extractEmbedUrl(imageEmbed)).toBeUndefined()
  })

  it('returns undefined for image embed carrying a stray raw image', () => {
    const embed = {
      $type: 'social.coves.embed.images#view',
      images: [
        {
          image: 'https://cdn.example.com/pic.jpg',
          thumb: 'https://cdn.example.com/pic-thumb.jpg',
          fullsize: 'https://cdn.example.com/pic-full.jpg',
        },
      ],
    } as unknown as ImageEmbed
    expect(extractEmbedUrl(embed)).toBeUndefined()
  })

  it('returns external URI for external embed', () => {
    expect(extractEmbedUrl(externalEmbed)).toBe('https://example.com/article')
  })

  it('returns video URL for video embed', () => {
    expect(extractEmbedUrl(videoEmbed)).toBe(
      'https://cdn.example.com/video.mp4',
    )
  })

  it('returns undefined for record embed', () => {
    expect(extractEmbedUrl(recordEmbed)).toBeUndefined()
  })

  it('returns undefined for post#view embed', () => {
    expect(extractEmbedUrl(postViewEmbed)).toBeUndefined()
  })
})

// ---------------------------------------------------------------------------
// extractEmbedThumbnail()
// ---------------------------------------------------------------------------

describe('extractEmbedThumbnail', () => {
  it('returns undefined for undefined embed', () => {
    expect(extractEmbedThumbnail(undefined)).toBeUndefined()
  })

  it('returns the thumb URL for image embed', () => {
    expect(extractEmbedThumbnail(imageEmbed)).toBe(
      'https://cdn.example.com/pic-thumb.jpg',
    )
  })

  it.each<[string, Record<string, unknown>]>([
    ['data: thumb', { thumb: 'data:image/png;base64,AAAA' }],
    [
      'data: thumb with a stray raw image',
      {
        image: 'https://cdn.example.com/pic.jpg',
        thumb: 'data:image/png;base64,AAAA',
      },
    ],
    [
      'missing thumb with a stray raw image',
      { image: 'https://cdn.example.com/pic.jpg' },
    ],
  ])('returns undefined for image embed with %s', (_label, rawImage) => {
    const embed = {
      $type: 'social.coves.embed.images#view',
      images: [rawImage],
    } as unknown as ImageEmbed
    expect(extractEmbedThumbnail(embed)).toBeUndefined()
  })

  it('returns thumb for external embed', () => {
    expect(extractEmbedThumbnail(externalEmbed)).toBe(
      'https://cdn.example.com/thumb.jpg',
    )
  })

  it('returns thumbnail for video embed', () => {
    expect(extractEmbedThumbnail(videoEmbed)).toBe(
      'https://cdn.example.com/video-thumb.jpg',
    )
  })

  it('returns undefined for record embed', () => {
    expect(extractEmbedThumbnail(recordEmbed)).toBeUndefined()
  })

  it('returns undefined for post#view embed', () => {
    expect(extractEmbedThumbnail(postViewEmbed)).toBeUndefined()
  })
})

// ---------------------------------------------------------------------------
// extractEmbedTitle()
// ---------------------------------------------------------------------------

describe('extractEmbedTitle', () => {
  it('returns undefined for undefined embed', () => {
    expect(extractEmbedTitle(undefined)).toBeUndefined()
  })

  it('returns title for external embed', () => {
    expect(extractEmbedTitle(externalEmbed)).toBe('Example Article')
  })

  it('returns undefined for image embed', () => {
    expect(extractEmbedTitle(imageEmbed)).toBeUndefined()
  })

  it('returns undefined for video embed', () => {
    expect(extractEmbedTitle(videoEmbed)).toBeUndefined()
  })
})

// ---------------------------------------------------------------------------
// extractEmbedAlt()
// ---------------------------------------------------------------------------

describe('extractEmbedAlt', () => {
  it('returns undefined for undefined embed', () => {
    expect(extractEmbedAlt(undefined)).toBeUndefined()
  })

  it('returns alt for image embed', () => {
    expect(extractEmbedAlt(imageEmbed)).toBe('A photo')
  })

  it('returns alt for video embed', () => {
    expect(extractEmbedAlt(videoEmbed)).toBe('A video')
  })

  it('returns undefined for external embed', () => {
    expect(extractEmbedAlt(externalEmbed)).toBeUndefined()
  })

  it('returns undefined for record embed', () => {
    expect(extractEmbedAlt(recordEmbed)).toBeUndefined()
  })

  it('returns undefined for post#view embed', () => {
    expect(extractEmbedAlt(postViewEmbed)).toBeUndefined()
  })
})

// ---------------------------------------------------------------------------
// buildPostAtUri()
// ---------------------------------------------------------------------------

describe('buildPostAtUri', () => {
  // Posts are author-owned records in the postv2 collection; the authority is
  // the author's repo, not the community's.
  it('builds the canonical DID-based post AT-URI in the postv2 collection', () => {
    expect(buildPostAtUri('did:plc:author', '3lrkey')).toBe(
      'at://did:plc:author/social.coves.community.postv2/3lrkey',
    )
  })
})

// ---------------------------------------------------------------------------
// buildLegacyPostAtUri()
// ---------------------------------------------------------------------------

describe('buildLegacyPostAtUri', () => {
  // Community-owned posts predate postv2 and live in the community's repo.
  // The loader falls back to this shape when postv2 comes back unavailable.
  it('builds the AT-URI for the legacy community-owned collection', () => {
    expect(buildLegacyPostAtUri('did:plc:comm', '3lrkey')).toBe(
      'at://did:plc:comm/social.coves.community.post/3lrkey',
    )
  })
})

// ---------------------------------------------------------------------------
// postLink()
// ---------------------------------------------------------------------------

describe('postLink', () => {
  /**
   * Helper to build a minimal PostView fixture.
   * Only `uri`, `community.handle`, and `community.did` matter for postLink().
   */
  function makePostView(overrides: {
    uri: string
    communityHandle?: string
    communityName?: string
    communityOrigin?: string
  }): PostView {
    const community: CommunityRef = {
      did: 'did:plc:community1' as DID,
      handle: (overrides.communityHandle ?? '') as Handle,
      name: overrides.communityName ?? 'fallback',
      origin: overrides.communityOrigin,
    }
    return {
      uri: overrides.uri as AtUri,
      cid: 'bafyreig1' as CID,
      rkey: '', // postLink derives rkey from the AT-URI, not this field
      indexedAt: '2024-01-01T00:00:00Z',
      createdAt: '2024-01-01T00:00:00Z',
      author: {
        did: 'did:plc:author1' as DID,
        handle: 'alice.coves.social' as Handle,
      },
      community,
    }
  }

  it('uses the bare community name when the origin is local', () => {
    const post = makePostView({
      uri: 'at://did:plc:abc123/social.coves.community.post/rkey1',
      communityHandle: 'c-gaming.coves.social',
      communityName: 'gaming',
      communityOrigin: 'coves.social',
    })
    expect(postLink(post)).toBe('/c/gaming/post/did:plc:abc123/rkey1')
  })

  it('uses name@origin for a remote community', () => {
    const post = makePostView({
      uri: 'at://did:plc:abc123/social.coves.community.post/rkey2',
      communityHandle: 'comicstrips.lemmy-world.tdpl.io',
      communityName: 'comicstrips',
      communityOrigin: 'lemmy.world',
    })
    expect(postLink(post)).toBe(
      '/c/comicstrips@lemmy.world/post/did:plc:abc123/rkey2',
    )
  })

  it('strips c- prefix from community handle for the URL slug', () => {
    const post = makePostView({
      uri: 'at://did:plc:abc123/social.coves.community.post/rkey123',
      communityHandle: 'c-gaming.coves.social',
    })
    expect(postLink(post)).toBe(
      '/c/gaming.coves.social/post/did:plc:abc123/rkey123',
    )
  })

  it('passes through community handle without c- prefix unchanged', () => {
    const post = makePostView({
      uri: 'at://did:plc:abc123/social.coves.community.post/rkey456',
      communityHandle: 'tech.coves.social',
    })
    expect(postLink(post)).toBe(
      '/c/tech.coves.social/post/did:plc:abc123/rkey456',
    )
  })

  it('falls back to the community DID when handle is empty', () => {
    // A bare community name (e.g. "general") is not matcher-valid — the
    // [handle=handle] matcher only accepts handles and DIDs — so the
    // fallback must be the DID to keep the URL routable.
    const post = makePostView({
      uri: 'at://did:plc:abc123/social.coves.community.post/rkey789',
      communityHandle: '',
      communityName: 'general',
    })
    expect(postLink(post)).toBe(
      '/c/did:plc:community1/post/did:plc:abc123/rkey789',
    )
  })

  it('falls back to the community DID when handle is undefined', () => {
    const community: CommunityRef = {
      did: 'did:plc:community1' as DID,
      handle: undefined as unknown as Handle,
      name: 'announcements',
    }
    const post: PostView = {
      uri: 'at://did:plc:abc123/social.coves.community.post/rkeyabc' as AtUri,
      cid: 'bafyreig1' as CID,
      rkey: '',
      indexedAt: '2024-01-01T00:00:00Z',
      createdAt: '2024-01-01T00:00:00Z',
      author: {
        did: 'did:plc:author1' as DID,
        handle: 'alice.coves.social' as Handle,
      },
      community,
    }
    expect(postLink(post)).toBe(
      '/c/did:plc:community1/post/did:plc:abc123/rkeyabc',
    )
  })

  it('correctly parses the rkey from the AT-URI', () => {
    const post = makePostView({
      uri: 'at://did:plc:xyz/social.coves.community.post/3jui7kd2xs',
      communityHandle: 'tech.coves.social',
    })
    expect(postLink(post)).toBe(
      '/c/tech.coves.social/post/did:plc:xyz/3jui7kd2xs',
    )
  })

  it('encodes special characters in the community slug', () => {
    const post = makePostView({
      uri: 'at://did:plc:abc123/social.coves.community.post/rkey1',
      communityHandle: 'c-my community.coves.social',
    })
    // communitySlug strips "c-" prefix -> "my community.coves.social"
    // encodeURIComponent encodes the space -> "my%20community.coves.social"
    expect(postLink(post)).toBe(
      '/c/my%20community.coves.social/post/did:plc:abc123/rkey1',
    )
  })

  it('encodes special characters in the rkey', () => {
    const post = makePostView({
      uri: 'at://did:plc:abc123/social.coves.community.post/rkey+special',
      communityHandle: 'tech.coves.social',
    })
    // encodeURIComponent encodes "+" -> "%2B"
    expect(postLink(post)).toBe(
      '/c/tech.coves.social/post/did:plc:abc123/rkey%2Bspecial',
    )
  })

  it('omits the query param by default (includeUri defaults to false)', () => {
    const post = makePostView({
      uri: 'at://did:plc:abc123/social.coves.community.post/rkey123',
      communityHandle: 'c-gaming.coves.social',
    })
    expect(postLink(post)).toBe(
      '/c/gaming.coves.social/post/did:plc:abc123/rkey123',
    )
  })

  it('appends the canonical AT-URI as ?uri= when includeUri is true', () => {
    const uri = 'at://did:plc:abc123/social.coves.community.post/rkey123'
    const post = makePostView({ uri, communityHandle: 'c-gaming.coves.social' })
    const [path, query] = postLink(post, true).split('?')
    expect(path).toBe('/c/gaming.coves.social/post/did:plc:abc123/rkey123')
    // Round-trips the exact canonical URI so the post page can load without a cache hit.
    expect(new URLSearchParams(query).get('uri')).toBe(uri)
  })

  it('accepts a minimal { uri, community } object, not just a full PostView', () => {
    const link = postLink({
      uri: 'at://did:plc:abc/social.coves.community.post/rk',
      community: {
        did: 'did:plc:books1',
        handle: 'c-books.coves.social',
        name: 'books',
      },
    })
    expect(link).toBe('/c/books.coves.social/post/did:plc:abc/rk')
  })

  // -------------------------------------------------------------------------
  // Owner segment
  //
  // The owner is the repo the post record lives in — the AT-URI authority —
  // so a legacy community-owned post still addresses correctly. The prettier
  // handle form is used only when the ref's author is provably that same repo.
  // -------------------------------------------------------------------------

  const ownedUri = 'at://did:plc:author/social.coves.community.postv2/3lrkey'
  const gardening = {
    did: 'did:plc:comm',
    handle: 'gardening.local.coves.dev',
    name: 'gardening',
  }

  it('emits the percent-encoded URI authority when the ref carries no author', () => {
    expect(postLink({ uri: ownedUri, community: gardening })).toBe(
      '/c/gardening.local.coves.dev/post/did:plc:author/3lrkey',
    )
  })

  it('emits the author handle when the author owns the post URI', () => {
    expect(
      postLink({
        uri: ownedUri,
        community: gardening,
        author: { did: 'did:plc:author', handle: 'mari.local.coves.dev' },
      }),
    ).toBe('/c/gardening.local.coves.dev/post/mari.local.coves.dev/3lrkey')
  })

  it('ignores an author whose DID is not the URI authority', () => {
    // The community-owned legacy shape: the post lives in someone else's
    // repo, so the author handle would address the wrong record.
    expect(
      postLink({
        uri: ownedUri,
        community: gardening,
        author: { did: 'did:plc:someoneelse', handle: 'other.local.coves.dev' },
      }),
    ).toBe('/c/gardening.local.coves.dev/post/did:plc:author/3lrkey')
  })

  it('falls back to the DID when the owning author carries no handle', () => {
    expect(
      postLink({
        uri: ownedUri,
        community: gardening,
        author: { did: 'did:plc:author' },
      }),
    ).toBe('/c/gardening.local.coves.dev/post/did:plc:author/3lrkey')
  })

  it('appends ?uri= after the owner segment when includeUri is true', () => {
    const [path, query] = postLink(
      {
        uri: ownedUri,
        community: gardening,
        author: { did: 'did:plc:author', handle: 'mari.local.coves.dev' },
      },
      true,
    ).split('?')
    expect(path).toBe(
      '/c/gardening.local.coves.dev/post/mari.local.coves.dev/3lrkey',
    )
    expect(new URLSearchParams(query).get('uri')).toBe(ownedUri)
  })

  it('reads the owner off a full PostView, no cast needed', () => {
    const post = makePostView({
      uri: 'at://did:plc:author1/social.coves.community.postv2/rkeyown',
      communityHandle: 'tech.coves.social',
    })
    expect(postLink(post)).toBe(
      '/c/tech.coves.social/post/alice.coves.social/rkeyown',
    )
  })
})

// ---------------------------------------------------------------------------
// Raw DID colons in permalink segments
// ---------------------------------------------------------------------------

describe('permalink DID segments', () => {
  it('keeps DID colons raw in owner and commenter segments, encoding only what a path segment cannot hold', () => {
    const gardening = {
      did: 'did:plc:garden1',
      handle: 'c-gardening.coves.social',
      name: 'gardening',
      origin: 'coves.social',
    }
    const rows: { name: string; actual: string; expected: string }[] = [
      {
        name: 'postLink with a DID owner (no author handle)',
        actual: postLink({
          uri: 'at://did:plc:abc123/social.coves.community.postv2/3lrkey',
          community: gardening,
          author: { did: 'did:plc:abc123', handle: INVALID_HANDLE },
        }),
        expected: '/c/gardening/post/did:plc:abc123/3lrkey',
      },
      {
        name: 'commentLink with a DID commenter segment',
        actual: commentLink(
          {
            uri: 'at://did:plc:abc123/social.coves.community.postv2/3lrkey',
            community: gardening,
          },
          'at://did:plc:commenter9/social.coves.community.comment/3lcomment' as AtUri,
        ),
        expected:
          '/c/gardening/post/did:plc:abc123/3lrkey/comment/did:plc:commenter9/3lcomment',
      },
      {
        name: 'a "?" in an rkey stays percent-encoded',
        actual: postLink({
          uri: 'at://did:plc:abc123/social.coves.community.postv2/3lr?key',
          community: gardening,
        }),
        expected: '/c/gardening/post/did:plc:abc123/3lr%3Fkey',
      },
    ]
    for (const row of rows) {
      expect.soft(row.actual, row.name).toBe(row.expected)
    }
  })
})

// ---------------------------------------------------------------------------
// commentLink()
// ---------------------------------------------------------------------------

describe('commentLink', () => {
  const commentUri =
    'at://did:plc:commenter/social.coves.community.comment/3kcomment1' as AtUri

  it('appends /comment/<rkey> to the post permalink', () => {
    const post = {
      uri: 'at://did:plc:abc123/social.coves.community.post/rkey123',
      community: {
        did: 'did:plc:gaming1',
        handle: 'c-gaming.coves.social',
        name: 'gaming',
      },
    }
    expect(commentLink(post, commentUri)).toBe(
      '/c/gaming.coves.social/post/did:plc:abc123/rkey123/comment/did:plc:commenter/3kcomment1',
    )
  })

  it('derives the rkey from the comment AT-URI, not the post', () => {
    const post = {
      uri: 'at://did:plc:abc123/social.coves.community.post/postrkey',
      community: {
        did: 'did:plc:tech1',
        handle: 'tech.coves.social',
        name: 'tech',
      },
    }
    const uri =
      'at://did:plc:other/social.coves.community.comment/replyrkey' as AtUri
    expect(commentLink(post, uri)).toBe(
      '/c/tech.coves.social/post/did:plc:abc123/postrkey/comment/did:plc:other/replyrkey',
    )
  })

  it('falls back to the community DID when handle is empty, like postLink', () => {
    const post = {
      uri: 'at://did:plc:abc123/social.coves.community.post/rkey789',
      community: { did: 'did:plc:general1', handle: '', name: 'general' },
    }
    expect(commentLink(post, commentUri)).toBe(
      '/c/did:plc:general1/post/did:plc:abc123/rkey789/comment/did:plc:commenter/3kcomment1',
    )
  })

  it('encodes special characters in the comment rkey', () => {
    const post = {
      uri: 'at://did:plc:abc123/social.coves.community.post/rkey1',
      community: {
        did: 'did:plc:tech1',
        handle: 'tech.coves.social',
        name: 'tech',
      },
    }
    const uri =
      'at://did:plc:x/social.coves.community.comment/rk+special' as AtUri
    expect(commentLink(post, uri)).toBe(
      '/c/tech.coves.social/post/did:plc:abc123/rkey1/comment/did:plc:x/rk%2Bspecial',
    )
  })

  it('never emits a query string, even for posts fresh from creation', () => {
    // commentLink builds on postLink's default (no ?uri= param) — deep links
    // to comments must stay canonical.
    const post = {
      uri: 'at://did:plc:abc/social.coves.community.post/rk',
      community: {
        did: 'did:plc:books1',
        handle: 'c-books.coves.social',
        name: 'books',
      },
    }
    expect(commentLink(post, commentUri)).not.toContain('?')
  })

  // -------------------------------------------------------------------------
  // Commenter segment
  //
  // Mirrors postLink's owner rule: the segment names the repo the comment
  // record lives in (the comment AT-URI authority), and the handle is only
  // substituted when the passed commenter is provably that same repo.
  // -------------------------------------------------------------------------

  const threadPost = {
    uri: 'at://did:plc:author/social.coves.community.postv2/3lrkey',
    community: {
      did: 'did:plc:comm',
      handle: 'gardening.local.coves.dev',
      name: 'gardening',
    },
    author: { did: 'did:plc:author', handle: 'mari.local.coves.dev' },
  }
  const threadPostPath =
    '/c/gardening.local.coves.dev/post/mari.local.coves.dev/3lrkey'
  const cmtUri = 'at://did:plc:cmt/social.coves.community.comment/3lc' as AtUri

  it('emits the commenter handle when the commenter owns the comment URI', () => {
    expect(
      commentLink(threadPost, cmtUri, {
        did: 'did:plc:cmt',
        handle: 'mari.local.coves.dev',
      }),
    ).toBe(`${threadPostPath}/comment/mari.local.coves.dev/3lc`)
  })

  it('emits the percent-encoded comment URI authority when no commenter is passed', () => {
    expect(commentLink(threadPost, cmtUri)).toBe(
      `${threadPostPath}/comment/did:plc:cmt/3lc`,
    )
  })

  it('ignores a commenter whose DID is not the comment URI authority', () => {
    expect(
      commentLink(threadPost, cmtUri, {
        did: 'did:plc:someoneelse',
        handle: 'other.local.coves.dev',
      }),
    ).toBe(`${threadPostPath}/comment/did:plc:cmt/3lc`)
  })

  it('falls back to the DID when the owning commenter carries no handle', () => {
    expect(commentLink(threadPost, cmtUri, { did: 'did:plc:cmt' })).toBe(
      `${threadPostPath}/comment/did:plc:cmt/3lc`,
    )
  })
})

// ---------------------------------------------------------------------------
// canonicalPostPath() / canonicalCommentPath()
//
// The route-canonicalisation rule, kept beside the link builders it mirrors:
// given the hydrated record and the DECODED route params SvelteKit hands a
// loader, return the path to redirect to, or null when the URL is already the
// one the link builder would emit. The returned path is percent-encoded (it is
// a URL); the params compared against it are not.
// ---------------------------------------------------------------------------

const OWNED_URI = 'at://did:plc:author/social.coves.community.postv2/3lrkey'
const AUTHOR = { did: 'did:plc:author', handle: 'mari.local.coves.dev' }
const GARDENING = {
  did: 'did:plc:comm',
  handle: 'gardening.local.coves.dev',
  name: 'gardening',
}

describe('canonicalPostPath', () => {
  const post = { uri: OWNED_URI, community: GARDENING, author: AUTHOR }

  it('returns null when both params already match the link postLink emits', () => {
    expect(
      canonicalPostPath(post, {
        handle: 'gardening.local.coves.dev',
        owner: 'mari.local.coves.dev',
      }),
    ).toBeNull()
  })

  it('returns the canonical path when the community segment names another community', () => {
    expect(
      canonicalPostPath(post, {
        handle: 'cooking.local.coves.dev',
        owner: 'mari.local.coves.dev',
      }),
    ).toBe(postLink(post))
  })

  it('returns the canonical path for a DID-form community param', () => {
    // The DID is matcher-valid and resolves, so it is a working alias — but
    // the handle/name form is the one link builders emit.
    expect(
      canonicalPostPath(post, {
        handle: 'did:plc:comm',
        owner: 'mari.local.coves.dev',
      }),
    ).toBe('/c/gardening.local.coves.dev/post/mari.local.coves.dev/3lrkey')
  })

  it('returns the canonical path for a DID-form owner param when the author has a handle', () => {
    expect(
      canonicalPostPath(post, {
        handle: 'gardening.local.coves.dev',
        owner: 'did:plc:author',
      }),
    ).toBe('/c/gardening.local.coves.dev/post/mari.local.coves.dev/3lrkey')
  })

  it('accepts a DID owner param when the post carries no author ref', () => {
    // Nothing proves a handle for that repo, so the DID is canonical.
    expect(
      canonicalPostPath(
        { uri: OWNED_URI, community: GARDENING },
        { handle: 'gardening.local.coves.dev', owner: 'did:plc:author' },
      ),
    ).toBeNull()
  })

  it('accepts a DID owner param for a legacy community-owned post', () => {
    // The record lives in the community's repo; the author is a different
    // DID, so substituting their handle would address a record that does not
    // exist. The authority DID stays canonical.
    const legacy = {
      uri: 'at://did:plc:comm/social.coves.community.post/3lrkey',
      community: GARDENING,
      author: AUTHOR,
    }
    expect(
      canonicalPostPath(legacy, {
        handle: 'gardening.local.coves.dev',
        owner: 'did:plc:comm',
      }),
    ).toBeNull()
  })

  it('canonicalises a remote community to its name@origin form', () => {
    // A bridged Lemmy community: its DNS handle resolves and the matcher
    // accepts it, but `name@origin` is the address link builders emit.
    const remote = {
      uri: OWNED_URI,
      community: {
        did: 'did:plc:comm',
        handle: 'gaming.lemmy-world.tdpl.io',
        name: 'gaming',
        origin: 'lemmy.world',
      },
      author: AUTHOR,
    }
    const canonical = '/c/gaming@lemmy.world/post/mari.local.coves.dev/3lrkey'

    expect(
      canonicalPostPath(remote, {
        handle: 'gaming@lemmy.world',
        owner: 'mari.local.coves.dev',
      }),
    ).toBeNull()
    expect(
      canonicalPostPath(remote, {
        handle: 'gaming.lemmy-world.tdpl.io',
        owner: 'mari.local.coves.dev',
      }),
    ).toBe(canonical)
    expect(
      canonicalPostPath(remote, {
        handle: 'did:plc:comm',
        owner: 'mari.local.coves.dev',
      }),
    ).toBe(canonical)
  })

  it('canonicalises a local-origin community to its bare name', () => {
    // PUBLIC_INSTANCE_URL is pinned to coves.social at the top of this file.
    const local = {
      uri: OWNED_URI,
      community: {
        did: 'did:plc:comm',
        handle: 'c-gaming.coves.social',
        name: 'gaming',
        origin: 'coves.social',
      },
      author: AUTHOR,
    }
    expect(
      canonicalPostPath(local, {
        handle: 'gaming',
        owner: 'mari.local.coves.dev',
      }),
    ).toBeNull()
    expect(
      canonicalPostPath(local, {
        handle: 'gaming.coves.social',
        owner: 'mari.local.coves.dev',
      }),
    ).toBe('/c/gaming/post/mari.local.coves.dev/3lrkey')
  })
})

describe('canonicalCommentPath', () => {
  const post = { uri: OWNED_URI, community: GARDENING, author: AUTHOR }
  const comment = {
    uri: 'at://did:plc:cmt/social.coves.community.comment/3lc' as AtUri,
    author: { did: 'did:plc:cmt', handle: 'ravi.local.coves.dev' },
  }
  const canonicalParams = {
    handle: 'gardening.local.coves.dev',
    owner: 'mari.local.coves.dev',
    commenter: 'ravi.local.coves.dev',
  }

  it('returns null when all three params match the link commentLink emits', () => {
    expect(canonicalCommentPath(post, comment, canonicalParams)).toBeNull()
  })

  it('returns the canonical comment path when the community segment is wrong', () => {
    expect(
      canonicalCommentPath(post, comment, {
        ...canonicalParams,
        handle: 'cooking.local.coves.dev',
      }),
    ).toBe(commentLink(post, comment.uri, comment.author))
  })

  it('returns the canonical comment path for a DID-form commenter param', () => {
    expect(
      canonicalCommentPath(post, comment, {
        ...canonicalParams,
        commenter: 'did:plc:cmt',
      }),
    ).toBe(
      '/c/gardening.local.coves.dev/post/mari.local.coves.dev/3lrkey/comment/ravi.local.coves.dev/3lc',
    )
  })
})

describe('unresolved author handles (handle.invalid)', () => {
  // `handle.invalid` is what ATProto serves for a handle that no longer
  // resolves. Emitting it as the owner segment would send a working DID URL
  // to a 404, so both the link builder and the canonicalisation rule must
  // treat it as no handle at all.
  const post = {
    uri: OWNED_URI,
    community: GARDENING,
    author: { did: 'did:plc:author', handle: INVALID_HANDLE },
  }

  it('postLink emits the DID owner segment for an unresolved author handle', () => {
    expect(postLink(post)).toBe(
      '/c/gardening.local.coves.dev/post/did:plc:author/3lrkey',
    )
  })

  it('canonicalPostPath accepts the DID owner param for an unresolved author handle', () => {
    expect(
      canonicalPostPath(post, {
        handle: 'gardening.local.coves.dev',
        owner: 'did:plc:author',
      }),
    ).toBeNull()
  })
})

// ---------------------------------------------------------------------------
// encodeCrosspostDraft / decodeCrosspostDraft
// ---------------------------------------------------------------------------

describe('crosspost draft encoding', () => {
  it('round-trips plain ASCII content', () => {
    const draft = { name: 'A title', body: 'cross-posted from: at://x\n> body' }
    expect(decodeCrosspostDraft(encodeCrosspostDraft(draft))).toEqual(draft)
  })

  it('round-trips non-Latin-1 text that would crash plain btoa()', () => {
    const draft = {
      name: 'Curly “quotes” — and em dashes',
      body: 'emoji 🦊🎉, CJK 日本語テスト, accents àéîõü',
    }
    // Plain btoa() throws InvalidCharacterError on this input.
    expect(() => btoa(JSON.stringify(draft))).toThrow()
    expect(decodeCrosspostDraft(encodeCrosspostDraft(draft))).toEqual(draft)
  })

  it('round-trips a draft without a title (name omitted)', () => {
    const draft = { body: 'body only' }
    expect(decodeCrosspostDraft(encodeCrosspostDraft(draft))).toEqual(draft)
  })

  it('produces URL-safe output that survives URLSearchParams parsing', () => {
    const draft = { name: 'padding + slash / plus ~~~ test?', body: '💯💯' }
    const encoded = encodeCrosspostDraft(draft)
    expect(encoded).toMatch(/^[A-Za-z0-9_-]+$/)

    // Simulate a real link round-trip: the param must survive query parsing
    // untouched (standard base64 '+' would come back as a space).
    const params = new URLSearchParams(`crosspost=${encoded}`)
    expect(decodeCrosspostDraft(params.get('crosspost') ?? '')).toEqual(draft)
  })

  it('decodes legacy standard-base64 values with + / and padding', () => {
    const draft = { name: 'legacy', body: 'plain ascii legacy link' }
    const legacy = btoa(JSON.stringify(draft))
    expect(decodeCrosspostDraft(legacy)).toEqual(draft)
  })

  it('returns undefined for malformed input instead of throwing', () => {
    expect(decodeCrosspostDraft('not-valid-base64!!!')).toBeUndefined()
    expect(decodeCrosspostDraft(btoa('not json'))).toBeUndefined()
    expect(decodeCrosspostDraft(btoa('"a json string"'))).toBeUndefined()
    expect(decodeCrosspostDraft('')).toBeUndefined()
  })

  it('drops non-string name/body fields from tampered payloads', () => {
    const tampered = btoa(JSON.stringify({ name: 42, body: ['x'] }))
    expect(decodeCrosspostDraft(tampered)).toEqual({})
  })
})

describe('postTextFallback', () => {
  it('returns undefined for missing or empty content', () => {
    expect(postTextFallback(undefined)).toBeUndefined()
    expect(postTextFallback('')).toBeUndefined()
    expect(postTextFallback('   \n  \n')).toBeUndefined()
  })

  it('returns the first non-empty line', () => {
    expect(postTextFallback('\n\nHello world\nsecond line')).toBe('Hello world')
  })

  it('strips markdown syntax that would render literally', () => {
    expect(postTextFallback('# A heading start')).toBe('A heading start')
    expect(postTextFallback('> quoted text')).toBe('quoted text')
    expect(postTextFallback('**bold** and _italic_ and `code`')).toBe(
      'bold and italic and code',
    )
    expect(postTextFallback('see [the docs](https://example.com) here')).toBe(
      'see the docs here',
    )
    expect(postTextFallback('![alt text](https://example.com/x.png)')).toBe(
      'alt text',
    )
  })

  it('returns undefined when the line is only markdown syntax', () => {
    expect(postTextFallback('***')).toBeUndefined()
  })

  it('truncates long content with an ellipsis', () => {
    const long = 'a'.repeat(200)
    const result = postTextFallback(long, 120)
    expect(result).toHaveLength(120)
    expect(result?.endsWith('…')).toBe(true)
  })

  it('leaves short content untouched', () => {
    expect(postTextFallback('short post', 120)).toBe('short post')
  })
})

// ---------------------------------------------------------------------------
// Embed media URL gating
//
// `external.thumb`, `external.uri` and a video embed's `thumbnail` are plain
// strings on a record that may have been written straight to a PDS, so nothing
// upstream guarantees they are http(s). Both helpers feed `<img src>` sinks
// (PostLink, PostIframe, PostImage), so an address the browser would still
// fetch — or hand to the navigator — must never come back out.
//
// Selection semantics are unchanged: bestImageURL still picks thumb-or-uri
// exactly as before. Validation happens on the SELECTED value only, with no
// second-choice fallback: a rejected thumb yields nothing, not the uri.
// ---------------------------------------------------------------------------

const UNSAFE_MEDIA_URLS: readonly string[] = [
  'file:///etc/passwd',
  'javascript:alert(1)',
  'data:text/html,x.png',
  '//example.com/x.png',
  '/x.png',
  'relative/x.png',
  'https://',
]

const SAFE_MEDIA_URLS: readonly string[] = [
  'https://cdn.example.com/x.png',
  'http://cdn.example.com/x.png',
]

const SAFE_URI = 'https://example.com/article'

const EXTERNAL_TYPES: readonly ExternalEmbed['$type'][] = [
  'social.coves.embed.external',
  'social.coves.embed.external#view',
]

const VIDEO_TYPES: readonly VideoEmbed['$type'][] = [
  'social.coves.embed.video',
  'social.coves.embed.video#view',
]

const external = (
  $type: ExternalEmbed['$type'],
  uri: string,
  thumb?: string,
): ExternalEmbed => ({
  $type,
  external: { uri, ...(thumb === undefined ? {} : { thumb }) },
})

const video = ($type: VideoEmbed['$type'], thumbnail?: string): VideoEmbed => ({
  $type,
  video: 'https://cdn.example.com/video.mp4',
  ...(thumbnail === undefined ? {} : { thumbnail }),
})

describe.each(EXTERNAL_TYPES)('bestImageURL - %s media URLs', ($type) => {
  it.each(UNSAFE_MEDIA_URLS)('rejects the thumb %j', (thumb) => {
    expect(bestImageURL(external($type, SAFE_URI, thumb), true)).toBe('')
  })

  it.each(UNSAFE_MEDIA_URLS)(
    'rejects the uri %j when there is no thumb',
    (uri) => {
      expect(bestImageURL(external($type, uri), true)).toBe('')
    },
  )

  it.each(UNSAFE_MEDIA_URLS)(
    'rejects the uri %j when thumbnail=false',
    (uri) => {
      expect(
        bestImageURL(external($type, uri, SAFE_MEDIA_URLS[0]), false),
      ).toBe('')
    },
  )

  it.each(SAFE_MEDIA_URLS)('returns the thumb %j unchanged', (thumb) => {
    expect(bestImageURL(external($type, SAFE_URI, thumb), true)).toBe(thumb)
  })

  it.each(SAFE_MEDIA_URLS)(
    'returns the uri %j unchanged when there is no thumb',
    (uri) => {
      expect(bestImageURL(external($type, uri), true)).toBe(uri)
    },
  )

  it('falls back to a safe uri when the thumb is absent', () => {
    expect(bestImageURL(external($type, SAFE_URI), true)).toBe(SAFE_URI)
  })

  it('falls back to a safe uri when the thumb is an empty string', () => {
    expect(bestImageURL(external($type, SAFE_URI, ''), true)).toBe(SAFE_URI)
  })

  it('does not fall back to a safe uri when the thumb is unsafe', () => {
    expect(
      bestImageURL(external($type, SAFE_URI, 'file:///etc/passwd'), true),
    ).toBe('')
  })

  it('returns the uri when thumbnail=false and the thumb is unsafe', () => {
    expect(
      bestImageURL(external($type, SAFE_URI, 'javascript:alert(1)'), false),
    ).toBe(SAFE_URI)
  })
})

describe.each(VIDEO_TYPES)('bestImageURL - %s media URLs', ($type) => {
  it.each(UNSAFE_MEDIA_URLS)('rejects the thumbnail %j', (thumbnail) => {
    expect(bestImageURL(video($type, thumbnail))).toBe('')
  })

  it.each(SAFE_MEDIA_URLS)(
    'returns the thumbnail %j unchanged',
    (thumbnail) => {
      expect(bestImageURL(video($type, thumbnail))).toBe(thumbnail)
    },
  )

  it('returns an empty string when the thumbnail is absent', () => {
    expect(bestImageURL(video($type))).toBe('')
  })
})

describe.each(EXTERNAL_TYPES)(
  'extractEmbedThumbnail - %s media URLs',
  ($type) => {
    it.each(UNSAFE_MEDIA_URLS)('rejects the thumb %j', (thumb) => {
      expect(
        extractEmbedThumbnail(external($type, SAFE_URI, thumb)),
      ).toBeUndefined()
    })

    it.each(SAFE_MEDIA_URLS)('returns the thumb %j unchanged', (thumb) => {
      expect(extractEmbedThumbnail(external($type, SAFE_URI, thumb))).toBe(
        thumb,
      )
    })

    it('never falls back to the uri when the thumb is absent', () => {
      expect(extractEmbedThumbnail(external($type, SAFE_URI))).toBeUndefined()
    })

    it('never falls back to the uri when the thumb is unsafe', () => {
      expect(
        extractEmbedThumbnail(external($type, SAFE_URI, 'file:///etc/passwd')),
      ).toBeUndefined()
    })
  },
)

describe.each(VIDEO_TYPES)('extractEmbedThumbnail - %s media URLs', ($type) => {
  it.each(UNSAFE_MEDIA_URLS)('rejects the thumbnail %j', (thumbnail) => {
    expect(extractEmbedThumbnail(video($type, thumbnail))).toBeUndefined()
  })

  it.each(SAFE_MEDIA_URLS)(
    'returns the thumbnail %j unchanged',
    (thumbnail) => {
      expect(extractEmbedThumbnail(video($type, thumbnail))).toBe(thumbnail)
    },
  )

  it('returns undefined when the thumbnail is absent', () => {
    expect(extractEmbedThumbnail(video($type))).toBeUndefined()
  })
})

describe('extractEmbedThumbnail - images#view is unchanged', () => {
  it('still prefers the thumb variant when one is present', () => {
    const withThumb: ImageEmbed = {
      $type: 'social.coves.embed.images#view',
      images: [
        {
          thumb: 'https://cdn.example.com/pic-thumb.jpg',
        },
      ],
    }
    expect(extractEmbedThumbnail(withThumb)).toBe(
      'https://cdn.example.com/pic-thumb.jpg',
    )
  })
})

// ---------------------------------------------------------------------------
// imagesWithAttachment#view: the images are the media, a flattened external
// attachment supplies the link, a strongRef post attachment supplies nothing.
// ---------------------------------------------------------------------------

const galleryImages: ImageEmbed = {
  $type: 'social.coves.embed.images#view',
  images: [
    {
      thumb: 'https://img.coves.test/img/content_preview/plain/did:plc:a/one',
      fullsize: 'https://img.coves.test/img/content_full/plain/did:plc:a/one',
      alt: 'First image',
    },
    {
      thumb: 'https://img.coves.test/img/content_preview/plain/did:plc:a/two',
      fullsize: 'https://img.coves.test/img/content_full/plain/did:plc:a/two',
      alt: 'Second image',
    },
  ],
}

const imagesWithExternal: ImagesWithAttachmentView = {
  $type: 'social.coves.embed.imagesWithAttachment#view',
  images: galleryImages,
  attachment: {
    $type: 'social.coves.embed.external#viewExternal',
    uri: 'https://news.example.test/harbour-story',
    title: 'Harbour story',
    description: 'A story about the harbour',
    thumb: 'https://img.coves.test/img/embed_thumbnail/plain/did:plc:a/link',
    domain: 'news.example.test',
  },
}

const imagesWithPost: ImagesWithAttachmentView = {
  $type: 'social.coves.embed.imagesWithAttachment#view',
  images: galleryImages,
  attachment: {
    $type: 'social.coves.embed.post#view',
    post: {
      uri: 'at://did:plc:quoted/social.coves.community.post/quoted1' as AtUri,
      cid: 'bafyquoted' as CID,
    },
  },
}

describe('imagesWithAttachment with an external attachment', () => {
  it('is an image post', () => {
    expect(mediaType(imagesWithExternal)).toBe('image')
  })

  it('takes its image URL from the first image', () => {
    expect(bestImageURL(imagesWithExternal)).toBe(
      'https://img.coves.test/img/content_preview/plain/did:plc:a/one',
    )
    expect(bestImageURL(imagesWithExternal, false, 'fullsize')).toBe(
      'https://img.coves.test/img/content_full/plain/did:plc:a/one',
    )
  })

  it("takes the link URL and title from the attachment's top level", () => {
    expect(extractEmbedUrl(imagesWithExternal)).toBe(
      'https://news.example.test/harbour-story',
    )
    expect(extractEmbedTitle(imagesWithExternal)).toBe('Harbour story')
  })
})

describe('imagesWithAttachment with a strongRef post attachment', () => {
  it('is an image post whose image URL is the first image', () => {
    expect(mediaType(imagesWithPost)).toBe('image')
    expect(bestImageURL(imagesWithPost)).toBe(
      'https://img.coves.test/img/content_preview/plain/did:plc:a/one',
    )
  })

  it('produces no link or embedded-post URL and no title', () => {
    expect(extractEmbedUrl(imagesWithPost)).toBeUndefined()
    expect(extractEmbedTitle(imagesWithPost)).toBeUndefined()
  })
})

describe('imagesWithAttachment whose first image has unsafe URLs', () => {
  const unsafeFirst: ImagesWithAttachmentView = {
    ...imagesWithExternal,
    images: {
      $type: 'social.coves.embed.images#view',
      images: [
        {
          thumb: 'javascript:alert(1)',
          fullsize: 'data:text/html,x.png',
          alt: 'Unsafe image',
        },
        {
          thumb:
            'https://img.coves.test/img/content_preview/plain/did:plc:a/two',
          fullsize:
            'https://img.coves.test/img/content_full/plain/did:plc:a/two',
        },
      ],
    },
  }

  it('yields no thumb URL rather than the unsafe one or a later image', () => {
    expect(bestImageURL(unsafeFirst, true, 'thumb')).toBeUndefined()
  })

  it('yields no fullsize URL rather than the unsafe one or a later image', () => {
    expect(bestImageURL(unsafeFirst, false, 'fullsize')).toBeUndefined()
  })
})

describe('galleryEmbed with every image placed and an external attachment', () => {
  const placedEmbed = (uri: string): ImagesWithAttachmentView => ({
    $type: 'social.coves.embed.imagesWithAttachment#view',
    images: {
      $type: 'social.coves.embed.images#view',
      images: [
        {
          thumb:
            'https://img.coves.test/img/content_preview/plain/did:plc:a/one',
          fullsize:
            'https://img.coves.test/img/content_full/plain/did:plc:a/one',
        },
      ],
    },
    attachment: {
      $type: 'social.coves.embed.external#viewExternal',
      uri,
      title: 'Attached link',
      thumb: 'https://links.example.test/card.jpg',
      domain: 'links.example.test',
    },
  })

  it.each([
    'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    'https://streamable.com/abc123',
    'https://links.example.test/clip.mp4',
    'https://links.example.test/photo.png',
    'https://news.example.test/harbour-story',
  ])('keeps %s classified as a link card', (uri) => {
    const embed = galleryEmbed(placedEmbed(uri), [])
    expect(mediaType(embed)).toBe('embed')
    expect(extractEmbedUrl(embed)).toBe(uri)
    expect(extractEmbedTitle(embed)).toBe('Attached link')
    expect(extractEmbedThumbnail(embed)).toBe(
      'https://links.example.test/card.jpg',
    )
  })

  it('classifies an attachment URI that is not a web link as no media', () => {
    const embed = galleryEmbed(placedEmbed('javascript:alert(1)'), [])
    expect(mediaType(embed)).toBe('none')
  })
})
