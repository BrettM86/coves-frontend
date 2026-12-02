import { forwardSignup } from '$lib/server/signup-forward'
import type { RequestHandler } from './$types'

export const POST: RequestHandler = (event) =>
  forwardSignup(event, 'social.coves.actor.requestSignupEmailCode')
