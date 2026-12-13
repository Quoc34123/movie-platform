/** Responsive thresholds in px. CSS variables cannot be used in media queries. */
export const breakpoints = { mobile: 480, tablet: 768, desktop: 1024, wide: 1440 } as const
export const mediaQueries = Object.fromEntries(Object.entries(breakpoints).map(([key, value]) => [key, `(min-width: ${value}px)`])) as Record<keyof typeof breakpoints, string>
export type Tone = 'neutral' | 'success' | 'warning' | 'error'
export type Size = 'sm' | 'md' | 'lg'
