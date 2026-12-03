// Elegir cómo pagar: con saldo (revendedores) o con depósito bancario.
import { useState } from 'react'
import { money } from '@/data/catalog'
import { useStore } from '@/store/StoreProvider'

export type PayMethod = 'balance' | 'deposit'

/** Empieza en "saldo" si alcanza para pagar; si no, en "depósito". */
export function usePayMethod(total: number) {
  const { balance } = useStore()
  return useState<PayMethod>(() => (balance !== null && balance > 0 && balance >= total ? 'balance' : 'deposit'))
}

const option = (on: boolean) => ({
  textAlign: 'left' as const, padding: 12, borderRadius: 10, cursor: 'pointer', color: '#fff',
  border: `2px solid ${on ? '#00a3ff' : '#2b3c50'}`, background: on ? '#0c2a44' : '#101823',
  display: 'flex', flexDirection: 'column' as const, gap: 3,
})

export function PayMethodPicker({ method, onChange, total }: { method: PayMethod; onChange: (m: PayMethod) => void; total: number }) {
  const { balance, setModal, setMessage } = useStore()
  if (balance === null) return null
  const missing = Math.max(0, total - balance)
  return (
    <div>
      <p style={{ fontWeight: 700, marginBottom: 6 }}>¿Cómo quieres pagar?</p>
      <div role="radiogroup" aria-label="Forma de pago" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
        <button type="button" role="radio" aria-checked={method === 'balance'} style={option(method === 'balance')} onClick={() => onChange('balance')}>
          <strong>💰 Con mi saldo</strong>
          <span style={{ fontSize: 12, opacity: 0.85 }}>Tienes {money(balance)}</span>
          <span style={{ fontSize: 12, color: missing > 0 ? '#ffcc00' : '#25d366' }}>{missing > 0 ? `Te faltan ${money(missing)}` : 'Sin comprobante · al instante'}</span>
        </button>
        <button type="button" role="radio" aria-checked={method === 'deposit'} style={option(method === 'deposit')} onClick={() => onChange('deposit')}>
          <strong>🏦 Depósito</strong>
          <span style={{ fontSize: 12, opacity: 0.85 }}>Depositas y subes tu comprobante</span>
        </button>
      </div>
      {method === 'balance' && missing > 0 && (
        <p style={{ fontSize: 13, marginTop: 8, color: '#ffcc00' }}>
          Tu saldo no alcanza para este pedido.{' '}
          <button type="button" style={{ textDecoration: 'underline', color: '#00a3ff' }} onClick={() => { setMessage(''); setModal('wallet') }}>Recargar saldo</button>
        </p>
      )}
    </div>
  )
}
