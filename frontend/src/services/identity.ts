import type { BillingPlan, BillingSubscription, PaymentReceipt } from './billing'
import type { MediaAsset, UploadGrant, MediaPreviewGrant, MediaKind, MediaQuery, MediaPage } from './media'
import type { MultipartGrant } from './multipart'
import type { SavedMoviePage, WatchProgress, ProgressInput, ContinuePage } from './activity'
import type { PlaybackSession, PlaybackMode } from './playback'
import type { AdminMovie, MovieInput, SeasonInput, EpisodeInput } from './admin'
import type { Episode, EpisodeContext, Season, SeriesSeasons, SeriesResume } from './series'
import type { Genre, Page } from './catalog'
import type { TmdbPage, TmdbPreview, TmdbSeriesPreview, TmdbSeriesImportStatus } from './tmdb'
import type { AdminUserQuery, AdminUserPage, AdminUserDetail, GenreUsage } from './administration'
import { billingQuery, type AdminPlanCatalog, type AdminBillingQuery, type SubscriptionRow, type CheckoutRow, type BillingPage, type BillingAnalytics } from './adminBilling'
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
const publicAuthPaths = new Set([
  '/auth/register', '/auth/login', '/auth/refresh', '/auth/logout',
  '/auth/verification/resend', '/auth/verification/confirm',
  '/auth/password/forgot', '/auth/password/reset',
])

export class ApiError extends Error {
  readonly status: number
  constructor(status: number, message: string) { super(message); this.status = status }
}

export class IdentityClient {
  tmdbSearch(q: string, page: number, signal?: AbortSignal) { return this.request<TmdbPage>(`/admin/tmdb/movies?${new URLSearchParams({ q, page: String(page) })}`, 'GET', undefined, true, signal) }
  tmdbMovie(id: number, signal?: AbortSignal) { return this.request<TmdbPreview>(`/admin/tmdb/movies/${id}`, 'GET', undefined, true, signal) }
  tmdbImport(id: number) { return this.request<AdminMovie>(`/admin/tmdb/movies/${id}/import`, 'POST', undefined, false) }
  tmdbSeriesSearch(q: string, page: number, signal?: AbortSignal) { return this.request<TmdbPage>(`/admin/tmdb/series?${new URLSearchParams({ q, page: String(page) })}`, 'GET', undefined, true, signal) }
  tmdbSeries(id: number, signal?: AbortSignal) { return this.request<TmdbSeriesPreview>(`/admin/tmdb/series/${id}`, 'GET', undefined, true, signal) }
  tmdbSeriesImport(id: number) { return this.request<TmdbSeriesImportStatus>(`/admin/tmdb/series/${id}/import`, 'POST', undefined, false) }
  tmdbSeriesImportStatus(jobId: string, signal?: AbortSignal) { return this.request<TmdbSeriesImportStatus>(`/admin/tmdb/series/imports/${encodeURIComponent(jobId)}`, 'GET', undefined, true, signal) }
  #access: string | null = null
  #csrf: CsrfGrant | null = null
  #csrfPending: Promise<CsrfGrant> | null = null
  #refreshPending: Promise<void> | null = null

  private readonly fetcher: typeof fetch
  constructor(fetcher: typeof fetch = fetch) {
    // Browser fetch rejects an IdentityClient receiver ("Illegal invocation").
    this.fetcher = (...args) => fetcher(...args)
  }

