import { useEffect } from 'react'
import { movieUrl, type MovieDetails } from './detailModel'
export function useMovieMetadata(movie: MovieDetails, demo: boolean) {
  useEffect(() => {
    const oldTitle = document.title
    document.title = `${movie.title}${movie.releaseYear ? ` (${movie.releaseYear})` : ''} | Movie Platform${demo ? ' · Preview' : ''}`
    const description = movie.synopsis.slice(0, 160)
    const nodes: { node: HTMLElement; value: string | null; created: boolean; attribute: string }[] = []
    function meta(selector: string, name: string, value: string, property = false) {
      let node = document.head.querySelector<HTMLMetaElement>(selector); const created = !node
      if (!node) { node = document.createElement('meta'); node.setAttribute(property ? 'property' : 'name', name); document.head.append(node) }
      nodes.push({ node, value: node.getAttribute('content'), created, attribute: 'content' }); node.content = value
    }
    meta('meta[name="description"]', 'description', description)
    meta('meta[property="og:title"]', 'og:title', movie.title, true)
    meta('meta[property="og:description"]', 'og:description', description, true)
    meta('meta[property="og:type"]', 'og:type', 'video.movie', true)
    meta('meta[property="og:url"]', 'og:url', movieUrl(movie.id), true)
    if (movie.backdrop || movie.poster) meta('meta[property="og:image"]', 'og:image', new URL(movie.backdrop || movie.poster!, window.location.origin).href, true)
    let canonical = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]'); const created = !canonical
    if (!canonical) { canonical = document.createElement('link'); canonical.rel = 'canonical'; document.head.append(canonical) }
    nodes.push({ node: canonical, value: canonical.getAttribute('href'), created, attribute: 'href' }); canonical.href = movieUrl(movie.id)
    return () => { document.title = oldTitle; for (const { node, value, created, attribute } of nodes) { if (created) node.remove(); else if (value === null) node.removeAttribute(attribute); else node.setAttribute(attribute, value) } }
  }, [movie, demo])
}
