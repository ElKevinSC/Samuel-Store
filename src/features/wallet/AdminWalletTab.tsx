// Administración del saldo: aprobar recargas, ver saldos y corregirlos.
import { useCallback, useEffect, useMemo, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { money } from '@/data/catalog'
import { fmtDate, gtDate } from '@/lib/dates'
import { useStore } from '@/store/StoreProvider'
import { MOVEMENT_LABEL, fetchAdminWallet, type WalletMovement, type WalletRow, type WalletTopup } from './wallet'

export type AdminWallet = ReturnType<typeof useAdminWallet>

export function useAdminWallet() {
  const { supabase, isAdmin } = useStore()
  const [topups, setTopups] = useState<WalletTopup[]>([])
  const [wallets, setWallets] = useState<WalletRow[]>([])
  const [movements, setMovements] = useState<WalletMovement[]>([])
  const [error, setError] = useState('')
  const [emails, setEmails] = useState<Record<string, string>>({})
  const reload = useCallback(async () => {
    if (!isAdmin) return
    const [r, e] = await Promise.all([fetchAdminWallet(supabase), supabase.rpc('admin_user_emails')])
    if (!e.error && Array.isArray(e.data)) {
      setEmails(Object.fromEntries((e.data as { id: string; email: string | null }[]).map(x => [x.id, x.email ?? ''])))
    }
    setTopups(r.topups)
    setWallets(r.wallets)
    setMovements(r.movements)
    setError(r.error ? r.error.message : '')
  }, [supabase, isAdmin])
  useEffect(() => { void reload() }, [reload])
  const pending = useMemo(() => topups.filter(t => t.status === 'pending'), [topups])
  return { topups, pending, wallets, movements, emails, error, reload }
}

const card = { backgroundColor: '#222', padding: 10, margin: '5px 0', borderRadius: 8, display: 'flex', flexDirection: 'column' as const, gap: 6 }

export function AdminWalletTab({ wallet }: { wallet: AdminWallet }) {
  const { supabase, profiles, showToast, setMessage } = useStore()
  const { error, reload } = wallet
  const [who, setWho] = useState<'all' | 'reseller' | 'customer'>('all')
  const isRes = (id: string) => ['reseller', 'admin'].includes(profiles.find(p => p.id === id)?.role ?? '')
  const pick = <T extends { user_id: string }>(rows: T[]) => who === 'all' ? rows : rows.filter(x => (who === 'reseller') === isRes(x.user_id))
  const pending = pick(wallet.pending)
  const wallets = pick(wallet.wallets)
  const movements = pick(wallet.movements)
  const topups = pick(wallet.topups)
  const Badge = ({ id }: { id: string }) => isRes(id)
    ? <span style={{ background: '#00a3ff', color: '#001526', fontWeight: 800, fontSize: 11, padding: '2px 8px', borderRadius: 999, marginLeft: 6 }}>REVENDEDOR</span>
    : <span style={{ background: '#ffcc00', color: '#231a00', fontWeight: 800, fontSize: 11, padding: '2px 8px', borderRadius: 999, marginLeft: 6 }}>CLIENTE</span>
  const [amounts, setAmounts] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState<string | null>(null)
  const [adjUser, setAdjUser] = useState('')
  const [adjType, setAdjType] = useState<'reseller' | 'customer'>('reseller')
  const [adjAmount, setAdjAmount] = useState('')
  const [adjNote, setAdjNote] = useState('')
  const [adjQuery, setAdjQuery] = useState('')
  const [adjMode, setAdjMode] = useState<'add' | 'remove'>('add')

  const nameOf = (id: string) => profiles.find(p => p.id === id)?.full_name || 'Sin nombre'
  const people = useMemo(() => profiles.filter(p => (adjType === 'reseller' ? p.role === 'reseller' : p.role !== 'reseller' && p.role !== 'admin')).sort((a, b) => (a.full_name || '').localeCompare(b.full_name || '', 'es')), [profiles, adjType])
  const balanceOf = (id: string) => wallet.wallets.find(w => w.user_id === id)?.balance ?? 0
  const norm = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
  const found = useMemo(() => {
    const q = norm(adjQuery)
    const digits = adjQuery.replace(/\D/g, '')
    if (!q) return []
    return people.filter(p => norm(p.full_name || '').includes(q) || norm(wallet.emails[p.id] || '').includes(q) || (digits.length >= 3 && (p.whatsapp || '').replace(/\D/g, '').includes(digits))).slice(0, 8)
  }, [people, adjQuery, wallet.emails])
  const chosen = profiles.find(p => p.id === adjUser) ?? null
  const totalBalance = wallets.reduce((t, w) => t + w.balance, 0)

  async function review(t: WalletTopup, approve: boolean) {
    if (busy) return
    const raw = amounts[t.id]
    const amount = raw === undefined || raw === '' ? t.amount : Number(raw)
    if (approve && (!Number.isFinite(amount) || amount <= 0)) { showToast('Escribe un monto válido.'); return }
    let note: string | null = null
    if (approve) {
      if (!window.confirm(`¿Confirmas que llegó el depósito?\n\nSe sumarán ${money(amount)} al saldo de ${nameOf(t.user_id)}.`)) return
    } else {
      note = window.prompt('¿Por qué se rechaza? (lo verá el revendedor)', 'No encontramos el depósito')
      if (note === null) return
    }
    setBusy(t.id)
    const { error: e } = await supabase.rpc('admin_review_topup', {
      p_topup_id: t.id, p_approve: approve, p_amount: approve ? amount : null, p_note: note,
    })
    setBusy(null)
    if (e) { setMessage(`No se pudo revisar la recarga: ${e.message}`); return }
    showToast(approve ? `Saldo acreditado: ${money(amount)}` : 'Recarga rechazada')
    await reload()
  }

  async function adjust() {
    const amount = Math.abs(Number(adjAmount)) * (adjMode === 'remove' ? -1 : 1)
    if (!adjUser) { showToast('Elige un cliente o revendedor.'); return }
    if (!Number.isFinite(amount) || amount === 0) { showToast('Escribe el monto.'); return }
    if (!adjNote.trim()) { showToast('Escribe el motivo.'); return }
    if (!window.confirm(`¿${amount > 0 ? 'Sumar' : 'Restar'} ${money(Math.abs(amount))} ${amount > 0 ? 'al' : 'del'} saldo de ${nameOf(adjUser)}?`)) return
    const { error: e } = await supabase.rpc('admin_adjust_wallet', { p_user_id: adjUser, p_amount: amount, p_note: adjNote.trim() })
    if (e) { setMessage(`No se pudo ajustar: ${e.message}`); return }
    showToast('Saldo actualizado')
    setAdjAmount(''); setAdjNote(''); setAdjUser(''); setAdjQuery(''); setAdjMode('add')
    await reload()
  }

  return (
    <div className="admin-form" style={{ marginTop: 20 }}>
      <h3>Saldo de clientes y revendedores</h3>
      {error && <p style={{ color: '#ffcc00' }}>No se pudo leer el saldo: {error}. ¿Ya corriste el SQL 12 en Supabase?</p>}

      <div style={{ background: '#0c2a44', border: '1px solid #1d5a83', borderRadius: 12, padding: 14, marginTop: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
        <h4 style={{ margin: 0 }}>➕ Agregar o quitar saldo</h4>
        <div role="group" aria-label="Tipo de usuario" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
          {([['reseller', '👥 Revendedores'], ['customer', '🙋 Clientes']] as const).map(([id, label]) => (
            <button key={id} type="button" aria-pressed={adjType === id} className={adjType === id ? 'button small' : 'button small secondary'}
              onClick={() => { setAdjType(id); setAdjUser(''); setAdjQuery('') }}>{label}</button>
          ))}
        </div>
        {chosen ? (
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, background: '#101823', borderRadius: 10, padding: 10 }}>
            <span>
              <strong>{chosen.full_name || 'Sin nombre'}</strong><Badge id={chosen.id} />
              {wallet.emails[chosen.id] && <span style={{ display: 'block', fontSize: 13, opacity: 0.8, wordBreak: 'break-all' }}>{wallet.emails[chosen.id]}</span>}
              <span style={{ display: 'block', fontSize: 13, opacity: 0.8 }}>{chosen.whatsapp ? `WhatsApp ${chosen.whatsapp} · ` : ''}Saldo: {money(balanceOf(chosen.id))}</span>
            </span>
            <button type="button" className="button small secondary" style={{ whiteSpace: 'nowrap', flexShrink: 0 }} onClick={() => { setAdjUser(''); setAdjQuery('') }}>Cambiar</button>
          </div>
        ) : (
          <>
            <input type="search" autoComplete="off" aria-label={adjType === 'reseller' ? 'Buscar revendedor' : 'Buscar cliente'}
              placeholder={adjType === 'reseller' ? `🔍 Buscar revendedor por nombre, correo o WhatsApp (${people.length})` : `🔍 Buscar cliente por nombre o correo (${people.length})`}
              value={adjQuery} onChange={e => setAdjQuery(e.target.value)} />
            {adjQuery.trim() !== '' && (
              <div role="list" aria-label="Resultados" style={{ display: 'grid', gap: 4 }}>
                {found.map(p => (
                  <button key={p.id} role="listitem" type="button" onClick={() => setAdjUser(p.id)}
                    style={{ display: 'flex', justifyContent: 'space-between', gap: 8, textAlign: 'left', padding: '10px 12px', borderRadius: 8, background: '#101823', border: '1px solid #2b3c50', color: '#fff', cursor: 'pointer' }}>
                    <span>{p.full_name || 'Sin nombre'}<span style={{ display: 'block', fontSize: 12, opacity: 0.7, wordBreak: 'break-all' }}>{[wallet.emails[p.id], p.whatsapp].filter(Boolean).join(' · ')}</span></span>
                    <strong style={{ whiteSpace: 'nowrap' }}>{money(balanceOf(p.id))}</strong>
                  </button>
                ))}
                {found.length === 0 && <p style={{ fontSize: 13, opacity: 0.8 }}>No encontré a nadie con “{adjQuery.trim()}”.</p>}
              </div>
            )}
          </>
        )}
        {chosen && (
          <>
            <div role="group" aria-label="Agregar o quitar" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
              <button type="button" aria-pressed={adjMode === 'add'} className={adjMode === 'add' ? 'button small' : 'button small secondary'} onClick={() => setAdjMode('add')}>➕ Agregar</button>
              <button type="button" aria-pressed={adjMode === 'remove'} className={adjMode === 'remove' ? 'button small' : 'button small secondary'}
                style={adjMode === 'remove' ? { background: '#d9534f', borderColor: '#d9534f' } : undefined} onClick={() => setAdjMode('remove')}>➖ Quitar</button>
            </div>
            <div role="group" aria-label="Montos rápidos" style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {[25, 50, 100, 200].map(q => (
                <button key={q} type="button" className={Math.abs(Number(adjAmount)) === q ? 'button small' : 'button small secondary'} onClick={() => setAdjAmount(String(q))}>{adjMode === 'remove' ? '−' : '+'}{money(q)}</button>
              ))}
              {adjMode === 'remove' && chosen && balanceOf(chosen.id) > 0 && (
                <button type="button" className="button small secondary" onClick={() => setAdjAmount(String(balanceOf(chosen.id)))}>Todo ({money(balanceOf(chosen.id))})</button>
              )}
            </div>
            <input type="number" inputMode="decimal" min="0" step="0.01" placeholder={adjMode === 'remove' ? 'Monto a quitar' : 'Monto a agregar'} value={adjAmount} onChange={e => setAdjAmount(e.target.value.replace('-', ''))} />
            <input placeholder="Motivo (ej. bono, error en recarga)" value={adjNote} onChange={e => setAdjNote(e.target.value)} />
            <button className="button" style={adjMode === 'remove' ? { background: '#d9534f', borderColor: '#d9534f' } : undefined} onClick={() => { void adjust() }}>
              {Number(adjAmount) > 0 ? `${adjMode === 'remove' ? 'Quitar' : 'Agregar'} ${money(Math.abs(Number(adjAmount)))}` : adjMode === 'remove' ? 'Quitar saldo' : 'Agregar saldo'}
            </button>
          </>
        )}
        <p style={{ fontSize: 12, opacity: 0.7, margin: 0 }}>Para bonos o errores. Queda registrado con el motivo.</p>
      </div>

      <div role="group" aria-label="Ver saldo de" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
        {([['all', 'Todos'], ['reseller', 'Revendedores'], ['customer', 'Clientes']] as const).map(([id, label]) => (
          <button key={id} type="button" aria-pressed={who === id} className={who === id ? 'button small' : 'button small secondary'} onClick={() => setWho(id)}>{label}</button>
        ))}
      </div>
      {/* Recargas viejas enviadas con comprobante desde la página (ya no se envían nuevas). */}
      {pending.length > 0 && <h4 style={{ marginTop: 10 }}>Recargas por aprobar ({pending.length})</h4>}
      {pending.map(t => (
        <div key={t.id} style={card}>
          <p><strong>{nameOf(t.user_id)}</strong><Badge id={t.user_id} /> quiere recargar <strong style={{ color: '#31d6ff' }}>{money(t.amount)}</strong></p>
          <p>NC: {t.reference_nc} · Depósito: {fmtDate(t.deposit_date)} · Enviada: {fmtDate(gtDate(t.created_at))}</p>
          <p>Saldo actual: {money(balanceOf(t.user_id))}</p>
          {t.receipt_signed_url
            ? <a href={t.receipt_signed_url} target="_blank" rel="noreferrer" style={{ color: '#00a3ff', textDecoration: 'underline' }}>Ver comprobante</a>
            : <p>No se pudo crear enlace para la boleta.</p>}
          <label style={{ fontSize: 13 }}>Monto que sí llegó (Q)
            <input type="number" step="0.01" value={amounts[t.id] ?? String(t.amount)} onChange={e => setAmounts(a => ({ ...a, [t.id]: e.target.value }))} style={{ maxWidth: 160 }} />
          </label>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button className="button small" disabled={busy === t.id} onClick={() => { void review(t, true) }}>{busy === t.id ? 'Guardando…' : 'Aprobar y sumar saldo'}</button>
            <button className="button small secondary" disabled={busy === t.id} onClick={() => { void review(t, false) }}>Rechazar</button>
          </div>
        </div>
      ))}

      <h4 style={{ marginTop: 18 }}>Saldos · total {money(totalBalance)}</h4>
      <div style={{ display: 'grid', gap: 4 }}>
        {wallets.filter(w => w.balance > 0).map(w => (
          <p key={w.user_id} style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #333', padding: '4px 0' }}>
            <span>{nameOf(w.user_id)}<Badge id={w.user_id} /></span><strong>{money(w.balance)}</strong>
          </p>
        ))}
        {wallets.every(w => w.balance <= 0) && <p>Nadie tiene saldo todavía.</p>}
      </div>

      <h4 style={{ marginTop: 18 }}>Últimos movimientos</h4>
      <div style={{ maxHeight: '40dvh', overflowY: 'auto' }}>
        {movements.map(m => (
          <p key={m.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, borderBottom: '1px solid #333', padding: '4px 0', fontSize: 13 }}>
            <span>{fmtDate(gtDate(m.created_at))} · {nameOf(m.user_id)} · {MOVEMENT_LABEL[m.kind]}{m.note ? ` (${m.note})` : ''}</span>
            <strong style={{ color: m.amount > 0 ? '#25d366' : '#ff8f8f', whiteSpace: 'nowrap' }}>{m.amount > 0 ? '+' : '−'}{money(Math.abs(m.amount))}</strong>
          </p>
        ))}
        {movements.length === 0 && <p>Sin movimientos.</p>}
      </div>
      {topups.some(t => t.status === 'rejected') && <p style={{ fontSize: 12, opacity: 0.7, marginTop: 8 }}>Recargas rechazadas: {topups.filter(t => t.status === 'rejected').length}</p>}
      <button className="button secondary small" style={{ marginTop: 10 }} onClick={() => { void reload() }}><RefreshCw size={14} /> Actualizar</button>
    </div>
  )
}
