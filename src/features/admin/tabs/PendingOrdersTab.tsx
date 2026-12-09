// Pedidos por entregar (videojuegos y streaming juntos): recargas a mano y entregas de streaming.
import { useEffect, useState } from 'react'
import { copyText } from '@/lib/clipboard'
import { RefreshCw } from 'lucide-react'
import { money } from '@/data/catalog'
import { inventoryNeeds } from '@/features/inventory/inventory'
import { deliveryText } from '@/features/streaming/streaming'
import { addPeriod, fmtDate, periodLabel } from '@/lib/dates'
import { inventoryPlatform } from '@/features/streaming/streaming'
import { ChangeOrderPrice } from '../ChangeOrderPrice'
import { waLinkTo } from '@/lib/whatsapp'
import { useStore } from '@/store/StoreProvider'
import { isBalanceOrder } from '@/features/wallet/wallet'
import type { Order } from '@/store/types'
import type { AdminData } from '../useAdminData'
import type { DeliveryDrafts } from '../useDeliveryDrafts'

type Filter = 'todos' | 'juegos' | 'streaming'
const isStreamOrder = (o: Order) => (o.order_items ?? []).some(it => it.category === 'Streaming')

/** "hace 25 min", "hace 1 h 20 min", "hace 2 d". */
function waited(iso: string, now: number) {
  const min = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60000))
  if (min < 60) return { text: `hace ${min} min`, late: false }
  if (min < 1440) return { text: `hace ${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}`, late: true }
  return { text: `hace ${Math.floor(min / 1440)} d`, late: true }
}

type Props = {
  data: AdminData
  drafts: DeliveryDrafts
  onGoInventory: () => void
}

