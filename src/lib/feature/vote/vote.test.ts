import { describe, it, expect, expectTypeOf } from 'vitest'
import * as voteModule from './vote'
import { applyUpvotePress, type UpvotePress, type VoteCounts } from './vote'

// ---------------------------------------------------------------------------
// Optimistic vote state
//
// Migrated from the `computeVoteState` block in helpers.test.ts (find it with
// `git log -S 'computeVoteState'`). The score expectations there encoded the
// bug — `score = upvotes`, downvotes ignored — so the fixture is kept verbatim
// and only the oracles are corrected to the backend's invariant,
// `score = upvotes - downvotes` (Coves backend: tests/fixtures/fixtures.go:144,
// tests/e2e/journey_test.go:179).
//
// Every expectation is a literal number. Asserting `score === upvotes -
// downvotes` would be self-fulfilling: it holds for any implementation that is
// internally consistent, including one that moves the wrong counter.
//
// One call computes the whole press: the counters, the vote left behind, and
// the record URI that vote is backed by. The URI is undefined on every branch:
// toggling off deletes the record, a switch replaces it under a new key, and a
// first vote never had one, so the replacement is unknown until the server
// answers.
// ---------------------------------------------------------------------------

const baseCounts: VoteCounts = {
  upvotes: 10,
  downvotes: 2,
  score: 8,
}

describe('vote module surface', () => {
  // A single function computes a vote press; the two half-press helpers it
  // replaced must not linger as alternative entry points.
  it('no longer exports the split toggleUpvote and nextVoteState helpers', () => {
    expect(Object.keys(voteModule)).not.toContain('toggleUpvote')
    expect(Object.keys(voteModule)).not.toContain('nextVoteState')
    expect(typeof voteModule.applyUpvotePress).toBe('function')
  })

  it('types the press voteUri as exactly undefined', () => {
    expectTypeOf<UpvotePress['voteUri']>().toEqualTypeOf<undefined>()
  })
})

describe('applyUpvotePress', () => {
  // V1 — was "like from no vote increments upvotes and sets score to upvotes",
  // which expected score 11 against a fixture carrying two downvotes.
  // Corrected to 9.
  it('upvoting from no vote increments upvotes and the score', () => {
    expect(applyUpvotePress(baseCounts, undefined)).toEqual({
      counts: { upvotes: 11, downvotes: 2, score: 9 },
      vote: 'up',
      voteUri: undefined,
    })
  })

  // V2 — was "toggling off like decrements upvotes and sets score to upvotes",
  // which expected score 9. Corrected to 7. Toggling off also drops the record
  // URI along with the vote.
  it('toggling off an existing upvote decrements upvotes and the score and drops the vote URI', () => {
    expect(applyUpvotePress(baseCounts, 'up')).toEqual({
      counts: { upvotes: 9, downvotes: 2, score: 7 },
      vote: undefined,
      voteUri: undefined,
    })
  })

  // V3 — the backend treats a direction switch as delete-then-create: the
  // replacement is a new record under a new key, so the old downvote is gone
  // (internal/core/votes/service_impl_test.go:343). The optimistic counts must
  // release the downvote, not merely add an upvote alongside it, and the old
  // downvote's record URI must not be carried into the switched upvote — that
  // is the URI a subsequent toggle-off would send.
  it('switching from a downvote releases the downvote and does not carry its record URI', () => {
    expect(applyUpvotePress(baseCounts, 'down')).toEqual({
      counts: { upvotes: 11, downvotes: 1, score: 10 },
      vote: 'up',
      voteUri: undefined,
    })
  })

  // V4 — a round trip. Mutation testing showed this kills nothing V1-V3 miss
  // (the ±2 mutant it was written for dies to V1, V2 and V3 alike); it is kept
  // only because composing the function with itself is how callers use it.
  it('upvoting and toggling straight back off restores the original counts', () => {
    const applied = applyUpvotePress(baseCounts, undefined)

    expect(applyUpvotePress(applied.counts, applied.vote)).toEqual({
      counts: { upvotes: 10, downvotes: 2, score: 8 },
      vote: undefined,
      voteUri: undefined,
    })
  })

  // Counters are rendered straight to the user, so they must never go negative
  // when the optimistic state disagrees with the server about what the viewer
  // had voted — a stale `viewer.vote` against zeroed counts otherwise produces
  // a downvote count of -1, which inflates the score above the upvote count.
  it('clamps downvotes at zero when switching from a stale downvote', () => {
    expect(
      applyUpvotePress({ upvotes: 0, downvotes: 0, score: 0 }, 'down'),
    ).toEqual({
      counts: { upvotes: 1, downvotes: 0, score: 1 },
      vote: 'up',
      voteUri: undefined,
    })
  })

  it('clamps upvotes at zero when toggling off a stale upvote', () => {
    expect(
      applyUpvotePress({ upvotes: 0, downvotes: 0, score: 0 }, 'up'),
    ).toEqual({
      counts: { upvotes: 0, downvotes: 0, score: 0 },
      vote: undefined,
      voteUri: undefined,
    })
  })

  // V5 — ported from "does not mutate the original stats". Callers hold the
  // pre-vote counts for rollback and re-read them when the request fails, so
  // the input must survive every branch, not just the fresh-vote one.
  it.each([undefined, 'up', 'down'] as const)(
    'does not mutate the counts it is given (current vote: %s)',
    (currentVote) => {
      const counts: VoteCounts = { ...baseCounts }

      applyUpvotePress(counts, currentVote)

      expect(counts).toEqual({ upvotes: 10, downvotes: 2, score: 8 })
    },
  )
})

describe('applyUpvotePress requested downvote', () => {
  it.each([
    [
      'adds a downvote from no vote',
      baseCounts,
      undefined,
      { upvotes: 10, downvotes: 3, score: 7 },
      'down',
    ],
    [
      'toggles off an existing downvote',
      baseCounts,
      'down',
      { upvotes: 10, downvotes: 1, score: 9 },
      undefined,
    ],
    [
      'switches an upvote to a downvote',
      baseCounts,
      'up',
      { upvotes: 9, downvotes: 3, score: 6 },
      'down',
    ],
    [
      'clamps a stale downvote at zero when toggling off',
      { upvotes: 0, downvotes: 0, score: 0 },
      'down',
      { upvotes: 0, downvotes: 0, score: 0 },
      undefined,
    ],
  ] as const)('%s', (_, initial, currentVote, expectedCounts, expectedVote) => {
    const counts: VoteCounts = { ...initial }

    const result = applyUpvotePress(counts, currentVote, 'down')

    expect(counts).toEqual(initial)
    expect(result).toEqual({
      counts: expectedCounts,
      vote: expectedVote,
      voteUri: undefined,
    })
  })
})
