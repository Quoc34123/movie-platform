export const beforeApplicationNavigation = 'movie:before-navigation'

/** Programmatic global actions must give active forms a chance to keep their draft. */
export function requestApplicationNavigation(proceed: () => void) {
  const event = new CustomEvent<() => void>(beforeApplicationNavigation, { cancelable: true, detail: proceed })
  if (window.dispatchEvent(event)) proceed()
}