  hasAccess() { return this.#access !== null }
  adminBillingPlans(signal?: AbortSignal) { return this.request<AdminPlanCatalog>('/admin/billing/plans', 'GET', undefined, true, signal) }
  adminSubscriptions(query: AdminBillingQuery, signal?: AbortSignal) { return this.request<BillingPage<SubscriptionRow>>(`/admin/billing/subscriptions?${billingQuery(query)}`, 'GET', undefined, true, signal) }
  adminSubscription(id: string, signal?: AbortSignal) { return this.request<SubscriptionRow>(`/admin/billing/subscriptions/${encodeURIComponent(id)}`, 'GET', undefined, true, signal) }
  adminCheckouts(query: AdminBillingQuery, signal?: AbortSignal) { return this.request<BillingPage<CheckoutRow>>(`/admin/billing/checkouts?${billingQuery(query)}`, 'GET', undefined, true, signal) }
  adminCheckout(id: string, signal?: AbortSignal) { return this.request<CheckoutRow>(`/admin/billing/checkouts/${encodeURIComponent(id)}`, 'GET', undefined, true, signal) }
  adminBillingAnalytics(query: AdminBillingQuery, signal?: AbortSignal) { return this.request<BillingAnalytics>(`/admin/billing/analytics?${billingQuery(query)}`, 'GET', undefined, true, signal) }
  adminMovies(before?: string | null, signal?: AbortSignal, contentType?: 'MOVIE' | 'SERIES') { return this.request<Page<AdminMovie>>(`/admin/movies?limit=50${before ? `&before=${encodeURIComponent(before)}` : ''}${contentType ? `&contentType=${contentType}` : ''}`, 'GET', undefined, true, signal) }
  adminGenres(after?: string | null, signal?: AbortSignal) { return this.request<Page<Genre>>(`/admin/genres?limit=50${after ? `&after=${encodeURIComponent(after)}` : ''}`, 'GET', undefined, true, signal) }
  adminGenrePage(after?: string | null, signal?: AbortSignal) { return this.request<Page<Genre>>(`/admin/genres?limit=20${after ? `&after=${encodeURIComponent(after)}` : ''}`, 'GET', undefined, true, signal) }
  adminGenreUsage(id: string, signal?: AbortSignal) { return this.request<GenreUsage>(`/admin/genres/${encodeURIComponent(id)}/usage`, 'GET', undefined, true, signal) }
  adminCreateGenre(input: { name: string }) { return this.request<Genre>('/admin/genres', 'POST', input, false) }
  adminRenameGenre(id: string, input: { name: string }) { return this.request<Genre>(`/admin/genres/${encodeURIComponent(id)}`, 'PUT', input, false) }
  adminDeleteGenre(id: string) { return this.request<void>(`/admin/genres/${encodeURIComponent(id)}`, 'DELETE', undefined, false) }
  adminUsers(query: AdminUserQuery, signal?: AbortSignal) { const params = new URLSearchParams(); for (const [key, value] of Object.entries(query)) if (value !== undefined && value !== '') params.set(key, String(value)); return this.request<AdminUserPage>(`/admin/users?${params}`, 'GET', undefined, true, signal) }
  adminUser(id: string, signal?: AbortSignal) { return this.request<AdminUserDetail>(`/admin/users/${encodeURIComponent(id)}`, 'GET', undefined, true, signal) }
  adminMovie(id: string, signal?: AbortSignal) { return this.request<AdminMovie>(`/admin/movies/${encodeURIComponent(id)}`, 'GET', undefined, true, signal) }
  adminSeasons(seriesId: string, signal?: AbortSignal) { return this.request<SeriesSeasons>(`/admin/movies/${encodeURIComponent(seriesId)}/seasons`, 'GET', undefined, true, signal) }
  adminEpisodeContext(id: string, signal?: AbortSignal) { return this.request<EpisodeContext>(`/admin/movies/${encodeURIComponent(id)}/episode-context`, 'GET', undefined, true, signal) }
  adminCreateSeason(seriesId: string, input: SeasonInput) { return this.request<Season>(`/admin/movies/${encodeURIComponent(seriesId)}/seasons`, 'POST', input, false) }
  adminReplaceSeason(id: string, input: SeasonInput) { return this.request<Season>(`/admin/seasons/${encodeURIComponent(id)}`, 'PUT', input, false) }
  adminDeleteSeason(id: string) { return this.request<void>(`/admin/seasons/${encodeURIComponent(id)}`, 'DELETE', undefined, false) }
  adminCreateEpisode(seasonId: string, input: EpisodeInput) { return this.request<Episode>(`/admin/seasons/${encodeURIComponent(seasonId)}/episodes`, 'POST', input, false) }
  adminReplaceEpisode(id: string, input: EpisodeInput) { return this.request<Episode>(`/admin/episodes/${encodeURIComponent(id)}`, 'PUT', input, false) }
  adminDeleteEpisode(id: string) { return this.request<void>(`/admin/episodes/${encodeURIComponent(id)}`, 'DELETE', undefined, false) }
  adminCreateMovie(input: MovieInput) { return this.request<AdminMovie>('/admin/movies', 'POST', input, false) }
  adminReplaceMovie(id: string, input: MovieInput) { return this.request<AdminMovie>(`/admin/movies/${encodeURIComponent(id)}`, 'PUT', input, false) }
  adminDeleteMovie(id: string) { return this.request<void>(`/admin/movies/${encodeURIComponent(id)}`, 'DELETE', undefined, false) }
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

  private async request<T>(path: string, method: Method = 'GET', body?: object, retry = true, signal?: AbortSignal): Promise<T> {
    signal?.throwIfAborted()
    const sentAccess = this.#access
    const headers: Record<string, string> = {}
    if (body) headers['Content-Type'] = 'application/json'
    // These endpoints authenticate using cookies, credentials or an email token.
    // An expired bearer would be rejected before their public controller runs.
    if (this.#access && !publicAuthPaths.has(path)) headers.Authorization = `Bearer ${this.#access}`
    if (method !== 'GET') {
      const csrf = await this.csrf()
      headers[csrf.headerName] = csrf.token
    }
    const response = await this.fetcher(`/api/v1${path}`, {
      method, headers, credentials: 'same-origin', cache: 'no-store', signal,
      ...(body ? { body: JSON.stringify(body) } : {}),
    })
    const protectedRoute = path === '/auth/me' || path === '/auth/logout-all' || path.startsWith('/profiles') || path.startsWith('/billing/') || path.startsWith('/admin/') || path.startsWith('/playback/')
    if (response.status === 401 && retry && this.#access && protectedRoute) {
      // Another protected read may already have replaced the expired token.
      if (this.#access === sentAccess) await this.refresh()
      return this.request<T>(path, method, body, false, signal)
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
  refresh(): Promise<void> {
    if (this.#refreshPending) return this.#refreshPending
    // Refresh cookies rotate: concurrent consumers must share the same request.
    const pending = this.request<AccessGrant>('/auth/refresh', 'POST', undefined, false)
      .then(grant => { this.#access = grant.accessToken })
      .catch(error => { this.clear(); throw error })
      .finally(() => { if (this.#refreshPending === pending) this.#refreshPending = null })
    this.#refreshPending = pending
    return pending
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
  async changePassword(currentPassword: string, newPassword: string) {
    // Never replay a credential change after an ambiguous response.
    const access = this.#access
    await this.request<void>('/auth/password/change', 'POST', { currentPassword, newPassword }, false)
    if (this.#access === access) this.clear()
  }
  resendVerification(email: string) { return this.request<void>('/auth/verification/resend', 'POST', { email }) }
  forgotPassword(email: string) { return this.request<void>('/auth/password/forgot', 'POST', { email }) }
  confirmEmail(token: string) { return this.request<void>('/auth/verification/confirm', 'POST', { token }) }
  async resetPassword(token: string, password: string) {
    await this.request<void>('/auth/password/reset', 'POST', { token, password })
    this.clear()
  }
  profiles() { return this.request<Profile[]>('/profiles') }
  seriesResume(profileId: string, seriesId: string, signal?: AbortSignal) { return this.request<SeriesResume>(`/profiles/${encodeURIComponent(profileId)}/series/${encodeURIComponent(seriesId)}/resume`, 'GET', undefined, true, signal) }
  startPlayback(profileId: string, movieId: string, mode: PlaybackMode = 'FULL') { return this.request<PlaybackSession>('/playback/sessions', 'POST', { profileId, movieId, ...(mode === 'FULL' ? {} : { mode }) }) }
  renewPlayback(id: string) { return this.request<PlaybackSession>(`/playback/sessions/${encodeURIComponent(id)}/renew`, 'POST') }
  closePlayback(id: string) { return this.request<void>(`/playback/sessions/${encodeURIComponent(id)}`, 'DELETE') }
  watchProgress(profileId: string, movieId: string) { return this.request<WatchProgress>(`/profiles/${encodeURIComponent(profileId)}/watch-progress/${encodeURIComponent(movieId)}`) }
  saveProgress(profileId: string, movieId: string, input: ProgressInput) { return this.request<void>(`/profiles/${encodeURIComponent(profileId)}/watch-progress/${encodeURIComponent(movieId)}`, 'PUT', input) }
  continueWatching(profileId: string, before?: string | null) { return this.request<ContinuePage>(`/profiles/${encodeURIComponent(profileId)}/continue-watching${before ? `?before=${encodeURIComponent(before)}` : ''}`) }
  watchHistory(profileId: string, before?: string | null) { return this.request<ContinuePage>(`/profiles/${encodeURIComponent(profileId)}/watch-history${before ? `?before=${encodeURIComponent(before)}` : ''}`) }
  hideContinueWatching(profileId: string, movieId: string) { return this.request<void>(`/profiles/${encodeURIComponent(profileId)}/continue-watching/${encodeURIComponent(movieId)}`, 'DELETE') }
  removeWatchHistory(profileId: string, movieId: string) { return this.request<void>(`/profiles/${encodeURIComponent(profileId)}/watch-history/${encodeURIComponent(movieId)}`, 'DELETE') }
  clearWatchHistory(profileId: string) { return this.request<void>(`/profiles/${encodeURIComponent(profileId)}/watch-history`, 'DELETE') }
  myList(profileId: string, before?: string | null) {
    const query = new URLSearchParams({ limit: '20' })
    if (before) query.set('before', before)
    return this.request<SavedMoviePage>(`/profiles/${encodeURIComponent(profileId)}/my-list?${query}`)
  }
  saveMovie(profileId: string, movieId: string) { return this.request<void>(`/profiles/${encodeURIComponent(profileId)}/my-list/${encodeURIComponent(movieId)}`, 'PUT') }
  removeMovie(profileId: string, movieId: string) { return this.request<void>(`/profiles/${encodeURIComponent(profileId)}/my-list/${encodeURIComponent(movieId)}`, 'DELETE') }
  mediaAssets(query: MediaQuery, signal?: AbortSignal) { const params = new URLSearchParams(); for (const [key, value] of Object.entries(query)) if (value !== undefined && value !== '') params.set(key, String(value)); return this.request<MediaPage>(`/admin/media/assets?${params}`, 'GET', undefined, true, signal) }
  mediaUpload(movieId: string, bytes: number, kind: MediaKind = 'FULL', fileName?: string) { return this.request<UploadGrant>('/admin/media/uploads', 'POST', { movieId, bytes, contentType: 'video/mp4', ...(kind === 'FULL' ? {} : { kind }), ...(fileName === undefined ? {} : { fileName }) }) }
  mediaMultipartUpload(movieId: string, bytes: number, kind: MediaKind, fileName: string, sourceFingerprint: string, signal?: AbortSignal) { return this.request<MultipartGrant>('/admin/media/uploads/multipart', 'POST', { movieId, bytes, contentType: 'video/mp4', kind, fileName, sourceFingerprint }, true, signal) }
  mediaMultipartSession(id: string, sourceFingerprint: string, signal?: AbortSignal) { return this.request<MultipartGrant>(`/admin/media/assets/${encodeURIComponent(id)}/multipart`, 'POST', { sourceFingerprint }, true, signal) }
  mediaMultipartComplete(id: string) { return this.request<MediaAsset>(`/admin/media/assets/${encodeURIComponent(id)}/multipart/complete`, 'POST') }
  mediaAsset(id: string) { return this.request<MediaAsset>(`/admin/media/assets/${encodeURIComponent(id)}`) }
  mediaComplete(id: string) { return this.request<MediaAsset>(`/admin/media/assets/${encodeURIComponent(id)}/complete`, 'POST') }
  mediaDelete(id: string) { return this.request<MediaAsset>(`/admin/media/assets/${encodeURIComponent(id)}`, 'DELETE') }
  mediaPreview(id: string) { return this.request<MediaPreviewGrant>(`/admin/media/assets/${encodeURIComponent(id)}/preview`, 'POST') }
  billingPlans() { return this.request<BillingPlan>('/billing/plans') }
  billingPaymentStatus() { return this.request<PaymentReceipt>('/billing/checkout/status') }
  billingCheckout() { return this.request<{ url: string; sandbox: boolean }>('/billing/checkout', 'POST') }
  billingSubscription() { return this.request<BillingSubscription>('/billing/subscription') }
  billingCancel() { return this.request<{ message: string }>('/billing/subscription/cancel', 'POST') }
  createProfile(name: string) { return this.request<Profile>('/profiles', 'POST', { name }) }
  renameProfile(id: string, name: string) { return this.request<Profile>(`/profiles/${encodeURIComponent(id)}`, 'PATCH', { name }) }
  deleteProfile(id: string) { return this.request<void>(`/profiles/${encodeURIComponent(id)}`, 'DELETE') }
}

export const identity = new IdentityClient()
