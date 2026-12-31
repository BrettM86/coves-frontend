import { browser } from '$app/environment'
import { page } from '$app/state'
import { SvelteMap } from 'svelte/reactivity'
import { coves } from '$lib/api/client.svelte'
import {
  nextSaveRevision,
  saveRead,
  saveSessionKey,
  type SaveRead,
} from '$lib/api/coves/save-read'
import type { AtUri, SavedItem } from '$lib/api/coves/types'
import { XrpcError } from '$lib/api/coves/xrpc'
import { profile } from '$lib/app/state/auth.svelte'
import { toast } from '$lib/ui/kit'

export interface SaveViewer {
  saved?: boolean
  saveVersion?: string
  [saveRead]?: SaveRead
}

interface State extends SaveViewer {
  busy?: boolean
  checking?: boolean
  checkCursor?: string
  unavailable?: boolean
  rejectedVersion?: string
  revision?: number
  confirmedUntil?: number
  pending?: SavedItem
  removedVersion?: string
}

const account = $derived(
  browser &&
    profile.isAuthenticated &&
    !profile.sessionExpired &&
    profile.sessionGeneration
    ? saveSessionKey(profile.current, profile.sessionGeneration)
    : undefined,
)

// The root layout adopts the server session in an effect, after cards mount.
// Use the render's identity for untagged data, never as authority to write.
export function renderedSaveSession() {
  const session = browser ? page?.data?.session : undefined
  return session?.authenticated
    ? saveSessionKey(session.account, session.sessionGeneration)
    : account
}

class Library {
  readonly states = new SvelteMap<AtUri, State>()
  private completeThrough = 0
  needsLogin = $state(false)
  importNoticeDismissed = $state(false)
  constructor(readonly session: string | undefined) {}

  get active() {
    return this === library && !!this.session && !this.needsLogin
  }

  reject(error: unknown) {
    if (
      !(error instanceof XrpcError) ||
      !['ConsentRequired', 'AuthenticationRequired', 'SessionChanged'].includes(
        error.errorName,
      )
    )
      return false
    this.needsLogin = true
    this.states.clear()
    return true
  }

  // Keep a confirmed change through brief index lag, not indefinitely.
  private keepConfirmation(state: State) {
    return !!state.confirmedUntil && Date.now() < state.confirmedUntil
  }

  reconcile(
    subject: AtUri,
    saved: boolean,
    saveVersion: string | undefined,
    started: number,
    unavailable?: boolean,
  ) {
    const current = this.states.get(subject)
    if (
      (current?.busy && !current.checking) ||
      started <= this.completeThrough ||
      started <= (current?.revision ?? 0)
    )
      return
    // A lagging read cannot rehabilitate a token rejected as stale.
    if (
      current?.checking &&
      saveVersion &&
      current.rejectedVersion === saveVersion
    ) {
      this.states.set(subject, {
        ...current,
        unavailable,
        busy: false,
        revision: started,
      })
      return
    }
    // A delete covers only the observed version. A different version can
    // represent a later save from another device, even while the index lags.
    if (
      current &&
      ((saved && saveVersion && current.removedVersion === saveVersion) ||
        ((saved ? !saveVersion : current.saved) &&
          this.keepConfirmation(current)))
    ) {
      this.states.set(subject, { ...current, revision: started })
      return
    }
    this.states.set(subject, {
      saved,
      unavailable: unavailable ?? current?.unavailable,
      saveVersion: saved ? saveVersion : undefined,
      revision: started,
    })
  }

  accept(items: SavedItem[], started: number) {
    if (!this.active) return
    for (const { subject, saveVersion, view } of items)
      this.reconcile(
        subject,
        true,
        saveVersion,
        started,
        view.$type === 'social.coves.actor.getSaved#unavailableItem',
      )
  }

  // Called only after a complete, ready traversal of All. Every subject seen
  // in that traversal already has a revision at least as new as page one.
  finishAll(started: number) {
    // Also fence reads whose cards haven't mounted yet and have no entry.
    this.completeThrough = Math.max(this.completeThrough, started)
    for (const [subject, state] of this.states) {
      if ((state.busy && !state.checking) || (state.revision ?? 0) >= started)
        continue
      if (this.keepConfirmation(state)) continue
      this.states.set(subject, { saved: false, revision: started })
    }
  }

