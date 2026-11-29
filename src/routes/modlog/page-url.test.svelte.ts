export const testPage = $state({
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- replaced wholesale, never mutated
  url: new URL('http://localhost/modlog'),
  state: {},
})

export function setPageUrl(href: string) {
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- replaced wholesale, never mutated
  testPage.url = new URL(href, 'http://localhost')
}
