// Fila plegable para listas de personas (revendedores y clientes).
import { useState, type ReactNode } from 'react'

export function PeopleRow({ title, right, children }: { title: ReactNode; right: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <div className={open ? 'people-row open' : 'people-row'}>
      <button type="button" className="people-row-head" aria-expanded={open} onClick={() => setOpen(v => !v)}>
        <span className="people-row-title"><span aria-hidden="true">{open ? '▾' : '▸'}</span> {title}</span>
        <span className="people-row-right">{right}</span>
      </button>
      {open && <div className="people-row-body">{children}</div>}
    </div>
  )
}

/** "hoy", "hace 3 días", "nunca". */
export function sinceLabel(iso: string | undefined): string {
  if (!iso) return 'nunca'
  const d = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000)
  return d <= 0 ? 'hoy' : d === 1 ? 'ayer' : `hace ${d} días`
}

export const daysSince = (iso: string | undefined) => (iso ? Math.floor((Date.now() - new Date(iso).getTime()) / 86400000) : Infinity)

/** Coincide con la búsqueda (sin acentos ni mayúsculas). */
export function matches(term: string, ...fields: (string | null | undefined)[]) {
  const n = (v: string) => v.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  const t = n(term.trim())
  return !t || fields.some(f => f && n(f).includes(t))
}
