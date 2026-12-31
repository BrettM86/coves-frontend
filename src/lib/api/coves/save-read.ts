import {
  isHydratedPost,
  type GetActorLikesResponse,
  type GetActorCommentsResponse,
  type GetCommentsResponse,
  type GetPostsResponse,
  type FeedResponse,
  type SearchCommentsResponse,
  type ThreadViewComment,
} from './types'

// Feed reads, library pages and writes share one browser-local ordering. A
// symbol survives viewer spreads (votes) but cannot come from wire JSON.
export const saveRead = Symbol('saveRead')
export interface SaveRead {
  session: string
  revision: number
}

let sequence = 0
export function nextSaveRevision() {
  return ++sequence
}

export function saveSessionKey(
  account: { did?: string; instance: string },
  generation?: string,
) {
  return JSON.stringify([account.did, account.instance, generation])
}

export type ContentResponse =
  | FeedResponse
  | GetActorLikesResponse
  | GetActorCommentsResponse
  | GetCommentsResponse
  | GetPostsResponse
  | SearchCommentsResponse

// Visit only the typed content rows, never record bodies or embeds.
export function stampSaveRead(result: ContentResponse, read: SaveRead) {
  function stamp(view?: { viewer?: { saved?: boolean } }) {
    if (view?.viewer?.saved !== undefined)
      Object.assign(view.viewer, { [saveRead]: read })
  }
  function thread(row: ThreadViewComment) {
    stamp(row.comment)
    row.replies?.forEach(thread)
  }
  if ('posts' in result) {
    if (Array.isArray(result.posts))
      for (const post of result.posts) if (isHydratedPost(post)) stamp(post)
  } else if ('feed' in result) {
    for (const item of result.feed) {
      if ('post' in item) stamp(item.post)
      if ('comment' in item) stamp(item.comment)
    }
  } else if ('post' in result) {
    stamp(result.post)
    result.comments.forEach(thread)
  } else {
    for (const row of result.comments) {
      if ('comment' in row) {
        stamp(row.comment)
        stamp(row.post)
      } else stamp(row)
    }
  }
}
