// "Mi saldo": ver saldo, recargar por WhatsApp y ver movimientos.
// La recarga ya no sube comprobante a la página: el cliente deposita y manda
// la foto por WhatsApp con sus datos; el administrador le suma el saldo en 💰 Saldo.
import { useEffect, useState } from 'react'
import { MessageCircle } from 'lucide-react'
import { DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { money } from '@/data/catalog'
import { fmtDate, gtDate } from '@/lib/dates'
import { STORE_WHATSAPP } from '@/lib/whatsapp'
import { useStore } from '@/store/StoreProvider'
import { MOVEMENT_LABEL, TOPUP_STATUS_LABEL, fetchMyWallet, type WalletMovement, type WalletTopup } from './wallet'

const QUICK = [25, 50, 100, 200]
const box = { background: '#101e2e', border: '1px solid #194c6c', borderRadius: 10, padding: 12 }

export function WalletDialog() {
  const { supabase, user, balance, refreshBalance, banks } = useStore()
  const [amount, setAmount] = useState('')
  const [me, setMe] = useState<{ full_name: string | null; whatsapp: string | null } | null>(null)
  const [topups, setTopups] = useState<WalletTopup[]>([])
  const [movements, setMovements] = useState<WalletMovement[]>([])

  async function load() {
    if (!user) return
    const [r, prof] = await Promise.all([
      fetchMyWallet(supabase, user.id),
      supabase.from('profiles').select('full_name,whatsapp').eq('id', user.id).maybeSingle(),
    ])
    setTopups(r.topups)
    setMovements(r.movements)
    setMe((prof.data ?? null) as { full_name: string | null; whatsapp: string | null } | null)
    void refreshBalance(user.id)
  }
  useEffect(() => { void load() }, [user?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const value = Number(amount)
  const pending = topups.filter(t => t.status === 'pending')
  const meta = ((user as unknown as { user_metadata?: { full_name?: string } } | null)?.user_metadata ?? {})
  const name = (me?.full_name || meta.full_name || '').trim()
  const phone = (me?.whatsapp || '').trim()
  const text = [
    'Hola Samuel Store, quiero recargar saldo. 💰',
    '',
    `Nombre: ${name || '(sin nombre)'}`,
    `Correo: ${user?.email ?? ''}`,
    ...(phone ? [`WhatsApp: ${phone}`] : []),
    value > 0 ? `Monto depositado: ${money(value)}` : 'Monto depositado: ',
    '',
    'Te envío la foto de mi comprobante 👇',
  ].join('\n')
  const waLink = `https://wa.me/${STORE_WHATSAPP}?text=${encodeURIComponent(text)}`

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

        <h4 style={{ margin: '6px 0 0' }}>Recargar saldo</h4>
        <ol style={{ margin: 0, paddingLeft: 20, fontSize: 14, display: 'grid', gap: 4 }}>
          <li>Deposita <strong>la cantidad que quieras</strong> a una de estas cuentas.</li>
          <li>Toca <strong>“Enviar comprobante por WhatsApp”</strong> y manda la foto de tu boleta.</li>
          <li>Te sumamos el saldo y te avisamos por WhatsApp.</li>
        </ol>
        <div style={{ backgroundColor: '#003366', padding: 15, borderRadius: 8 }}>
          <h4 style={{ margin: '0 0 10px' }}>Datos para depositar</h4>
          {banks.length === 0 && <p>No hay cuentas bancarias disponibles.</p>}
          {banks.map(b => (
            <div key={b.id} style={{ marginBottom: 10 }}>
              <p>Banco: <strong>{b.bank_name}</strong></p>
              <p>Cuenta{b.account_type ? ` ${b.account_type}` : ''}: <strong>{b.account_number}</strong></p>
              <p>Titular: <strong>{b.account_holder}</strong></p>
            </div>
          ))}
        </div>
        <label>¿Cuánto depositaste? (opcional, nos ayuda a ir más rápido)
          <input type="number" inputMode="decimal" min="0" step="0.01" value={amount} onChange={e => setAmount(e.target.value)} placeholder="Ej. 25" />
        </label>
        <div role="group" aria-label="Montos rápidos" style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {QUICK.map(q => (
            <button key={q} type="button" className={value === q ? 'button small' : 'button small secondary'} onClick={() => setAmount(String(q))}>{money(q)}</button>
          ))}
        </div>
        <div style={{ ...box, fontSize: 13 }}>
          <p style={{ opacity: 0.8, marginBottom: 4 }}>Se enviará con tus datos:</p>
          <p><strong>{name || 'Sin nombre'}</strong> · {user?.email}{phone ? ` · ${phone}` : ''}</p>
        </div>
        <a className="button" href={waLink} target="_blank" rel="noreferrer" style={{ background: '#25d366', borderColor: '#25d366', color: '#04210f', justifyContent: 'center' }}>
          <MessageCircle size={18} /> Enviar comprobante por WhatsApp
        </a>
        <p style={{ fontSize: 12, opacity: 0.7, margin: 0 }}>El saldo no es transferible y es para usar en productos y servicios de Samuel Store. Las devoluciones se explican en los Términos.</p>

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
      </div>
    </>
  )
}
