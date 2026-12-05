/**
 * Test-only fixtures and DOM helpers shared by the community post moderation
 * suites (PostActions.community and Post.community). Never imported by
 * shipped code; vitest only collects `*.test.ts`, so this is not a suite.
 * Callers mock `svelte` to its client entry; `svelte` is imported lazily so
 * that mock's factory has initialised first.
 */
import { expect, vi } from 'vitest'
import type {
  AtUri,
  CID,
  CommunityModerationState,
  PostView,
} from '$lib/api/coves/types'
import type { DID, Handle } from '$lib/types/atproto'

export const postUri =
  'at://did:plc:author/social.coves.community.post/one' as AtUri

export function livePost(title: string, viewer?: PostView['viewer']): PostView {
  return {
    uri: postUri,
    cid: 'bafypostone' as CID,
    rkey: 'one',
    indexedAt: '2026-10-01T00:00:00Z',
    createdAt: '2026-10-01T00:00:00Z',
    author: { did: 'did:plc:author' as DID, handle: 'author.test' as Handle },
    community: {
      did: 'did:plc:community' as DID,
      handle: 'community.test' as Handle,
      name: 'Community',
    },
    record: {
      $type: 'social.coves.community.post',
      author: 'did:plc:author' as DID,
      community: 'did:plc:community' as DID,
      title,
      content: 'Visible post body',
      createdAt: '2026-10-01T00:00:00Z',
    },
    ...(viewer ? { viewer } : {}),
  }
}

export function postState(status: string): CommunityModerationState {
  return {
    community: 'did:plc:community' as DID,
    subject: postUri,
    kind: 'post',
    version: 4,
    post: { status },
  }
}

const wait = { timeout: 5_000, interval: 5 }

async function flusher(): Promise<() => void> {
  return (await import('svelte')).flushSync
}

function openMenuElement(): Element | undefined {
  return [...document.body.querySelectorAll('.portal-mount')].find((element) =>
    element.querySelector('[role="menuitem"]'),
  )
}

/** Opens the "More actions" menu inside `scope` and returns the open menu. */
export async function openMenu(scope: ParentNode): Promise<Element> {
  const trigger = scope.querySelector<HTMLButtonElement>(
    'button[title="More actions"]',
  )
  if (!trigger) throw new Error('Missing post actions menu trigger')
  const flushSync = await flusher()
  trigger.click()
  return await vi.waitFor(() => {
    flushSync()
    const menu = openMenuElement()
    if (!menu) throw new Error('Menu not open')
    return menu
  }, wait)
}

interface MenuSection {
  heading: string | undefined
  buttons: HTMLButtonElement[]
}

/** Splits the opened menu into sections at each divider, in DOM order. */
function menuSections(menu: Element): MenuSection[] {
  const sections: MenuSection[] = [{ heading: undefined, buttons: [] }]
  for (const element of menu.querySelectorAll('button, hr')) {
    if (element.tagName === 'HR') {
      const label = element.parentElement?.firstElementChild
      sections.push({
        heading: label === element ? undefined : label?.textContent?.trim(),
        buttons: [],
      })
      continue
    }
    sections.at(-1)?.buttons.push(element as HTMLButtonElement)
  }
  return sections
}

export function sectionLabels(
  menu: Element,
  heading: string,
): string[] | undefined {
  return menuSections(menu)
    .find((section) => section.heading === heading)
    ?.buttons.map((button) => button.textContent?.trim() ?? '')
}

export function communityEntry(
  menu: Element,
  label: 'Remove' | 'Restore' | 'Ban author',
): HTMLButtonElement {
  const entry = menuSections(menu)
    .find((section) => section.heading === 'Community moderator actions')
    ?.buttons.find((button) => button.textContent?.trim() === label)
  expect(
    entry,
    `Expected a ${label} entry in the Community moderator actions section`,
  ).toBeDefined()
  return entry as HTMLButtonElement
}

export async function openDialog(title: string): Promise<HTMLElement> {
  const flushSync = await flusher()
  return await vi.waitFor(() => {
    flushSync()
    const dialog = [
      ...document.querySelectorAll<HTMLElement>('[role="dialog"]'),
    ].find((element) => element.textContent?.includes(title))
    if (!dialog) throw new Error(`Missing dialog ${title}`)
    return dialog
  }, wait)
}

export function dialogButtonLabels(dialog: HTMLElement): string[] {
  return [...dialog.querySelectorAll<HTMLButtonElement>('button')]
    .map((button) => button.textContent?.trim() ?? '')
    .filter((label) => label !== '')
}

