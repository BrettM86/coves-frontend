import { expect, test, type Locator, type Page } from '@playwright/test'
import {
  accountA,
  accountB,
  commentView,
  communityNsfwSources,
  createComment,
  createPost,
  enString,
  isRecord,
  moderatedCommunity,
  moderationCommunity,
  NSID,
  openHydrated,
  postView,
  recordKey,
  signIn,
  STEP_TIMEOUT,
  viewedMarkableComment,
  viewedMarkableRef,
} from './community-nsfw-fixtures'

/** Opens the actions menu whose trigger is titled `menuTitle` inside `scope`. */
async function chooseMenuItem(
  page: Page,
  scope: Locator,
  menuTitle: string,
  item: string,
) {
  await scope.locator(`button[title="${menuTitle}"]`).first().click()
  await page.getByRole('menuitem', { name: item, exact: true }).click()
}

function viewerTokens(
  view: Record<string, unknown>,
  field: 'moderation' | 'communityModeration',
): unknown[] {
  const viewer = isRecord(view.viewer) ? view.viewer[field] : undefined
  return Array.isArray(viewer) ? viewer : []
}

/**
 * True when the served view lists `token` under both the admin and the
 * community authority, so the menu offers one item that asks which to act
 * as (Q-02b). A local admin who also moderates the community gets that.
 */
function offersBothAuthorities(
  view: Record<string, unknown>,
  token: string,
): boolean {
  return (
    viewerTokens(view, 'moderation').includes(token) &&
    viewerTokens(view, 'communityModeration').includes(token)
  )
}

/** Resolves with the first successful POST to the community procedure `nsid`. */
function communityProcedure(page: Page, nsid: string) {
  return page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname.endsWith(`/xrpc/${nsid}`),
    { timeout: STEP_TIMEOUT },
  )
}

