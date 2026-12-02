export const SIGNUP_TERMS_VERSION = '2026-11-14'
export const PASSWORD_MIN_LENGTH = 8
export const AVAILABILITY_DEBOUNCE_MS = 400

export type SignupCard = 1 | 2 | 3

export type Availability =
  | { state: 'idle' | 'checking' | 'available' | 'taken' | 'unknown' }
  | { state: 'invalid'; message: string }

export type SignupErrorCode =
  | 'handleTaken'
  | 'handleInvalid'
  | 'weakPassword'
  | 'invalidEmail'
  | 'captcha'
  | 'invalidCode'
  | 'expiredCode'
  | 'rateLimited'
  | 'alreadyRegistered'
  | 'setupIncomplete'
  | 'generic'

export interface SignupError {
  card: SignupCard
  code: SignupErrorCode
  message?: string
}

export interface HandleAvailabilityResult {
  available: boolean
  reason?: string
  message?: string
}

export interface SignupDeps {
  fetch: typeof fetch
  checkAvailability: (handle: string) => Promise<HandleAvailabilityResult>
  navigate: (url: string) => void
  handleSuffix: string
  instance: string
  instanceOrigin: string
  redirect: string
  mobileRedirectUri: string | null
}

export class SignupFlow {
  card = $state<SignupCard>(1)
  username = $state('')
  password = $state('')
  email = $state('')
  emailCode = $state('')
  acceptedTerms = $state(false)
  availability = $state<Availability>({ state: 'idle' })
  error = $state<SignupError | null>(null)
  busy = $state(false)

  constructor(deps: SignupDeps) {
    void deps
  }

  get handle(): string {
    return ''
  }

  get canContinueAccount(): boolean {
    return false
  }

  setUsername(value: string): void {
    void value
  }

  async submitAccount(): Promise<void> {}

  async requestCode(turnstileToken: string): Promise<void> {
    void turnstileToken
  }

  async submitCode(): Promise<void> {}

  changeEmail(): void {}
}