  async check(subject: AtUri, rejectedVersion?: string, resume?: string) {
    const checking = {
      checking: true,
      busy: true,
      unavailable: this.states.get(subject)?.unavailable,
      rejectedVersion,
      revision: nextSaveRevision(),
    }
    this.states.set(subject, checking)
    const first = nextSaveRevision()
    let cursor = resume
    let checkCursor: string | undefined
    let ready = true
    try {
      // Only a complete ready traversal of All can establish absence.
      for (let count = 0; count < 10; count++) {
        const started = cursor ? nextSaveRevision() : first
        const page = await coves().getSaved({ filter: 'all', cursor })
        if (!this.active || this.states.get(subject) !== checking) return
        if (page.syncState === 'syncing' || page.syncState === 'failed') {
          ready = false
          break
        }
        this.accept(page.items, started)
        if (this.states.get(subject) !== checking) return
        ready &&= page.syncState === 'ready'
        cursor = page.cursor
        if (!cursor) {
          if (!ready) break
          // Earlier pages of a resumed scan predate this press. They cannot
          // prove anything about other saves changed between presses.
          if (resume)
            this.states.set(subject, { saved: false, revision: first })
          else this.finishAll(first)
          return
        }
      }
      if (ready) checkCursor = cursor
    } catch (error) {
      if (
        !this.active ||
        this.reject(error) ||
        this.states.get(subject) !== checking
      )
        return
    }
    this.states.set(subject, { ...checking, busy: false, checkCursor })
    toast({
      type: 'warning',
      content:
        'Still checking this save. Refresh Saved or press again to check.',
    })
  }

  async toggle(subject: AtUri, observed: State, view?: SavedItem['view']) {
    const previous = this.states.get(subject) ?? observed
    if (!this.active || previous.busy || previous !== observed) return
    const { saved, saveVersion } = previous
    if (previous.checking || (saved && !saveVersion))
      return this.check(subject, previous.rejectedVersion, previous.checkCursor)
    this.states.set(subject, {
      saved: !saved,
      busy: true,
      unavailable: previous.unavailable,
    })
    try {
      const result =
        saved && saveVersion
          ? await coves().deleteBookmark({ subject, saveVersion })
          : await coves().createBookmark({ subject })
      if (!this.active) return
      this.states.set(subject, {
        saved: !saved,
        saveVersion: saved ? undefined : result.saveVersion,
        revision: nextSaveRevision(),
        confirmedUntil: Date.now() + 60_000,
        pending:
          !saved && view
            ? { ...result, view, savedAt: new Date().toISOString() }
            : undefined,
        removedVersion: saved ? saveVersion : previous.removedVersion,
      })
    } catch (error) {
      if (!this.active || this.reject(error)) return
      const code =
        error instanceof XrpcError ? error.errorName : 'OutcomeUnknown'
      if (code === 'StaleVersion') return this.check(subject, saveVersion)
      if (code === 'OutcomeUnknown') return this.check(subject)
      this.states.set(subject, { ...previous, revision: nextSaveRevision() })
      toast({
        type: 'error',
        content:
          code === 'UnsupportedProvider'
            ? 'Your account provider doesn’t support private saves yet.'
            : 'Could not update this save. Try again.',
      })
    }
  }
}

const library = $derived(new Library(account))
const importDismissalKey = 'coves:savesImportDismissed'

export const saves = {
  get session() {
    return library.session
  },
  get needsLogin() {
    return library.needsLogin
  },
  get importNoticeDismissed() {
    if (library.importNoticeDismissed) return true
    try {
      return sessionStorage.getItem(importDismissalKey) === library.session
    } catch {
      return false
    }
  },
  dismissImportNotice() {
    if (!library.session) return
    library.importNoticeDismissed = true
    try {
      sessionStorage.setItem(importDismissalKey, library.session)
    } catch {
      // With storage blocked, the session library still survives remounts.
    }
  },
  accept(items: SavedItem[], started: number) {
    library.accept(items, started)
  },
  finishAll(started: number) {
    if (library.active) library.finishAll(started)
  },
  get pending() {
    if (!library.active) return []
    const rows: SavedItem[] = []
    for (const state of library.states.values()) {
      if (state.pending) rows.push(state.pending)
    }
    return rows.sort((a, b) => b.savedAt.localeCompare(a.savedAt))
  },
  visible(item: SavedItem) {
    return library.active && library.states.get(item.subject)?.saved !== false
  },
  reject(error: unknown) {
    return library.reject(error)
  },
  observe(subject: AtUri, viewer?: SaveViewer) {
    const read = viewer?.[saveRead]
    if (
      !library.active ||
      !read ||
      read.session !== library.session ||
      viewer?.saved === undefined
    )
      return
    const current = library.states.get(subject)
    // An uncertain write needs library evidence, not an ordinary feed read.
    if (current?.checking) return
    // A viewer bit cannot replace the row before getSaved returns it.
    if (current?.pending && current.saveVersion === viewer.saveVersion) return
    if (current?.removedVersion && !viewer.saved && !current.saved) return
    library.reconcile(subject, viewer.saved, viewer.saveVersion, read.revision)
  },
  state(subject: AtUri, viewer?: SaveViewer): State {
    if (!library.active) return {}
    return library.states.get(subject) ?? viewer ?? {}
  },
  toggle(subject: AtUri, observed: State, view?: SavedItem['view']) {
    return library.toggle(subject, observed, view)
  },
}
