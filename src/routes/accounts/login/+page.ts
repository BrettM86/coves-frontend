import { redirect } from '@sveltejs/kit'

/** Permanent redirect from the legacy accounts-switcher login path. */
export function load(): never {
  redirect(301, '/login')
}