export function dialogButton(
  dialog: HTMLElement,
  text: string,
): HTMLButtonElement {
  const found = [...dialog.querySelectorAll<HTMLButtonElement>('button')].find(
    (element) => element.textContent?.trim() === text,
  )
  expect(found, `Expected a ${text} button in the dialog`).toBeDefined()
  return found as HTMLButtonElement
}

/** Opens community Remove from `scope`'s menu, picks Spam, types a message and confirms. */
export async function confirmCommunityRemove(
  scope: ParentNode,
): Promise<HTMLElement> {
  communityEntry(await openMenu(scope), 'Remove').click()
  const dialog = await openDialog('Remove from community')
  const spam = [
    ...dialog.querySelectorAll<HTMLInputElement>('input[type="radio"]'),
  ].find((input) =>
    [...(input.labels ?? [])].some(
      (element) => element.textContent?.trim() === 'Spam',
    ),
  )
  expect(spam, 'Expected a reason radio labelled Spam').toBeDefined()
  spam?.click()
  const flushSync = await flusher()
  const message = dialog.querySelector('textarea')
  expect(message, 'Expected the message textarea').not.toBeNull()
  if (message) {
    message.value = 'Please read the rules.'
    message.dispatchEvent(new Event('input', { bubbles: true }))
  }
  flushSync()
  dialogButton(dialog, 'Remove').click()
  return dialog
}

export async function confirmCommunityRestore(
  scope: ParentNode,
): Promise<HTMLElement> {
  communityEntry(await openMenu(scope), 'Restore').click()
  const dialog = await openDialog('Restore to community')
  dialogButton(dialog, 'Restore').click()
  return dialog
}

/**
 * Opens a tombstone's menu inside `scope`, picks its Restore entry and
 * confirms the community restore dialog.
 */
export async function confirmTombstoneRestore(
  scope: ParentNode,
): Promise<HTMLElement> {
  expect(
    scope.querySelector('button[title="More actions"]'),
    'Expected the tombstone to offer an actions menu',
  ).not.toBeNull()
  const restore = [
    ...(await openMenu(scope)).querySelectorAll<HTMLButtonElement>(
      '[role="menuitem"]',
    ),
  ].find((item) => item.textContent?.trim() === 'Restore')
  expect(restore, 'Expected a Restore entry on the tombstone').toBeDefined()
  restore?.click()
  const dialog = await openDialog('Restore to community')
  dialogButton(dialog, 'Restore').click()
  return dialog
}

/** Every menu item labelled `label`, whichever section holds it. */
export function menuItemsLabelled(
  menu: Element,
  label: string,
): HTMLButtonElement[] {
  return menuSections(menu).flatMap((section) =>
    section.buttons.filter((button) => button.textContent?.trim() === label),
  )
}

export function sectionHeadingOf(
  menu: Element,
  button: HTMLButtonElement,
): string | undefined {
  return menuSections(menu).find((section) => section.buttons.includes(button))
    ?.heading
}

/** The first open dialog, whatever its title. */
export async function anyDialog(): Promise<HTMLElement> {
  const flushSync = await flusher()
  return await vi.waitFor(() => {
    flushSync()
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]')
    if (!dialog) throw new Error('Missing dialog')
    return dialog
  }, wait)
}

function textOf(element: Element | null | undefined): string {
  return element?.textContent?.trim() ?? ''
}

function accessibleName(element: HTMLElement): string {
  const labelledBy = element.getAttribute('aria-labelledby')
  if (labelledBy) {
    return labelledBy
      .split(/\s+/)
      .map((id) => textOf(document.getElementById(id)))
      .join(' ')
  }
  if (element.hasAttribute('aria-label')) {
    return element.getAttribute('aria-label') ?? ''
  }
  if (element.tagName === 'FIELDSET') {
    return textOf(element.querySelector(':scope > legend'))
  }
  return ''
}

/** The dialog's "Act as" authority group, if it offers one. */
export function actAsGroup(dialog: HTMLElement): HTMLElement | undefined {
  return [
    ...dialog.querySelectorAll<HTMLElement>('[role="radiogroup"], fieldset'),
  ].find((element) => accessibleName(element) === 'Act as')
}

/** The label of the checked "Act as" radio, if any. */
export function checkedAuthority(dialog: HTMLElement): string | undefined {
  const checked = [
    ...(actAsGroup(dialog)?.querySelectorAll<HTMLInputElement>(
      'input[type="radio"]',
    ) ?? []),
  ].find((radio) => radio.checked)
  return checked
    ? [...(checked.labels ?? [])].map((label) => textOf(label)).join('')
    : undefined
}

