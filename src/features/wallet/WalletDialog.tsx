// "Mi saldo": ver saldo, recargar con un depósito y ver movimientos.
import { useEffect, useState } from 'react'
import { DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { money } from '@/data/catalog'
import { BankAccountsBox, CheckboxRow, ReceiptPicker, StickySubmit } from '@/features/checkout/PaymentFields'
import { fmtDate, gtDate } from '@/lib/dates'
import { receiptProblem, removeReceipt, uploadReceipt } from '@/lib/receipts'
import { STORE_WHATSAPP } from '@/lib/whatsapp'
import { useStore } from '@/store/StoreProvider'
import { MOVEMENT_LABEL, TOPUP_STATUS_LABEL, WALLET_MIN_TOPUP, fetchMyWallet, type WalletMovement, type WalletTopup } from './wallet'

const QUICK = [50, 100, 200, 500]
const box = { background: '#101e2e', border: '1px solid #194c6c', borderRadius: 10, padding: 12 }

export function WalletDialog() {
  const { supabase, user, balance, refreshBalance, banks, loading, setLoading, message, setMessage, showToast } = useStore()
  const [amount, setAmount] = useState('')
  const [reference, setReference] = useState('')
  const [depositDate, setDepositDate] = useState('')
  const [receipt, setReceipt] = useState<File | null>(null)
  const [accept, setAccept] = useState(false)
  const [topups, setTopups] = useState<WalletTopup[]>([])
  const [movements, setMovements] = useState<WalletMovement[]>([])
  const [sentLink, setSentLink] = useState('')

  async function load() {
    if (!user) return
    const r = await fetchMyWallet(supabase, user.id)
    setTopups(r.topups)
    setMovements(r.movements)
    void refreshBalance(user.id)
  }
  useEffect(() => { void load() }, [user?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const value = Number(amount)
  const pending = topups.filter(t => t.status === 'pending')

  async function submit() {
    if (!user) return
    if (!Number.isFinite(value) || value < WALLET_MIN_TOPUP) { setMessage(`La recarga mínima es de ${money(WALLET_MIN_TOPUP)}.`); return }
    if (Math.round(value * 100) !== value * 100) { setMessage('Escribe el monto con máximo 2 decimales.'); return }
    if (!reference.trim() || !depositDate || !receipt) { setMessage('Completa todos los campos y adjunta el comprobante.'); return }
    if (!accept) { setMessage('Debes aceptar que el saldo no es reembolsable.'); return }
    const problem = receiptProblem(receipt)
    if (problem) { setMessage(problem); return }
    setLoading(true)
    setMessage('Subiendo comprobante...')
    const uploaded = await uploadReceipt(supabase, user.id, receipt)
    if ('error' in uploaded) { setLoading(false); setMessage(`Error al subir boleta: ${uploaded.error}`); return }
    const { error } = await supabase.rpc('request_wallet_topup', {
      p_amount: value, p_reference_nc: reference.trim(), p_deposit_date: depositDate, p_receipt_path: uploaded.path,
    })
    if (error) {
      await removeReceipt(supabase, uploaded.path)
      setLoading(false)
      setMessage(`No se pudo enviar la recarga: ${error.message}`)
      return
    }
    setLoading(false)
    setMessage('')
    const text = `Hola Samuel Store, envié una recarga de saldo de ${money(value)}.\nReferencia NC: ${reference.trim()}\nYa subí mi comprobante en la tienda.`
    setSentLink(`https://wa.me/${STORE_WHATSAPP}?text=${encodeURIComponent(text)}`)
    setAmount(''); setReference(''); setDepositDate(''); setReceipt(null); setAccept(false)
    showToast('Recarga enviada. Se suma a tu saldo cuando la aprobemos.')
    await load()
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Mi saldo</DialogTitle>
        <DialogDescription>Recarga una vez y compra al instante, sin subir comprobante en cada pedido.</DialogDescription>
      </DialogHeader>
      <div className="auth-form">
        <div style={{ ...box, textAlign: 'center', background: 'linear-gradient(120deg,#0c2a44,#101e2e)' }}>
          <p style={{ fontSize: 13, opacity: 0.8 }}>Saldo disponible</p>
          <strong style={{ fontSize: 34, color: '#31d6ff' }}>{money(balance ?? 0)}</strong>
          {pending.length > 0 && <p style={{ fontSize: 13, color: '#ffcc00', marginTop: 4 }}>En revisión: {money(pending.reduce((t, x) => t + x.amount, 0))}</p>}
        </div>

        {sentLink && (
          <div style={{ ...box, borderColor: '#1f6b46', background: '#0f2b1f' }}>
            <p><strong>¡Recarga enviada!</strong> Cuando la aprobemos, el saldo aparece aquí.</p>
            <a className="button small" style={{ marginTop: 8 }} href={sentLink} target="_blank" rel="noreferrer">Avisar por WhatsApp</a>
          </div>
        )}

        <h4 style={{ margin: '6px 0 0' }}>Recargar saldo</h4>
        <div role="group" aria-label="Montos rápidos" style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {QUICK.map(q => (
            <button key={q} type="button" className={value === q ? 'button small' : 'button small secondary'} onClick={() => setAmount(String(q))}>{money(q)}</button>
          ))}
        </div>
        <label>Monto a recargar (mínimo {money(WALLET_MIN_TOPUP)})
          <input type="number" inputMode="decimal" min={WALLET_MIN_TOPUP} step="0.01" value={amount} onChange={e => setAmount(e.target.value)} placeholder="Ej. 100" />
        </label>
        <BankAccountsBox banks={banks} />
        <label>Referencia NC<input value={reference} onChange={e => setReference(e.target.value)} /></label>
        <label>Fecha del depósito<input type="date" value={depositDate} onChange={e => setDepositDate(e.target.value)} /></label>
        <ReceiptPicker receipt={receipt} onChange={setReceipt} />
        <CheckboxRow checked={accept} onChange={setAccept}>Entiendo que el saldo <strong>no es reembolsable</strong> y solo se usa en productos y servicios de Samuel Store.</CheckboxRow>
        <StickySubmit message={message} loading={loading}
          label={value >= WALLET_MIN_TOPUP ? `Enviar recarga de ${money(value)}` : 'Enviar recarga'}
          onClick={() => { void submit() }} />

        {topups.length > 0 && (
          <>
            <h4 style={{ margin: '6px 0 0' }}>Mis recargas</h4>
            <div style={{ display: 'grid', gap: 6 }}>
              {topups.slice(0, 8).map(t => (
                <div key={t.id} style={{ ...box, display: 'flex', justifyContent: 'space-between', gap: 8, padding: 10 }}>
                  <span>
                    <strong>{money(t.status === 'approved' && t.credited !== null ? Number(t.credited) : t.amount)}</strong>
                    <span style={{ display: 'block', fontSize: 12, opacity: 0.75 }}>NC {t.reference_nc} · {fmtDate(gtDate(t.created_at))}</span>
                    {t.note && <span style={{ display: 'block', fontSize: 12, opacity: 0.85 }}>{t.note}</span>}
                  </span>
                  <span style={{ fontSize: 13, fontWeight: 700, color: t.status === 'approved' ? '#25d366' : t.status === 'rejected' ? '#ff6b6b' : '#ffcc00' }}>{TOPUP_STATUS_LABEL[t.status]}</span>
                </div>
              ))}
            </div>
          </>
        )}

        <h4 style={{ margin: '6px 0 0' }}>Movimientos</h4>
        {movements.length === 0 ? <p style={{ fontSize: 13, opacity: 0.75 }}>Todavía no tienes movimientos.</p> : (
          <div style={{ display: 'grid', gap: 4 }}>
            {movements.slice(0, 20).map(m => (
              <div key={m.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, borderBottom: '1px solid #25415a', padding: '6px 0', fontSize: 14 }}>
                <span>
                  {MOVEMENT_LABEL[m.kind]}
                  <span style={{ display: 'block', fontSize: 12, opacity: 0.7 }}>{fmtDate(gtDate(m.created_at))}{m.note ? ` · ${m.note}` : ''}</span>
                </span>
                <span style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                  <strong style={{ color: m.amount > 0 ? '#25d366' : '#ff8f8f' }}>{m.amount > 0 ? '+' : '−'}{money(Math.abs(m.amount))}</strong>
                  <span style={{ display: 'block', fontSize: 12, opacity: 0.7 }}>Saldo: {money(m.balance_after)}</span>
                </span>
              </div>
            ))}
          </div>
        )}
        <p style={{ fontSize: 12, opacity: 0.7 }}>El saldo no es reembolsable ni transferible y solo se usa en Samuel Store.</p>
      </div>
    </>
  )
}
