import { error, redirect } from '@sveltejs/kit'
import { coves } from '$lib/api/client.svelte'
import {
  type AtUri,
  type PostView as CovesPostView,
  type GetCommentsParams,
  type PostViewUnion,
  isHydratedPost,
  isModeratedPost,
} from '$lib/api/coves/types'
import type { DID } from '$lib/types/atproto'
import { settings } from '$lib/app/state/settings.svelte'
import { mapSort } from '$lib/api/coves/sort'
import { ReactiveState } from '$lib/app/util/reactive.svelte'
import { log } from '$lib/app/util/log'
import CommunityCard from '$lib/feature/community/CommunityCard.svelte'
import {
  type Feed,
  feed,
  feeds,
  type FeedTypes,
} from '$lib/feature/feeds/feed.svelte'
import { takeFreshPost } from '$lib/feature/post/fresh-post'
import { buildPostAtUri, canonicalPostPath } from '$lib/feature/post/helpers'
import {
  addressesRecord,
  commentsForHydratedPost,
  fetchExactPost,
  fetchPostByOwner,
  isNotFoundError,
  isThreadRootGoneError,
  logThreadRootGone,
  reprobeGoneThread,
  resolveOwnerDid,
  type UnavailableThread,
  unavailablePostKind,
} from '$lib/feature/post/owner'

/**
 * Searches the feed cache for a post matching the given rkey.
 * This provides instant display when the user navigated from a feed page.
 */
function findInFeed(
  id: '/' | '/c/[handle=handle]',
  rkey: string,
): CovesPostView | undefined {
  const cached = (
    feeds.get(id) as Feed<FeedTypes[typeof id][0], FeedTypes[typeof id][1]>
  )?.peek()
  if (!cached) return undefined
  // The feed response has a `feed` array of FeedViewPost items
  const found = (cached as { feed?: { post: CovesPostView }[] })?.feed?.find(
    (fp) => fp.post.rkey === rkey,
  )
  return found?.post
}