test('community nsfw mark: a moderator marks a post and a comment NSFW from their menus and removes both marks', async ({
  browser,
}) => {
  test.setTimeout(300_000)
  const b = await accountB()
  const { account: a, run } = await accountA()
  const community = moderationCommunity()
  const baseURL = test.info().project.use.baseURL
  if (!baseURL) throw new Error('Set OAUTH_WEB_BASE_URL.')
  const stamp = `${run}-${Date.now().toString(36)}`

  // Copy the menus, blur and dialog must show; a missing key fails here.
  const postMenuTitle = await enString('post.actions.more.label')
  const commentMenuTitle = await enString('comment.actions.label')
  const markItem = await enString('moderation.communityAction.label.menu')
  const removeItem = await enString(
    'moderation.communityAction.retractLabel.menu',
  )
  const confirmMark = await enString('moderation.communityAction.label.confirm')
  const confirmRemove = await enString(
    'moderation.communityAction.retractLabel.confirm',
  )
  // With both authorities the item is the shared one and a dialog asks which.
  const chooseMarkItem = await enString('moderation.adminAction.label.menu')
  const chooseRemoveItem = await enString('moderation.adminAction.retract.menu')
  const communityAuthority = await enString(
    'moderation.authorityChoice.community',
  )
  const blurButton = await enString('post.sensitive.show')
  const communityLine = await enString('moderation.labelAttribution.community')

  const pageB = await signIn(browser, baseURL, b)
  const { did: communityDid } = await moderatedCommunity(pageB, community)
  const pageA = await signIn(browser, baseURL, a)

  // A authors P and a top-level comment C on it through the API.
  const title = `NSFW menu mark P ${stamp}`
  const uriP = await createPost(pageA, communityDid, title, `Body P ${stamp}`)
  // Fails when B is never served P with label in viewer.communityModeration.
  const refP = await viewedMarkableRef(pageB, uriP)
  const commentC = await createComment(pageA, refP, `Comment C ${stamp}`)
  // A is done; closing its context stops its requests, which share the
  // backend's per-IP rate limit with B below.
  await pageA.context().close()
  await viewedMarkableComment(pageB, uriP, commentC.uri)

  // B opens P.
  await openHydrated(
    pageB,
    `/c/${encodeURIComponent(community)}/post/${encodeURIComponent(a.handle)}/${encodeURIComponent(recordKey(uriP))}?${new URLSearchParams({ uri: uriP })}`,
  )
  const postP = pageB.locator(`article[id="${uriP}"]`)
  const rowC = pageB.locator(`li[id="comment-${recordKey(commentC.uri)}"]`)
  await expect(postP, 'P must render once').toHaveCount(1, {
    timeout: STEP_TIMEOUT,
  })
  await expect(rowC, 'C must render once').toHaveCount(1, {
    timeout: STEP_TIMEOUT,
  })
  for (const [scope, name] of [
    [postP, 'P'],
    [rowC, 'C'],
  ] as const) {
    await expect(
      scope.getByRole('button', { name: blurButton, exact: true }),
      `${name} must start unblurred`,
    ).toHaveCount(0)
  }

  // The view B is served now: its viewer tokens decide which menu B sees.
  async function servedView(name: 'P' | 'C') {
    const view =
      name === 'P'
        ? await postView(pageB, uriP)
        : await commentView(pageB, uriP, commentC.uri)
    if (!view) throw new Error(`${name} is no longer served to B.`)
    return view
  }

  /** In the act-as dialog, picks Community; the form then confirms with `confirm`. */
  async function actAsCommunity(name: string, confirm: string) {
    const dialog = pageB.getByRole('dialog')
    await expect(
      dialog,
      `${name}'s menu item must ask which authority to act as`,
    ).toBeVisible({ timeout: STEP_TIMEOUT })
    const community = dialog.getByRole('radio', {
      name: communityAuthority,
      exact: true,
    })
    await community.check()
    await expect(
      community,
      'Community must be the chosen authority',
    ).toBeChecked()
    await dialog.getByRole('button', { name: confirm, exact: true }).click()
  }

  // Mark P, then C, from their menus: one tap for a community moderator; a
  // local admin who also moderates first chooses to act as the community.
  for (const [scope, menuTitle, name] of [
    [postP, postMenuTitle, 'P'],
    [rowC, commentMenuTitle, 'C'],
  ] as const) {
    const choose = offersBothAuthorities(await servedView(name), 'label')
    const labelled = communityProcedure(pageB, NSID.labelContent)
    await chooseMenuItem(
      pageB,
      scope,
      menuTitle,
      choose ? chooseMarkItem : markItem,
    )
    if (choose) await actAsCommunity(name, confirmMark)
    expect(
      (await labelled).status(),
      `Mark NSFW on ${name} must succeed through ${NSID.labelContent}`,
    ).toBe(200)
    await expect(
      scope.getByRole('button', { name: blurButton, exact: true }),
      `${name} must blur after Mark NSFW`,
    ).toBeVisible({ timeout: STEP_TIMEOUT })
    await expect(
      scope.getByText(communityLine, { exact: true }),
      `${name} must say community moderators labeled it`,
    ).toBeVisible()
    await expect(
      pageB.getByRole('dialog'),
      choose
        ? `The act-as dialog for ${name} must close after Mark NSFW`
        : `Mark NSFW on ${name} must open no dialog`,
    ).toHaveCount(0)
  }

  // Remove both marks from the same menus, through the retract dialog.
  for (const [scope, menuTitle, name] of [
    [postP, postMenuTitle, 'P'],
    [rowC, commentMenuTitle, 'C'],
  ] as const) {
    const choose = offersBothAuthorities(
      await servedView(name),
      'retract-label',
    )
    const retracted = communityProcedure(pageB, NSID.retractContentLabel)
    await chooseMenuItem(
      pageB,
      scope,
      menuTitle,
      choose ? chooseRemoveItem : removeItem,
    )
    if (choose) {
      await actAsCommunity(name, confirmRemove)
    } else {
      const dialog = pageB.getByRole('dialog')
      await expect(
        dialog,
        `Remove NSFW label on ${name} must open the dialog`,
      ).toBeVisible({ timeout: STEP_TIMEOUT })
      await dialog
        .getByRole('button', { name: confirmRemove, exact: true })
        .click()
    }
    expect(
      (await retracted).status(),
      `Remove NSFW label on ${name} must succeed through ${NSID.retractContentLabel}`,
    ).toBe(200)
    await expect(
      scope.getByRole('button', { name: blurButton, exact: true }),
      `${name}'s blur must clear after Remove NSFW label`,
    ).toHaveCount(0, { timeout: STEP_TIMEOUT })
    await expect(
      scope.getByText(communityLine, { exact: true }),
      `${name}'s community attribution must clear`,
    ).toHaveCount(0)
  }

  // The backend serves neither with a community-source nsfw label.
  const viewP = await postView(pageB, uriP)
  if (!viewP) throw new Error('P is no longer served to B.')
  expect(
    communityNsfwSources(viewP),
    'P must carry no community-source nsfw label',
  ).toEqual([])
  const viewC = await commentView(pageB, uriP, commentC.uri)
  if (!viewC) throw new Error('C is no longer served to B.')
  expect(
    communityNsfwSources(viewC),
    'C must carry no community-source nsfw label',
  ).toEqual([])
})
