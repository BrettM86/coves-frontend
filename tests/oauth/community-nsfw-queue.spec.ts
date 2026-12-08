import { expect, test } from '@playwright/test'
import {
  accountA,
  accountB,
  appealCommunityMark,
  ADMISSION_TIMEOUT,
  communityNsfwSources,
  createPost,
  enString,
  listedAppeals,
  markNsfw,
  moderatedCommunity,
  moderationCommunity,
  openHydrated,
  POLL_INTERVALS,
  postView,
  signIn,
  STEP_TIMEOUT,
  viewedMarkableRef,
} from './community-nsfw-fixtures'

test('community nsfw appeals: a moderator denies one and grants the other from the reports queue', async ({
  browser,
}) => {
  test.setTimeout(300_000)
  const b = await accountB()
  const { account: a, run } = await accountA()
  const community = moderationCommunity()
  const baseURL = test.info().project.use.baseURL
  if (!baseURL) throw new Error('Set OAUTH_WEB_BASE_URL.')
  const stamp = `${run}-${Date.now().toString(36)}`

  // Labels the queue and dialog must show; a missing key fails here.
  const grantLabel = await enString('community.reports.appeal.grant')
  const denyLabel = await enString('community.reports.appeal.deny')
  const dismissLabel = await enString('community.reports.dismiss')
  const confirmGrantLabel = await enString(
    'moderation.communityAction.retractLabel.confirm',
  )

  const pageB = await signIn(browser, baseURL, b)
  const { did: communityDid } = await moderatedCommunity(pageB, community)
  const pageA = await signIn(browser, baseURL, a)

  // A authors P1 and P2 in the community.
  const titleP1 = `NSFW appeal P1 ${stamp}`
  const titleP2 = `NSFW appeal P2 ${stamp}`
  const uriP1 = await createPost(
    pageA,
    communityDid,
    titleP1,
    `Body P1 ${stamp}`,
  )
  const uriP2 = await createPost(
    pageA,
    communityDid,
    titleP2,
    `Body P2 ${stamp}`,
  )

  // B marks each on the version B viewed.
  const refP1 = await viewedMarkableRef(pageB, uriP1)
  const refP2 = await viewedMarkableRef(pageB, uriP2)
  await markNsfw(pageB, refP1, `e2e-label-p1-${stamp}`)
  await markNsfw(pageB, refP2, `e2e-label-p2-${stamp}`)
  // Baseline for the post-Grant absence check: B is served P2 with a
  // community-source nsfw label, so an empty list later means it was removed.
  await expect
    .poll(
      async () => {
        const view = await postView(pageB, uriP2)
        return view ? communityNsfwSources(view).length : 0
      },
      {
        timeout: ADMISSION_TIMEOUT,
        intervals: POLL_INTERVALS,
        message: 'P2 must carry a community-source nsfw label after the mark',
      },
    )
    .toBeGreaterThan(0)

  // A appeals each on its current version.
  const reasonP1 = `P1 is a cooking photo, not NSFW ${stamp}`
  const reasonP2 = `P2 is a garden diagram, not NSFW ${stamp}`
  await appealCommunityMark(pageA, uriP1, reasonP1)
  await appealCommunityMark(pageA, uriP2, reasonP2)
  // A is done; closing its context stops its polling, which shares the
  // backend's per-IP rate limit with B below.
  await pageA.context().close()

  // Setup check: the backend queues both appeals, filed by A with A's reasons.
  const queued = await listedAppeals(pageB, communityDid)
  const appealP1 = queued.find((entry) => entry.subject === uriP1)
  const appealP2 = queued.find((entry) => entry.subject === uriP2)
  expect(
    appealP1?.appellant === a.did && appealP1.reason === reasonP1,
    "listReports must list P1's appeal by A with A's reason",
  ).toBe(true)
  expect(
    appealP2?.appellant === a.did && appealP2.reason === reasonP2,
    "listReports must list P2's appeal by A with A's reason",
  ).toBe(true)

  // B opens the community's reports queue.
  await openHydrated(
    pageB,
    `/c/${encodeURIComponent(community)}/settings/reports`,
  )
  const main = pageB.getByRole('main')
  const rowP1 = main.getByRole('listitem').filter({ hasText: titleP1 })
  const rowP2 = main.getByRole('listitem').filter({ hasText: titleP2 })

  for (const [row, reason, name] of [
    [rowP1, reasonP1, 'P1'],
    [rowP2, reasonP2, 'P2'],
  ] as const) {
    await expect(row, `${name}'s appeal row must show once`).toHaveCount(1, {
      timeout: STEP_TIMEOUT,
    })
    await expect(row, `${name}'s row must show A's reason`).toContainText(
      reason,
    )
    await expect(
      row.getByRole('button', { name: grantLabel, exact: true }),
      `${name}'s appeal row must offer Grant`,
    ).toBeVisible()
    await expect(
      row.getByRole('button', { name: denyLabel, exact: true }),
      `${name}'s appeal row must offer Deny`,
    ).toBeVisible()
    await expect(
      row.getByRole('button', { name: dismissLabel, exact: true }),
      `${name}'s appeal row must offer no Dismiss`,
    ).toHaveCount(0)
  }

  // Deny P1: the row leaves and the backend no longer lists the appeal.
  await rowP1.getByRole('button', { name: denyLabel, exact: true }).click()
  await expect(rowP1, "P1's row must leave after Deny").toHaveCount(0, {
    timeout: STEP_TIMEOUT,
  })
  await expect(rowP2, "P2's row must survive P1's Deny").toHaveCount(1)
  const afterDeny = await listedAppeals(pageB, communityDid)
  expect(
    afterDeny.some((entry) => entry.appealId === appealP1?.appealId),
    "listReports must no longer list P1's denied appeal",
  ).toBe(false)
  expect(
    afterDeny.some((entry) => entry.appealId === appealP2?.appealId),
    "listReports must still list P2's pending appeal after P1's Deny",
  ).toBe(true)

  // Grant P2 through the confirm dialog: the row leaves and the community
  // mark is gone from the post.
  await rowP2.getByRole('button', { name: grantLabel, exact: true }).click()
  const dialog = pageB.getByRole('dialog')
  await expect(dialog, 'Grant must open a confirm dialog').toBeVisible({
    timeout: STEP_TIMEOUT,
  })
  await dialog
    .getByRole('button', { name: confirmGrantLabel, exact: true })
    .click()
  await expect(rowP2, "P2's row must leave after Grant").toHaveCount(0, {
    timeout: STEP_TIMEOUT,
  })
  const viewP2 = await postView(pageB, uriP2)
  if (!viewP2) throw new Error('P2 is no longer served to B after Grant.')
  expect(
    communityNsfwSources(viewP2),
    'P2 must carry no community-source nsfw label after Grant',
  ).toEqual([])
})
