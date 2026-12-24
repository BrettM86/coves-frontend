import { browser } from '$app/environment'
import type {
  AtUri,
  CommunityModerationActionToken,
  CommunityRef,
  CommunityView as CovesCommunityView,
  CommunityViewDetailed,
  FeedPaginationParams,
  FeedViewPost,
  GetActorCommentsResponse,
  GetActorLikesResponse,
  GetActorPostsResponse,
  LikedItem,
  LikesFilter,
  GetCommentsParams,
  GetCommentsResponse,
  ModerationActionToken,
  PostView as CovesPostView,
  ProfileViewDetailed,
  ThreadViewComment,
} from '$lib/api/coves/types'
import type { CommunitySortType } from '$lib/api/coves/sort'
import type {
  PostUnavailableKind,
  UnavailableThread,
} from '$lib/feature/post/owner'
import { unavailablePosts } from '$lib/feature/post/unavailable-posts.svelte'
import { profile } from '$lib/app/state/auth.svelte'
import { recursiveEqual } from '$lib/app/util/array'
import { log } from '$lib/app/util/log'
import { XrpcError } from '$lib/api/coves/xrpc'
import type { VirtualListRestoration } from '$lib/types/virtual-list'
import type { DID } from '$lib/types/atproto'
import { SvelteMap } from 'svelte/reactivity'

type FetchFn<P, R> = (params: P) => R

export class Feed<Params, Response> {
  #data = $state<Response>()
  #fetch: FetchFn<Params, Response>
  #lastParams?: Params
  /**
   * Monotonic load counter. Loads overlap routinely on a cached instance —
   * rapid client-side navigations, and sort changes that `goto` +
   * `invalidateAll` — and their fetches can settle out of order. Only the
   * newest load may commit to `#data`/`error`; a superseded fetch still
   * settles its own caller's promise, but must never write state that by then
   * describes a later load.
   */
  #generation = 0
  error = $state<unknown>()

  constructor(fetch: FetchFn<Params, Response>) {
    this.#fetch = fetch
  }

  /**
   * Replaces the fetcher on a cached instance. Each load() run builds a fresh
   * init closure (over that run's `fetch`, and potentially that run's route
   * params); keeping the newest one means a cached feed can never refetch
   * using a previous navigation's captured values.
   */
  setFetch(fetch: FetchFn<Params, Response>): void {
    this.#fetch = fetch
  }