export async function load({ params, url, fetch, route, parent, untrack }) {
  const communityHandle = params.handle
  // Session revalidation must not remount an open comment editor.
  const { session, sessionGeneration } = await untrack(parent)
  const client = coves({ func: fetch, initialSession: session })
  const commentSort =
    url.searchParams.get('sort') ?? settings?.defaultSort?.comments ?? 'hot'
  const { sort } = mapSort(commentSort)
  const thread = url.searchParams.get('thread')

  // Parse thread context for comment navigation
  let showContext = false
  let singleThread = false
  let focus: string | undefined
  let maxDepth = 3
  if (thread) {
    const parts = thread.split('.')
    if (parts[0] === '0') {
      singleThread = true
      focus = parts[1]
    } else {
      showContext = true
      maxDepth = 5
      focus = parts.at(-1)
      singleThread = true
    }
  }

  // The owner segment names the repo the post record lives in. A DID answers
  // itself; a handle costs one lookup, and an unresolvable one means the post
  // this URL names cannot exist.
  let ownerDid: DID
  try {
    ownerDid = await resolveOwnerDid(client, params.owner)
  } catch (err) {
    // An owner nobody can resolve means the post this URL names cannot exist.
    if (isNotFoundError(err)) {
      error(404, 'couldnt_find_post')
    }
    throw err
  }

  // Instant display sources, best first: the optimistic view handed off by
  // the create flow (the AppView may not have indexed the record yet), then
  // the feed caches when the user navigated from a feed page. Each is kept
  // only if it actually addresses this URL's record.
  const stashed = takeFreshPost(params.rkey)
  const freshPost = addressesRecord(stashed?.uri, ownerDid, params.rkey)
    ? stashed
    : undefined
  const cachedPost =
    freshPost ??
    [
      findInFeed('/', params.rkey),
      findInFeed('/c/[handle=handle]', params.rkey),
    ].find((candidate) =>
      addressesRecord(candidate?.uri, ownerDid, params.rkey),
    )

  // The `?uri=` param names a record's collection outright, so a trusted one
  // is fetched as-is instead of probed.
  const explicitUri = url.searchParams.get('uri')
  const uriParam = addressesRecord(explicitUri, ownerDid, params.rkey)
    ? (explicitUri as AtUri)
    : null

  const commentParams = (post: AtUri): GetCommentsParams => ({
    post,
    sort,
    depth: maxDepth,
    limit: 50,
    cursor: url.searchParams.get('cursor') ?? undefined,
  })

  // Even if /api/me failed, the proxy can still return votes for a cookie holder.
  const guest = !session?.authenticated && !sessionGeneration
  const feedData = feed(route.id, async (p) => {
    // `p.postUri` is where the record is expected to live. An instant-display
    // candidate already knows; otherwise the probe may answer from the legacy
    // collection instead, and `postUri` then tracks whichever URI hydrated.
    let postUri = p.postUri as AtUri
    let result: PostViewUnion | undefined = p.preload
    // A preloaded post comes from a cache, not from the backend this load.
    const preloaded = result !== undefined

    // Overlap the signed-in post refresh with the thread read. A new post
    // may not be indexed yet, so wait for the retry loop on that path.
    const speculative =
      !guest && !preloaded && !p.retryUnavailable
        ? client.getComments(p.comments)
        : undefined
    // A failed post probe or a different collection abandons this request.
    void speculative?.catch(() => undefined)

    if (!result) {
      if (uriParam) {
        postUri = uriParam
        result = await fetchExactPost(client, postUri)
      } else {
        const probe = await fetchPostByOwner(client, ownerDid, params.rkey)
        postUri = probe.uri
        result = probe.result
      }
    }

    // A brand-new post can beat the AppView indexer here — the create flow
    // redirects immediately after the record is written. When the navigation
    // carries the fresh-post signal (`?uri=`), poll briefly instead of
    // declaring the post unavailable. The retry re-probes both collections
    // rather than only the URI the create flow guessed. Only "not found" can
    // be indexing lag: a block, a removal or an unknown variant is a final
    // answer.
    const awaitingIndexer = (candidate: PostViewUnion | undefined) =>
      candidate == null || ('notFound' in candidate && candidate.notFound)
    if (awaitingIndexer(result) && p.retryUnavailable) {
      for (let attempt = 0; attempt < 6 && awaitingIndexer(result); attempt++) {
        await new Promise((resolve) => setTimeout(resolve, 500))
        const probe = await fetchPostByOwner(client, ownerDid, params.rkey)
        postUri = probe.uri
        result = probe.result
      }
    }

    // The batch endpoint returns a union: a hydrated post, or an unavailable
    // sentinel (deleted/unindexed/unresolvable/blocked/removed/moderated).
    // Surface the latter as an "unavailable" state instead of throwing into
    // the error page. We log which kind fired so that a wrongly resolved owner
    // or rkey, or indexing lag, is discoverable rather than silently rendering
    // as "this post was removed".
    if (!isHydratedPost(result)) {
      const reason = unavailablePostKind(result)
      log.warn(`[post-loader] Post unavailable (${reason}) for ${postUri}`)
      return {
        unavailable: reason,
        community: isModeratedPost(result) ? result.community : undefined,
        moderation: isModeratedPost(result)
          ? result.viewer?.moderation
          : undefined,
        communityModeration: isModeratedPost(result)
          ? result.viewer?.communityModeration
          : result && 'removed' in result
            ? result.viewer?.communityModeration
            : undefined,
        comments: Promise.resolve({ comments: [] }),
        params: { ...p, postUri, comments: commentParams(postUri) },
      }
    }

    // Fetch comments in parallel (returned as a promise for streaming). A
    // just-created post definitionally has none — and asking before the
    // AppView indexes the post 404s into "Failed to load comments" — so skip
    // straight to the empty state.
    // Comments are keyed by the URI that actually hydrated, which the legacy
    // fallback and the retry above can both change.
    const comments = commentParams(postUri)
    // A thread whose root is gone means the post was removed between the two
    // requests: a page state, not a failure to retry. A preloaded post was
    // never checked this load, so ask again what happened to it; the page
    // swaps the stale post for its tombstone.
    const threadGone = (): Promise<UnavailableThread> =>
      preloaded
        ? reprobeGoneThread(client, postUri)
        : Promise.resolve({ unavailable: true })
    const threadRequest = postUri === p.postUri ? speculative : undefined
    const commentsPromise = p.freshPost
      ? Promise.resolve({ comments: [] })
      : commentsForHydratedPost(client, comments, threadRequest).catch(
          (err: unknown) => {
            if (isThreadRootGoneError(err)) {
              logThreadRootGone(err, postUri)
              return threadGone()
            }
            throw err
          },
        )

    // The canonical redirect below may abandon this promise; claim its
    // rejection now so it cannot escape as an unhandled one. The page still
    // receives the original promise, so its `{#await}` sees the real failure.
    void commentsPromise.catch(() => undefined)

    return {
      post: result,
      comments: commentsPromise,
      params: { ...p, postUri, comments },
    }
  })

  // A feed hit can predict the collection, but its votes may be stale.
  const expectedUri =
    (cachedPost?.uri as AtUri | undefined) ??
    uriParam ??
    buildPostAtUri(ownerDid, params.rkey)

  const loaded = new ReactiveState(
    await feedData.load(
      {
        postUri: expectedUri as string,
        comments: commentParams(expectedUri),
        preload: guest ? cachedPost : freshPost,
        freshPost: !!freshPost,
        retryUnavailable: uriParam !== null,
        thread: { showContext, singleThread, focus },
      },
      { cache: guest },
    ),
  )

  // The owner and rkey segments are checked against the record itself, but the
  // community segment is not, so one post is reachable through every community
  // slug the matcher admits. Once the post has hydrated it names its own
  // canonical URL; send the browser there so a post has one address.
  // 302, not 301: see canonicalPostPath.
  //
  // An unavailable post carries no community ref to canonicalise against, so
  // it renders its "post removed" state on whatever slug was asked for.
  const hydrated = loaded.value?.post
  if (hydrated) {
    const canonical = canonicalPostPath(hydrated, params)
    if (canonical) redirect(302, `${canonical}${url.search}`)
  }

  // The community ref rides along on the post, or on a moderated post's
  // tombstone. Without one, fall back to the default sidebar (omitting the
  // slot) rather than rendering a broken CommunityCard.
  const community = hydrated?.community ?? loaded.value?.community

  return {
    data: loaded,
    communityHandle,
    slots: community
      ? {
          sidebar: {
            component: CommunityCard,
            props: { community, hydrate: !!hydrated },
          },
        }
      : undefined,
  }
}
