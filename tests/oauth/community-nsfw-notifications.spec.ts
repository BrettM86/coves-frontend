import { expect, test } from '@playwright/test'
import {
  accountA,
  accountB,
  ADMISSION_TIMEOUT,
  appealCommunityMark,
  communityNsfwSources,
  createPost,
  denyCommunityAppeal,
  enString,
  markNsfw,
  moderatedCommunity,
  moderationCommunity,
  openHydrated,
  POLL_INTERVALS,
  postView,
  recordKey,
  signIn,
  viewedMarkableRef,
} from './community-nsfw-fixtures'

test("community nsfw notifications: the author's rows name the community, not Coves moderation or the moderator", async ({
  browser,
}) => {
  test.setTimeout(300_000)
  const b = await accountB()
  const { account: a, run } = await accountA()
  const community = moderationCommunity()
  const baseURL = test.info().project.use.baseURL
  if (!baseURL) throw new Error('Set OAUTH_WEB_BASE_URL.')
  const stamp = `${run}-${Date.now().toString(36)}`

  // The row copy; a missing key fails here.
  const labeledCopy = await enString(
    'routes.notifications.moderation.communityLabeledPost',
  )
  const deniedCopy = await enString(
    'routes.notifications.moderation.communityDeniedPost',
  )

  const pageB = await signIn(browser, baseURL, b)
  const {
    did: communityDid,
    name: communityName,
    origin: communityOrigin,
  } = await moderatedCommunity(pageB, community)
  if (!communityName || !communityOrigin) {
    throw new Error(
      'OAUTH_MODERATION_COMMUNITY resolves to a community view without name or origin.',
    )
  }
  const mention = `!${communityName}@${communityOrigin}`
  const labeledSentence = labeledCopy.replaceAll('{{community}}', mention)
  const deniedSentence = deniedCopy.replaceAll('{{community}}', mention)
  const pageA = await signIn(browser, baseURL, a)

  // A authors P in the community.
  const title = `NSFW community notifications ${stamp}`
  const uri = await createPost(pageA, communityDid, title, `Body ${stamp}`)

  // B marks P on the version B viewed.
  const ref = await viewedMarkableRef(pageB, uri)
  await markNsfw(pageB, ref, `e2e-label-notify-${stamp}`)

  // Setup check: A is served P with the community mark before appealing it.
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

  // A appeals; B denies the appeal.
  const appealId = await appealCommunityMark(
    pageA,
    uri,
    `P is a cooking photo, not NSFW ${stamp}`,
  )
  await denyCommunityAppeal(pageB, appealId, `e2e-deny-notify-${stamp}`)
  // B is done; closing its context stops its requests, which share the
  // backend's per-IP rate limit with A below.
  await pageB.context().close()

  // A opens /notifications and reloads sparsely until both rows are listed.
  // A is a reused fixture actor, so each row is scoped to P by its link
  // (which ends in P's record key); rows from earlier runs never match.
  await openHydrated(pageA, '/notifications')
  const postRows = pageA
    .getByRole('main')
    .locator('ol > li')
    .filter({ has: pageA.locator(`a[href$="/${recordKey(uri)}"]`) })
  const labeledRow = postRows.filter({ hasText: labeledSentence })
  const deniedRow = postRows.filter({ hasText: deniedSentence })
  await expect(async () => {
    await pageA.reload()
    await expect(
      labeledRow.first(),
      'The community mark row for P must reach A',
    ).toBeVisible({ timeout: 5_000 })
    await expect(
      deniedRow.first(),
      'The denied appeal row for P must reach A',
    ).toBeVisible({ timeout: 5_000 })
  }).toPass({ timeout: ADMISSION_TIMEOUT, intervals: POLL_INTERVALS })

  // Neither row reads as Coves moderation or names the moderator.
  for (const [row, name] of [
    [labeledRow.first(), 'The community mark row'],
    [deniedRow.first(), 'The denied appeal row'],
  ] as const) {
    const text = (await row.textContent()) ?? ''
    expect(text, `${name} must not read as Coves moderation`).not.toContain(
      'Coves moderation',
    )
    // Compare a boolean so a failure never prints the moderator's handle.
    expect(text.includes(b.handle), `${name} must not name the moderator`).toBe(
      false,
    )
  }
})
