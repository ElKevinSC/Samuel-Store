// Tarjeta de una cuenta entregada, vista por el cliente o distribuidor.
import { useState } from 'react'
import { Bell, ClipboardList, Copy, MessageCircle, RefreshCw, UserRound } from 'lucide-react'
import { money } from '@/data/catalog'
import { copyText } from '@/lib/clipboard'
import { daysLeft, fmtDate, gtDate, todayGT } from '@/lib/dates'
import { waLinkOrShare } from '@/lib/whatsapp'
import { EXPIRY_WINDOW_DAYS } from '@/store/constants'
import { useStore } from '@/store/StoreProvider'
import type { Item } from '@/store/types'
import { CONDITIONS_TEXT, SUB_STATE_LABEL, deliveryText, itemDelivery, reminderText, subState } from './streaming'

type Props = {
  it: Item
  waitingRenewal: boolean
  canLabel: boolean
  onRenew: (it: Item) => void
  /** Sin título ni estado (cuando ya los muestra la tarjeta de "Mis compras"). */
  compact?: boolean
}

export function SubscriptionCard({ it, waitingRenewal, canLabel, onRenew, compact = false }: Props) {
  const { supabase, showToast, refreshMyOrders } = useStore()
  const [editing, setEditing] = useState(false)
  const [templates, setTemplates] = useState<null | 'cred' | 'cond'>(null)
  const [draft, setDraft] = useState('')
  const [name, setName] = useState(it.end_customer_name ?? '')
  const [phone, setPhone] = useState(it.end_customer_phone ?? '')
  const [saving, setSaving] = useState(false)

  const state = subState(it)
  const badge = SUB_STATE_LABEL[state]
  const left = daysLeft(it.valid_until ?? todayGT())
  const revoked = state === 'revoked'
  const text = deliveryText(it.game_name, itemDelivery(it))
  const endPhone = it.end_customer_phone
  const total = Math.max(1, it.duration_days ?? 30)
  const pct = Math.max(0, Math.min(100, (left / total) * 100))
  const tone = left <= 1 ? '#ff6b6b' : left <= EXPIRY_WINDOW_DAYS ? '#ffcc00' : '#25d366'
  const canRenew = left >= 1 && left <= EXPIRY_WINDOW_DAYS && !waitingRenewal

  async function copy(t: string, what: string) {
    showToast((await copyText(t)) ? `${what} copiado` : 'No se pudo copiar. Mantén presionado el texto para copiarlo.')
  }

  function openTemplates(kind: 'cred' | 'cond') {
    setTemplates(kind)
    setDraft(kind === 'cred' ? text : CONDITIONS_TEXT)
  }

  async function saveCustomer() {
    setSaving(true)
    const { error } = await supabase.rpc('set_end_customer', { p_item_id: it.id, p_name: name, p_phone: phone })
    setSaving(false)
    if (error) { showToast(`No se pudo guardar: ${error.message}`); return }
    setEditing(false)
    showToast('Cliente guardado')
    await refreshMyOrders()
  }

  const cred = (label: string, value: string | null | undefined) => value ? (
    <button type="button" className="sub-cred" onClick={() => { void copy(value, label) }} aria-label={`Copiar ${label}`}>
      <span>{label}</span><strong>{value}</strong>
    </button>
  ) : null

  return (
    <div className={compact ? 'sub-card compact' : 'sub-card'} style={{ opacity: revoked ? 0.65 : 1 }}>
      {!compact && (
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'baseline' }}>
          <strong style={{ fontSize: 17 }}>{it.game_name.toUpperCase()} | {(it.delivery_profile || 'PERFIL').toUpperCase()}</strong>
          <span style={{ fontSize: 12, color: badge.color, whiteSpace: 'nowrap' }}>● {badge.text}</span>
        </div>
      )}

      {revoked ? (
        <p style={{ fontSize: 13 }}>Este acceso finalizó el {fmtDate(it.access_revoked_at)}. Haz un pedido nuevo si deseas continuar.</p>
      ) : (
        <>
          <div className="sub-panel">
            <div className="sub-bar" aria-hidden="true"><i style={{ width: `${pct}%`, background: tone }} /></div>
            <p style={{ color: tone, fontWeight: 700 }}>
              📅 {left > 1 ? `Vence en ${left} días` : left === 1 ? 'Vence mañana' : left === 0 ? 'Vence hoy' : 'Vencido'} · {fmtDate(it.valid_until)}
            </p>
            <div className="sub-rows">
              {it.delivered_at && <><span>🗓️ Fecha de compra</span><strong>{fmtDate(gtDate(it.delivered_at))}</strong></>}
              <span>📅 Vence el</span><strong>{fmtDate(it.valid_until)}</strong>
              <span>🕒 Días restantes</span><strong style={{ color: tone }}>{Math.max(0, left)}</strong>
              <span>💰 Precio</span><strong>{money(Number(it.unit_price))}</strong>
            </div>
          </div>

          <div className="sub-panel">
            <div className="sub-creds">
              {cred('Correo', it.delivery_email)}
              {cred('Contraseña', it.delivery_password)}
              {cred('Perfil', it.delivery_profile)}
              {cred('PIN', it.delivery_pin)}
            </div>
            <p style={{ fontSize: 12, opacity: 0.6, margin: '6px 0 0' }}>Toca un dato para copiarlo.</p>
            {canLabel && (it.end_customer_name || it.end_customer_phone) && (
              <p style={{ fontSize: 14, marginTop: 8 }}><UserRound size={14} style={{ verticalAlign: '-2px' }} /> Cliente: <strong>{it.end_customer_name || 'Sin nombre'}</strong> {it.end_customer_phone ?? ''}</p>
            )}
          </div>

          <div className="sub-actions">
            <button type="button" className="button sub-renew" disabled={!canRenew} onClick={() => onRenew(it)}>
              <RefreshCw size={17} /> {waitingRenewal ? 'Renovación en revisión' : 'Renovar'}
            </button>
            {!canRenew && !waitingRenewal && left > EXPIRY_WINDOW_DAYS && <p className="sub-note">Podrás renovar cuando falten {EXPIRY_WINDOW_DAYS} días.</p>}
            {left === 0 && <p className="sub-note" style={{ color: '#ff6b6b' }}>Vence hoy. Ya no se puede renovar.</p>}
            {left < 0 && <p className="sub-note" style={{ color: '#ff6b6b' }}>Vencido. Escríbenos por WhatsApp para un nuevo servicio.</p>}
            <a className="button secondary" href={waLinkOrShare(endPhone, reminderText(it))} target="_blank" rel="noreferrer"><Bell size={16} /> Enviar recordatorio</a>
            <div className="sub-two">
              <button type="button" className="button secondary" onClick={() => openTemplates('cred')}><ClipboardList size={16} /> Plantillas</button>
              {canLabel
                ? <button type="button" className="button secondary" onClick={() => setEditing(v => !v)}><UserRound size={16} /> {it.end_customer_name || it.end_customer_phone ? 'Editar cliente' : '¿Para quién es?'}</button>
                : <button type="button" className="button secondary" onClick={() => { void copy(text, 'Datos') }}><Copy size={16} /> Copiar datos</button>}
            </div>
          </div>

          {templates && (
            <div className="sub-templates">
              <strong style={{ fontSize: 17 }}>Plantillas</strong>
              <div className="sub-two">
                <button type="button" className={templates === 'cred' ? 'button small' : 'button small secondary'} onClick={() => openTemplates('cred')}>🔑 Credenciales</button>
                <button type="button" className={templates === 'cond' ? 'button small' : 'button small secondary'} onClick={() => openTemplates('cond')}>📋 Condiciones</button>
              </div>
              <textarea aria-label="Texto de la plantilla" value={draft} onChange={e => setDraft(e.target.value)} rows={templates === 'cred' ? 9 : 14} />
              <a className="button" href={waLinkOrShare(endPhone, draft)} target="_blank" rel="noreferrer"><MessageCircle size={16} /> Enviar por WhatsApp{endPhone ? ' a tu cliente' : ''}</a>
              <div className="sub-two">
                <button type="button" className="button secondary" onClick={() => setTemplates(null)}>Cerrar</button>
                <button type="button" className="button" onClick={() => { void copy(draft, 'Texto') }}><Copy size={16} /> Copiar</button>
              </div>
            </div>
          )}

          {editing && (
            <div style={{ display: 'grid', gap: 8, padding: 10, border: '1px solid #00a3ff', borderRadius: 10, margin: '6px 0' }}>
              <label>Nombre de tu cliente<input value={name} onChange={e => setName(e.target.value)} placeholder="Ej. Doña Marta" /></label>
              <label>WhatsApp de tu cliente<input type="tel" inputMode="tel" value={phone} onChange={e => setPhone(e.target.value)} placeholder="Ej. 55551234" /></label>
              <p style={{ fontSize: 12, opacity: 0.75 }}>Con su número, los botones de WhatsApp le escriben directo a esa persona.</p>
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" className="button small" disabled={saving} onClick={() => { void saveCustomer() }}>{saving ? 'Guardando…' : 'Guardar'}</button>
                <button type="button" className="button small secondary" disabled={saving} onClick={() => setEditing(false)}>Cancelar</button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  )
}
