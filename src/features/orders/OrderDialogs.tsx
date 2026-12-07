// Diálogos de pedidos: confirmación, "Mis pedidos" e historial de un usuario (admin).
import { useMemo, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { money } from '@/data/catalog'
import { ConditionsToggle } from '@/features/streaming/StreamingConditions'
import { orderStatusColor, orderStatusLabel } from '@/store/constants'
import { useStore } from '@/store/StoreProvider'
import type { Order } from '@/store/types'
import { isBalanceOrder } from '@/features/wallet/wallet'
import { emptyInvoice, formatNit, invoiceProblem, saveOrderInvoice, useInvoicing, type InvoiceDraft } from '@/features/invoice/invoice'
import { InvoiceFields } from '@/features/invoice/InvoiceFields'

function OrderLines({ o }: { o: Order }) {
  return (
    <>
      {(o.order_items ?? []).map((it, i) => (
        <p key={i}>{it.quantity} × {it.product_name}{it.renewal_of ? ' (renovación)' : ''} — {money(Number(it.line_total))}</p>
      ))}
      {(!o.order_items || o.order_items.length === 0) && <p>{o.products?.detail || '—'}</p>}
    </>
  )
}

const contactLabel = (o: Order) => (o.order_items?.[0]?.contact_type === 'whatsapp' ? 'WhatsApp' : 'ID jugador')
const orderTitle = (o: Order) => o.order_items?.[0]?.game_name || o.products?.game_name || 'Pedido'

function StatusLine({ status }: { status: string }) {
  return <p>Estado: <strong style={{ color: orderStatusColor(status) }}>{orderStatusLabel(status)}</strong></p>
}

export function OrderDoneDialog() {
  const { lastOrder, setModal, balance, message } = useStore()
  if (lastOrder.paidWithBalance) {
    const delivered = lastOrder.delivered ?? 0
    return (
      <>
        <DialogHeader>
          <DialogTitle>{delivered > 0 ? '¡Listo! Ya tienes tus cuentas' : '¡Pedido pagado con saldo!'}</DialogTitle>
          <DialogDescription>
            {delivered > 0
              ? `Se entregaron ${delivered} cuenta${delivered === 1 ? '' : 's'} al instante. Ya están en Mis suscripciones.`
              : 'Tu pedido ya está pagado. Lo entregamos lo antes posible; no necesitas enviar comprobante.'}
          </DialogDescription>
        </DialogHeader>
        <div className="auth-form">
          {balance !== null && <p>Saldo disponible: <strong>{money(balance)}</strong></p>}
          {message && <p role="status" style={{ color: '#ffb020', margin: 0 }}>{message}</p>}
          {delivered > 0 ? (
            <button className="button" onClick={() => setModal('my_subs')}>Ver mis cuentas</button>
          ) : (
            <a className="button" href={lastOrder.waLink} target="_blank" rel="noreferrer">Avisar por WhatsApp</a>
          )}
          <button className="button secondary small" onClick={() => setModal('my_orders')}>Ver mis pedidos</button>
        </div>
      </>
    )
  }
  return (
    <>
      <DialogHeader><DialogTitle>¡Pedido enviado!</DialogTitle><DialogDescription>Recibimos tu comprobante. Para que sea más rápido, envíanos el detalle por WhatsApp.</DialogDescription></DialogHeader>
      <div className="auth-form">
        {lastOrder.isStreaming && (
          <>
            <p style={{ fontSize: 13 }}>Cuando aprobemos tu pago, los datos de tus cuentas aparecerán en <strong>Mis suscripciones</strong>.</p>
            <ConditionsToggle />
          </>
        )}
        <a className="button" href={lastOrder.waLink} target="_blank" rel="noreferrer">Enviar pedido por WhatsApp</a>
        <button className="button secondary small" onClick={() => setModal('my_orders')}>Ver mis pedidos</button>
      </div>
    </>
  )
}

/** Línea de factura en Mis pedidos (solo con la facturación encendida). */
function OrderInvoice({ o, canAsk, onSaved }: { o: Order; canAsk: boolean; onSaved: () => void }) {
  const { supabase } = useStore()
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState<InvoiceDraft>({ ...emptyInvoice, want: true })
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  if (o.status === 'rejected' || o.status === 'cancelled') return null
  if (o.invoice_auth) {
    return (
      <div className="order-invoice done">
        <span>🧾 Factura emitida</span>
        <small>Autorización: {o.invoice_auth} · {o.invoice_nit === 'CF' ? 'Consumidor final' : `${o.invoice_name ?? ''} · NIT ${formatNit(o.invoice_nit)}`}</small>
      </div>
    )
  }
  if (o.invoice_nit) {
    return (
      <div className="order-invoice">
        <span>🧾 Factura en proceso</span>
        <small>{o.invoice_nit === 'CF' ? 'Consumidor final' : `${o.invoice_name ?? ''} · NIT ${formatNit(o.invoice_nit)}`}{o.status === 'completed' ? '' : ' · se emite cuando se entregue el pedido'}</small>
      </div>
    )
  }
  if (!canAsk) return null
  if (!open) return <button type="button" className="order-invoice-ask" onClick={() => setOpen(true)}>🧾 Pedir factura</button>
  async function save() {
    const p = invoiceProblem(draft, Number(o.amount))
    if (p) { setMsg(p); return }
    setBusy(true)
    const err = await saveOrderInvoice(supabase, o.id, draft)
    setBusy(false)
    if (err) { setMsg(err); return }
    setOpen(false)
    onSaved()
  }
  return (
    <div className="order-invoice-form">
      <InvoiceFields draft={draft} onChange={d => { setMsg(''); setDraft({ ...d, want: true }) }} total={Number(o.amount)} alwaysOn />
      {msg && <p role="status" style={{ color: '#ff6b6b', margin: 0, fontSize: 13 }}>{msg}</p>}
      <div style={{ display: 'flex', gap: 8 }}>
        <button type="button" className="button secondary small" onClick={() => { setOpen(false); setMsg('') }}>Cancelar</button>
        <button type="button" className="button small" disabled={busy} onClick={() => { void save() }}>{busy ? 'Guardando…' : 'Guardar datos'}</button>
      </div>
    </div>
  )
}

export function MyOrdersDialog() {
  const { myOrders, refreshMyOrders, supabase } = useStore()
  const invoicing = useInvoicing(supabase)
  return (
    <>
      <DialogHeader><DialogTitle>Mis pedidos</DialogTitle></DialogHeader>
      <div style={{ display: 'grid', gap: 10 }}>
        {myOrders.map(o => (
          <div key={o.id} className="order-card">
            <div className="order-card-top">
              <strong>{orderTitle(o).toUpperCase()}</strong>
              <span className="order-badge" style={{ color: orderStatusColor(o.status), borderColor: orderStatusColor(o.status) }}>{orderStatusLabel(o.status)}</span>
            </div>
            <OrderLines o={o} />
            <div className="order-card-rows">
              <span>{contactLabel(o)}</span><strong>{o.player_id}</strong>
              <span>Fecha</span><strong>{new Date(o.created_at).toLocaleDateString('es-GT')}</strong>
              <span>Pago</span><strong>{isBalanceOrder(o) ? '💰 Saldo' : '🏦 Depósito'}</strong>
              <span>Total</span><strong className="order-total">{money(Number(o.amount))}</strong>
            </div>
            {(invoicing.enabled || o.invoice_auth) && <OrderInvoice o={o} canAsk={invoicing.enabled && !!invoicing.since && new Date(o.created_at).toLocaleDateString('en-CA', { timeZone: 'America/Guatemala' }) >= invoicing.since} onSaved={() => { void refreshMyOrders() }} />}
          </div>
        ))}
        {myOrders.length === 0 && <p>No tienes pedidos aún.</p>}
      </div>
      <button className="button secondary small" onClick={() => { void refreshMyOrders() }}><RefreshCw size={14} /> Actualizar</button>
    </>
  )
}

export function UserOrdersDialog() {
  const { orders, historyUser, setModal } = useStore()
  const historyOrders = useMemo(() => orders.filter(o => o.user_id === historyUser), [orders, historyUser])
  const name = historyOrders[0]?.profiles?.full_name || 'Pedidos del usuario'
  return (
    <>
      <DialogHeader>
        <DialogTitle>{name}</DialogTitle>
        <DialogDescription>Historial de pedidos</DialogDescription>
      </DialogHeader>
      <div>
        {historyOrders.map(o => (
          <div key={o.id} style={{ borderBottom: '1px solid #333', padding: '12px 0' }}>
            <p><strong>{orderTitle(o)}</strong> — {new Date(o.created_at).toLocaleDateString()}</p>
            <p>{contactLabel(o)}: <strong>{o.player_id}</strong></p>
            <OrderLines o={o} />
            <p>Total: <strong>{money(Number(o.amount))}</strong> | NC: {o.reference_nc}</p>
            <StatusLine status={o.status} />
            {o.receipt_signed_url && <a href={o.receipt_signed_url} target="_blank" rel="noreferrer" style={{ color: '#00a3ff', textDecoration: 'underline' }}>Ver comprobante</a>}
          </div>
        ))}
        {historyOrders.length === 0 && <p>Sin pedidos.</p>}
      </div>
      <button className="button secondary small" onClick={() => setModal(null)}>Cerrar</button>
    </>
  )
}