export function PendingOrdersTab({ data, drafts, onGoInventory }: Props) {
  const { supabase, isAdmin, refreshAdmin, refreshStock, setMessage, showToast, stockByKey } = useStore()
  const { pendingOrders, itemsById, productsById } = data
  const { getDel, setDel } = drafts
  const [manualOpen, setManualOpen] = useState<Record<string, boolean>>({})
  const [busyOrder, setBusyOrder] = useState<string | null>(null)

  const [filter, setFilter] = useState<Filter>('todos')
  const [copied, setCopied] = useState('')
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 60000); return () => clearInterval(t) }, [])
  // Los más viejos primero: son los que llevan más tiempo esperando.
  const sorted = [...pendingOrders].sort((a, b) => a.created_at.localeCompare(b.created_at))
  const games = sorted.filter(o => !isStreamOrder(o))
  const streams = sorted.filter(isStreamOrder)
  const visible = filter === 'juegos' ? games : filter === 'streaming' ? streams : sorted
  async function copyId(o: Order) {
    if (await copyText(o.player_id)) { setCopied(o.id); setTimeout(() => setCopied(''), 1500) }
  }

  async function updateOrder(id: string, status: 'completed' | 'rejected', paidWithBalance = false) {
    const ask = status === 'completed' ? '¿Aprobar y completar este pedido?'
      : paidWithBalance ? '¿Rechazar este pedido?\n\nSe pagó con saldo: el dinero regresa solo al saldo del revendedor.' : '¿Rechazar este pedido?'
    if (!window.confirm(ask)) return
    if (!isAdmin) return
    // La base de datos no permite editar pedidos directo: se usa una función solo para admin.
    const { error } = await supabase.rpc('admin_set_order_status', { p_order_id: id, p_status: status })
    if (error) setMessage(`No se pudo actualizar el pedido: ${error.message}`)
    else await refreshAdmin()
  }

  /** Entrega manual: el admin escribe los datos de cada cuenta. */
  async function completeDelivery(o: Order) {
    if (!isAdmin) return
    const items = (o.order_items ?? []).filter(it => it.category === 'Streaming' && !it.renewal_of && !it.delivered_at)
    for (const it of items) {
      const d = getDel(it)
      if (!d.email.trim() || !d.password.trim() || !d.profile.trim() || !d.valid_until) {
        showToast('Completa correo, contraseña, perfil y fecha en cada perfil.')
        return
      }
    }
    if (!window.confirm('¿Guardar los datos de la cuenta y completar este pedido?')) return
    // Guarda todas las cuentas y completa el pedido en un solo paso.
    const deliveries = items.map(it => {
      const d = getDel(it)
      return { item_id: it.id, email: d.email.trim(), password: d.password.trim(), profile: d.profile.trim(), pin: d.pin.trim(), valid_until: d.valid_until }
    })
    const { error } = await supabase.rpc('admin_deliver_order', { p_order_id: o.id, p_deliveries: deliveries })
    if (error) showToast(`No se pudo completar el pedido: ${error.message}`)
    else {
      showToast('Pedido completado')
      await refreshAdmin()
    }
  }

  /** Entrega automática: la base de datos toma cuentas del inventario. */
  async function approveWithInventory(o: Order, units: number) {
    if (!isAdmin || busyOrder) return
    const intro = isBalanceOrder(o) ? 'Este pedido ya está pagado con saldo.' : '¿Confirmas que el pago sí llegó?'
    if (!window.confirm(`${intro}\n\nSe entregarán ${units} cuenta${units === 1 ? '' : 's'} del inventario al panel del cliente. Cuando ya no falte nada, el pedido queda completado.`)) return
    setBusyOrder(o.id)
    const { data: result, error } = await supabase.rpc('approve_order_with_inventory', { p_order_id: o.id })
    setBusyOrder(null)
    if (error) {
      setMessage(`No se pudo entregar: ${error.message}`)
      showToast('No se pudo entregar. Revisa el mensaje al final del panel.')
      await refreshStock()
      return
    }
    const r = (result ?? {}) as { delivered?: number; missing?: number }
    const delivered = Number(r.delivered ?? units)
    const missing = Number(r.missing ?? 0)
    setMessage('')
    showToast(missing > 0
      ? `Se entregaron ${delivered}. Faltan ${missing}: el pedido sigue en Pedidos.`
      : `Listo: se entregaron ${delivered} cuenta${delivered === 1 ? '' : 's'}.`)
    await refreshAdmin()
  }

  /** Entrega parcial: devuelve al saldo solo lo que no se pudo entregar. */
  async function cancelRest(o: Order, amount: number) {
    if (!isAdmin) return
    if (!window.confirm(`¿Cancelar lo que falta de este pedido?\n\nSe devuelven ${money(amount)} al saldo del cliente. Lo que ya se entregó se queda.`)) return
    const { error } = await supabase.rpc('admin_cancel_undelivered', { p_order_id: o.id })
    if (error) showToast(/admin_cancel_undelivered/.test(error.message) ? 'Primero corre el archivo SQL 17 en Supabase.' : `No se pudo cancelar: ${error.message}`)
    else {
      showToast(`Listo: se devolvieron ${money(amount)} al saldo.`)
      await refreshAdmin()
    }
  }

  return (
    <div className="admin-form" style={{ marginTop: 20 }}>
      <h3>📥 Pedidos por entregar</h3>
      <div className="chip-row" role="tablist" aria-label="Tipo de pedido">
        {([['todos', `Todos (${sorted.length})`], ['juegos', `🎮 Videojuegos (${games.length})`], ['streaming', `📺 Streaming (${streams.length})`]] as [Filter, string][]).map(([k, t]) => (
          <button key={k} type="button" role="tab" aria-selected={filter === k} className={filter === k ? 'chip on' : 'chip'} onClick={() => setFilter(k)}>{t}</button>
        ))}
      </div>
      <div>
        {visible.map(o => {
          const items = o.order_items ?? []
          const first = items[0]
          const isWa = first?.contact_type === 'whatsapp'
          const isStream = first?.category === 'Streaming'
          const renewals = items.filter(it => it.renewal_of)
          // Lo que ya se entregó (entrega parcial) y lo que falta.
          const alreadyDelivered = items.filter(it => it.category === 'Streaming' && !it.renewal_of && it.delivered_at)
          const toDeliver = items.filter(it => it.category === 'Streaming' && !it.renewal_of && !it.delivered_at)
          const needs = inventoryNeeds(toDeliver, productsById, stockByKey)
          const units = needs.reduce((t, n) => t + n.needed, 0)
          const covered = toDeliver.length > 0 && needs.every(n => n.available >= n.needed)
          const canPartial = !covered && needs.some(n => n.available > 0)
          const partialUnits = needs.reduce((t, n) => t + Math.min(n.needed, n.available), 0)
          const pendingAmount = toDeliver.reduce((t, it) => t + Number(it.line_total || 0), 0)
          const anyTracked = needs.some(n => n.tracked)
          const showManual = toDeliver.length > 0 && (!covered || manualOpen[o.id])
          return (
            <div key={o.id} className="admin-product-row" style={{ backgroundColor: '#222', padding: 10, margin: '5px 0', flexDirection: 'column', alignItems: 'flex-start', gap: 6 }}>
              {(() => { const w = waited(o.created_at, now); return <span className="order-badge" style={{ alignSelf: 'flex-end', color: w.late ? '#ff8a8a' : '#ffd36b', borderColor: w.late ? '#ff8a8a' : '#ffd36b' }}>⏱ {w.text}</span> })()}
              <p><strong>Cliente:</strong> {o.profiles?.full_name || o.user_id}</p>
              <p><strong>{isStream ? 'Plataforma' : 'Juego'}:</strong> {renewals.length > 1 ? `${renewals.length} cuentas (RENOVACIÓN MÚLTIPLE)` : <>{first?.game_name || o.products?.game_name || '—'}{renewals.length > 0 ? ' (RENOVACIÓN)' : ''}</>}</p>
              <div style={{ background: '#111', padding: 8, borderRadius: 6, width: '100%' }}>
                <strong>{isStream ? 'Entregar:' : 'Recargar:'}</strong>
                {items.map((it, i) => (
                  <p key={i}>{it.quantity} × {it.product_name}{it.renewal_of ? ' (renovación)' : ''} — {money(Number(it.line_total))}</p>
                ))}
                {items.length === 0 && <p>{o.products?.detail || '—'}</p>}
                {alreadyDelivered.length > 0 && (
                  <p style={{ color: '#25d366', fontSize: 13, marginTop: 6 }}>
                    ✅ Ya entregado: {alreadyDelivered.map(it => `${it.game_name}${it.delivery_profile ? ` · ${it.delivery_profile}` : ''}`).join(', ')}
                    <br /><span style={{ color: '#ffcc00' }}>⏳ Falta {toDeliver.length} de {toDeliver.length + alreadyDelivered.length}: {toDeliver.map(it => { const pr = it.product_id ? productsById.get(it.product_id) : undefined; return pr ? inventoryPlatform(pr) : it.game_name }).join(', ')}</span>
                  </p>
                )}
              </div>
              {isWa ? (
                <p>
                  <strong>WhatsApp:</strong> {o.player_id}{' '}
                  <a href={waLinkTo(o.player_id, `Hola ${o.profiles?.full_name || ''}, te escribimos de Samuel Store por tu pedido.`)} target="_blank" rel="noreferrer" style={{ color: '#25d366', textDecoration: 'underline' }}>Escribir</a>
                </p>
              ) : (
                <p style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span><strong>ID jugador:</strong> {o.player_id}</span>
                  <button type="button" className="button secondary small" onClick={() => { void copyId(o) }}>{copied === o.id ? '✅ Copiado' : 'Copiar ID'}</button>
                </p>
              )}
              {isBalanceOrder(o) ? (
                <p style={{ background: '#0f2b1f', border: '1px solid #1f6b46', borderRadius: 6, padding: '6px 10px' }}>
                  <strong>Monto:</strong> {money(Number(o.amount))} · <strong style={{ color: '#25d366' }}>💰 YA PAGADO CON SALDO</strong> (no hay comprobante que revisar)
                </p>
              ) : (
                <>
                  <p><strong>Monto:</strong> {money(Number(o.amount))} | <strong>NC:</strong> {o.reference_nc}</p>
                  <p><strong>Fecha depósito:</strong> {o.deposit_date || '—'}</p>
                  {o.receipt_signed_url ? (
                    <a href={o.receipt_signed_url} target="_blank" rel="noreferrer" style={{ color: '#00a3ff', textDecoration: 'underline' }}>Ver comprobante</a>
                  ) : <p>No se pudo crear enlace para la boleta.</p>}
                </>
              )}
              {renewals.map(it => {
                const orig = it.renewal_of ? itemsById.get(it.renewal_of) : undefined
                return (
                  <p key={it.id} style={{ color: '#ffcc00' }}>
                    {renewals.length > 1 && <strong>{it.game_name} · {orig?.delivery_profile || '—'}{orig?.delivery_email ? ` (${orig.delivery_email})` : ''}: </strong>}
                    Vence actualmente: {fmtDate(orig?.valid_until)}. Al aprobar se suma {periodLabel(it.duration_days ?? 30)}{orig?.valid_until ? ` (nuevo vencimiento: ${fmtDate(addPeriod(orig.valid_until, it.duration_days ?? 30))})` : ''}.
                  </p>
                )
              })}

              {toDeliver.length > 0 && (
                <div style={{ width: '100%', padding: 8, borderRadius: 6, border: `1px solid ${covered ? '#25d366' : '#ffcc00'}` }}>
                  <strong>Inventario</strong>
                  {needs.map(n => (
                    <p key={n.key} style={{ fontSize: 13, color: n.available >= n.needed ? '#25d366' : '#ffcc00' }}>
                      {n.label}: necesita {n.needed}, hay {n.available} disponible{n.available === 1 ? '' : 's'}
                    </p>
                  ))}
                  {covered ? (
                    <p style={{ fontSize: 12, opacity: 0.8 }}>Al aprobar, cada cuenta llega sola al panel del cliente con su vencimiento.</p>
                  ) : (
                    <p style={{ fontSize: 12, opacity: 0.8 }}>
                      {anyTracked ? 'No alcanza el inventario. ' : 'Esta plataforma aún no tiene cuentas en inventario. '}
                      <button type="button" onClick={onGoInventory} style={{ textDecoration: 'underline' }}>Agregar cuentas</button> o entrégalo manualmente abajo.
                    </p>
                  )}
                </div>
              )}

              {showManual && toDeliver.map(it => {
                const d = getDel(it)
                return (
                  <div key={it.id} style={{ background: '#111', padding: 8, borderRadius: 6, width: '100%', display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <strong>{it.game_name} — datos de la cuenta</strong>
                    <input placeholder="Correo de la cuenta" value={d.email} onChange={e => setDel(it, { email: e.target.value })} />
                    <input placeholder="Contraseña" value={d.password} onChange={e => setDel(it, { password: e.target.value })} />
                    <input placeholder="Perfil (Ej. P2)" value={d.profile} onChange={e => setDel(it, { profile: e.target.value })} />
                    <input placeholder="PIN (opcional)" value={d.pin} onChange={e => setDel(it, { pin: e.target.value })} />
                    <label>Válido hasta<input type="date" value={d.valid_until} onChange={e => setDel(it, { valid_until: e.target.value })} /></label>
                    {d.email && d.password && d.profile && d.valid_until && (
                      <a className="button small secondary" href={waLinkTo(o.player_id, deliveryText(it.game_name, d))} target="_blank" rel="noreferrer">Enviar cuenta por WhatsApp</a>
                    )}
                  </div>
                )
              })}

              <ChangeOrderPrice o={o} />
              <div style={{ marginTop: 10, display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {toDeliver.length > 0 ? (
                  <>
                    {covered && (
                      <button className="button small" disabled={busyOrder === o.id} onClick={() => { void approveWithInventory(o, units) }}>
                        {busyOrder === o.id ? 'Entregando…' : isBalanceOrder(o) ? 'Entregar del inventario' : 'Aprobar pago y entregar'}
                      </button>
                    )}
                    {canPartial && (
                      <button className="button small" disabled={busyOrder === o.id} onClick={() => { void approveWithInventory(o, partialUnits) }}>
                        {busyOrder === o.id ? 'Entregando…' : `Entregar lo que hay (${partialUnits} de ${units})`}
                      </button>
                    )}
                    {covered && !manualOpen[o.id] && (
                      <button className="button small secondary" onClick={() => setManualOpen(m => ({ ...m, [o.id]: true }))}>Entregar manualmente</button>
                    )}
                    {showManual && <button className="button small" onClick={() => { void completeDelivery(o) }}>Entregar y completar</button>}
                  </>
                ) : (
                  <button className="button small" onClick={() => { void updateOrder(o.id, 'completed') }}>{renewals.length > 0 ? 'Aprobar renovación' : isBalanceOrder(o) ? '✅ Ya lo recargué · completar' : 'Aprobar y completar'}</button>
                )}
                {alreadyDelivered.length > 0 ? (
                  isBalanceOrder(o) && <button className="button small secondary" onClick={() => { void cancelRest(o, pendingAmount) }}>Cancelar lo que falta y devolver {money(pendingAmount)}</button>
                ) : (
                  <button className="button small" onClick={() => { void updateOrder(o.id, 'rejected', isBalanceOrder(o)) }}>{isBalanceOrder(o) ? 'Rechazar y devolver saldo' : 'Rechazar'}</button>
                )}
              </div>
            </div>
          )
        })}
        {visible.length === 0 && <p>No hay pedidos esperando. 👌</p>}
      </div>
      <button className="button secondary small" onClick={() => { void refreshAdmin() }}><RefreshCw size={14} /> Actualizar</button>
    </div>
  )
}
