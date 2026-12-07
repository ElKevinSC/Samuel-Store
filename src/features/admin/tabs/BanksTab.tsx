import { useState } from 'react'
import { useStore } from '@/store/StoreProvider'

type AccountType = 'monetaria' | 'ahorro'

export function BanksTab() {
  const { supabase, isAdmin, banks, loading, setMessage, refreshAdmin } = useStore()
  const [bankName, setBankName] = useState('')
  const [bankType, setBankType] = useState<AccountType>('monetaria')
  const [bankAccount, setBankAccount] = useState('')
  const [bankHolder, setBankHolder] = useState('')

  async function saveBank() {
    if (!isAdmin) return
    if (!bankName.trim() || !bankAccount.trim()) {
      setMessage('Completa banco y número de cuenta.')
      return
    }
    const row = { bank_name: bankName.trim(), account_number: bankAccount.trim(), account_holder: bankHolder.trim(), active: true }
    let { error } = await supabase.from('bank_accounts').insert({ ...row, account_type: bankType })
    // Si todavía no se corrió el archivo SQL 16, se guarda sin el tipo.
    if (error && /account_type/i.test(error.message)) ({ error } = await supabase.from('bank_accounts').insert(row))
    if (error) setMessage(`Error al guardar cuenta: ${error.message}`)
    else {
      setBankName('')
      setBankAccount('')
      setBankHolder('')
      setMessage('Cuenta bancaria guardada.')
      await refreshAdmin()
    }
  }

  async function setType(id: string, t: AccountType) {
    const { error } = await supabase.from('bank_accounts').update({ account_type: t }).eq('id', id)
    if (error) setMessage(`No se pudo cambiar el tipo: ${error.message}`)
    else await refreshAdmin()
  }

  return (
    <div className="admin-form" style={{ marginTop: 20 }}>
      <h3>🏦 Mis cuentas bancarias</h3>
      <p style={{ fontSize: 13, opacity: 0.8, margin: 0 }}>Son las que tus clientes ven en Mi saldo para depositarte.</p>
      <input placeholder="Banco (Ej. Banrural)" value={bankName} onChange={e => setBankName(e.target.value)} />
      <div className="chip-row" role="radiogroup" aria-label="Tipo de cuenta">
        {(['monetaria', 'ahorro'] as AccountType[]).map(t => (
          <button key={t} type="button" role="radio" aria-checked={bankType === t} className={bankType === t ? 'chip on' : 'chip'} onClick={() => setBankType(t)}>{t === 'monetaria' ? 'Monetaria' : 'Ahorro'}</button>
        ))}
      </div>
      <input placeholder="Número de cuenta" value={bankAccount} onChange={e => setBankAccount(e.target.value)} />
      <input placeholder="Titular" value={bankHolder} onChange={e => setBankHolder(e.target.value)} />
      <button className="button" disabled={loading} onClick={() => { void saveBank() }}>Guardar cuenta</button>
      {banks.map(b => (
        <div key={b.id} className="people-row" style={{ padding: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center' }}>
            <strong>{b.bank_name}</strong>
            <span className="mini-badge" style={{ color: b.account_type ? '#7cc8ff' : '#ffb020' }}>{b.account_type === 'ahorro' ? 'Ahorro' : b.account_type === 'monetaria' ? 'Monetaria' : 'Sin tipo'}</span>
          </div>
          <p style={{ margin: '4px 0', fontSize: 13, opacity: 0.85 }}>{b.account_number} · {b.account_holder}</p>
          {!b.account_type && (
            <div className="chip-row" style={{ margin: 0 }}>
              <span style={{ fontSize: 12, opacity: 0.75, alignSelf: 'center' }}>¿Qué tipo es?</span>
              <button type="button" className="chip" onClick={() => { void setType(b.id, 'monetaria') }}>Monetaria</button>
              <button type="button" className="chip" onClick={() => { void setType(b.id, 'ahorro') }}>Ahorro</button>
            </div>
          )}
        </div>
      ))}
    </div>
  )
}
