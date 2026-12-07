// Aviso arriba de la página para clientes y revendedores con cuentas que
// vencen en 5 días o menos (o ya vencieron). Se puede cerrar.
import { useMemo, useState } from 'react'
import { daysLeft } from '@/lib/dates'
import { useStore } from '@/store/StoreProvider'
import { subState } from './streaming'
import { useMySubscriptions } from './useMySubscriptions'

export function ExpiryAlert() {
  const { isReseller } = useStore()
  const { mySubs, pendingRenewals } = useMySubscriptions()
  const [closed, setClosed] = useState(false)
  const soon = useMemo(() => mySubs.filter(it => subState(it) === 'expiring' && !pendingRenewals.has(it.id)), [mySubs, pendingRenewals])
  const gone = useMemo(() => mySubs.filter(it => subState(it) === 'expired'), [mySubs])
  if (closed || (soon.length === 0 && gone.length === 0)) return null

  const nameOf = (it: (typeof mySubs)[number]) => `${it.game_name}${it.delivery_profile ? ` ${it.delivery_profile}` : ''}`
  let text: string
  if (soon.length > 0) {
    const first = soon[0]
    const d = daysLeft(first.valid_until ?? '')
    const when = d === 0 ? 'vence hoy' : d === 1 ? 'vence mañana' : `vence en ${d} días`
    text = soon.length === 1
      ? `Tu cuenta ${nameOf(first)} ${when}.${isReseller && first.end_customer_name ? ` Es de ${first.end_customer_name}: avísale.` : ''} Renueva a tiempo para no perder el acceso.`
      : `${soon.length} cuentas ${isReseller ? 'de tus clientes ' : ''}vencen pronto. La primera: ${nameOf(first)} ${when}. Renueva a tiempo para no perder el acceso.`
    if (gone.length > 0) text += ` (${gone.length} ya vencieron.)`
  } else {
    text = gone.length === 1
      ? `Tu cuenta ${nameOf(gone[0])} ya venció. Si la quieres recuperar, escríbenos por WhatsApp.`
      : `${gone.length} cuentas ya vencieron. Si las quieres recuperar, escríbenos por WhatsApp.`
  }
  const target = isReseller ? 'reseller-panel' : 'por-vencer'

  return (
    <div className="wrap">
      <div className="expiry-alert" role="alert">
        <span style={{ flex: 1 }}>⏰ {text}</span>
        <button type="button" className="button small" onClick={() => document.getElementById(target)?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>Ver</button>
        <button type="button" className="expiry-alert-close" aria-label="Cerrar aviso" onClick={() => setClosed(true)}>×</button>
      </div>
    </div>
  )
}
