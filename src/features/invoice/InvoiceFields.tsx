import { useEffect, useState } from 'react'
import { CheckboxRow } from '@/features/checkout/PaymentFields'
import type { Supabase } from '@/lib/supabase'
import { CF_LIMIT, myInvoiceDefaults, type InvoiceDraft } from './invoice'

/** Estado de la casilla de factura, lleno con lo que el cliente guardó la vez pasada. */
export function useInvoiceDraft(sb: Supabase, active: boolean) {
  const [draft, setDraft] = useState<InvoiceDraft>({ want: false, kind: 'cf', nit: '', name: '' })
  useEffect(() => {
    if (!active) return
    let alive = true
    void myInvoiceDefaults(sb).then(d => { if (alive && d) setDraft(d) })
    return () => { alive = false }
  }, [sb, active])
  return [draft, setDraft] as const
}

/** "¿Necesitas factura?" con consumidor final o NIT. */
export function InvoiceFields({ draft, onChange, total, alwaysOn = false }: { draft: InvoiceDraft; onChange: (d: InvoiceDraft) => void; total: number; alwaysOn?: boolean }) {
  const cfBlocked = total >= CF_LIMIT
  const kind = cfBlocked ? 'nit' : draft.kind
  return (
    <div className="invoice-box">
      {alwaysOn ? <strong style={{ fontSize: 14 }}>Datos para tu factura</strong> : <CheckboxRow checked={draft.want} onChange={v => onChange({ ...draft, want: v, kind: cfBlocked ? 'nit' : draft.kind })}>¿Necesitas factura?</CheckboxRow>}
      {(draft.want || alwaysOn) && (
        <>
          <div className="invoice-kinds" role="radiogroup" aria-label="Tipo de factura">
            <button type="button" role="radio" aria-checked={kind === 'nit'} className={kind === 'nit' ? 'on' : ''} onClick={() => onChange({ ...draft, kind: 'nit' })}>Con NIT o DPI</button>
            <button type="button" role="radio" aria-checked={kind === 'cf'} className={kind === 'cf' ? 'on' : ''} disabled={cfBlocked} onClick={() => onChange({ ...draft, kind: 'cf' })}>Consumidor final (CF)</button>
          </div>
          {kind === 'nit' && (
            <>
              <input aria-label="NIT o DPI" placeholder="NIT o DPI, ej. 1234567-8" value={draft.nit} onChange={e => onChange({ ...draft, nit: e.target.value })} />
              <input aria-label="Nombre en la factura" placeholder="Nombre en la factura" value={draft.name} onChange={e => onChange({ ...draft, name: e.target.value })} />
            </>
          )}
          <p className="invoice-note">
            {cfBlocked ? 'Las compras de Q2,500 o más necesitan NIT o DPI. ' : ''}
            La factura se emite cuando tu pedido ya fue entregado y la ves en Mis pedidos. Tus datos se guardan para la próxima.
          </p>
        </>
      )}
    </div>
  )
}