  async load(params: Params, { cache = true } = {}) {
    // A viewer-specific detail read must neither reuse nor replace guest data.
    if (!cache) return this.#fetch(params)

    if (!recursiveEqual(params, this.#lastParams)) {
      this.#data = undefined
      this.error = undefined
    }
    this.#lastParams = params

    const generation = ++this.#generation

    if (this.#data == null) {
      try {
        const result = await this.#fetch(params)
        // A newer load started while this fetch was in flight: hand the result
        // back to this caller (it is coherent with the params *it* asked for)
        // but leave the cache to the newer load, which now owns `#lastParams`.
        if (generation !== this.#generation) return result
        this.#data = result
        this.error = undefined
      } catch (err) {
        // An upstream rate limit is expected under load, not an operator alarm.
        if (err instanceof XrpcError && err.status === 429) {
          log.warn('[Feed] fetch failed', err)
        } else {
          log.error('[Feed] fetch failed', err)
        }
        // Superseded failures still reject their own caller, but must not
        // raise an error banner over whatever the newer load rendered.
        if (generation === this.#generation) this.error = err
        throw err
      }
    }

    return this.#data
  }

  peek() {
    return this.#data
  }

  update(value: Response) {
    this.#data = value
  }
}

export interface FeedTypes {
  '/': [
    FeedPaginationParams & { listing?: 'discover' | 'timeline' },
    {
      feed: FeedViewPost[]
      cursor?: string
      params: FeedPaginationParams & {
        listing?: 'discover' | 'timeline'
        cursor?: string
      }
      virtualList?: VirtualListRestoration
    },
  ]
  '/c/[handle=handle]': [
    FeedPaginationParams & { community: string },
    {
      feed: FeedViewPost[]
      community: CommunityViewDetailed
      cursor?: string
      params: FeedPaginationParams & { community: string; cursor?: string }
      virtualList?: VirtualListRestoration
    },
  ]
  '/profile/[handle=actor]': [
    {
      actor: string
      limit?: number
      tab: 'posts' | 'comments' | 'likes'
      cursor?: string
      /** The Likes tab's filter; part of the params so a switch refetches. */
      likesFilter?: LikesFilter
    },
    (
      | {
          profile: ProfileViewDetailed
          tab: 'posts'
          posts: GetActorPostsResponse
        }
      | {
          profile: ProfileViewDetailed
          tab: 'comments'
          comments: GetActorCommentsResponse
          /** The comments' hydrated parent posts, for context and permalinks. */
          commentPosts: CovesPostView[]
        }
      | {
          profile: ProfileViewDetailed
          tab: 'likes'
          likesFilter: LikesFilter
          /** Only the item kinds this client renders; the loader drops the rest. */
          likes: Omit<GetActorLikesResponse, 'feed'> & { feed: LikedItem[] }
        }
    ),
  ]
  '/c/[handle=handle]/post/[owner=actor]/[rkey]': [
    {
      postUri: string
      comments: GetCommentsParams
      preload?: CovesPostView
      /** Preload is the just-created post — skip the comments fetch entirely. */
      freshPost?: boolean
      /** Poll briefly when the post isn't indexed yet (fresh-create redirect). */
      retryUnavailable?: boolean
      thread: {
        showContext?: boolean
        singleThread?: boolean
        focus?: string
      }
    },
    // Discriminated on `unavailable`: present ⇒ the post could not be hydrated
    // and there is no `post` (only a moderated post may name its `community`);
    // absent ⇒ `post` is present. This makes the illegal { post, unavailable }
    // state unrepresentable and lets consumers read `value.post` for free in
    // the happy branch.
    (
      | { post: CovesPostView; unavailable?: never; community?: never }
      | {
          post?: never
          unavailable: PostUnavailableKind
          community?: CommunityRef
          moderation?: ModerationActionToken[]
          communityModeration?: CommunityModerationActionToken[]
        }
    ) & {
      // `{ unavailable: true }` when the post was removed between the post
      // request and the comments request (getComments 404s on its root). A
      // re-probe of a preloaded post adds what happened to it, so the page
      // can replace the stale post with its tombstone.
      comments: Promise<
        Pick<GetCommentsResponse, 'comments' | 'cursor'> | UnavailableThread
      >
      params: {
        postUri: AtUri
        comments: GetCommentsParams
        thread: {
          showContext?: boolean
          singleThread?: boolean
          focus?: string
        }
      }
    },
  ]
  '/c/[handle=handle]/post/[owner=actor]/[rkey]/comment/[commenter=actor]/[crkey]': [
    {
      postUri: string
      // Part of the cache key: the init checks the focused comment against
      // it, so a different commenter segment must not be served from cache.
      commenterDid: DID
      comments: GetCommentsParams
    },
    // Discriminated on `unavailable`, like the post page: an unavailable post
    // has no `post` and no focused comment (its thread cannot be read). A
    // hydrated post always carries both from the loader; `focused` and
    // `commentAuthor` are absent only after a restore whose thread reload
    // failed, which the page shows as a failed thread.
    (
      | {
          post: CovesPostView
          unavailable?: never
          community?: never
          moderation?: never
          focused?: { uri: AtUri; rkey: string; parentUri?: AtUri }
          // The focused comment's author, which names the repo the comment
          // record lives in — the commenter segment of its canonical permalink.
          commentAuthor?: ThreadViewComment['comment']['author']
          // Whether the focused comment is deleted or removed; the page head
          // then withholds its at-tags.
          focusedWithheld?: boolean
        }
      | {
          post?: never
          unavailable: PostUnavailableKind
          community?: CommunityRef
          moderation?: ModerationActionToken[]
          communityModeration?: CommunityModerationActionToken[]
          focused?: never
          commentAuthor?: never
          focusedWithheld?: never
        }
    ) & {
      comments: Promise<ThreadViewComment[]>
      // `commenterDid` checks a reloaded thread's focused comment, as the
      // loader does.
      params: { postUri: AtUri; commenterDid: DID; comments: GetCommentsParams }
    },
  ]
  '/explore/communities': [
    {
      sort?: CommunitySortType
      query?: string
      limit?: number
      cursor?: string
    },
    {
      communities: CovesCommunityView[]
      cursor?: string
      /** What the backend refused with a 400; `communities` is then empty. */
      rejected?: 'cursor' | 'request'
    },
  ]
}

export const feeds = new SvelteMap<keyof FeedTypes, Feed<unknown, unknown>>()

export function feed<Type extends keyof FeedTypes>(
  id: Type,
  init: (params: FeedTypes[Type][0]) => Promise<FeedTypes[Type][1]>,
): Feed<FeedTypes[Type][0], FeedTypes[Type][1]> {
  type P = FeedTypes[Type][0]
  type R = FeedTypes[Type][1]

  const existing = feeds.get(id)
  // The map erases per-route type info; the cast is safe because each route ID
  // is only ever written with its matching Feed<P, R>.
  if (browser && existing) {
    const cached = existing as Feed<P, R>
    cached.setFetch(init as unknown as FetchFn<P, R>)
    return cached
  }

  const feedData = new Feed<P, R>(init as unknown as FetchFn<P, R>)
  // Browser only: `feeds` is keyed by route id and shared by every visitor a
  // server process renders, so an entry cached here would hand one request's
  // posts to the next. Each server render gets its own Feed and drops it.
  if (browser) feeds.set(id, feedData as Feed<unknown, unknown>)

  return feedData
}

// feed hooks
$effect.root(() => {
  let previousProfile: string | undefined
  $effect(() => {
    const currentProfile = profile.meta.profile
    if (previousProfile !== undefined && currentProfile !== previousProfile) {
      feeds.clear()
      unavailablePosts.clear()
    }
    previousProfile = currentProfile
  })
})
