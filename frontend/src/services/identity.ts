import type { BillingPlan, BillingSubscription } from './billing'
import type { MediaAsset, UploadGrant, MediaPreviewGrant, MediaKind } from './media'
import type { SavedMoviePage, WatchProgress, ProgressInput, ContinuePage } from './activity'
import type { PlaybackSession, PlaybackMode } from './playback'
export type Profile = { id: string; name: string }
export type Account = {
  id: string
  email: string
  role: 'VIEWER' | 'ADMIN'
  emailVerified: boolean
  profiles: Profile[]
}

type AccessGrant = { accessToken: string; tokenType: 'Bearer'; expiresIn: number }
type CsrfGrant = { token: string; headerName: string }
type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'

export class ApiError extends Error {
  readonly status: number
  constructor(status: number, message: string) { super(message); this.status = status }
}

export class IdentityClient {
  #access: string | null = null
  #csrf: CsrfGrant | null = null
  #csrfPending: Promise<CsrfGrant> | null = null

  private readonly fetcher: typeof fetch
  constructor(fetcher: typeof fetch = fetch) {
    // Browser fetch rejects an IdentityClient receiver ("Illegal invocation").
    this.fetcher = (...args) => fetcher(...args)
  }

  hasAccess() { return this.#access !== null }
  clear() { this.#access = null; this.#csrf = null }

  private async csrf(): Promise<CsrfGrant> {
    if (this.#csrf) return this.#csrf
    if (!this.#csrfPending) {
      this.#csrfPending = this.fetcher('/api/v1/auth/csrf', { credentials: 'same-origin', cache: 'no-store' })
        .then(async response => {
          if (!response.ok) throw await this.error(response)
          return response.json() as Promise<CsrfGrant>
        })
        .then(grant => { this.#csrf = grant; return grant })
        .finally(() => { this.#csrfPending = null })
    }
    return this.#csrfPending
  }

  private async error(response: Response): Promise<ApiError> {
    let detail = 'The request could not be completed. Please try again.'
    try {
      const body = await response.json() as { detail?: string }
      if (typeof body.detail === 'string') detail = body.detail
    } catch { /* An upstream error may not contain JSON. */ }
    return new ApiError(response.status, detail)
  }

  private async request<T>(path: string, method: Method = 'GET', body?: object, retry = true): Promise<T> {
    const headers: Record<string, string> = {}
    if (body) headers['Content-Type'] = 'application/json'
    if (this.#access) headers.Authorization = `Bearer ${this.#access}`
    if (method !== 'GET') {
      const csrf = await this.csrf()
      headers[csrf.headerName] = csrf.token
    }
    const response = await this.fetcher(`/api/v1${path}`, {
      method, headers, credentials: 'same-origin', cache: 'no-store',
      ...(body ? { body: JSON.stringify(body) } : {}),
    })
    const protectedRoute = path === '/auth/me' || path === '/auth/logout-all' || path.startsWith('/profiles') || path.startsWith('/billing/') || path.startsWith('/admin/') || path.startsWith('/playback/')
    if (response.status === 401 && retry && this.#access && protectedRoute) {
      await this.refresh()
      return this.request<T>(path, method, body, false)
    }
    if (!response.ok) throw await this.error(response)
    return response.status === 204 ? undefined as T : response.json() as Promise<T>
  }

  async register(email: string, password: string, name: string) {
    return this.request<{ message: string }>('/auth/register', 'POST', { email, password, name })
  }
  async login(email: string, password: string) {
    const grant = await this.request<AccessGrant>('/auth/login', 'POST', { email, password })
    this.#access = grant.accessToken
    this.#csrf = null // Login clears the server-side CSRF cookie.
  }
  async refresh() {
    try {
      const grant = await this.request<AccessGrant>('/auth/refresh', 'POST', undefined, false)
      this.#access = grant.accessToken
    } catch (error) {
      this.clear()
      throw error
    }
  }
  async logout(all = false) {
    await this.request<void>(all ? '/auth/logout-all' : '/auth/logout', 'POST')
    this.clear()
  }
  async deleteAccount(password: string, confirmation: string) {
    // A lost deletion response is ambiguous. Never refresh-and-retry this destructive request.
    const receipt = await this.request<{ message: string; providerCleanup: 'pending' }>('/auth/account', 'DELETE', { password, confirmation }, false)
    this.clear()
    return receipt
  }
  me() { return this.request<Account>('/auth/me') }
  resendVerification(email: string) { return this.request<void>('/auth/verification/resend', 'POST', { email }) }
  forgotPassword(email: string) { return this.request<void>('/auth/password/forgot', 'POST', { email }) }
  confirmEmail(token: string) { return this.request<void>('/auth/verification/confirm', 'POST', { token }) }
  async resetPassword(token: string, password: string) {
    await this.request<void>('/auth/password/reset', 'POST', { token, password })
    this.clear()
  }
  profiles() { return this.request<Profile[]>('/profiles') }
  startPlayback(profileId: string, movieId: string, mode: PlaybackMode = 'FULL') { return this.request<PlaybackSession>('/playback/sessions', 'POST', { profileId, movieId, ...(mode === 'FULL' ? {} : { mode }) }) }
  renewPlayback(id: string) { return this.request<PlaybackSession>(`/playback/sessions/${encodeURIComponent(id)}/renew`, 'POST') }
  closePlayback(id: string) { return this.request<void>(`/playback/sessions/${encodeURIComponent(id)}`, 'DELETE') }
  watchProgress(profileId: string, movieId: string) { return this.request<WatchProgress>(`/profiles/${encodeURIComponent(profileId)}/watch-progress/${encodeURIComponent(movieId)}`) }
  saveProgress(profileId: string, movieId: string, input: ProgressInput) { return this.request<void>(`/profiles/${encodeURIComponent(profileId)}/watch-progress/${encodeURIComponent(movieId)}`, 'PUT', input) }
  continueWatching(profileId: string, before?: string | null) { return this.request<ContinuePage>(`/profiles/${encodeURIComponent(profileId)}/continue-watching${before ? `?before=${encodeURIComponent(before)}` : ''}`) }
  myList(profileId: string, before?: string | null) {
    const query = new URLSearchParams({ limit: '20' })
    if (before) query.set('before', before)
    return this.request<SavedMoviePage>(`/profiles/${encodeURIComponent(profileId)}/my-list?${query}`)
  }
  saveMovie(profileId: string, movieId: string) { return this.request<void>(`/profiles/${encodeURIComponent(profileId)}/my-list/${encodeURIComponent(movieId)}`, 'PUT') }
  removeMovie(profileId: string, movieId: string) { return this.request<void>(`/profiles/${encodeURIComponent(profileId)}/my-list/${encodeURIComponent(movieId)}`, 'DELETE') }
  mediaUpload(movieId: string, bytes: number, kind: MediaKind = 'FULL') { return this.request<UploadGrant>('/admin/media/uploads', 'POST', { movieId, bytes, contentType: 'video/mp4', ...(kind === 'FULL' ? {} : { kind }) }) }
  mediaAsset(id: string) { return this.request<MediaAsset>(`/admin/media/assets/${encodeURIComponent(id)}`) }
  mediaComplete(id: string) { return this.request<MediaAsset>(`/admin/media/assets/${encodeURIComponent(id)}/complete`, 'POST') }
  mediaPreview(id: string) { return this.request<MediaPreviewGrant>(`/admin/media/assets/${encodeURIComponent(id)}/preview`, 'POST') }
  billingPlans() { return this.request<BillingPlan>('/billing/plans') }
  billingCheckout() { return this.request<{ url: string; sandbox: boolean }>('/billing/checkout', 'POST') }
  billingSubscription() { return this.request<BillingSubscription>('/billing/subscription') }
  billingCancel() { return this.request<{ message: string }>('/billing/subscription/cancel', 'POST') }
  createProfile(name: string) { return this.request<Profile>('/profiles', 'POST', { name }) }
  renameProfile(id: string, name: string) { return this.request<Profile>(`/profiles/${encodeURIComponent(id)}`, 'PATCH', { name }) }
  deleteProfile(id: string) { return this.request<void>(`/profiles/${encodeURIComponent(id)}`, 'DELETE') }
}

export const identity = new IdentityClient()
