import { useEffect, useState } from 'react'
import { DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { money } from '@/data/catalog'
import { StreamingConditions } from '@/features/streaming/StreamingConditions'
import { receiptProblem, removeReceipt, uploadReceipt } from '@/lib/receipts'
import { STORE_WHATSAPP } from '@/lib/whatsapp'
import { PayMethodPicker, usePayMethod } from '@/features/wallet/PayMethodPicker'
import { emptyInvoice, invoiceProblem, saveOrderInvoice, useInvoicing, type InvoiceDraft } from '@/features/invoice/invoice'
import { InvoiceChoice } from '@/features/invoice/InvoiceFields'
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
  // Datos opcionales del cliente final (streaming) y WhatsApp guardado en el perfil.
  const [endName, setEndName] = useState('')
  const [endPhone, setEndPhone] = useState('')
  const [myWa, setMyWa] = useState('')
  const [accept, setAccept] = useState(false)
  const [showConditions, setShowConditions] = useState(false)
  // Factura (solo si está encendida en Admin → Facturas).
  const invoicing = useInvoicing(supabase)
  const [invoice, setInvoice] = useState<InvoiceDraft>(emptyInvoice)
  useEffect(() => {
    if (!user) return
    void supabase.from('profiles').select('whatsapp').eq('id', user.id).maybeSingle()
      .then(({ data }) => setMyWa(String((data as { whatsapp?: string | null } | null)?.whatsapp ?? '')))
  }, [user?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  // Al abrir, limpiar avisos viejos (p. ej. "El carrito está listo.").
  useEffect(() => { setMessage('') }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const validWa = (v: string) => { const d = v.replace(/\D/g, ''); return d.length === 8 || (d.length >= 10 && d.length <= 15) }
  /** A qué WhatsApp va el pedido: el del cliente, el del perfil o el que escriba. */
  const contactWa = validWa(endPhone) ? endPhone : validWa(myWa) ? myWa : pay.playerId
  const needOwnWa = cartContact === 'whatsapp' && !validWa(endPhone) && !validWa(myWa)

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
    const contact = cartContact === 'whatsapp' ? contactWa : pay.playerId
    if (!contact.trim()) { setMessage(cartContact === 'whatsapp' ? 'Escribe tu número de WhatsApp.' : 'Escribe el ID de jugador.'); return }
    if (cartContact === 'whatsapp' && !validWa(contact)) { setMessage('Escribe un número de WhatsApp válido.'); return }
    if (endPhone.trim() && !validWa(endPhone)) { setMessage('El WhatsApp de tu cliente no es válido.'); return }
    if (!accept) { setMessage('Debes aceptar los términos y las condiciones del servicio.'); return }
    if ((s.balance ?? 0) < cartTotal) { setMessage('Tu saldo no alcanza. Toca «Recargar saldo» para continuar.'); return }
    const invoiceError = invoicing.enabled ? invoiceProblem(invoice, cartTotal) : null
    if (invoiceError) { setMessage(invoiceError); return }
    setLoading(true)
    setMessage('Pagando con saldo...')
    const { data, error } = await supabase.rpc('pay_order_with_balance', {
      p_player_id: contact.trim(),
      p_items: cart.map(item => ({ product_id: item.product.id, quantity: item.quantity })),
    })
    setLoading(false)
    if (error) {
      setMessage(`No se pudo completar la compra: ${error.message}`)
      await s.refreshBalance(user.id)
      return
    }
    const r = (data ?? {}) as { order_id?: string; delivered?: number; status?: string }
    const delivered = Number(r.delivered ?? 0)
    // Entrega parcial: algo llegó al instante y lo demás lo entregamos a mano.
    const missing = r.status !== 'completed' && delivered > 0
    // Guardar para quién es (nombre y WhatsApp del cliente final) en cada cuenta.
    if (cartIsStreaming && r.order_id && (endName.trim() || endPhone.trim())) {
      const { data: its } = await supabase.from('order_items').select('id').eq('order_id', r.order_id)
      await Promise.all(((its ?? []) as { id: string }[]).map(it => supabase.rpc('set_end_customer', { p_item_id: it.id, p_name: endName, p_phone: endPhone })))
    }
    // Datos de factura: si fallan, el pedido ya está pagado; se puede pedir después en Mis pedidos.
    let invoiceNote = ''
    if (invoicing.enabled && invoice.want && r.order_id) {
      const err = await saveOrderInvoice(supabase, r.order_id, invoice)
      if (err) invoiceNote = `Tu compra está lista, pero no se guardaron los datos de factura (${err}). Pídela desde Mis pedidos.`
    }
    setEndName(''); setEndPhone(''); setAccept(false)
    const text = orderText(r.order_id, 'Pagado con saldo.').replace(`: ${pay.playerId.trim()}`, `: ${contact.trim()}`)
    s.setLastOrder({ waLink: `https://wa.me/${STORE_WHATSAPP}?text=${encodeURIComponent(text)}`, isStreaming: cartIsStreaming, paidWithBalance: true, delivered, missing })
    setMessage(invoiceNote)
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

  if (withBalance) {
    const bal = s.balance ?? 0
    const after = Math.round((bal - cartTotal) * 100) / 100
    const row = { display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'baseline' } as const
    return (
      <>
        <DialogHeader><DialogTitle>Confirmar compra</DialogTitle><DialogDescription>Se paga con tu saldo. No necesitas comprobante.</DialogDescription></DialogHeader>
        <div className="auth-form confirm-buy">
          <div className="confirm-summary">
            {cart.map(item => (
              <div key={item.product.id} style={row}>
                <strong className="confirm-name">{item.quantity > 1 ? `${item.quantity} × ` : ''}{(item.product.detail || item.product.name).toUpperCase()}</strong>
                <strong className="confirm-price">{money(unitPrice(item.product) * item.quantity)}</strong>
              </div>
            ))}
            {cart.length > 1 && <div style={{ ...row, borderTop: '1px solid #25415a', paddingTop: 8 }}><span>Total</span><strong>{money(cartTotal)}</strong></div>}
            <div style={{ ...row, opacity: 0.8 }}><span>Tu saldo</span><span>{money(bal)}</span></div>
            <div style={row}><strong>Saldo después</strong><strong className="confirm-after" style={{ color: after < 0 ? '#ff6b6b' : '#25d366' }}>{after < 0 ? `-${money(-after)}` : money(after)}</strong></div>
          </div>

          <p style={{ fontSize: 14, opacity: 0.85, margin: 0 }}>
            {cartIsStreaming ? 'Recibirás tus datos de acceso al instante en Mis suscripciones.' : 'Tu pedido queda pagado y te lo recargamos lo antes posible.'}
          </p>

          {cartIsStreaming ? (
            <>
              <p style={{ fontSize: 14, opacity: 0.85, margin: '4px 0 0' }}>Datos de tu cliente (opcional, los puedes editar después)</p>
              <input aria-label="Nombre del cliente" placeholder="Nombre del cliente" value={endName} onChange={e => setEndName(e.target.value)} />
              <input aria-label="Número de WhatsApp del cliente" type="tel" inputMode="tel" placeholder="Número de WhatsApp del cliente" value={endPhone} onChange={e => setEndPhone(e.target.value)} />
              {needOwnWa && (
                <label>Tu número de WhatsApp
                  <input value={pay.playerId} inputMode="tel" onChange={e => pay.setPlayerId(e.target.value)} placeholder="Ej. 50212345678" />
                </label>
              )}
            </>
          ) : (
            <label>{cartContact === 'whatsapp' ? 'Tu número de WhatsApp' : 'ID de jugador'}
              <input value={pay.playerId} inputMode={cartContact === 'whatsapp' ? 'tel' : undefined} onChange={e => pay.setPlayerId(e.target.value)} placeholder={cartContact === 'whatsapp' ? 'Ej. 50212345678' : 'Ej. 12345678'} />
            </label>
          )}

          {invoicing.enabled && user && <InvoiceChoice sb={supabase} draft={invoice} onChange={setInvoice} total={cartTotal} />}

          <CheckboxRow checked={accept} onChange={v => { setAccept(v); pay.setAcceptTerms(v); pay.setAcceptService(v) }}>
            Acepto los <button type="button" onClick={() => setModal('terms')} style={{ textDecoration: 'underline' }}>términos</button>
            {cartIsStreaming && <> y las <button type="button" onClick={() => setShowConditions(v => !v)} style={{ textDecoration: 'underline' }}>condiciones del servicio</button></>}
          </CheckboxRow>
          {showConditions && cartIsStreaming && <StreamingConditions plain />}

          {short && <p style={{ color: '#ff6b6b', fontSize: 17, margin: 0 }}>Te faltan {money(-after)} de saldo.</p>}
          {message && <p role="status" style={{ color: '#00a3ff', margin: 0 }}>{message}</p>}
          <div className="confirm-actions">
            <button type="button" className="button secondary" onClick={() => { setMessage(''); setModal(null) }}>Cancelar</button>
            {short
              ? <button type="button" className="button" onClick={() => { setMessage(''); setModal('wallet') }}>Recargar saldo</button>
              : <button type="button" className="button" disabled={loading} onClick={() => { void payWithBalance() }}>{loading ? 'Pagando…' : 'Confirmar compra'}</button>}
          </div>
        </div>
      </>
    )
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
