import { expect, test, type Locator } from '@playwright/test'
import {
  accountA,
  accountB,
  ADMISSION_TIMEOUT,
  createPost,
  enString,
  markNsfw,
  moderatedCommunity,
  moderationCommunity,
  openHydrated,
  POLL_INTERVALS,
  recordKey,
  retractNsfw,
  signIn,
  STEP_TIMEOUT,
  viewedMarkableRef,
} from './community-nsfw-fixtures'

/** The row's visible text with whitespace runs collapsed. */
async function rowText(row: Locator): Promise<string> {
  return ((await row.textContent()) ?? '').replace(/\s+/g, ' ')
}

test("community nsfw modlog: the public log lists a community's mark and its removal, and the NSFW labels filter keeps only the mark", async ({
  browser,
}) => {
  test.setTimeout(300_000)
  const b = await accountB()
  const { account: a, run } = await accountA()
  const community = moderationCommunity()
  const baseURL = test.info().project.use.baseURL
  if (!baseURL) throw new Error('Set OAUTH_WEB_BASE_URL.')
  const stamp = `${run}-${Date.now().toString(36)}`

  // The entry sentences and the filter label; a missing key fails here.
  const labelSentence = (
    await enString('routes.modlog.verb.label.post')
  ).replaceAll('{{actor}}', `@${b.handle}`)
  const retractSentence = (
    await enString('routes.modlog.verb.retractLabel.post')
  ).replaceAll('{{actor}}', `@${b.handle}`)
  const allActions = await enString('modlog.filters.allActions')
  const labelsFilter = await enString('modlog.filters.labels')
  expect(labelsFilter).toBe('NSFW labels')

  const pageB = await signIn(browser, baseURL, b)
  const { did: communityDid } = await moderatedCommunity(pageB, community)
  const pageA = await signIn(browser, baseURL, a)

  // A authors P in the community.
  const title = `NSFW community modlog ${stamp}`
  const uri = await createPost(pageA, communityDid, title, `Body ${stamp}`)
  await pageA.context().close()

  // B marks P, then removes the mark, both through the community API.
  const ref = await viewedMarkableRef(pageB, uri)
  const labelActionId = await markNsfw(pageB, ref, `e2e-modlog-label-${stamp}`)
  const retractActionId = await retractNsfw(
    pageB,
    uri,
    `e2e-modlog-retract-${stamp}`,
  )
  // B is done; closing its context stops its requests, which share the
  // backend's per-IP rate limit with the reader below.
  await pageB.context().close()

  // A signed-out reader opens the community's public log. Each row is scoped
  // to P by its own action ID and by its subject link ending in P's record
  // key, so entries from earlier runs never match.
  const context = await browser.newContext({ baseURL })
  context.setDefaultTimeout(STEP_TIMEOUT)
  const reader = await context.newPage()
  const modlogPath = `/modlog?community=${encodeURIComponent(communityDid)}`
  await openHydrated(reader, modlogPath)
  const subjectLink = reader.locator(`a[href$="/${recordKey(uri)}"]`)
  const labelRow = reader
    .locator(`article[data-action-id="${labelActionId}"]`)
    .filter({ has: subjectLink })
  const retractRow = reader
    .locator(`article[data-action-id="${retractActionId}"]`)
    .filter({ has: subjectLink })
  await expect(async () => {
    await reader.reload()
    await expect(
      labelRow,
      "P's community label entry must be listed",
    ).toBeVisible({ timeout: 5_000 })
    await expect(
      retractRow,
      "P's community label removal entry must be listed",
    ).toBeVisible({ timeout: 5_000 })
  }).toPass({ timeout: ADMISSION_TIMEOUT, intervals: POLL_INTERVALS })

  // Both entries name B. Compare booleans so a failure never prints the
  // moderator's handle.
  expect(
    (await rowText(labelRow)).includes(labelSentence),
    "P's label entry must read that B marked the post NSFW",
  ).toBe(true)
  expect(
    (await rowText(retractRow)).includes(retractSentence),
    "P's label removal entry must read that B removed the NSFW label",
  ).toBe(true)

  // Choosing NSFW labels keeps P's label entry and drops its removal.
  await reader.getByRole('button', { name: allActions }).click()
  await reader
    .getByRole('menuitemradio', { name: labelsFilter, exact: true })
    .click()
  await expect
    .poll(() => new URL(reader.url()).searchParams.get('action'), {
      timeout: STEP_TIMEOUT,
      message: 'Choosing NSFW labels must navigate with action=label',
    })
    .toBe('label')
  await expect(
    retractRow,
    "P's label removal entry must leave the NSFW labels view",
  ).toHaveCount(0)
  await expect(
    labelRow,
    "P's label entry must stay in the NSFW labels view",
  ).toBeVisible()
  await context.close()
})
