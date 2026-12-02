/** Cloudflare's always-pass Turnstile test site key, used only in dev. */
const TURNSTILE_TEST_SITE_KEY = '1x00000000000000000000AA'

/** The suffix appended to a signup username, always with a leading dot. */
export function signupHandleSuffix(
  env: Record<string, string | undefined>,
): string {
  const suffix = env.PUBLIC_HANDLE_SUFFIX?.trim()
  if (!suffix) return '.coves.social'
  return suffix.startsWith('.') ? suffix : `.${suffix}`
}

/**
 * The Turnstile site key. Unset in dev falls back to Cloudflare's test key;
 * unset in production is empty so the missing configuration shows.
 */
export function turnstileSiteKey(
  env: Record<string, string | undefined>,
  dev: boolean,
): string {
  const key = env.PUBLIC_TURNSTILE_SITE_KEY?.trim()
  if (key) return key
  return dev ? TURNSTILE_TEST_SITE_KEY : ''
}
