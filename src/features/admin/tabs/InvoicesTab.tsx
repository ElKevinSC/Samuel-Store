// Admin → Facturas: pedidos entregados por facturar en la SAT (archivo SQL 16).
import { useCallback, useEffect, useMemo, useState } from 'react'
import { money } from '@/data/catalog'
import { copyText } from '@/lib/clipboard'
import { formatNit, loadInvoicing, type InvoicingConfig } from '@/features/invoice/invoice'
import { useStore } from '@/store/StoreProvider'

type QueueRow = {
  id: string
  numero: string
  cliente: string
  correo: string
  entregado: string
  total: number
  nit: string
  nombre: string
  pidio_factura: boolean
  autorizacion: string | null
  facturado: boolean
  facturado_el: string | null
  detalle: string | null
}

const SAT_URL = 'https://portal.sat.gob.gt/portal/'
const fecha = (d: string | null) => (d ? d.split('-').reverse().join('/') : '')

export function InvoicesTab() {
  const { supabase } = useStore()
  const [cfg, setCfg] = useState<InvoicingConfig | null>(null)
  const [rows, setRows] = useState<QueueRow[]>([])
  const [error, setError] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const [auth, setAuth] = useState<Record<string, string>>({})
  const [picked, setPicked] = useState<string[]>([])
  const [groupAuth, setGroupAuth] = useState('')
  const [copied, setCopied] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [sure, setSure] = useState(false)

  const reload = useCallback(async () => {
    const c = await loadInvoicing(supabase, true)
    setCfg(c)
    const { data, error: e } = await supabase.rpc('admin_invoice_queue')
    if (e) { setError(e.message); setRows([]); return }
    setError('')
    setRows(((data ?? []) as QueueRow[]).map(r => ({ ...r, total: Number(r.total) })))
  }, [supabase])
  useEffect(() => { void reload() }, [reload])

  const pending = useMemo(() => rows.filter(r => !r.facturado), [rows])
  const done = useMemo(() => rows.filter(r => r.facturado), [rows])
  const pendingTotal = pending.reduce((t, r) => t + r.total, 0)

  /** Encender para siempre (no se puede apagar). */
  async function turnOn() {
    if (!sure) { setMsg('Marca primero que ya estás inscrito en la SAT.'); return }
    setBusy(true)
    const { error: e } = await supabase.rpc('admin_set_invoicing', { p_enabled: true })
    setBusy(false)
    if (e) { setMsg(`No se pudo encender: ${e.message}`); return }
    setConfirming(false)
    setMsg('Facturación encendida. Desde hoy tus clientes pueden pedir factura.')
    await reload()
  }

  async function mark(ids: string[], number: string) {
    if (!number.trim()) { setMsg('Pega primero el número de autorización de la SAT.'); return }
    setBusy(true)
    const { data, error: e } = await supabase.rpc('admin_mark_invoiced', { p_order_ids: ids, p_auth: number.trim() })
    setBusy(false)
    if (e) { setMsg(`No se pudo marcar: ${e.message}`); return }
    setMsg(`Listo: ${Number(data ?? 0)} pedido(s) marcados como facturados. El cliente ya lo ve en Mis pedidos.`)
    setPicked([]); setGroupAuth('')
    setAuth(a => { const n = { ...a }; ids.forEach(id => delete n[id]); return n })
    await reload()
  }

  async function undo(id: string) {
    setBusy(true)
    const { error: e } = await supabase.rpc('admin_unmark_invoiced', { p_order_id: id })
    setBusy(false)
    if (e) { setMsg(`No se pudo deshacer: ${e.message}`); return }
    await reload()
  }

  async function copy(r: QueueRow) {
    const text = `NIT: ${r.nit === 'CF' ? 'CF' : r.nit}\nNombre: ${r.nombre}\nDescripción: ${r.detalle ?? 'Productos digitales'}\nTotal: ${money(r.total)}`
    if (await copyText(text)) { setCopied(r.id); setTimeout(() => setCopied(''), 1500) }
  }

  if (error) {
    return (
      <div className="admin-form">
        <h3>🧾 Facturas</h3>
        <p style={{ color: '#ffb020' }}>Falta correr el archivo SQL 16 (facturas) en Supabase. ({error})</p>
      </div>
    )
  }

  return (
    <div className="admin-form invoices-tab">
      <h3>🧾 Facturas</h3>

      {cfg?.enabled ? (
        <div className="invoice-switch">
          <div>
            <strong>✅ Facturación encendida</strong>
            <p>Desde {fecha(cfg.since)}. Tus clientes pueden pedir factura con NIT o CF. Ya no se puede apagar.</p>
          </div>
        </div>
      ) : confirming ? (
        <div className="invoice-box">
          <strong>¿Encender la facturación?</strong>
          <p className="invoice-note" style={{ fontSize: 13 }}>
            Desde hoy, cada pedido entregado aparecerá aquí para facturarlo y a tus clientes se les preguntará una vez si quieren factura.
            <strong> Una vez encendida no se puede apagar.</strong>
          </p>
          <label style={{ display: 'flex', flexDirection: 'row', gap: 10, alignItems: 'center', fontSize: 14 }}>
            <input type="checkbox" checked={sure} onChange={e => { setSure(e.target.checked); setMsg('') }} style={{ width: 22, height: 22, margin: 0 }} />
            <span>Ya estoy inscrito en la SAT y habilitado para emitir FEL</span>
          </label>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="button secondary small" onClick={() => { setConfirming(false); setSure(false); setMsg('') }}>Todavía no</button>
            <button type="button" className="button small" disabled={busy} onClick={() => { void turnOn() }}>Sí, encender para siempre</button>
          </div>
        </div>
      ) : (
        <div className="invoice-switch">
          <div>
            <strong>Facturación apagada</strong>
            <p>Tus clientes no ven la opción de factura. Enciéndela cuando ya estés inscrito en la SAT.</p>
          </div>
          <button type="button" className="button small" disabled={busy || !cfg} onClick={() => setConfirming(true)}>Encender</button>
        </div>
      )}

      {msg && <p role="status" style={{ color: '#00a3ff', margin: 0 }}>{msg}</p>}

      <h4 style={{ margin: '8px 0 0' }}>Por facturar ({pending.length}) · {money(pendingTotal)}</h4>
      <p className="invoice-note" style={{ margin: 0 }}>
        Emite cada factura en la Agencia Virtual o la app FEL de la SAT y pega aquí el número de autorización.
        Las ventas a consumidor final menores de Q50 del mismo día puedes juntarlas en una sola factura: márcalas y usa un solo número.
      </p>
      {pending.length === 0 && <p style={{ opacity: 0.7 }}>{cfg?.enabled ? 'No hay pedidos entregados pendientes de factura.' : 'Aparecerán aquí cuando enciendas la facturación.'}</p>}

      {pending.map(r => (
        <div key={r.id} className="order-card invoice-card">
          <div className="order-card-top">
            <label style={{ display: 'flex', gap: 8, alignItems: 'center', flexDirection: 'row' }}>
              <input type="checkbox" aria-label={`Elegir ${r.numero}`} checked={picked.includes(r.id)}
                onChange={e => setPicked(p => e.target.checked ? [...p, r.id] : p.filter(x => x !== r.id))}
                style={{ width: 20, height: 20, margin: 0 }} />
              <strong>{r.cliente}</strong>
            </label>
            <span className="order-badge" style={{ color: '#ffb020', borderColor: '#ffb020' }}>{r.pidio_factura ? 'Pidió factura' : 'Por facturar'}</span>
          </div>
          <div className="order-card-rows">
            <span>Pedido</span><strong>{r.numero}</strong>
            <span>Entregado</span><strong>{fecha(r.entregado)}</strong>
            <span>NIT</span><strong>{formatNit(r.nit)}</strong>
            <span>Nombre</span><strong>{r.nombre}</strong>
            <span>Detalle</span><strong style={{ wordBreak: 'normal' }}>{r.detalle ?? '—'}</strong>
            <span>Total</span><strong className="order-total">{money(r.total)}</strong>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="button secondary small" onClick={() => { void copy(r) }}>{copied === r.id ? '✅ Copiado' : 'Copiar datos'}</button>
            <a className="button secondary small" href={SAT_URL} target="_blank" rel="noreferrer">Abrir SAT ↗</a>
          </div>
          <input aria-label={`Número de autorización para ${r.numero}`} placeholder="Número de autorización de la SAT"
            value={auth[r.id] ?? ''} onChange={e => setAuth(a => ({ ...a, [r.id]: e.target.value }))} />
          <button type="button" className="button small" disabled={busy} onClick={() => { void mark([r.id], auth[r.id] ?? '') }}>Marcar como facturado</button>
        </div>
      ))}

      {picked.length > 1 && (
        <div className="invoice-group">
          <strong>{picked.length} pedidos elegidos · {money(pending.filter(r => picked.includes(r.id)).reduce((t, r) => t + r.total, 0))}</strong>
          <input aria-label="Número de autorización para los pedidos elegidos" placeholder="Número de autorización (una sola factura)" value={groupAuth} onChange={e => setGroupAuth(e.target.value)} />
          <button type="button" className="button small" disabled={busy} onClick={() => { void mark(picked, groupAuth) }}>Marcar {picked.length} como facturados</button>
        </div>
      )}

      {done.length > 0 && (
        <>
          <h4 style={{ margin: '12px 0 0' }}>Facturados (últimos 60 días)</h4>
          {done.map(r => (
            <div key={r.id} className="invoice-done-row">
              <div>
                <strong>{r.cliente}</strong> · {r.numero} · {money(r.total)}
                <small>Aut. {r.autorizacion} · {r.nit === 'CF' ? 'CF' : `NIT ${formatNit(r.nit)}`} · {fecha(r.facturado_el)}</small>
              </div>
              <button type="button" className="button secondary small" disabled={busy} onClick={() => { void undo(r.id) }}>Deshacer</button>
            </div>
          ))}
        </>
      )}
    </div>
  )
}
