import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowUpRight, BookOpen, CreditCard, Play, Shield, User } from 'lucide-react'
import { Accordion, Button, EmptyState, Input } from '../../ui'
import { helpCategories, searchTopics, type HelpCategory } from './helpTopics'
import s from './Support.module.css'

export function HelpPage({ faq = false }: { faq?: boolean }) {
  const [params, setParams] = useSearchParams()
  const query = params.get('q') || ''
  const rawCategory = params.get('category')
  const category: HelpCategory = helpCategories.find(item => item === rawCategory) || 'All topics'
  const [copied, setCopied] = useState(false)
  const [copyError, setCopyError] = useState(false)
  const topics = searchTopics(query, category)
  function change(key: string, value: string) { const next = new URLSearchParams(params); if (value) next.set(key, value); else next.delete(key); setParams(next, { replace: true }) }
  const icons = [BookOpen, User, CreditCard, Play, Shield]
  return <main tabIndex={-1} className={s.page}>
    <header className={s.hero}><span className={s.eyebrow}>MOVIE PLATFORM / SUPPORT</span><h1>{faq ? 'Good questions. Clear answers.' : 'Back to a great movie.'}</h1><p>Account, membership and playback help. Find your next step here.</p><div className={s.search}><Input label="Search help topics" type="search" placeholder="Try verification, payment or playback" value={query} maxLength={200} onChange={event => change('q', event.target.value)} /></div></header>
    <nav className={s.categories} aria-label="Help categories">{helpCategories.map((item, index) => { const Icon = icons[index]; return <button key={item} type="button" aria-pressed={category === item} onClick={() => change('category', item === 'All topics' ? '' : item)}><Icon size={20} aria-hidden="true" />{item}</button> })}</nav>
    <div className={s.columns}><section aria-labelledby="answers"><div className={s.sectionHeading}><h2 id="answers">{faq ? 'Frequently asked questions' : 'Find an answer'}</h2><span role="status">{topics.length} topics</span></div>{topics.length ? <Accordion items={topics.map(topic => ({ id: topic.id, title: topic.title, content: <><p>{topic.answer}</p><Link className={s.textLink} to={topic.link}>{topic.action} <ArrowUpRight size={16} aria-hidden="true" /></Link></> }))} /> : <EmptyState title="No matching answers" description="Try a shorter search or another topic." action={<Button variant="secondary" onClick={() => setParams({}, { replace: true })}>Clear search and filters</Button>} />}</section>
    <aside className={s.card} id="contact" tabIndex={-1}><span className={s.eyebrow}>NEED A HAND?</span><h2>Contact & feedback</h2><p>A private support email or chat channel has not been configured. Contact the operator who provided this deployment for account, payment or data questions.</p><p>For reproducible software issues, the project has a public development channel. Do not post passwords, tokens, payment details or personal information.</p><a className={s.textLink} href="https://github.com/Quoc34123/movie-platform/issues" target="_blank" rel="noreferrer">Public project issues <ArrowUpRight size={16} aria-hidden="true" /></a><Button variant="secondary" onClick={async () => { setCopyError(false); try { await navigator.clipboard.writeText(`Movie Platform issue\nPage: ${window.location.origin}${window.location.pathname}\nWhat happened:\nSteps to reproduce:\nExpected result:`); setCopied(true) } catch { setCopied(false); setCopyError(true) } }}>Copy issue template</Button><p role="status">{copyError ? 'Clipboard unavailable. Write the page, steps and expected result in your report.' : copied ? 'Template copied. Remove personal information before posting.' : 'Include the page, what happened and steps to reproduce.'}</p><Link to={faq ? '/help' : '/faq'}>{faq ? 'Help center' : 'Browse all FAQs'}</Link></aside></div>
  </main>
}
