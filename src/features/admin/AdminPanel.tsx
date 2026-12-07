// Panel de administración: menú corto, inicio con lo del día y la sección activa.
import { useMemo, useState } from 'react'
import { summarizeInventory } from '@/features/inventory/inventory'
import { InventoryTab } from '@/features/inventory/InventoryTab'
import { STREAM_TYPE_LABEL } from '@/features/streaming/streaming'
import { AdminWalletTab, useAdminWallet } from '@/features/wallet/AdminWalletTab'
import { money } from '@/data/catalog'
import { todayGT } from '@/lib/dates'
import { useStore } from '@/store/StoreProvider'
import type { AdminTab } from '@/store/types'
import { useProfit } from './profit'
import { BanksTab } from './tabs/BanksTab'
import { ClientsTab } from './tabs/ClientsTab'
import { InvoicesTab } from './tabs/InvoicesTab'
import { PendingOrdersTab } from './tabs/PendingOrdersTab'
import { ProductsTab } from './tabs/ProductsTab'
import { ResellersTab } from './tabs/ResellersTab'
import { SalesTab } from './tabs/SalesTab'
import { SubscriptionsTab } from './tabs/SubscriptionsTab'
import { useAdminData } from './useAdminData'
import { useDeliveryDrafts } from './useDeliveryDrafts'

/** Lo de todos los días. Productos, Bancos y Facturas van dentro de Configuración. */
const MENU: [AdminTab, string][] = [
  ['pedidos', '📥 Pedidos'], ['suscripciones', '🎬 Suscripciones'],
  ['inventario', '🗂️ Inventario'], ['saldo', '💰 Saldo'],
  ['ventas', '📊 Ventas'], ['revendedores', '👥 Revendedores'],
  ['clientes', '👤 Clientes'], ['config', '⚙️ Configuración'],
]
const CONFIG: [AdminTab, string, string][] = [
  ['productos', '📦 Productos', 'Precios, costos y qué pide cada juego'],
  ['bancos', '🏦 Bancos', 'Cuentas para que te depositen'],
  ['facturas', '🧾 Facturas', 'Facturación con la SAT'],
]
const IN_CONFIG = new Set<AdminTab>(['productos', 'bancos', 'facturas'])

