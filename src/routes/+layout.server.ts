import { aliases, loadTranslations, locales } from '$lib/app/state/i18n'
import { get } from 'svelte/store'
import { toClientSession, type ClientSession } from '$lib/server/session'

export const load = async ({ request, locals, depends }) => {
  depends('app:session')
  const languages = request.headers.get('Accept-Language')?.split(',')
  const availableLangs = get(locales)

  // Tags are case-insensitive (RFC 4647); map lowercased tags to the canonical
  // locale. Available locales are added last so they win over an alias.
  const canonicalByLowercase = new Map<string, string>()
  for (const [alias, target] of aliases) {
    canonicalByLowercase.set(alias.toLowerCase(), target)
  }
  for (const available of availableLangs) {
    canonicalByLowercase.set(available.toLowerCase(), available)
  }

  let preferredLanguage = 'en'

  for (const lang of languages ?? []) {
    const match = canonicalByLowercase.get(
      lang.split(';')[0].trim().toLowerCase(),
    )
    if (match) {
      preferredLanguage = match
      break
    }
  }

  // The language travels on the request, not on a module-level store: one Node
  // process serves every visitor, so universal code reads it back through the
  // request-event accessor rather than from shared state.
  locals.lang = preferredLanguage

  // Preload only. This warms the dictionary cache so the render — which is
  // synchronous — can resolve keys without awaiting; it must not repoint the
  // shared locale, and on the server `loadTranslations` deliberately does not.
  await loadTranslations(preferredLanguage)

  // Build client-safe session (without sensitive tokens)
  const session: ClientSession | null = locals.auth.authenticated
    ? {
        ...toClientSession(locals.auth.account),
        sessionGeneration: locals.sessionGeneration,
      }
    : null

  return {
    lang: preferredLanguage,
    session,
    sessionExpired: locals.sessionExpired ?? false,
    sessionGeneration: locals.sessionGeneration,
    authError: locals.authError ?? null,
  }
}
