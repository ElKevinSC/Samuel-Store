// Clientes (no revendedores): buscar, ordenar y abrir uno por uno.
import { useMemo, useState } from 'react'
import { money } from '@/data/catalog'
import { useStore } from '@/store/StoreProvider'
import type { AdminWallet } from '@/features/wallet/AdminWalletTab'
import type { AdminData } from '../useAdminData'
import { PeopleRow, daysSince, matches, sinceLabel } from './PeopleRow'

type Sort = 'mas' | 'menos' | 'recientes' | 'inactivos'
const INACTIVE_DAYS = 30
const PAGE = 30

export function ClientsTab({ data, wallet }: { data: AdminData; wallet: AdminWallet }) {
  const { profiles, setHistoryUser, setModal, refreshAdmin } = useStore()
  const { userStats, activeSubsByUser } = data
  const [term, setTerm] = useState('')
  const [sort, setSort] = useState<Sort>('mas')
  const [limit, setLimit] = useState(PAGE)
  const balance = useMemo(() => new Map(wallet.wallets.map(w => [w.user_id, w.balance])), [wallet.wallets])
  const stat = (id: string) => userStats.get(id) ?? { total: 0, count: 0, last: '', month: 0, prev: 0 }

  const clients = useMemo(() => profiles.filter(p => p.role !== 'admin' && p.role !== 'reseller'), [profiles])
  const list = useMemo(() => {
    let l = clients.filter(c => matches(term, c.full_name, wallet.emails[c.id]))
    if (sort === 'inactivos') l = l.filter(c => stat(c.id).count > 0 && daysSince(stat(c.id).last) > INACTIVE_DAYS)
    return l.sort((a, b) => {
      const A = stat(a.id), B = stat(b.id)
      if (sort === 'menos') return A.total - B.total
      if (sort === 'recientes') return (B.last || '').localeCompare(A.last || '')
      if (sort === 'inactivos') return daysSince(B.last) - daysSince(A.last)
      return B.total - A.total || B.count - A.count
    })
  }, [clients, term, sort, userStats, wallet.emails]) // eslint-disable-line react-hooks/exhaustive-deps

  const buyers = clients.filter(c => stat(c.id).count > 0).length

  return (
    <div className="admin-form" style={{ marginTop: 20 }}>
      <h3>👤 Clientes ({clients.length})</h3>
      <p style={{ fontSize: 13, opacity: 0.8, margin: '0 0 8px' }}>{buyers} han comprado al menos una vez.</p>
      <input className="search-input" aria-label="Buscar cliente" placeholder="🔍 Buscar por nombre o correo" value={term} onChange={e => { setTerm(e.target.value); setLimit(PAGE) }} />
      <div className="chip-row" role="tablist" aria-label="Ordenar clientes">
        {([['mas', 'Más compran'], ['menos', 'Menos compran'], ['recientes', 'Compraron hace poco'], ['inactivos', `Sin comprar +${INACTIVE_DAYS} días`]] as [Sort, string][]).map(([k, t]) => (
          <button key={k} type="button" role="tab" aria-selected={sort === k} className={sort === k ? 'chip on' : 'chip'} onClick={() => { setSort(k); setLimit(PAGE) }}>{t}</button>
        ))}
      </div>
      {list.slice(0, limit).map(c => {
        const s = stat(c.id)
        return (
          <PeopleRow key={c.id} title={c.full_name || 'Sin nombre'} right={<>{money(s.total)} <small style={{ opacity: 0.7 }}>· {s.count} ped.</small></>}>
            <div className="facts">
              <span>Total comprado</span><strong>{money(s.total)}</strong>
              <span>Pedidos completados</span><strong>{s.count}</strong>
              <span>Este mes</span><strong>{money(s.month)}</strong>
              <span>Último pedido</span><strong>{sinceLabel(s.last)}</strong>
              <span>Cuentas activas</span><strong>{activeSubsByUser.get(c.id) ?? 0}</strong>
              <span>Saldo</span><strong>{balance.has(c.id) ? money(balance.get(c.id) ?? 0) : '—'}</strong>
              {wallet.emails[c.id] && <><span>Correo</span><strong style={{ wordBreak: 'break-all' }}>{wallet.emails[c.id]}</strong></>}
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button className="button secondary small" onClick={() => { setHistoryUser(c.id); setModal('user_orders') }}>Ver pedidos</button>
            </div>
          </PeopleRow>
        )
      })}
      {list.length === 0 && <p>{clients.length ? 'Nadie coincide con la búsqueda.' : 'Aún no hay clientes.'}</p>}
      {list.length > limit && <button type="button" className="button secondary small" onClick={() => setLimit(l => l + PAGE)}>Ver más ({list.length - limit})</button>}
      <button type="button" className="button secondary small" style={{ marginTop: 8 }} onClick={() => { void refreshAdmin(); void wallet.reload() }}>↻ Actualizar</button>
    </div>
  )
}
