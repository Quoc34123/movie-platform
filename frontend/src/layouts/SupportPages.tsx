import s from './Layouts.module.css'
export function SupportPage({ kind }: { kind: 'social' }) {
  if (kind === 'social') return <main className={s.info}><h1>Find Movie Platform</h1><p>Official social accounts have not been configured. Follow development in the project repository.</p><a href="https://github.com/Quoc34123/movie-platform" target="_blank" rel="noreferrer">Movie Platform on GitHub</a></main>
}
