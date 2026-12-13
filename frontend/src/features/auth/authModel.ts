const authPaths = new Set(['/login', '/register', '/reset', '/verify', '/forgot-password', '/resend-verification'])
const hasControls = (value: string) => Array.from(value).some(char => char.codePointAt(0)! <= 32 || char.codePointAt(0)! === 127)
export function safeDestination(value: unknown): string {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//') || /[\\#]/.test(value) || hasControls(value)) return '/profiles'
  try {
    const decoded = decodeURIComponent(value)
    if (decoded.includes('\\') || hasControls(decoded) || decoded.startsWith('//') || decoded.includes('://')) return '/profiles'
    const url = new URL(value, 'https://movie.invalid')
    if (url.origin !== 'https://movie.invalid' || authPaths.has(decodeURIComponent(url.pathname).toLowerCase().replace(/\/+$/, ''))) return '/profiles'
    return url.pathname + url.search
  } catch { return '/profiles' }
}
export function passwordError(value: string): string {
  if (Array.from(value).length < 12) return 'Use at least 12 characters.'
  if (value.length > 72 || new TextEncoder().encode(value).length > 72) return 'Use no more than 72 UTF-8 bytes (some characters use more than one byte).'
  if (/\0|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u.test(value)) return 'Remove invalid characters from your password.'
  return ''
}
export function nameError(value: string): string {
  return !value.trim() || Array.from(value.trim()).length > 50 || Array.from(value).some(char => { const code = char.codePointAt(0)!; return code < 32 || (code >= 127 && code <= 159) }) ? 'Enter a name of 1 to 50 characters.' : ''
}
