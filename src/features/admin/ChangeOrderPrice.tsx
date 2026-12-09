// Bajar el precio de un pedido (descuento por WhatsApp). Si se pagó con
// saldo, la diferencia regresa al saldo del cliente. Archivo SQL 17.
import { useState } from 'react'
import { money } from '@/data/catalog'
import { useStore } from '@/store/StoreProvider'
import type { Order } from '@/store/types'
import { isBalanceOrder } from '@/features/wallet/wallet'

export function ChangeOrderPrice({ o }: { o: Order }) {
  const { supabase, showToast, refreshAdmin } = useStore()
  const [open, setOpen] = useState(false)
  const [price, setPrice] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  if (o.status === 'rejected' || o.status === 'cancelled') return null
  const current = Number(o.amount)
  const n = Number(price)
  const valid = price.trim() !== '' && n > 0 && n < current

  async function save() {
    if (!valid) { showToast(`Escribe un precio menor que ${money(current)}.`); return }
    const diff = current - n
    const extra = isBalanceOrder(o) ? `\n\nSe pagó con saldo: ${money(diff)} regresan a su saldo.` : ''
    if (!window.confirm(`¿Cambiar el precio de ${money(current)} a ${money(n)}?${extra}`)) return
    setBusy(true)
    const { error } = await supabase.rpc('admin_set_order_price', { p_order_id: o.id, p_new_total: n, p_note: note })
    setBusy(false)
    if (error) { showToast(/admin_set_order_price/.test(error.message) ? 'Primero corre el archivo SQL 17 en Supabase.' : `No se pudo cambiar: ${error.message}`); return }
    showToast(isBalanceOrder(o) ? `Listo: ahora cuesta ${money(n)} y se devolvieron ${money(diff)} a su saldo.` : `Listo: ahora cuesta ${money(n)}.`)
    setOpen(false); setPrice(''); setNote('')
    await refreshAdmin()
  }

  if (!open) {
    return (
      <button type="button" className="button secondary small" onClick={() => setOpen(true)}>
        💲 Cambiar precio{o.original_amount ? ` (antes ${money(Number(o.original_amount))})` : ''}
      </button>
    )
  }
  return (
    <div className="price-box">
      <strong>Cambiar precio · ahora {money(current)}</strong>
      <input type="number" inputMode="decimal" min="0.01" step="0.01" aria-label="Precio nuevo" placeholder="Precio nuevo, Ej. 165" value={price} onChange={e => setPrice(e.target.value)} />
      <input aria-label="Nota del descuento" placeholder="Nota (opcional), Ej. descuento cliente frecuente" value={note} onChange={e => setNote(e.target.value)} />
      {valid && <p style={{ margin: 0, fontSize: 13, color: '#25d366' }}>Descuento: {money(current - n)}{isBalanceOrder(o) ? ' · regresa a su saldo' : ''}</p>}
      <div style={{ display: 'flex', gap: 8 }}>
        <button type="button" className="button secondary small" onClick={() => { setOpen(false); setPrice(''); setNote('') }}>Cancelar</button>
        <button type="button" className="button small" disabled={busy} onClick={() => { void save() }}>{busy ? 'Guardando…' : 'Guardar precio'}</button>
      </div>
    </div>
  )
}
