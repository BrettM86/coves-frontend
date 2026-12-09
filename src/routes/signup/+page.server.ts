import { redirect } from '@sveltejs/kit'
import type { PageServerLoad } from './$types'

/**
 * A signed-in reader goes home instead of creating a second account. Mobile
 * sign-up opens in the system browser, which may hold an unrelated web
 * session, so it always gets the form.
 */
export const load: PageServerLoad = ({ locals, url }) => {
  if (locals.auth.authenticated && url.searchParams.get('mobile') !== '1')
    redirect(303, '/')
}
