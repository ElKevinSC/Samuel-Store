import { useState } from 'react'
import { money } from '@/data/catalog'
import { periodRange, useProfit, type Period } from '../profit'
import { downloadCsv } from '@/lib/csv'
import { gtDate, todayGT } from '@/lib/dates'
import { ORDER_STATUS_LABEL } from '@/store/constants'
import { useStore } from '@/store/StoreProvider'
import type { Item } from '@/store/types'
import type { AdminData } from '../useAdminData'

export function SalesTab({ data }: { data: AdminData }) {
  const { orders, supabase } = useStore()
  const { salesStats } = data
  const [period, setPeriod] = useState<Period>('mes')
  const [from, to] = periodRange(period, todayGT())
  const profit = useProfit(supabase, from, to)
  const p = profit.data

  function downloadOrdersCsv() {
    const header = ['Fecha pedido', 'Cliente', 'Estado', 'Sección', 'Plataforma o juego', 'Paquete', 'Cantidad', 'Precio unitario', 'Total línea', 'ID o WhatsApp', 'Referencia NC', 'Fecha depósito', 'Total pedido', 'Perfil', 'Vence', 'Renovación']
    const rows: string[][] = []
    for (const o of orders) {
      const items: (Item | null)[] = o.order_items && o.order_items.length > 0 ? o.order_items : [null]
      for (const it of items) {
        rows.push([
          gtDate(o.created_at),
          o.profiles?.full_name || o.user_id,
          ORDER_STATUS_LABEL[o.status] || o.status,
          it?.category || '',
          it?.game_name || o.products?.game_name || '',
          it?.product_name || o.products?.detail || '',
          String(it?.quantity ?? 1),
          it ? Number(it.unit_price).toFixed(2) : '',
          it ? Number(it.line_total).toFixed(2) : '',
          it?.player_id || o.player_id,
          o.reference_nc,
          o.deposit_date || '',
          Number(o.amount).toFixed(2),
          it?.delivery_profile || '',
          it?.valid_until || '',
          it?.renewal_of ? 'Sí' : '',
        ])
      }
    }
    downloadCsv(`pedidos-samuel-store-${todayGT()}.csv`, [header, ...rows])
  }

  return (
    <div className="admin-form" style={{ marginTop: 20 }}>
      <h3>📊 Ventas y ganancia</h3>
      <div className="chip-row" role="tablist" aria-label="Periodo">
        {([['hoy', 'Hoy'], ['semana', 'Últimos 7 días'], ['mes', 'Este mes'], ['mes_pasado', 'Mes pasado']] as [Period, string][]).map(([k, t]) => (
          <button key={k} type="button" role="tab" aria-selected={period === k} className={period === k ? 'chip on' : 'chip'} onClick={() => setPeriod(k)}>{t}</button>
        ))}
      </div>
      {p ? (
        <>
          <div className="kpi-grid">
            <div><span>Vendido</span><strong>{money(p.ventas)}</strong></div>
            <div><span>Ganancia</span><strong style={{ color: '#25d366' }}>{money(p.ganancia)}</strong></div>
            <div><span>Margen</span><strong>{p.ventas_con_costo > 0 ? `${(p.ganancia / p.ventas_con_costo * 100).toFixed(1)}%` : '—'}</strong></div>
            <div><span>Pedidos</span><strong>{p.pedidos}</strong></div>
          </div>
          {p.lineas_sin_costo > 0 && (
            <p className="warn-line">⚠️ Hay ventas de productos sin costo ({money(p.ventas - p.ventas_con_costo)}): no cuentan en la ganancia. Ponles costo en Configuración → Productos.</p>
          )}
          {p.productos.length > 0 && (
            <div className="profit-list">
              <strong style={{ fontSize: 14 }}>Lo que más ganancia deja</strong>
              {p.productos.slice(0, 8).map(x => (
                <div key={x.nombre} className="profit-row">
                  <span>{x.nombre} <small>· {x.unidades} u · {money(x.ventas)}</small></span>
                  <strong style={{ color: x.ganancia === null ? '#ffb020' : x.ganancia < 0 ? '#ff6b6b' : '#25d366' }}>{x.ganancia === null ? 'sin costo' : money(x.ganancia)}</strong>
                </div>
              ))}
            </div>
          )}
        </>
      ) : (
        <p style={{ fontSize: 13, color: '#ffb020' }}>{profit.loading ? 'Cargando…' : `No se pudo calcular la ganancia: ${profit.error}. ¿Ya corriste los archivos SQL 11 y 16?`}</p>
      )}

      <h4 style={{ margin: '16px 0 6px' }}>Totales</h4>
      <div className="kpi-grid">
        <div><span>Total vendido</span><strong>{money(salesStats.total)}</strong></div>
        <div><span>Este mes</span><strong>{money(salesStats.month)}</strong></div>
        <div><span>Por entregar</span><strong>{money(salesStats.pending)}</strong></div>
        <div><span>Pedidos completados</span><strong>{salesStats.completedCount}</strong></div>
      </div>
      <p style={{ fontSize: 12, opacity: 0.8, marginTop: 8 }}>Solo cuentan los pedidos completados.</p>
      {salesStats.months.map(([m, v]) => (<p key={m}>{m}: <strong>{money(v)}</strong></p>))}
      <button className="button small" style={{ marginTop: 8 }} onClick={downloadOrdersCsv}>Descargar pedidos (Excel)</button>
    </div>
  )
}
