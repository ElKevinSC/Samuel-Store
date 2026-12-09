// Movimientos de saldo del admin: por día, con filtros, búsqueda y totales.
import { useMemo, useState } from 'react'
import { money } from '@/data/catalog'
import { gtDate, todayGT, addDays } from '@/lib/dates'
import type { WalletMovement } from './wallet'

type Filter = 'todos' | 'recargas' | 'compras' | 'devoluciones' | 'quitado'

/** Qué fue cada movimiento, en palabras simples. */
function kindOf(m: WalletMovement): { icon: string; label: string; group: Filter } {
  if (m.kind === 'topup' || (m.kind === 'adjust' && m.amount > 0)) return { icon: '💰', label: 'Recarga', group: 'recargas' }
  if (m.kind === 'adjust') return { icon: '➖', label: 'Saldo quitado', group: 'quitado' }
  if (m.kind === 'purchase') return { icon: '🛒', label: 'Compra', group: 'compras' }
  if (m.kind === 'renewal') return { icon: '🔄', label: 'Renovación', group: 'compras' }
  return { icon: '↩️', label: /descuento/i.test(m.note ?? '') ? 'Descuento' : 'Devolución', group: 'devoluciones' }
}

/** La nota, sin repetir lo obvio. Un número solo es la referencia del banco. */
function noteOf(m: WalletMovement): string {
  const n = (m.note ?? '').trim()
  if (!n || /^compra con saldo$/i.test(n) || /^renovación de \d+ cuenta/i.test(n)) return ''
  if (/^\d{5,}$/.test(n)) return `Ref. banco ${n}`
  if (/^descuento en pedido /i.test(n)) return n.replace(/^descuento en pedido /i, 'Pedido ')
  return n
}

function dayTitle(day: string): string {
  const today = todayGT()
  if (day === today) return 'Hoy'
  if (day === addDays(today, -1)) return 'Ayer'
  const t = new Date(`${day}T12:00:00`).toLocaleDateString('es-GT', { weekday: 'long', day: 'numeric', month: 'long' })
  return t.charAt(0).toUpperCase() + t.slice(1)
}

const time = (iso: string) => new Date(iso).toLocaleTimeString('es-GT', { timeZone: 'America/Guatemala', hour: 'numeric', minute: '2-digit' })
const norm = (v: string) => v.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const PAGE = 40

