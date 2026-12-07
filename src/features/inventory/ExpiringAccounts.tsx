// Admin: "Quitar acceso" (ya vencidas, con los datos de la cuenta) y
// "Vencen hoy o mañana". De 2 a 5 días se le avisa solo al cliente/revendedor.
import { useMemo, useState } from 'react'
import { copyText } from '@/lib/clipboard'
import { daysLeft, fmtDate } from '@/lib/dates'
import { waLinkTo } from '@/lib/whatsapp'
import type { AdminData } from '@/features/admin/useAdminData'
import type { Subscription } from '@/store/types'
import { ReleaseAccessForm } from './ReleaseAccessForm'

/** Agrupa por cliente (quien compró), en el orden en que vienen. */
function byClient(list: Subscription[]) {
  const m = new Map<string, { name: string; phone: string; subs: Subscription[] }>()
  for (const s of list) {
    const g = m.get(s.order.user_id) ?? { name: s.order.profiles?.full_name || 'Cliente', phone: s.order.player_id, subs: [] }
    g.subs.push(s)
    m.set(s.order.user_id, g)
  }
  return [...m.entries()].map(([id, g]) => ({ id, ...g }))
}

const label = (s: Subscription) => `${s.item.game_name}${s.item.delivery_profile ? ` · ${s.item.delivery_profile}` : ''}`
const whenText = (d: number) => (d < 0 ? `venció hace ${-d} d` : d === 0 ? 'vence hoy' : d === 1 ? 'vence mañana' : `vence en ${d} d`)

function Cred({ k, v }: { k: string; v: string | null | undefined }) {
  const [ok, setOk] = useState(false)
  if (!v) return null
  return (
    <button type="button" className="cred-chip" onClick={() => { void copyText(v).then(r => { if (r) { setOk(true); setTimeout(() => setOk(false), 1200) } }) }}>
      <span>{k}</span><strong>{ok ? '✅ Copiado' : v}</strong>
    </button>
  )
}

export function ExpiringAccounts({ data }: { data: AdminData }) {
  const { toRevoke, dueSoon, pendingRenewalOf } = data
  const [view, setView] = useState<'revoke' | 'soon'>(toRevoke.length || !dueSoon.length ? 'revoke' : 'soon')
  const [releasing, setReleasing] = useState<string | null>(null)
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const revokeGroups = useMemo(() => byClient(toRevoke), [toRevoke])
  const soonGroups = useMemo(() => byClient(dueSoon), [dueSoon])

  return (
    <div className="admin-form" style={{ marginTop: 20 }}>
      <div className="chip-row" role="tablist" aria-label="Vencimientos">
        <button type="button" role="tab" aria-selected={view === 'revoke'} className={view === 'revoke' ? 'chip on' : 'chip'} onClick={() => setView('revoke')}>🔴 Quitar acceso ({toRevoke.length})</button>
        <button type="button" role="tab" aria-selected={view === 'soon'} className={view === 'soon' ? 'chip on' : 'chip'} onClick={() => setView('soon')}>⏰ Vencen hoy o mañana ({dueSoon.length})</button>
      </div>

      {view === 'revoke' && (
        <>
          <p className="invoice-note" style={{ marginBottom: 6 }}>Cuentas que ya vencieron y no se renovaron. Quítales el acceso (cambias el PIN o la contraseña) para volver a venderlas.</p>
          {revokeGroups.map(g => (
            <div key={g.id} className="people-row">
              <div className="people-row-head" style={{ cursor: 'default' }}>
                <span className="people-row-title">{g.name} <small style={{ opacity: 0.7, fontWeight: 400 }}>· {g.subs.length} cuenta{g.subs.length === 1 ? '' : 's'}</small></span>
              </div>
              <div className="people-row-body">
                {g.subs.map(s => {
                  const d = daysLeft(s.item.valid_until ?? '')
                  return (
                    <div key={s.item.id} className="revoke-card">
                      <div className="revoke-top">
                        <strong>{label(s)}</strong>
                        <span className="mini-badge" style={{ color: '#ff8a8a' }}>{whenText(d)}</span>
                      </div>
                      <div className="cred-grid">
                        <Cred k="Correo" v={s.item.delivery_email} />
                        <Cred k="Contraseña" v={s.item.delivery_password} />
                        <Cred k="Perfil" v={s.item.delivery_profile} />
                        <Cred k="PIN" v={s.item.delivery_pin} />
                      </div>
                      <small style={{ opacity: 0.7 }}>Venció el {fmtDate(s.item.valid_until)}{s.item.end_customer_name ? ` · era para ${s.item.end_customer_name}` : ''}{!s.item.inventory_account_id ? ' · entregada a mano' : ''}</small>
                      {releasing === s.item.id
                        ? <ReleaseAccessForm sub={s} data={data} onDone={() => setReleasing(null)} onCancel={() => setReleasing(null)} />
                        : <button type="button" className="button small" disabled={pendingRenewalOf.has(s.item.id)} onClick={() => setReleasing(s.item.id)}>{pendingRenewalOf.has(s.item.id) ? 'Tiene renovación en revisión' : 'Quitar acceso'}</button>}
                    </div>
                  )
                })}
              </div>
            </div>
          ))}
          {toRevoke.length === 0 && <p>No hay cuentas vencidas con acceso. 👌</p>}
        </>
      )}

      {view === 'soon' && (
        <>
          <p className="invoice-note" style={{ marginBottom: 6 }}>Lo más urgente. A tus clientes y revendedores ya les sale el aviso en la tienda desde 5 días antes.</p>
          {soonGroups.map(g => {
            const msg = `Hola ${g.name}, te escribimos de Samuel Store. ${g.subs.length === 1 ? 'Esta cuenta vence' : 'Estas cuentas vencen'} pronto:\n${g.subs.map(s => `• ${label(s)}: ${whenText(daysLeft(s.item.valid_until ?? ''))} (${fmtDate(s.item.valid_until)})`).join('\n')}\n\nPuedes renovar desde la tienda para no perder el acceso.`
            return (
              <div key={g.id} className="people-row">
                <div className="people-row-head" style={{ cursor: 'default' }}>
                  <button type="button" className="people-row-title" style={{ background: 'none', border: 'none', color: 'inherit', padding: 0, cursor: 'pointer', textAlign: 'left' }} aria-expanded={!!open[g.id]} onClick={() => setOpen(o => ({ ...o, [g.id]: !o[g.id] }))}>
                    {open[g.id] ? '▾' : '▸'} {g.name} <small style={{ opacity: 0.7, fontWeight: 400 }}>· {g.subs.length}</small>
                  </button>
                  <a className="button secondary small" href={waLinkTo(g.phone, msg)} target="_blank" rel="noreferrer">💬 Avisar</a>
                </div>
                {open[g.id] && (
                  <div className="people-row-body">
                    {g.subs.map(s => (
                      <div key={s.item.id} className="soon-row">
                        <span>{label(s)}{s.item.end_customer_name ? <small style={{ opacity: 0.7 }}> · {s.item.end_customer_name}</small> : null}</span>
                        <span className="mini-badge" style={{ color: daysLeft(s.item.valid_until ?? '') === 0 ? '#ff8a8a' : '#ffb020' }}>{whenText(daysLeft(s.item.valid_until ?? ''))}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )
          })}
          {dueSoon.length === 0 && <p>Nada vence hoy ni mañana. 👌</p>}
        </>
      )}
    </div>
  )
}
