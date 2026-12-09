// Movimientos de saldo (admin y cliente): por mes, agrupados en días recientes,
// semanas y meses, con filtros y totales.
import { useMemo, useState } from 'react'
import { money } from '@/data/catalog'
import { gtDate, todayGT, addDays, prevMonthKey } from '@/lib/dates'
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

const time = (iso: string) => new Date(iso).toLocaleTimeString('es-GT', { timeZone: 'America/Guatemala', hour: 'numeric', minute: '2-digit' })
const norm = (v: string) => v.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1)
const monthName = (m: string) => cap(new Date(`${m}-15T12:00:00`).toLocaleDateString('es-GT', { month: 'long', year: 'numeric' }))
const daysAgo = (day: string) => Math.round((Date.parse(`${todayGT()}T00:00:00Z`) - Date.parse(`${day}T00:00:00Z`)) / 86400000)

/** Lunes de la semana de un día (AAAA-MM-DD). */
function mondayOf(day: string): string {
  const d = new Date(`${day}T12:00:00Z`)
  return addDays(day, -((d.getUTCDay() + 6) % 7))
}

/**
 * Agrupa: los últimos 3 días (Hoy, Ayer, Antier) por separado; después, por
 * semana (hasta un mes atrás); y lo más viejo, por mes.
 */
function bucketOf(day: string): { key: string; title: string; open: boolean } {
  const ago = daysAgo(day)
  if (ago <= 2) return { key: day, title: ago === 0 ? 'Hoy' : ago === 1 ? 'Ayer' : 'Antier', open: true }
  if (ago <= 31) {
    const mon = mondayOf(day)
    const sun = addDays(mon, 6)
    const [, m1, d1] = mon.split('-').map(Number)
    const [, m2, d2] = sun.split('-').map(Number)
    const mn = (m: number) => new Date(Date.UTC(2026, m - 1, 15)).toLocaleDateString('es-GT', { month: 'short' }).replace('.', '')
    return { key: `w${mon}`, title: m1 === m2 ? `Semana del ${d1} al ${d2} de ${mn(m2)}` : `Semana del ${d1} ${mn(m1)} al ${d2} ${mn(m2)}`, open: false }
  }
  const m = day.slice(0, 7)
  return { key: `m${m}`, title: monthName(m), open: false }
}

type Totals = { inn: number; out: number }
/** Recargado y gastado (gastado = compras y renovaciones − devoluciones y descuentos). */
function addTo(t: Totals, m: WalletMovement) {
  const g = kindOf(m).group
  if (g === 'recargas') t.inn += m.amount
  else if (g === 'compras') t.out += -m.amount
  else if (g === 'devoluciones') t.out -= m.amount
}

