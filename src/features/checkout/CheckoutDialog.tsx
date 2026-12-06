import { DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { money } from '@/data/catalog'
import { StreamingConditions } from '@/features/streaming/StreamingConditions'
import { receiptProblem, removeReceipt, uploadReceipt } from '@/lib/receipts'
import { STORE_WHATSAPP } from '@/lib/whatsapp'
import { PayMethodPicker, usePayMethod } from '@/features/wallet/PayMethodPicker'
import { useStore } from '@/store/StoreProvider'
import { BankAccountsBox, CheckboxRow, ReceiptPicker, StickySubmit } from './PaymentFields'
import type { PaymentDraft } from './usePaymentDraft'

export function CheckoutDialog({ pay }: { pay: PaymentDraft }) {
  const s = useStore()
  const { supabase, user, cart, unitPrice, cartTotal, banks, loading, setLoading, message, setMessage, setModal } = s
  const cartContact = cart[0]?.product.contact_type ?? 'player_id'
  const cartIsStreaming = cart[0]?.product.category === 'Streaming'
  const [method] = usePayMethod(cartTotal)
  const withBalance = s.balance !== null && method === 'balance'
  const short = withBalance && (s.balance ?? 0) < cartTotal

  /** Datos que se piden con cualquier forma de pago. */
  function commonProblem(): string | null {
    const playerId = pay.playerId
    if (!playerId.trim()) return cartContact === 'whatsapp' ? 'Escribe tu número de WhatsApp.' : 'Escribe el ID de jugador.'
    if (!pay.acceptTerms) return 'Debes aceptar los términos y condiciones.'
    if (cartIsStreaming && !pay.acceptService) return 'Debes aceptar las condiciones del servicio de streaming.'
    if (cartContact === 'whatsapp') {
      const digits = playerId.replace(/\D/g, '')
      if (!(digits.length === 8 || (digits.length >= 10 && digits.length <= 15))) return 'Escribe un número de WhatsApp válido.'
    }
    return null
  }

  function orderText(orderId: unknown, payLine: string) {
    const first = cart[0].product
    const lines = cart.map(item => `• ${item.quantity} x ${item.product.detail || item.product.name}`).join('\n')
    const isWa = first.contact_type === 'whatsapp'
    return `Hola Samuel Store, acabo de hacer un pedido.\n\nPedido: ${String(orderId ?? '').slice(0, 8)}\n${cartIsStreaming ? 'Plataforma' : 'Juego'}: ${first.game_name || 'Otros'}\n${isWa ? 'Mi WhatsApp' : 'ID de jugador'}: ${pay.playerId.trim()}\n\nPaquetes:\n${lines}\n\nTotal: ${money(cartTotal)}\n${payLine}`
  }

  /** Pago con saldo: no hay comprobante; el streaming con inventario se entrega al instante. */
  async function payWithBalance() {
    if (!user || cart.length === 0) { setMessage('Inicia sesión y agrega paquetes al carrito.'); return }
    const problem = commonProblem()
    if (problem) { setMessage(problem); return }
    if ((s.balance ?? 0) < cartTotal) { setMessage('Tu saldo no alcanza. Toca «Recargar saldo» para continuar.'); return }
    if (!window.confirm(`¿Pagar ${money(cartTotal)} con tu saldo?\n\nEl saldo no es reembolsable.`)) return
    setLoading(true)
    setMessage('Pagando con saldo...')
    const { data, error } = await supabase.rpc('pay_order_with_balance', {
      p_player_id: pay.playerId.trim(),
      p_items: cart.map(item => ({ product_id: item.product.id, quantity: item.quantity })),
    })
    setLoading(false)
    if (error) {
      setMessage(`No se pudo completar la compra: ${error.message}`)
      await s.refreshBalance(user.id)
      return
    }
    const r = (data ?? {}) as { order_id?: string; delivered?: number; status?: string }
    const delivered = r.status === 'completed' ? Number(r.delivered ?? 0) : 0
    const text = orderText(r.order_id, 'Pagado con saldo.')
    s.setLastOrder({ waLink: `https://wa.me/${STORE_WHATSAPP}?text=${encodeURIComponent(text)}`, isStreaming: cartIsStreaming, paidWithBalance: true, delivered })
    setMessage('')
    setModal('order_done')
    s.clearCart()
    pay.reset()
    await Promise.all([s.refreshMyOrders(user.id), s.refreshBalance(user.id), s.refreshStock()])
  }

  async function submitOrder() {
    if (withBalance) { await payWithBalance(); return }
    if (!user || cart.length === 0) {
      setMessage('Inicia sesión y agrega paquetes al carrito.')
      return
    }
    const { playerId, reference, depositDate, receipt } = pay
    if (!playerId.trim() || !reference.trim() || !depositDate || !receipt || cartTotal <= 0) {
      setMessage('Completa todos los campos y adjunta el comprobante.')
      return
    }
    const common = commonProblem()
    if (common) {
      setMessage(common)
      return
    }
    const problem = receiptProblem(receipt)
    if (problem) {
      setMessage(problem)
      return
    }
    setLoading(true)
    setMessage('Subiendo comprobante...')
    const uploaded = await uploadReceipt(supabase, user.id, receipt)
    if ('error' in uploaded) {
      setLoading(false)
      setMessage(`Error al subir boleta: ${uploaded.error}`)
      return
    }
    const { data: orderId, error } = await supabase.rpc('create_order', {
      p_player_id: playerId.trim(),
      p_reference_nc: reference.trim(),
      p_deposit_date: depositDate,
      p_receipt_path: uploaded.path,
      p_amount: cartTotal,
      p_items: cart.map(item => ({ product_id: item.product.id, quantity: item.quantity })),
    })
    if (error) {
      await removeReceipt(supabase, uploaded.path)
      setLoading(false)
      setMessage(`No se pudo guardar el pedido: ${error.message}`)
      return
    }
    setLoading(false)
    setModal(null)
    const text = orderText(orderId, `Referencia NC: ${reference.trim()}\n\nYa envié mi comprobante en la tienda.`)
    s.setLastOrder({ waLink: `https://wa.me/${STORE_WHATSAPP}?text=${encodeURIComponent(text)}`, isStreaming: cartIsStreaming })
    setMessage('')
    setModal('order_done')
    await s.refreshMyOrders(user.id)
    s.clearCart()
    pay.reset()
  }

  return (
    <>
      <DialogHeader><DialogTitle>Completar pedido</DialogTitle><DialogDescription>{withBalance ? 'Se descuenta de tu saldo. No necesitas comprobante.' : 'Deposita el monto y adjunta tu comprobante.'}</DialogDescription></DialogHeader>
      <div className="auth-form">
        <div style={{ background: '#222', padding: 10, borderRadius: 8 }}>
          {cart.map(item => (
            <p key={item.product.id}>
              {item.quantity} × <strong>{item.product.detail || item.product.name}</strong> — {money(unitPrice(item.product) * item.quantity)}
            </p>
          ))}
          <p><strong>{withBalance ? 'Total a pagar' : 'Total a depositar'}: {money(cartTotal)}</strong></p>
        </div>
        <PayMethodPicker total={cartTotal} />
        <label>{cartContact === 'whatsapp' ? 'Tu número de WhatsApp' : 'ID de jugador'}<input value={pay.playerId} inputMode={cartContact === 'whatsapp' ? 'tel' : undefined} onChange={e => pay.setPlayerId(e.target.value)} placeholder={cartContact === 'whatsapp' ? 'Ej. 50212345678' : 'Ej. 12345678'} /></label>
        {cartContact === 'whatsapp' && <p style={{ fontSize: 12, opacity: 0.8 }}>Por este número te enviaremos tu pedido. Escríbelo con código de país (Guatemala: 502).</p>}
        {short ? null : withBalance ? (
          <p style={{ fontSize: 13, background: '#0f2b1f', border: '1px solid #1f6b46', borderRadius: 8, padding: 10 }}>
            {cartIsStreaming
              ? 'Si hay cuentas disponibles, aparecen al instante en Mis suscripciones. Si no, tu pedido queda pagado y te las entregamos lo antes posible.'
              : 'Tu pedido queda pagado y lo entregamos lo antes posible, sin esperar a revisar comprobantes.'}
            {` Saldo después de pagar: ${money(Math.max(0, (s.balance ?? 0) - cartTotal))}.`}
          </p>
        ) : (
          <>
            <BankAccountsBox banks={banks} />
            <label>Referencia NC<input value={pay.reference} onChange={e => pay.setReference(e.target.value)} /></label>
            <label>Monto depositado (Q)<input type="number" value={String(cartTotal)} readOnly /></label>
            <label>Fecha del depósito<input type="date" value={pay.depositDate} onChange={e => pay.setDepositDate(e.target.value)} /></label>
            <ReceiptPicker receipt={pay.receipt} onChange={pay.setReceipt} />
          </>
        )}
        {cartIsStreaming && (
          <>
            <StreamingConditions />
            <CheckboxRow checked={pay.acceptService} onChange={pay.setAcceptService}>Leí y acepto las condiciones del servicio</CheckboxRow>
          </>
        )}
        <CheckboxRow checked={pay.acceptTerms} onChange={pay.setAcceptTerms}>
          Acepto los <button type="button" onClick={() => setModal('terms')} style={{ textDecoration: 'underline' }}>términos y condiciones</button>
        </CheckboxRow>
        <StickySubmit message={message} loading={loading} label={short ? 'Recargar saldo para pagar' : withBalance ? `Pagar ${money(cartTotal)} con saldo` : 'Confirmar pedido'} onClick={() => { if (short) { setMessage(''); setModal('wallet') } else void submitOrder() }} />
      </div>
    </>
  )
}
