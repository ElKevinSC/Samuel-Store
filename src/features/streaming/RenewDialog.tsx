import { DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { money } from '@/data/catalog'
import { BankAccountsBox, CheckboxRow, ReceiptPicker, StickySubmit } from '@/features/checkout/PaymentFields'
import type { PaymentDraft } from '@/features/checkout/usePaymentDraft'
import { addPeriod, fmtDate, periodLabel } from '@/lib/dates'
import { receiptProblem, removeReceipt, uploadReceipt } from '@/lib/receipts'
import { useStore } from '@/store/StoreProvider'
import { ConditionsToggle } from './StreamingConditions'
import { PayMethodPicker, usePayMethod } from '@/features/wallet/PayMethodPicker'

export function RenewDialog({ pay }: { pay: PaymentDraft }) {
  const { supabase, user, renewItem, setRenewItem, products, unitPrice, banks, loading, setLoading, message, setMessage, setModal, showToast, refreshMyOrders, balance, refreshBalance } = useStore()
  const renewProduct = renewItem ? products.find(pr => pr.id === renewItem.product_id) ?? null : null
  const renewPrice = renewProduct ? unitPrice(renewProduct) : 0
  const [method] = usePayMethod(renewPrice)
  if (!renewItem) return null
  const withBalance = balance !== null && method === 'balance'
  const short = withBalance && (balance ?? 0) < renewPrice

  async function renewWithBalance() {
    if (!user || !renewItem || !renewProduct) { setMessage('Este servicio ya no está disponible para renovar.'); return }
    if (!pay.acceptTerms || !pay.acceptService) { setMessage('Debes aceptar los términos y las condiciones del servicio.'); return }
    if ((balance ?? 0) < renewPrice) { setMessage('Tu saldo no alcanza. Toca «Recargar saldo» para continuar.'); return }
    if (!window.confirm(`¿Renovar por ${money(renewPrice)} con tu saldo?`)) return
    setLoading(true)
    setMessage('Renovando con saldo...')
    const { error } = await supabase.rpc('renew_with_balance', { p_item_ids: [renewItem.id] })
    setLoading(false)
    if (error) { setMessage(`No se pudo renovar: ${error.message}`); await refreshBalance(user.id); return }
    pay.setAcceptTerms(false)
    pay.setAcceptService(false)
    setMessage('')
    setRenewItem(null)
    setModal('my_subs')
    showToast('¡Listo! Tu cuenta ya se renovó.')
    await Promise.all([refreshMyOrders(user.id), refreshBalance(user.id)])
  }

  async function submitRenewal() {
    if (withBalance) { await renewWithBalance(); return }
    if (!user || !renewItem || !renewProduct) {
      setMessage('Este servicio ya no está disponible para renovar.')
      return
    }
    const { reference, depositDate, receipt } = pay
    if (!reference.trim() || !depositDate || !receipt) {
      setMessage('Completa todos los campos y adjunta el comprobante.')
      return
    }
    if (!pay.acceptTerms || !pay.acceptService) {
      setMessage('Debes aceptar los términos y las condiciones del servicio.')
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
    const { error } = await supabase.rpc('create_renewal', {
      p_item_id: renewItem.id,
      p_reference_nc: reference.trim(),
      p_deposit_date: depositDate,
      p_receipt_path: uploaded.path,
      p_amount: renewPrice,
    })
    if (error) {
      await removeReceipt(supabase, uploaded.path)
      setLoading(false)
      setMessage(`No se pudo enviar la renovación: ${error.message}`)
      return
    }
    setLoading(false)
    pay.setReference('')
    pay.setDepositDate('')
    pay.setReceipt(null)
    pay.setAcceptTerms(false)
    pay.setAcceptService(false)
    setMessage('')
    setRenewItem(null)
    setModal('my_subs')
    showToast('Renovación enviada. Te avisaremos cuando se apruebe.')
    await refreshMyOrders(user.id)
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Renovar {renewItem.game_name} - {renewItem.delivery_profile}</DialogTitle>
        <DialogDescription>{balance !== null ? 'Se paga con tu saldo y los días se suman al instante.' : 'Deposita el monto y adjunta tu comprobante.'}</DialogDescription>
      </DialogHeader>
      <div className="auth-form">
        <p>Vence el {fmtDate(renewItem.valid_until)}. La renovación suma {periodLabel(renewItem.duration_days ?? renewProduct?.duration_days ?? 30)}{renewItem.valid_until ? `: nuevo vencimiento ${fmtDate(addPeriod(renewItem.valid_until, renewItem.duration_days ?? renewProduct?.duration_days ?? 30))}` : ''}.</p>
        <p><strong>{withBalance ? 'Total a pagar' : 'Total a depositar'}: {money(renewPrice)}</strong></p>
        <PayMethodPicker total={renewPrice} />
        {short ? null : withBalance ? (
          <p style={{ fontSize: 13, background: '#0f2b1f', border: '1px solid #1f6b46', borderRadius: 8, padding: 10 }}>
            Los días se suman al instante, sin esperar aprobación.
          </p>
        ) : (
          <>
            <BankAccountsBox banks={banks} />
            <label>Referencia NC<input value={pay.reference} onChange={e => pay.setReference(e.target.value)} /></label>
            <label>Fecha del depósito<input type="date" value={pay.depositDate} onChange={e => pay.setDepositDate(e.target.value)} /></label>
            <ReceiptPicker receipt={pay.receipt} onChange={pay.setReceipt} />
          </>
        )}
        <ConditionsToggle />
        <CheckboxRow checked={pay.acceptService && pay.acceptTerms} onChange={v => { pay.setAcceptService(v); pay.setAcceptTerms(v) }}>Acepto los términos y las condiciones del servicio</CheckboxRow>
        <StickySubmit message={message} loading={loading} label={short ? 'Recargar saldo para renovar' : withBalance ? `Renovar con saldo · ${money(renewPrice)}` : 'Enviar renovación'} onClick={() => { if (short) { setMessage(''); setModal('wallet') } else void submitRenewal() }} />
      </div>
    </>
  )
}
