import { browser } from '$app/environment'
import { profile } from '$lib/app/state/auth.svelte'
import { createFeedGeneratorResolver } from './generators'
import { SeenReporter, sendInteractions } from './reporter'

interface SharedReporter {
  reporter: SeenReporter
  uninstall: () => void
}

let shared: SharedReporter | undefined

/**
 * The page's one seen reporter, created on first use in the browser and kept
 * across feed remounts and navigation. Undefined during SSR.
 */
export function getSeenReporter(): SeenReporter | undefined {
  if (!browser) return undefined
  if (!shared) {
    // Read `fetch` at call time so it is whatever the page has installed.
    const fetchAtCallTime: typeof fetch = (input, init) => fetch(input, init)
    const resolver = createFeedGeneratorResolver(fetchAtCallTime)
    const reporter = new SeenReporter({
      send: (feedUri, interactions, options) =>
        sendInteractions(fetchAtCallTime, feedUri, interactions, options),
      resolveFeed: (recordKey) => resolver.resolve(recordKey),
      viewer: () => {
        const viewer = profile.current
        return viewer.type === 'authenticated' ? viewer.did : undefined
      },
    })
    shared = {
      reporter,
      uninstall: reporter.installLifecycle(window, document),
    }
  }
  return shared.reporter
}

/** Drops the shared reporter, its queue and its lifecycle listeners. Tests only. */
export function resetSeenReporterForTesting(): void {
  shared?.uninstall()
  shared?.reporter.dispose()
  shared = undefined
}
