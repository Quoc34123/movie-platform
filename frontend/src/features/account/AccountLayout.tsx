import { useEffect, useRef, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { accountSections, type AccountSection } from './accountSections'
import { Avatar } from '../../ui'
import type { Account } from '../../services/identity'
import s from './Account.module.css'

export function AccountLayout({ account, section, children }: { account: Account; section: AccountSection; children: ReactNode }) {
  const active = accountSections.find(item => item.id === section)!
  const navigation = useRef<HTMLElement>(null)
  useEffect(() => {
    const element = navigation.current
    if (!element) return
    const reveal = () => {
      if (!window.matchMedia?.('(max-width: 760px)').matches) return
      const link = element.querySelector<HTMLElement>('[aria-current="page"]')
      if (link) element.scrollLeft += link.getBoundingClientRect().left - element.getBoundingClientRect().left - (element.clientWidth - link.clientWidth) / 2
    }
    reveal()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(reveal); observer.observe(element)
    return () => observer.disconnect()
  }, [section])
  useEffect(() => { const previous = document.title; document.title = `${active.label} settings | Movie Platform`; return () => { document.title = previous } }, [active.label])
  return <main className={s.page}><header className={s.heading}><span className={s.eyebrow}>YOUR SPACE, YOUR WAY</span><h1>Account</h1><p>A few thoughtful settings. A better movie night.</p></header><div className={s.layout}>
    <aside className={s.sidebar}><div className={s.identity}><Avatar name={account.profiles[0]?.name || account.email} /><div><strong>{account.profiles[0]?.name || 'Your account'}</strong><span>{account.email}</span></div></div><nav ref={navigation} className={s.navigation} aria-label="Account sections">{accountSections.map(item => <Link key={item.id} to={`/account/${item.id}`} aria-current={section === item.id ? 'page' : undefined}><item.icon size={18} aria-hidden="true" /><span>{item.label}</span></Link>)}</nav></aside>
    <div className={s.content}><header className={s.sectionHeading}><h2>{active.label}</h2><p>{active.description}</p></header>{children}</div>
  </div></main>
}
