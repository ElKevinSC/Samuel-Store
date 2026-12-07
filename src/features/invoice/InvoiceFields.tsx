import { useEffect, useState } from 'react'
import type { Supabase } from '@/lib/supabase'
import { CF_LIMIT, draftFromPref, formatNit, invoiceProblem, myInvoicePref, saveInvoicePref, type InvoiceDraft, type InvoicePref } from './invoice'

/** Lo que el cliente respondió sobre la factura (null mientras carga o si falla). */
export function useInvoicePref(sb: Supabase, active: boolean) {
  const [pref, setPref] = useState<InvoicePref | null>(null)
  useEffect(() => {
    if (!active) return
    let alive = true
    void myInvoicePref(sb).then(p => { if (alive) setPref(p) })
    return () => { alive = false }
  }, [sb, active])
  return [pref, setPref] as const
}

/** NIT o CF, y nombre. */
export function InvoiceFields({ draft, onChange, total }: { draft: InvoiceDraft; onChange: (d: InvoiceDraft) => void; total: number }) {
  const cfBlocked = total >= CF_LIMIT
  const kind = cfBlocked ? 'nit' : draft.kind
  return (
    <>
      <div className="invoice-kinds" role="radiogroup" aria-label="Tipo de factura">
        <button type="button" role="radio" aria-checked={kind === 'nit'} className={kind === 'nit' ? 'on' : ''} onClick={() => onChange({ ...draft, kind: 'nit' })}>Con NIT o DPI</button>
        <button type="button" role="radio" aria-checked={kind === 'cf'} className={kind === 'cf' ? 'on' : ''} disabled={cfBlocked} onClick={() => onChange({ ...draft, kind: 'cf' })}>Consumidor final (CF)</button>
      </div>
      {kind === 'nit' && (
        <>
          <input aria-label="NIT o DPI" placeholder="NIT o DPI, ej. 1234567-8" value={draft.nit} onChange={e => onChange({ ...draft, kind: 'nit', nit: e.target.value })} />
          <input aria-label="Nombre en la factura" placeholder="Nombre en la factura" value={draft.name} onChange={e => onChange({ ...draft, kind: 'nit', name: e.target.value })} />
        </>
      )}
      {cfBlocked && <p className="invoice-note">Las compras de Q2,500 o más necesitan NIT o DPI.</p>}
    </>
  )
}

const prefLabel = (p: InvoicePref) => (p.nit === 'CF' ? 'Consumidor final (CF)' : `${p.name ?? ''} · NIT ${formatNit(p.nit)}`)

/**
 * Al comprar: se pregunta UNA sola vez. Si dice que no, no vuelve a salir
 * (lo puede activar en Mis pedidos). Si dice que sí, se usa solo en cada compra.
 */
