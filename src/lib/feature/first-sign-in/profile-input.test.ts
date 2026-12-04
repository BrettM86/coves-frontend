import { describe, expect, it } from 'vitest'
import { ProfileFormError } from '$lib/feature/profile-edit/profile-form'
import { firstSignInProfileInput } from './profile-input'

describe('firstSignInProfileInput', () => {
  it('sends only a trimmed display name when nothing else is entered', async () => {
    const input = await firstSignInProfileInput({ displayName: ' Mari ' })

    expect(input).toStrictEqual({ displayName: 'Mari' })
  })

  it.each([[''], ['   ']])(
    'returns null when display name and bio are %j and no image is chosen',
    async (blank) => {
      expect(
        await firstSignInProfileInput({ displayName: blank, bio: blank }),
      ).toBeNull()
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

  it('sends a trimmed bio as the description', async () => {
    const input = await firstSignInProfileInput({
      displayName: '',
      bio: '  Hello\nthere  ',
    })

    expect(input).toStrictEqual({ description: 'Hello\nthere' })
  })

  it('sends the encoded banner without touching the other fields', async () => {
    const bannerFile = new File(
      [new Uint8Array([0x89, 0x50, 0x4e, 0x47])],
      'banner.png',
      { type: 'image/png' },
    )

    const input = await firstSignInProfileInput({
      displayName: '',
      bio: '',
      bannerFile,
    })

    expect(input).toStrictEqual({
      bannerBlob: 'iVBORw==',
      bannerMimeType: 'image/png',
    })
  })

  it('sends every entered field together', async () => {
    const image = (name: string) =>
      new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], name, {
        type: 'image/png',
      })

    const input = await firstSignInProfileInput({
      displayName: 'Mari',
      bio: 'Hi',
      avatarFile: image('avatar.png'),
      bannerFile: image('banner.png'),
    })

    expect(input).toStrictEqual({
      displayName: 'Mari',
      description: 'Hi',
      avatarBlob: 'iVBORw==',
      avatarMimeType: 'image/png',
      bannerBlob: 'iVBORw==',
      bannerMimeType: 'image/png',
    })
  })

  it('accepts a banner up to 2,000,000 bytes and rejects one over it', async () => {
    const banner = (size: number) =>
      new File([new Uint8Array(size)], 'banner.png', { type: 'image/png' })

    await expect(
      firstSignInProfileInput({
        displayName: '',
        bannerFile: banner(2_000_000),
      }),
    ).resolves.toMatchObject({ bannerMimeType: 'image/png' })
    const error = await firstSignInProfileInput({
      displayName: '',
      bannerFile: banner(2_000_001),
    }).then(
      () => undefined,
      (rejection: unknown) => rejection,
    )
    expect(error).toBeInstanceOf(ProfileFormError)
    expect(error).toMatchObject({ code: 'banner-too-large' })
  })

  it('rejects a banner that is not PNG, JPEG or WebP', async () => {
    const bannerFile = new File(['gif'], 'banner.gif', { type: 'image/gif' })

    await expect(
      firstSignInProfileInput({ displayName: '', bannerFile }),
    ).rejects.toMatchObject({ code: 'banner-invalid-type' })
  })
})
