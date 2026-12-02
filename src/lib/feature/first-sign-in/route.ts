/** Whether the first-sign-in flow may run on `pathname`: not on sign-in, sign-up, OAuth or account pages. */
export function shouldRunFirstSignInOnPath(pathname: string): boolean {
  return !(
    pathname === '/login' ||
    pathname === '/signup' ||
    pathname.startsWith('/oauth/') ||
    pathname === '/accounts' ||
    pathname.startsWith('/accounts/')
  )
}
