import { expect, test } from '@playwright/test'
import {
  accountA,
  accountB,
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

/** The record key of an AT-URI: its last path segment. */
function recordKey(uri: string): string {
  const match = /^at:\/\/[^/]+\/[^/]+\/([^/]+)$/.exec(uri)
  if (!match)
    throw new Error('createPost returned a URI that is not an AT-URI.')
  return match[1]
}

test("community nsfw appeal: the author appeals a community mark from the post's Learn more dialog", async ({
  browser,
}) => {
  test.setTimeout(240_000)
  const b = await accountB()
  const { account: a, run } = await accountA()
  const community = moderationCommunity()
  const baseURL = test.info().project.use.baseURL
  if (!baseURL) throw new Error('Set OAUTH_WEB_BASE_URL.')
  const stamp = `${run}-${Date.now().toString(36)}`

  // Copy the post and dialog must show; a missing key fails here.
  const communityLine = await enString('moderation.labelAttribution.community')
  const learnMoreLabel = await enString('moderation.labelAttribution.learnMore')
  const reasonLabel = await enString(
    'moderation.labelAttribution.appeal.reason',
  )
  const submitLabel = await enString(
    'moderation.labelAttribution.appeal.submit',
  )
  const namedExplanation = await enString(
    'moderation.labelAttribution.communityAppeal.explanation.named',
  )
  const submittedCopy = await enString(
    'moderation.labelAttribution.communityAppeal.submitted',
  )

  const pageB = await signIn(browser, baseURL, b)
  const { did: communityDid, name: communityName } = await moderatedCommunity(
    pageB,
    community,
  )
  if (!communityName) {
    throw new Error(
      'OAUTH_MODERATION_COMMUNITY resolves to a community view with no name.',
    )
  }
  const pageA = await signIn(browser, baseURL, a)

  // A authors P in the community.
  const title = `NSFW community appeal ${stamp}`
  const uri = await createPost(pageA, communityDid, title, `Body ${stamp}`)

  // B marks P on the version B viewed.
  const ref = await viewedMarkableRef(pageB, uri)
  await markNsfw(pageB, ref, `e2e-label-appeal-${stamp}`)

  // Setup check: A is served P with a community-source nsfw label, so the
  // post page renders the community attribution line.
  await expect
    .poll(
      async () => {
        const view = await postView(pageA, uri)
        return view ? communityNsfwSources(view).length : 0
      },
      {
        timeout: ADMISSION_TIMEOUT,
        intervals: POLL_INTERVALS,
        message: 'P must carry a community-source nsfw label for A',
      },
    )
    .toBeGreaterThan(0)

  // A opens P and its community line's Learn more.
  await openHydrated(
    pageA,
    `/c/${encodeURIComponent(community)}/post/${encodeURIComponent(a.handle)}/${encodeURIComponent(recordKey(uri))}?${new URLSearchParams({ uri })}`,
  )
  const attributionLine = pageA
    .getByRole('main')
    .locator('p')
    .filter({ has: pageA.getByText(communityLine, { exact: true }) })
  await expect(
    attributionLine,
    'P must show the community attribution line once',
  ).toHaveCount(1, { timeout: STEP_TIMEOUT })
  await attributionLine
    .getByRole('button', { name: learnMoreLabel, exact: true })
    .click()

  const dialog = pageA.getByRole('dialog')
  await expect(dialog, 'Learn more must open the label dialog').toBeVisible({
    timeout: STEP_TIMEOUT,
  })
  await expect(dialog, 'The dialog must name the community').toContainText(
    namedExplanation.replaceAll('{{community}}', communityName),
  )

  // A appeals with a reason of its own.
  const reason = `P is a cooking photo, not NSFW ${stamp}`
  await dialog
    .getByRole('textbox', { name: reasonLabel, exact: true })
    .fill(reason)
  await dialog.getByRole('button', { name: submitLabel, exact: true }).click()
  await expect(
    dialog,
    "The dialog must say the appeal went to the community's moderators",
  ).toContainText(submittedCopy, { timeout: STEP_TIMEOUT })
  await expect(
    dialog.getByRole('textbox', { name: reasonLabel, exact: true }),
    'The appeal form must be gone after submitting',
  ).toHaveCount(0)
  // A is done; closing its context stops its requests, which share the
  // backend's per-IP rate limit with B below.
  await pageA.context().close()

  // The community's queue lists A's appeal of P with A's reason.
  const queued = await listedAppeals(pageB, communityDid)
  const appealP = queued.find((entry) => entry.subject === uri)
  expect(
    appealP?.appellant === a.did && appealP.reason === reason,
    "listReports must list P's appeal by A with A's reason",
  ).toBe(true)
})
