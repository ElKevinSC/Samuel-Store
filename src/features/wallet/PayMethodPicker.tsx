// Forma de pago: todo se paga con saldo. El depósito por pedido queda
// solo como respaldo si el saldo no se pudo leer (por ejemplo, sin el SQL 12).
import { useState } from 'react'
import { money } from '@/data/catalog'
import { useStore } from '@/store/StoreProvider'

export type PayMethod = 'balance' | 'deposit'

/** Con saldo disponible en la base de datos se paga siempre con saldo. */
export function usePayMethod(_total: number) {
  const { balance } = useStore()
  const [, setMethod] = useState<PayMethod>('balance')
  return [balance !== null ? 'balance' : 'deposit', setMethod] as const
}

export function PayMethodPicker({ total }: { method?: PayMethod; onChange?: (m: PayMethod) => void; total: number }) {
  const { balance, setModal, setMessage } = useStore()
  if (balance === null) return null
  const missing = Math.max(0, Math.round((total - balance) * 100) / 100)
  const openWallet = () => { setMessage(''); setModal('wallet') }
  return (
    <div style={{ border: `2px solid ${missing > 0 ? '#ffcc00' : '#00a3ff'}`, background: '#0c2a44', borderRadius: 10, padding: 12, display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'baseline' }}>
        <strong>💰 Pagas con tu saldo</strong>
        <span style={{ fontSize: 14 }}>Tienes <strong style={{ color: '#31d6ff' }}>{money(balance)}</strong></span>
      </div>
      {missing > 0 ? (
        <>
          <p style={{ fontSize: 13, color: '#ffcc00', margin: 0 }}>Te faltan <strong>{money(missing)}</strong>. Toca <button type="button" onClick={openWallet} style={{ color: '#31d6ff', textDecoration: 'underline', fontWeight: 700 }}>Recargar saldo</button>, deposita la cantidad que quieras y vuelve aquí: lo que elegiste se guarda.</p>
        </>
      ) : (
        <p style={{ fontSize: 13, color: '#25d366', margin: 0 }}>Sin comprobante · se descuenta al instante.</p>
      )}
    </div>
  )
}