export function AdminPanel() {
  const { message, refreshAdmin, inventory, orders, supabase } = useStore()
  const [adminTab, setAdminTab] = useState<AdminTab>('inicio')
  const data = useAdminData()
  const drafts = useDeliveryDrafts()
  const wallet = useAdminWallet()
  const today = todayGT()
  const todayProfit = useProfit(supabase, today, today)

  const lowStock = useMemo(() => summarizeInventory(inventory ?? []).filter(s => s.available <= 2), [inventory])
  const lateOrders = data.pendingOrders.filter(o => Date.now() - new Date(o.created_at).getTime() > 3600000).length
  const soldToday = useMemo(() => orders.filter(o => o.status === 'completed' && new Date(o.completed_at || o.created_at).toLocaleDateString('en-CA', { timeZone: 'America/Guatemala' }) === today)
    .reduce((t, o) => t + Number(o.amount), 0), [orders, today])

  const badge = (id: AdminTab) => {
    const n = id === 'pedidos' ? data.pendingOrders.length : id === 'suscripciones' ? data.toRevoke.length + data.dueSoon.length : id === 'inventario' ? lowStock.length
      : id === 'saldo' ? wallet.pending.length : id === 'revendedores' ? data.pendingResellers.length : 0
    return n > 0 ? ` (${n})` : ''
  }
  const goTo = (id: AdminTab) => {
    setAdminTab(id)
    if (id === 'revendedores' || id === 'clientes' || id === 'saldo') { void refreshAdmin(); void wallet.reload() }
  }
  const active = (id: AdminTab) => adminTab === id || (id === 'config' && IN_CONFIG.has(adminTab))

  return (
    <section className="section wrap" id="admin-panel" style={{ borderTop: '2px solid #00a3ff', marginTop: 50, paddingBottom: 50 }}>
      <h2>Panel de administración</h2>
      <div className="admin-menu">
        {MENU.map(([id, title]) => (
          <button key={id} type="button" onClick={() => goTo(id)} className={active(id) ? 'button' : 'button secondary'}>
            {title}{badge(id)}
          </button>
        ))}
      </div>
      {adminTab !== 'inicio' && (
        <button type="button" className="button secondary small" style={{ marginBottom: 14 }} onClick={() => setAdminTab(IN_CONFIG.has(adminTab) ? 'config' : 'inicio')}>
          ← {IN_CONFIG.has(adminTab) ? 'Volver a Configuración' : 'Volver al inicio'}
        </button>
      )}

      {adminTab === 'inicio' && (
        <div className="admin-form">
          <h3>Hoy</h3>
          <div className="kpi-grid">
            <div><span>Vendido hoy</span><strong>{money(soldToday)}</strong></div>
            <div><span>Ganancia hoy</span><strong style={{ color: '#25d366' }}>{todayProfit.data ? money(todayProfit.data.ganancia) : '—'}</strong></div>
          </div>
          <div style={{ display: 'grid', gap: 8, marginTop: 12 }}>
            {data.pendingOrders.length > 0 && (
              <button type="button" className="button secondary small alert-btn" onClick={() => goTo('pedidos')}>
                📥 {data.pendingOrders.length} pedido{data.pendingOrders.length === 1 ? '' : 's'} esperando{lateOrders > 0 ? ` (${lateOrders} hace más de 1 hora)` : ''}
              </button>
            )}
            {wallet.pending.length > 0 && (
              <button type="button" className="button secondary small alert-btn" onClick={() => goTo('saldo')}>
                💰 {wallet.pending.length} recarga{wallet.pending.length === 1 ? '' : 's'} de saldo por aprobar ({money(wallet.pending.reduce((t, x) => t + x.amount, 0))})
              </button>
            )}
            {data.toRevoke.length > 0 && (
              <button type="button" className="button secondary small alert-btn" onClick={() => goTo('suscripciones')}>
                🔴 {data.toRevoke.length} cuenta{data.toRevoke.length === 1 ? '' : 's'} vencida{data.toRevoke.length === 1 ? '' : 's'}: quitar acceso
              </button>
            )}
            {data.dueSoon.length > 0 && (
              <button type="button" className="button secondary small alert-btn" onClick={() => goTo('suscripciones')}>
                ⏰ {data.dueSoon.length} cuenta{data.dueSoon.length === 1 ? '' : 's'} vence{data.dueSoon.length === 1 ? '' : 'n'} hoy o mañana
              </button>
            )}
            {lowStock.length > 0 && (
              <button type="button" className="button secondary small alert-btn" onClick={() => goTo('inventario')}>
                🗂️ Poco inventario: {lowStock.map(s => `${s.platform} ${STREAM_TYPE_LABEL[s.type].toLowerCase()} (${s.available})`).join(', ')}
              </button>
            )}
            {data.pendingResellers.length > 0 && (
              <button type="button" className="button secondary small alert-btn" onClick={() => goTo('revendedores')}>
                👥 {data.pendingResellers.length} solicitud{data.pendingResellers.length === 1 ? '' : 'es'} de revendedor nueva{data.pendingResellers.length === 1 ? '' : 's'}
              </button>
            )}
            {data.pendingOrders.length === 0 && wallet.pending.length === 0 && data.toRevoke.length === 0 && data.dueSoon.length === 0 && lowStock.length === 0 && data.pendingResellers.length === 0 && (
              <p style={{ opacity: 0.8 }}>Todo al día. 👌</p>
            )}
          </div>
        </div>
      )}

      {adminTab === 'config' && (
        <div className="admin-form">
          <h3>⚙️ Configuración</h3>
          <div style={{ display: 'grid', gap: 8 }}>
            {CONFIG.map(([id, title, hint]) => (
              <button key={id} type="button" className="button secondary config-btn" onClick={() => setAdminTab(id)}>
                <strong>{title}</strong><span>{hint}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {adminTab === 'pedidos' && <PendingOrdersTab data={data} drafts={drafts} onGoInventory={() => setAdminTab('inventario')} />}
      {adminTab === 'suscripciones' && <SubscriptionsTab data={data} drafts={drafts} />}
      {adminTab === 'inventario' && <InventoryTab data={data} />}
      {adminTab === 'ventas' && <SalesTab data={data} />}
      {adminTab === 'revendedores' && <ResellersTab data={data} wallet={wallet} />}
      {adminTab === 'saldo' && <AdminWalletTab wallet={wallet} />}
      {adminTab === 'clientes' && <ClientsTab data={data} wallet={wallet} />}
      {adminTab === 'productos' && <ProductsTab data={data} />}
      {adminTab === 'bancos' && <BanksTab />}
      {adminTab === 'facturas' && <InvoicesTab />}

      {message && <p role="status" style={{ color: '#00a3ff', marginTop: 12 }}>{message}</p>}
    </section>
  )
}
