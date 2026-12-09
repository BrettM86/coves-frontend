/** The profile fields a profile card shows, in the card's own slots. */
export type ProfileCardField =
  'banner' | 'avatar' | 'displayName' | 'description'

/** Where each field sits in the `profile-card` grid, with its padding. */
export const profileCardArea: Record<ProfileCardField, string> = {
  banner: '[grid-area:banner]',
  avatar: '[grid-area:avatar] z-10 -mt-5 ml-4 self-start rounded-full md:-mt-7',
  displayName: '[grid-area:name] rounded-lg pt-0.5 pr-4 pl-3 md:pt-1.5',
  description: '[grid-area:bio] rounded-lg px-4 pt-2 md:pt-3',
}