/**
 * Opens the tombstone's menu inside `scope`, clicks its single Restore entry
 * and returns the dialog it opens.
 */
export async function openTombstoneRestore(
  scope: ParentNode,
): Promise<HTMLElement> {
  expect(
    scope.querySelector('button[title="More actions"]'),
    'Expected the tombstone to offer an actions menu',
  ).not.toBeNull()
  const restore = menuItemsLabelled(await openMenu(scope), 'Restore')
  expect(restore, 'Expected exactly one Restore entry').toHaveLength(1)
  restore[0]?.click()
  return await anyDialog()
}

/**
 * In the open authority choice `dialog`, acts as `authority` and confirms
 * Restore. The admin form also needs a reason, so it picks Spam.
 */
export async function confirmChoiceRestoreAs(
  dialog: HTMLElement,
  authority: 'Community' | 'Coves admin',
): Promise<void> {
  const flushSync = await flusher()
  // Wait for the default to settle before switching.
  await vi.waitFor(() => {
    flushSync()
    expect(checkedAuthority(dialog)).toBeDefined()
  }, wait)
  const radio = [
    ...(actAsGroup(dialog)?.querySelectorAll<HTMLInputElement>(
      'input[type="radio"]',
    ) ?? []),
  ].find((input) =>
    [...(input.labels ?? [])].some((label) => textOf(label) === authority),
  )
  expect(radio, `Expected an Act as option labelled ${authority}`).toBeDefined()
  radio?.click()
  flushSync()
  if (authority === 'Coves admin') {
    const reason = [
      ...dialog.querySelectorAll<HTMLInputElement>('input[type="radio"]'),
    ].find((input) => input.value === 'social.coves.moderation.defs#reasonSpam')
    expect(reason, 'Expected the Spam admin reason').toBeDefined()
    reason?.click()
    flushSync()
  }
  dialogButton(dialog, 'Restore').click()
}

/** Each radio in `dialog`, in DOM order, by its label text and checked state. */
export function radioOptions(
  dialog: HTMLElement,
): { label: string; checked: boolean }[] {
  return [
    ...dialog.querySelectorAll<HTMLInputElement>('input[type="radio"]'),
  ].map((radio) => ({
    label: [...(radio.labels ?? [])].map((label) => textOf(label)).join(''),
    checked: radio.checked,
  }))
}

/** Checks the radio in `dialog` labelled `label`. */
export async function chooseRadio(
  dialog: HTMLElement,
  label: string,
): Promise<void> {
  const radio = [
    ...dialog.querySelectorAll<HTMLInputElement>('input[type="radio"]'),
  ].find((input) =>
    [...(input.labels ?? [])].some((element) => textOf(element) === label),
  )
  expect(radio, `Expected a radio labelled ${label}`).toBeDefined()
  radio?.click()
  ;(await flusher())()
}

/** Types `value` into the text field in `dialog` labelled `label`. */
export async function typeInto(
  dialog: HTMLElement,
  label: string,
  value: string,
): Promise<void> {
  const field = [
    ...dialog.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
      'textarea, input:not([type]), input[type="text"]',
    ),
  ].find(
    (element) =>
      [...(element.labels ?? [])].some((item) => textOf(item) === label) ||
      element.getAttribute('aria-label') === label,
  )
  expect(field, `Expected a text field labelled ${label}`).toBeDefined()
  if (field) {
    field.value = value
    field.dispatchEvent(new Event('input', { bubbles: true }))
  }
  ;(await flusher())()
}

/** Waits until no open dialog contains `title`. */
export async function expectDialogClosed(title: string): Promise<void> {
  const flushSync = await flusher()
  await vi.waitFor(() => {
    flushSync()
    const open = [
      ...document.querySelectorAll<HTMLElement>('[role="dialog"]'),
    ].some((element) => element.textContent?.includes(title))
    expect(open, `Expected the ${title} dialog to close`).toBe(false)
  }, wait)
}

/**
 * Opens "Ban author" from `scope`'s menu, optionally types a reason and picks
 * a duration, then presses Ban. Returns the dialog.
 */
export async function confirmCommunityBan(
  scope: ParentNode,
  options: { reason?: string; duration?: string } = {},
): Promise<HTMLElement> {
  communityEntry(await openMenu(scope), 'Ban author').click()
  const dialog = await openDialog('Ban from community')
  if (options.reason !== undefined) {
    await typeInto(dialog, 'Reason (optional)', options.reason)
  }
  if (options.duration !== undefined) {
    await chooseRadio(dialog, options.duration)
  }
  dialogButton(dialog, 'Ban').click()
  return dialog
}
