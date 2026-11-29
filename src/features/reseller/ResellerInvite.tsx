// Invitación grande para que los clientes registrados pidan ser revendedores.
// Se muestra debajo de la portada; si ya enviaron la solicitud, dice en qué va.
import { ArrowRight, Briefcase, Clock, MessageCircle } from 'lucide-react'
import { STORE_WHATSAPP, waLinkTo } from '@/lib/whatsapp'
import { RESELLER_MIN } from '@/store/constants'
import { useStore } from '@/store/StoreProvider'

const PERKS = [
  'Precios especiales de revendedor en todo el catálogo',
  'Panel "Mi negocio" con tus ventas y tu meta del mes',
  'Envía las cuentas de streaming por WhatsApp a tus clientes',
]

export function ResellerInvite() {
  const { resellerApplicationStatus, setMessage, setModal } = useStore()

  if (resellerApplicationStatus === 'pending') {
    return (
      <section className="wrap" aria-label="Solicitud de revendedor">
        <div className="reseller-banner reseller-invite" style={{ borderColor: '#1f6b46', background: 'linear-gradient(100deg,#0f3324,#0d1725 80%)' }}>
          <div className="banner-symbol" style={{ color: '#25d366', borderColor: '#1f6b46', background: '#0c2a1d' }}><Clock size={34} /></div>
          <div>
            <p className="eyebrow" style={{ color: '#25d366' }}>SOLICITUD ENVIADA</p>
            <h2>Tu solicitud para ser revendedor está en revisión</h2>
            <p>Te avisaremos cuando la aprobemos. Mientras tanto puedes seguir comprando normalmente.</p>
          </div>
        </div>
      </section>
    )
  }

  if (resellerApplicationStatus === 'rejected') {
    return (
      <section className="wrap" aria-label="Solicitud de revendedor">
        <div className="reseller-banner reseller-invite">
          <div className="banner-symbol"><Briefcase size={34} /></div>
          <div>
            <p className="eyebrow">REVENDEDORES</p>
            <h2>Tu solicitud anterior no fue aprobada</h2>
            <p>Si quieres volver a intentarlo, escríbenos por WhatsApp y lo revisamos contigo.</p>
          </div>
          <a className="button" href={waLinkTo(STORE_WHATSAPP, 'Hola, quiero volver a solicitar ser revendedor de Samuel Store.')} target="_blank" rel="noreferrer">
            <MessageCircle size={16} /> Escríbenos
          </a>
        </div>
      </section>
    )
  }

  return (
    <section className="wrap" aria-label="Conviértete en revendedor">
      <div className="reseller-banner reseller-invite">
        <div className="banner-symbol"><Briefcase size={34} /></div>
        <div>
          <p className="eyebrow"><span /> PARA REVENDEDORES</p>
          <h2>¿Quieres ganar dinero revendiendo recargas y streaming?</h2>
          <ul style={{ margin: '10px 0 0', padding: 0, listStyle: 'none', display: 'grid', gap: 6, fontSize: 13, color: '#c9d6e6' }}>
            {PERKS.map(t => <li key={t}>✅ {t}</li>)}
          </ul>
          <p style={{ marginTop: 10 }}>Meta mínima de compras: Q{RESELLER_MIN} al mes.</p>
        </div>
        <button type="button" className="button" style={{ fontSize: 14, padding: '16px 22px' }}
          onClick={() => { setMessage(''); setModal('reseller_apply') }}>
          Quiero ser revendedor <ArrowRight size={16} />
        </button>
      </div>
    </section>
  )
}
