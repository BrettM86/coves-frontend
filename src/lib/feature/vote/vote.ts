// ---------------------------------------------------------------------------
// Optimistic vote state
//
// Pure counter math for a vote press; `cast.ts` sequences it with the
// request. Post and comment stats differ only in the counter they carry
// alongside (`commentCount` vs `replyCount`), so this module owns the three
// vote counters and the viewer's vote and callers spread the result over
// their own typed base to keep the fields it does not know about.
// ---------------------------------------------------------------------------

import type { VoteCounts } from '$lib/api/coves/types'
import { log } from '$lib/app/util/log'

type VoteDirection = 'up' | 'down'

// Re-exported so vote logic imports its counter type from the module that
// operates on it. It is declared in the API types module because `PostStats`
// and `CommentStats` extend it there.
export type { VoteCounts }

/**
 * Decrements a counter, refusing to go below zero.
 *
 * A negative counter is reachable whenever the viewer state we hold disagrees
 * with the server about what was voted — a stale `viewer.vote` against zeroed
 * counts. The counters are rendered verbatim, and a downvote count of -1
 * inflates the score above the upvote count, so the clamp prevents visible
 * corruption. The warning is what keeps the clamp from also hiding the desync
 * that caused it.
 */
function decrement(count: number, counter: string): number {
  if (count <= 0) {
    log.warn(
      `[vote] refusing to decrement ${counter} below zero — optimistic state is out of sync with the server`,
      undefined,
      { count },
    )
    return 0
  }
  return count - 1
}

/** The optimistic result of a vote press: counters, viewer vote and record URI. */
export interface UpvotePress {
  counts: VoteCounts
  vote: VoteDirection | undefined
  voteUri: undefined
}

/**
 * Applies a vote press, returning the optimistic counters and viewer state.
 *
 * `score` is always recomputed as `upvotes - downvotes`, the backend's
 * invariant. Stating it is deliberate: the implementation this replaced set
 * `score = upvotes` and dropped downvotes from the display entirely.
 *
 * Switching direction releases the old vote and adds the new one. The
 * backend atomically replaces the record under a new rkey, so a rejected
 * replacement leaves the original vote intact for the caller's rollback.
 *
 * `voteUri` is undefined on every branch. Toggling off deletes the record,
 * switching replaces it under a different rkey, and a first vote never had
 * one, so the URI the caller held is stale the moment the press is made and
 * the replacement is not knowable until the server answers. Carrying the old
 * one forward would leave the optimistic state backed by a deleted record,
 * which is the URI a subsequent toggle-off would send.
 *
 * Pure: `counts` is never mutated.
 */
export function applyUpvotePress(
  counts: VoteCounts,
  currentVote: VoteDirection | undefined,
  requestedDirection: VoteDirection = 'up',
): UpvotePress {
  const vote =
    currentVote === requestedDirection ? undefined : requestedDirection
  let upvotes = counts.upvotes
  let downvotes = counts.downvotes

  if (currentVote === 'up') upvotes = decrement(upvotes, 'upvotes')
  if (currentVote === 'down') downvotes = decrement(downvotes, 'downvotes')

  if (vote === 'up') upvotes += 1
  if (vote === 'down') downvotes += 1

  return {
    counts: { upvotes, downvotes, score: upvotes - downvotes },
    vote,
    voteUri: undefined,
  }
}