/** own: la vista del propio cliente o revendedor (sin nombres ni buscador). */
export function MovementsList({ movements, nameOf = () => '', isRes = () => false, own = false }: { movements: WalletMovement[]; nameOf?: (id: string) => string; isRes?: (id: string) => boolean; own?: boolean }) {
  const [filter, setFilter] = useState<Filter>('todos')
  const [term, setTerm] = useState('')
  const thisMonth = todayGT().slice(0, 7)
  const [period, setPeriod] = useState<string>(thisMonth)
  const [opened, setOpened] = useState<Record<string, boolean>>({})

  // Meses con movimientos, el más reciente primero (siempre incluye este mes).
  const months = useMemo(() => [...new Set([thisMonth, ...movements.map(m => gtDate(m.created_at).slice(0, 7))])].sort().reverse(), [movements, thisMonth])
  const inPeriod = (m: WalletMovement) => period === 'todo' || gtDate(m.created_at).slice(0, 7) === period

  const list = useMemo(() => movements.filter(m => inPeriod(m) &&
    (filter === 'todos' || kindOf(m).group === filter) && (!term.trim() || norm(nameOf(m.user_id)).includes(norm(term.trim())))),
  [movements, filter, term, nameOf, period]) // eslint-disable-line react-hooks/exhaustive-deps

  const totals = useMemo(() => {
    const per: Totals = { inn: 0, out: 0 }
    const all: Totals = { inn: 0, out: 0 }
    for (const m of movements) {
      if (term.trim() && !norm(nameOf(m.user_id)).includes(norm(term.trim()))) continue
      addTo(all, m)
      if (inPeriod(m)) addTo(per, m)
    }
    return { per, all }
  }, [movements, period, term, nameOf]) // eslint-disable-line react-hooks/exhaustive-deps

  const groups = useMemo(() => {
    const out: { key: string; title: string; open: boolean; rows: WalletMovement[]; t: Totals }[] = []
    for (const m of list) {
      const b = bucketOf(gtDate(m.created_at))
      let g = out[out.length - 1]
      if (!g || g.key !== b.key) { g = { ...b, rows: [], t: { inn: 0, out: 0 } }; out.push(g) }
      g.rows.push(m)
      addTo(g.t, m)
    }
    return out
  }, [list])

  const chips: [Filter, string][] = own
    ? [['todos', 'Todos'], ['recargas', '💰 Recargas'], ['compras', '🛒 Compras'], ['devoluciones', '↩️ Devoluciones']]
    : [['todos', 'Todos'], ['recargas', '💰 Recargas'], ['compras', '🛒 Compras'], ['devoluciones', '↩️ Devoluciones'], ['quitado', '➖ Quitado']]
  const periodName = period === 'todo' ? 'en total' : period === thisMonth ? 'este mes' : `en ${monthName(period).toLowerCase()}`
  const totalsLine = (t: Totals) => (
    <span>{t.inn > 0 && <em style={{ color: '#25d366' }}>+{money(t.inn)}</em>}{t.inn > 0 && t.out > 0 && ' · '}{t.out > 0 && <em style={{ color: '#ff8f8f' }}>−{money(t.out)}</em>}</span>
  )

  return (
    <div className="mov-list">
      <label className="mov-period">Ver
        <select aria-label="Periodo" value={period} onChange={e => { setPeriod(e.target.value); setOpened({}) }}>
          {months.map(m => <option key={m} value={m}>{m === thisMonth ? `Este mes (${monthName(m)})` : m === prevMonthKey(thisMonth) ? `Mes pasado (${monthName(m)})` : monthName(m)}</option>)}
          <option value="todo">Todo</option>
        </select>
      </label>
      <div className="kpi-grid">
        <div><span>Recargado {periodName}</span><strong style={{ color: '#25d366' }}>{money(totals.per.inn)}</strong></div>
        <div><span>Gastado {periodName}</span><strong style={{ color: '#ff8f8f' }}>{money(Math.max(0, totals.per.out))}</strong></div>
        {own && period !== 'todo' && <>
          <div><span>Total recargado</span><strong>{money(totals.all.inn)}</strong></div>
          <div><span>Total gastado</span><strong>{money(Math.max(0, totals.all.out))}</strong></div>
        </>}
      </div>
      {!own && <input className="search-input" aria-label="Buscar movimientos por nombre" placeholder="🔍 Buscar por nombre" value={term} onChange={e => setTerm(e.target.value)} />}
      <div className="chip-row" role="tablist" aria-label="Tipo de movimiento">
        {chips.map(([k, t]) => (
          <button key={k} type="button" role="tab" aria-selected={filter === k} className={filter === k ? 'chip on' : 'chip'} onClick={() => setFilter(k)}>{t}</button>
        ))}
      </div>
      {groups.map(g => {
        const open = opened[g.key] ?? g.open
        return (
          <div key={g.key} className="mov-day">
            <button type="button" className="mov-day-head" aria-expanded={open} onClick={() => setOpened(o => ({ ...o, [g.key]: !open }))}>
              <strong>{open ? '▾' : '▸'} {g.title} <small style={{ opacity: 0.6, fontWeight: 400 }}>· {g.rows.length}</small></strong>
              {totalsLine(g.t)}
            </button>
            {open && g.rows.map(m => {
              const k = kindOf(m)
              const note = noteOf(m)
              const day = gtDate(m.created_at)
              const when = g.key === day ? time(m.created_at) : `${Number(day.slice(8))}/${Number(day.slice(5, 7))} · ${time(m.created_at)}`
              return (
                <div key={m.id} className="mov-row">
                  <span className="mov-icon" aria-hidden="true">{k.icon}</span>
                  <div className="mov-main">
                    {own ? (
                      <>
                        <strong>{k.label}</strong>
                        <small>{when}{note ? ` · ${note}` : ''}</small>
                      </>
                    ) : (
                      <>
                        <strong>{nameOf(m.user_id)} <span className={isRes(m.user_id) ? 'mov-tag res' : 'mov-tag'}>{isRes(m.user_id) ? 'R' : 'C'}</span></strong>
                        <small>{k.label} · {when}{note ? ` · ${note}` : ''}</small>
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
        )
      })}
      {list.length === 0 && <p style={{ opacity: 0.75 }}>Sin movimientos {periodName}{term || filter !== 'todos' ? ' con ese filtro' : ''}.</p>}
    </div>
  )
}
