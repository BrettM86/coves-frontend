import { error, redirect } from '@sveltejs/kit'
import { coves } from '$lib/api/client.svelte'
import {
  type AtUri,
  type GetCommentsParams,
  isHydratedPost,
  isModeratedPost,
} from '$lib/api/coves/types'
import { XrpcError } from '$lib/api/coves/xrpc'
import { log } from '$lib/app/util/log'
import { settings } from '$lib/app/state/settings.svelte'
import { mapSort } from '$lib/api/coves/sort'
import { ReactiveState } from '$lib/app/util/reactive.svelte'
import { MAX_INLINE_DEPTH } from '$lib/feature/comment/comments.svelte'
import CommunityCard from '$lib/feature/community/CommunityCard.svelte'
import { feed } from '$lib/feature/feeds/feed.svelte'
import { buildPostAtUri, canonicalCommentPath } from '$lib/feature/post/helpers'
import {
  addressesRecord,
  commentsForHydratedPost,
  fetchExactPost,
  fetchPostByOwner,
  isNotFoundError,
  isThreadRootGoneError,
  resolveOwnerDid,
  unavailablePostKind,
} from '$lib/feature/post/owner'
import { focusedThread } from './focused-thread'

/**
 * Depth of descendants fetched below the focused comment. The focused comment
 * renders at depth 0 and CommentTree routes nodes deeper than
 * MAX_INLINE_DEPTH to their own permalink pages, so this fills the inline
 * capacity plus the row that shows the "continue this thread" link.
 */
const SUBTREE_DEPTH = MAX_INLINE_DEPTH + 1

