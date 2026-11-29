import { SvelteMap } from 'svelte/reactivity'
import type { UnavailablePostResult } from './post-refresh'

/** Posts re-read as unavailable after an admin action, keyed by post URI. */
export const unavailablePosts = new SvelteMap<string, UnavailablePostResult>()
