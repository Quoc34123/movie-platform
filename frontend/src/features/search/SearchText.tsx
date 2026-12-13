import { matchParts } from './searchModel'
import s from './Search.module.css'
export function Highlight({ text, query }: { text: string; query: string }) { return <>{matchParts(text, query).map((part, index) => part.match ? <mark className={s.match} key={index}>{part.text}</mark> : part.text)}</> }