/** own: la vista del propio cliente o revendedor (sin nombres ni buscador). */
export function MovementsList({ movements, nameOf = () => '', isRes = () => false, own = false }: { movements: WalletMovement[]; nameOf?: (id: string) => string; isRes?: (id: string) => boolean; own?: boolean }) {
  const [filter, setFilter] = useState<Filter>('todos')
  const [term, setTerm] = useState('')
  const [limit, setLimit] = useState(PAGE)

  const list = useMemo(() => movements.filter(m =>
    (filter === 'todos' || kindOf(m).group === filter) && (!term.trim() || norm(nameOf(m.user_id)).includes(norm(term.trim())))), [movements, filter, term, nameOf])

  const days = useMemo(() => {
    const out: { day: string; rows: WalletMovement[]; inn: number; out: number }[] = []
    for (const m of list.slice(0, limit)) {
      const day = gtDate(m.created_at)
      let g = out[out.length - 1]
      if (!g || g.day !== day) { g = { day, rows: [], inn: 0, out: 0 }; out.push(g) }
      g.rows.push(m)
      const k = kindOf(m).group
      if (k === 'recargas') g.inn += m.amount
      if (k === 'compras') g.out += -m.amount
    }
    return out
  }, [list, limit])

  // Resumen para el cliente: este mes y en total (gastado = compras − devoluciones).
  const summary = useMemo(() => {
    const month = todayGT().slice(0, 7)
    const z = () => ({ inn: 0, out: 0 })
    const r = { month: z(), all: z() }
    for (const m of movements) {
      const g = kindOf(m).group
      const add = (t: { inn: number; out: number }) => {
        if (g === 'recargas') t.inn += m.amount
        else if (g === 'compras') t.out += -m.amount
        else if (g === 'devoluciones') t.out -= m.amount
      }
      add(r.all)
      if (gtDate(m.created_at).slice(0, 7) === month) add(r.month)
    }
    return r
  }, [movements])

  const chips: [Filter, string][] = own
    ? [['todos', 'Todos'], ['recargas', '💰 Recargas'], ['compras', '🛒 Compras'], ['devoluciones', '↩️ Devoluciones']]
    : [['todos', 'Todos'], ['recargas', '💰 Recargas'], ['compras', '🛒 Compras'], ['devoluciones', '↩️ Devoluciones'], ['quitado', '➖ Quitado']]

  return (
    <div className="mov-list">
      {own && (
        <div className="kpi-grid">
          <div><span>Recargado este mes</span><strong style={{ color: '#25d366' }}>{money(summary.month.inn)}</strong></div>
          <div><span>Gastado este mes</span><strong style={{ color: '#ff8f8f' }}>{money(Math.max(0, summary.month.out))}</strong></div>
          <div><span>Total recargado</span><strong>{money(summary.all.inn)}</strong></div>
          <div><span>Total gastado</span><strong>{money(Math.max(0, summary.all.out))}</strong></div>
        </div>
      )}
      {!own && <input className="search-input" aria-label="Buscar movimientos por nombre" placeholder="🔍 Buscar por nombre" value={term} onChange={e => { setTerm(e.target.value); setLimit(PAGE) }} />}
      <div className="chip-row" role="tablist" aria-label="Tipo de movimiento">
        {chips.map(([k, t]) => (
          <button key={k} type="button" role="tab" aria-selected={filter === k} className={filter === k ? 'chip on' : 'chip'} onClick={() => { setFilter(k); setLimit(PAGE) }}>{t}</button>
        ))}
      </div>
      {days.map(g => (
        <div key={g.day} className="mov-day">
          <div className="mov-day-head">
            <strong>{dayTitle(g.day)}</strong>
            {<span>{g.inn > 0 && <em style={{ color: '#25d366' }}>+{money(g.inn)} recargado</em>}{g.inn > 0 && g.out > 0 && ' · '}{g.out > 0 && <em style={{ color: '#ff8f8f' }}>{money(g.out)} gastado</em>}</span>}
          </div>
          {g.rows.map(m => {
            const k = kindOf(m)
            const note = noteOf(m)
            return (
              <div key={m.id} className="mov-row">
                <span className="mov-icon" aria-hidden="true">{k.icon}</span>
                <div className="mov-main">
                  {own ? (
                    <>
                      <strong>{k.label}</strong>
                      <small>{time(m.created_at)}{note ? ` · ${note}` : ''}</small>
                    </>
                  ) : (
                    <>
                      <strong>{nameOf(m.user_id)} <span className={isRes(m.user_id) ? 'mov-tag res' : 'mov-tag'}>{isRes(m.user_id) ? 'R' : 'C'}</span></strong>
                      <small>{k.label} · {time(m.created_at)}{note ? ` · ${note}` : ''}</small>
                    </>
                  )}
                </div>
                <div className="mov-amount">
                  <strong style={{ color: m.amount > 0 ? '#25d366' : '#ff8f8f' }}>{m.amount > 0 ? '+' : '−'}{money(Math.abs(m.amount))}</strong>
                  <small>Saldo {money(m.balance_after)}</small>
                </div>
              </div>
            )
          })}
        </div>
      ))}
      {list.length === 0 && <p>Sin movimientos{term || filter !== 'todos' ? ' con ese filtro' : ''}.</p>}
      {list.length > limit && <button type="button" className="button secondary small" onClick={() => setLimit(l => l + PAGE)}>Ver más ({list.length - limit})</button>}
    </div>
  )
}