export async function load({ params, url, fetch, route, parent, untrack }) {
  const communityHandle = params.handle
  // Read the session on navigation without reloading drafts on revalidation.
  const { session, sessionGeneration } = await untrack(parent)
  const client = coves({ func: fetch, initialSession: session })
  const commentSort =
    url.searchParams.get('sort') ?? settings?.defaultSort?.comments ?? 'hot'
  const { sort } = mapSort(commentSort)

  // The two actor segments name the repos the post and the comment records
  // live in. A DID answers itself; a handle costs one lookup, and the two
  // lookups have nothing to say to each other, so they go out together.
  const [ownerDid, commenterDid] = await Promise.all([
    resolveOwnerDid(client, params.owner).catch((err: unknown) => {
      // An owner nobody can resolve means the post this URL names cannot
      // exist. Anything else (an outage, a bad request) is a real failure.
      if (isNotFoundError(err)) {
        error(404, 'couldnt_find_post')
      }
      throw err
    }),
    resolveOwnerDid(client, params.commenter).catch((err: unknown) => {
      if (isNotFoundError(err)) {
        error(404, 'couldnt_find_comment')
      }
      throw err
    }),
  ])

  // A `?uri=` that addresses this record names its collection outright and
  // needs a single fetch; otherwise one batch call probes the current and
  // legacy collections in the owner's repo.
  const explicitUri = url.searchParams.get('uri')
  const uriParam = addressesRecord(explicitUri, ownerDid, params.rkey)
    ? (explicitUri as AtUri)
    : null

  const commentParams = (post: AtUri): GetCommentsParams => ({
    post,
    parentRkey: params.crkey,
    sort,
    depth: SUBTREE_DEPTH,
    limit: 50,
  })

  // A cookie can carry votes even when /api/me failed.
  const guest = !session?.authenticated && !sessionGeneration
  const feedData = feed(route.id, async (p) => {
    const expectedUri = p.postUri as AtUri

    // Ask for the post and its subtree at the same time. The subtree request
    // has to name a post URI before the probe has answered, so it goes out
    // against the one the post is overwhelmingly likely to live at: the
    // `?uri=` when there is a trusted one, else the current collection.
    // Waiting for the probe instead would cost every thread page a round trip.
    const postPromise = uriParam
      ? fetchExactPost(client, uriParam).then((result) => ({
          uri: uriParam,
          result,
        }))
      : fetchPostByOwner(client, ownerDid, params.rkey)
    const speculativeSubtree = client.getComments(p.comments)
    // The guess is abandoned when the post is unavailable or lives in the
    // other collection. Claim its rejection now so an abandoned failure
    // cannot escape as an unhandled rejection.
    void speculativeSubtree.catch(() => undefined)

    const { uri: postUri, result: postResult } = await postPromise

    // Like the post page, an unavailable post renders its unavailable card
    // (with Restore for an admin) instead of a 404. Its thread cannot be
    // read, so the focused comment goes unchecked until a restore reloads it.
    if (!isHydratedPost(postResult)) {
      const reason = unavailablePostKind(postResult)
      log.warn(`[comment-permalink] Post unavailable (${reason})`)
      return {
        unavailable: reason,
        community: isModeratedPost(postResult)
          ? postResult.community
          : undefined,
        moderation: isModeratedPost(postResult)
          ? postResult.viewer?.moderation
          : undefined,
        communityModeration: isModeratedPost(postResult)
          ? postResult.viewer?.communityModeration
          : postResult && 'removed' in postResult
            ? postResult.viewer?.communityModeration
            : undefined,
        comments: Promise.resolve([]),
        params: { postUri, commenterDid, comments: commentParams(postUri) },
      }
    }

    // The guess only stands if the post hydrated where it predicted; a legacy
    // fallback has to be asked again, since a subtree is keyed by post URI.
    const comments = commentParams(postUri)
    const subtreePromise = commentsForHydratedPost(
      client,
      comments,
      postUri === expectedUri ? speculativeSubtree : undefined,
    )

    // Unlike the post page (which streams comments), the subtree is awaited
    // here: the focused comment IS the page's content, and an unknown rkey
    // must surface as a routable 404 — which is impossible after load has
    // already returned a streamed promise.
    const subtree = await subtreePromise.catch((err: unknown) => {
      if (err instanceof XrpcError && err.errorName === 'ParentNotFound') {
        error(404, 'couldnt_find_comment')
      }
      // The post hydrated but was removed before the subtree request landed.
      if (isThreadRootGoneError(err)) {
        error(404, 'couldnt_find_post')
      }
      throw err
    })

    // Contract: with `parentRkey` set, `comments` contains exactly one
    // top-level ThreadViewComment — the focused comment. An empty array means
    // it vanished between requests (or an indexing race); treat it as gone,
    // as is a comment from a repo other than the commenter segment's.
    const thread = focusedThread(subtree.comments, commenterDid)
    if (!thread) {
      error(404, 'couldnt_find_comment')
    }

    return {
      post: postResult,
      // Already resolved, but kept as a promise so the page shares the post
      // page's {#await}/reload shape.
      comments: Promise.resolve(subtree.comments),
      // `commentAuthor` rides beside `focused` rather than inside it because
      // `focused` describes the comment the page renders, not the repo the
      // URL addresses it by.
      commentAuthor: thread.commentAuthor,
      focused: thread.focused,
      focusedWithheld: thread.focusedWithheld,
      params: { postUri, commenterDid, comments },
    }
  })

  // Where the post is expected to live. With the commenter, it keys the cache
  // for this load: the commenter check runs only inside the init.
  const expectedUri = uriParam ?? buildPostAtUri(ownerDid, params.rkey)

  const loaded = new ReactiveState(
    await feedData.load(
      {
        postUri: expectedUri as string,
        commenterDid,
        comments: commentParams(expectedUri),
      },
      { cache: guest },
    ),
  )

  // The commenter and crkey segments are checked against the record above, and
  // an unknown comment has already 404ed inside the init, so by here a
  // hydrated post and the focused comment both exist. What is still unchecked
  // is which of their many working aliases the URL used — the community slug,
  // and the DID form of either actor segment — so send the browser to the one
  // URL `commentLink` emits and a comment has one address.
  // 302, not 301: see canonicalPostPath.
  //
  // An unavailable post carries no community or author to canonicalise
  // against, so it renders its card on whatever URL was asked for.
  const { post, focused, commentAuthor } = loaded.value
  if (post && focused && commentAuthor) {
    const canonical = canonicalCommentPath(
      post,
      { uri: focused.uri, author: commentAuthor },
      params,
    )
    if (canonical) redirect(302, `${canonical}${url.search}`)
  }

  // A moderated post's tombstone names its community; other unavailable
  // kinds fall back to the default sidebar.
  const community = post?.community ?? loaded.value.community

  return {
    data: loaded,
    communityHandle,
    slots: community
      ? {
          sidebar: {
            component: CommunityCard,
            props: { community, hydrate: !!post },
          },
        }
      : undefined,
  }
}
