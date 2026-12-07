// Revendedores: solicitudes arriba; la lista se busca, se ordena y se abre uno por uno.
import { useMemo, useState } from 'react'
import { money } from '@/data/catalog'
import { waLinkTo } from '@/lib/whatsapp'
import { RESELLER_MIN } from '@/store/constants'
import { useStore } from '@/store/StoreProvider'
import type { Profile } from '@/store/types'
import type { AdminWallet } from '@/features/wallet/AdminWalletTab'
import type { AdminData } from '../useAdminData'
import { PeopleRow, daysSince, matches, sinceLabel } from './PeopleRow'

type Sort = 'mas' | 'menos' | 'nocumplen' | 'inactivos'
const INACTIVE_DAYS = 14
const PAGE = 30

export function ResellersTab({ data, wallet }: { data: AdminData; wallet: AdminWallet }) {
  const { supabase, isAdmin, setMessage, refreshAdmin, setHistoryUser, setModal } = useStore()
  const { resellers, pendingResellers, userStats, activeSubsByUser } = data
  const [term, setTerm] = useState('')
  const [sort, setSort] = useState<Sort>('mas')
  const [limit, setLimit] = useState(PAGE)
  const balance = useMemo(() => new Map(wallet.wallets.map(w => [w.user_id, w.balance])), [wallet.wallets])

  async function approveReseller(id: string, status: 'approved' | 'rejected') {
    if (!isAdmin) return
    const { error } = await supabase.from('profiles').update({
      role: status === 'approved' ? 'reseller' : 'customer',
      application_status: status,
    }).eq('id', id)
    if (error) setMessage(`No se pudo actualizar la solicitud: ${error.message}`)
    else await refreshAdmin()
  }

  async function removeReseller(r: Profile) {
    if (!window.confirm(`¿Quitar a ${r.full_name || 'este usuario'} del programa de revendedores? Volverá a precios de cliente.`)) return
    await approveReseller(r.id, 'rejected')
  }

  const stat = (id: string) => userStats.get(id) ?? { total: 0, count: 0, last: '', month: 0, prev: 0 }
  const list = useMemo(() => {
    let l = resellers.filter(r => matches(term, r.full_name, wallet.emails[r.id], r.whatsapp))
    if (sort === 'nocumplen') l = l.filter(r => stat(r.id).month < RESELLER_MIN)
    if (sort === 'inactivos') l = l.filter(r => daysSince(stat(r.id).last) > INACTIVE_DAYS)
    return l.sort((a, b) => {
      const A = stat(a.id), B = stat(b.id)
      if (sort === 'menos' || sort === 'nocumplen') return A.month - B.month
      if (sort === 'inactivos') return daysSince(B.last) - daysSince(A.last)
      return B.month - A.month || B.total - A.total
    })
  }, [resellers, term, sort, userStats, wallet.emails]) // eslint-disable-line react-hooks/exhaustive-deps

  const meet = resellers.filter(r => stat(r.id).month >= RESELLER_MIN).length

  return (
    <>
      {pendingResellers.length > 0 && (
        <div className="admin-form" style={{ marginTop: 20, border: '1px solid #00a3ff' }}>
          <h3>🆕 Solicitudes nuevas ({pendingResellers.length})</h3>
          {pendingResellers.map(p => (
            <div key={p.id} className="people-row" style={{ padding: 12 }}>
              <strong>{p.full_name || 'Usuario'}</strong>
              <div className="facts" style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '3px 12px', fontSize: 13, margin: '6px 0' }}>
                <span style={{ opacity: 0.7 }}>Edad</span><strong style={{ textAlign: 'right' }}>{p.age ?? '—'}</strong>
                <span style={{ opacity: 0.7 }}>Ventas estimadas</span><strong style={{ textAlign: 'right' }}>{p.expected_sales != null ? money(Number(p.expected_sales)) : '—'}</strong>
                <span style={{ opacity: 0.7 }}>WhatsApp</span><strong style={{ textAlign: 'right' }}>{p.whatsapp || '—'}</strong>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {p.whatsapp && <a className="button secondary small" href={waLinkTo(p.whatsapp, `Hola ${p.full_name || ''}, te escribimos de Samuel Store por tu solicitud de revendedor.`)} target="_blank" rel="noreferrer">💬 WhatsApp</a>}
                <button className="button secondary small" onClick={() => { void approveReseller(p.id, 'rejected') }}>Rechazar</button>
                <button className="button small" onClick={() => { void approveReseller(p.id, 'approved') }}>Aprobar</button>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="admin-form" style={{ marginTop: 20 }}>
        <h3>👥 Revendedores ({resellers.length})</h3>
        <p style={{ fontSize: 13, opacity: 0.8, margin: '0 0 8px' }}>Meta: {money(RESELLER_MIN)} al mes · {meet} de {resellers.length} la cumplen este mes.</p>
        <input className="search-input" aria-label="Buscar revendedor" placeholder="🔍 Buscar por nombre, correo o WhatsApp" value={term} onChange={e => { setTerm(e.target.value); setLimit(PAGE) }} />
        <div className="chip-row" role="tablist" aria-label="Ordenar revendedores">
          {([['mas', 'Más vendieron'], ['menos', 'Menos vendieron'], ['nocumplen', `No cumplen ${money(RESELLER_MIN)}`], ['inactivos', `Sin comprar +${INACTIVE_DAYS} días`]] as [Sort, string][]).map(([k, t]) => (
            <button key={k} type="button" role="tab" aria-selected={sort === k} className={sort === k ? 'chip on' : 'chip'} onClick={() => { setSort(k); setLimit(PAGE) }}>{t}</button>
          ))}
        </div>
        {list.slice(0, limit).map(r => {
          const s = stat(r.id)
          const ok = s.month >= RESELLER_MIN
          const idle = daysSince(s.last)
          const badge = idle > INACTIVE_DAYS
            ? <span className="mini-badge" style={{ color: '#ff8a8a' }}>{s.last ? `${idle} días sin comprar` : 'Nunca compró'}</span>
            : <span className="mini-badge" style={{ color: ok ? '#25d366' : '#ffb020' }}>{ok ? 'Cumple' : `Faltan ${money(RESELLER_MIN - s.month)}`}</span>
          return (
            <PeopleRow key={r.id} title={r.full_name || 'Revendedor'} right={<>{money(s.month)} {badge}</>}>
              <div className="facts">
                <span>Este mes</span><strong>{money(s.month)}</strong>
                <span>Mes pasado</span><strong>{money(s.prev)} {s.prev >= RESELLER_MIN ? '✅' : ''}</strong>
                <span>Total comprado</span><strong>{money(s.total)} · {s.count} pedidos</strong>
                <span>Última compra</span><strong>{sinceLabel(s.last)}</strong>
                <span>Cuentas activas</span><strong>{activeSubsByUser.get(r.id) ?? 0}</strong>
                <span>Saldo</span><strong>{balance.has(r.id) ? money(balance.get(r.id) ?? 0) : '—'}</strong>
                {wallet.emails[r.id] && <><span>Correo</span><strong style={{ wordBreak: 'break-all' }}>{wallet.emails[r.id]}</strong></>}
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {r.whatsapp && <a className="button secondary small" href={waLinkTo(r.whatsapp, `Hola ${r.full_name || ''}, te escribimos de Samuel Store.`)} target="_blank" rel="noreferrer">💬 WhatsApp</a>}
                <button className="button secondary small" onClick={() => { setHistoryUser(r.id); setModal('user_orders') }}>Ver pedidos</button>
                <button className="button secondary small" onClick={() => { void removeReseller(r) }}>Quitar del programa</button>
              </div>
            </PeopleRow>
          )
        })}
        {list.length === 0 && <p>{resellers.length ? 'Nadie coincide con la búsqueda.' : 'Aún no tienes revendedores.'}</p>}
        {list.length > limit && <button type="button" className="button secondary small" onClick={() => setLimit(l => l + PAGE)}>Ver más ({list.length - limit})</button>}
        <button type="button" className="button secondary small" style={{ marginTop: 8 }} onClick={() => { void refreshAdmin(); void wallet.reload() }}>↻ Actualizar</button>
      </div>
    </>
  )
}
