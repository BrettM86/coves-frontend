import { describe, expect, it } from 'vitest'
import { isRedirect } from '@sveltejs/kit'
import { load } from './+page.server'

type LoadEvent = Parameters<typeof load>[0]

function event(authenticated: boolean, search = ''): LoadEvent {
  return {
    locals: {
      auth: authenticated
        ? {
            authenticated: true,
            account: { did: 'did:plc:alice', handle: 'alice.coves.social' },
            authToken: 'sealed',
          }
        : { authenticated: false },
    },
    url: new URL(`http://localhost/signup${search}`),
  } as unknown as LoadEvent
}

async function outcome(loadEvent: LoadEvent): Promise<unknown> {
  try {
    return await load(loadEvent)
  } catch (thrown) {
    return thrown
  }
}

describe('/signup load', () => {
  it('sends a signed-in reader to the home page', async () => {
    const result = await outcome(event(true))

    expect(isRedirect(result)).toBe(true)
    expect(result).toMatchObject({ status: 303, location: '/' })
  })

  it('sends a signed-in reader home even when a redirect target is given', async () => {
    const result = await outcome(event(true, '?redirect=%2Fc%2Fscience'))

    expect(result).toMatchObject({ status: 303, location: '/' })
  })

  it('shows the form to a signed-out reader', async () => {
    const result = await outcome(event(false))

    expect(isRedirect(result)).toBe(false)
  })

  it('shows the form for mobile sign-up even when the browser holds a web session', async () => {
    const result = await outcome(
      event(true, '?mobile=1&redirect_uri=social.coves%3A%2F%2Foauth'),
    )

    expect(isRedirect(result)).toBe(false)
  })
})