export function InvoiceChoice({ sb, draft, onChange, total }: { sb: Supabase; draft: InvoiceDraft; onChange: (d: InvoiceDraft) => void; total: number }) {
  const [pref, setPref] = useInvoicePref(sb, true)
  const [answer, setAnswer] = useState<'yes' | 'no' | null>(null)
  useEffect(() => { if (pref?.asked) onChange(draftFromPref(pref)) }, [pref]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!pref) return null

  // Ya respondió antes.
  if (pref.asked) {
    if (!pref.nit) return null
    // CF guardado pero la compra es de Q2,500 o más: aquí sí se piden los datos.
    if (pref.nit === 'CF' && total >= CF_LIMIT) {
      return <div className="invoice-box"><strong style={{ fontSize: 14 }}>Datos para tu factura</strong><InvoiceFields draft={draft} onChange={onChange} total={total} /></div>
    }
    return <p className="invoice-line">🧾 Factura: {prefLabel(pref)}</p>
  }

  const decline = () => {
    setAnswer('no')
    onChange({ ...draft, want: false })
    void saveInvoicePref(sb, { ...draft, want: false }).then(() => setPref({ asked: true, nit: null, name: null }))
  }

  // Primera vez: una sola pregunta.
  if (answer === 'no') return null
  if (answer === 'yes') {
    return (
      <div className="invoice-box">
        <strong style={{ fontSize: 14 }}>Datos para tu factura</strong>
        <InvoiceFields draft={draft} onChange={onChange} total={total} />
        <p className="invoice-note">Se guardan para tus próximas compras. Puedes cambiarlos en Mis pedidos.</p>
        <button type="button" className="invoice-link" onClick={decline}>Mejor no quiero factura</button>
      </div>
    )
  }
  return (
    <div className="invoice-box">
      <strong style={{ fontSize: 14 }}>🧾 ¿Quieres factura en tus compras?</strong>
      <p className="invoice-note">Solo te lo preguntamos esta vez. Puedes cambiarlo cuando quieras en Mis pedidos.</p>
      <div style={{ display: 'flex', gap: 8 }}>
        <button type="button" className="button secondary small" onClick={decline}>No, gracias</button>
        <button type="button" className="button small" onClick={() => { setAnswer('yes'); onChange({ ...draft, want: true, kind: total >= CF_LIMIT ? 'nit' : draft.kind }) }}>Sí, quiero factura</button>
      </div>
    </div>
  )
}

/** Mis pedidos: ver y cambiar la preferencia de factura. */
export function InvoicePrefBox({ sb, onChanged }: { sb: Supabase; onChanged: (p: InvoicePref) => void }) {
  const [pref, setPref] = useInvoicePref(sb, true)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState<InvoiceDraft>({ want: true, kind: 'cf', nit: '', name: '' })
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (pref) onChanged(pref) }, [pref]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!pref) return null

  async function save(d: InvoiceDraft) {
    const p = invoiceProblem(d, 0)
    if (p) { setMsg(p); return }
    setBusy(true)
    const err = await saveInvoicePref(sb, d)
    setBusy(false)
    if (err) { setMsg(err); return }
    setMsg(''); setEditing(false)
    setPref({ asked: true, nit: d.want ? (d.kind === 'cf' ? 'CF' : d.nit.replace(/[\s.-]/g, '').toUpperCase()) : null, name: d.want ? (d.kind === 'cf' ? 'Consumidor final' : d.name.trim()) : null })
  }

  if (editing) {
    return (
      <div className="invoice-box">
        <strong style={{ fontSize: 14 }}>Datos para tus facturas</strong>
        <InvoiceFields draft={draft} onChange={d => { setMsg(''); setDraft({ ...d, want: true }) }} total={0} />
        {msg && <p role="status" style={{ color: '#ff6b6b', margin: 0, fontSize: 13 }}>{msg}</p>}
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="button secondary small" onClick={() => { setEditing(false); setMsg('') }}>Cancelar</button>
          <button type="button" className="button small" disabled={busy} onClick={() => { void save(draft) }}>{busy ? 'Guardando…' : 'Guardar'}</button>
        </div>
        <p className="invoice-note">Se usa en tus compras nuevas y en las entregadas que aún no tienen factura.</p>
      </div>
    )
  }
  return (
    <div className="invoice-pref">
      {pref.nit
        ? <span>🧾 Pides factura: <strong>{prefLabel(pref)}</strong></span>
        : <span>🧾 No estás pidiendo factura.</span>}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button type="button" className="button secondary small" onClick={() => { setDraft(pref.nit ? draftFromPref(pref) : { want: true, kind: 'cf', nit: '', name: '' }); setEditing(true) }}>{pref.nit ? 'Cambiar datos' : 'Quiero factura'}</button>
        {pref.nit && <button type="button" className="button secondary small" disabled={busy} onClick={() => { void save({ want: false, kind: 'cf', nit: '', name: '' }) }}>Ya no quiero factura</button>}
      </div>
    </div>
  )
}
