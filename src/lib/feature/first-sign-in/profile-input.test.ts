import { describe, expect, it } from 'vitest'
import { ProfileFormError } from '$lib/feature/profile-edit/profile-form'
import { firstSignInProfileInput } from './profile-input'

describe('firstSignInProfileInput', () => {
  it('sends a trimmed display name and leaves the bio untouched', async () => {
    const input = await firstSignInProfileInput({ displayName: ' Mari ' })

    expect(input).toStrictEqual({ displayName: 'Mari' })
  })

  it.each([[''], ['   ']])(
    'returns null when display name is %j and no avatar is chosen',
    async (displayName) => {
      expect(await firstSignInProfileInput({ displayName })).toBeNull()
    },
  )

  it('sends only the encoded avatar when the display name is empty', async () => {
    const avatarFile = new File(
      [new Uint8Array([0x89, 0x50, 0x4e, 0x47])],
      'avatar.png',
      { type: 'image/png' },
    )

    const input = await firstSignInProfileInput({ displayName: '', avatarFile })

    expect(input).toStrictEqual({
      avatarBlob: 'iVBORw==',
      avatarMimeType: 'image/png',
    })
  })

  it('sends the trimmed display name with the encoded avatar', async () => {
    const avatarFile = new File(
      [new Uint8Array([0x89, 0x50, 0x4e, 0x47])],
      'avatar.png',
      { type: 'image/png' },
    )

    const input = await firstSignInProfileInput({
      displayName: ' Mari ',
      avatarFile,
    })

    expect(input).toStrictEqual({
      displayName: 'Mari',
      avatarBlob: 'iVBORw==',
      avatarMimeType: 'image/png',
    })
  })

  it('rejects an avatar over 1,000,000 bytes', async () => {
    const avatarFile = new File([new Uint8Array(1_000_001)], 'avatar.png', {
      type: 'image/png',
    })

    const error = await firstSignInProfileInput({
      displayName: '',
      avatarFile,
    }).then(
      () => undefined,
      (rejection: unknown) => rejection,
    )

    expect(error).toBeInstanceOf(ProfileFormError)
    expect(error).toMatchObject({ code: 'avatar-too-large' })
  })
})
