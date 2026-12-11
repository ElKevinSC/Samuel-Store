import { useState } from 'react'
import { LogOut, Menu, X } from 'lucide-react'
import { money } from '@/data/catalog'
import { STORE_WHATSAPP, waLinkTo } from '@/lib/whatsapp'
import { useStore } from '@/store/StoreProvider'

const scrollTo = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' })

export function SiteHeader() {
  const { supabase, user, isAdmin, isReseller, resellerApplicationStatus, balance, setModal, setMessage, showToast } = useStore()
  const [menu, setMenu] = useState(false)

  return (
    <header className="header wrap">
      <a className="brand" href="#inicio">
        <img className="brand-logo" src="/images/samuel-store-logo.jpg" alt="Samuel Store" />
      </a>
      <nav className={menu ? 'navigation open' : 'navigation'}>
        <a className="active" href="#inicio" onClick={() => setMenu(false)}>Inicio</a>
        <a href="#catalogo" onClick={() => setMenu(false)}>Catálogo</a>
        <button onClick={() => { setModal(user ? 'my_orders' : 'login'); setMenu(false) }}>Mis pedidos</button>
        <button onClick={() => { setModal(user ? 'my_subs' : 'login'); setMenu(false) }}>Mis suscripciones</button>
        <a href="#ayuda" onClick={() => setMenu(false)}>Ayuda</a>
        <span className="nav-sep" aria-hidden="true" />
        {isAdmin && <a className="nav-admin" href="#admin" onClick={() => { setMenu(false); window.scrollTo({ top: 0 }) }}>Administrar</a>}
        {isReseller && !isAdmin && <a href="#reseller-panel" onClick={() => setMenu(false)}>Mi negocio</a>}
        {!isReseller && !isAdmin && resellerApplicationStatus === 'pending' && (
          <button className="nav-minor" onClick={() => { showToast('Tu solicitud de revendedor está en revisión. Te avisaremos cuando la aprobemos.'); setMenu(false) }}>
            Mi solicitud de revendedor <span className="nav-tag wait">En revisión</span>
          </button>
        )}
        {!isReseller && !isAdmin && resellerApplicationStatus === 'rejected' && (
          <a className="nav-minor" href={waLinkTo(STORE_WHATSAPP, 'Hola, quiero volver a solicitar ser revendedor de Samuel Store.')} target="_blank" rel="noreferrer" onClick={() => setMenu(false)}>
            Mi solicitud de revendedor <span className="nav-tag">No aprobada</span>
          </a>
        )}
        {!isReseller && !isAdmin && resellerApplicationStatus !== 'pending' && resellerApplicationStatus !== 'rejected' && (
          <button className="nav-minor" onClick={() => { setMessage(''); setModal(user ? 'reseller_apply' : 'login'); setMenu(false) }}>¿Vendes? Programa de revendedores</button>
        )}
      </nav>
      <div className="account">
        {user ? (
          <>
            <span className="login">{user.email}</span>
            {!isAdmin && balance !== null && (
              <button className="button small secondary wallet-chip" aria-label={`Mi saldo: ${money(balance)}`} onClick={() => { setMessage(''); setModal('wallet') }}>💰 {money(balance)}</button>
            )}
            {isReseller && !isAdmin && <button className="button small" onClick={() => scrollTo('reseller-panel')}>Mi negocio</button>}
            <button className="button small" onClick={() => { void supabase.auth.signOut() }}><LogOut size={14} /> Salir</button>
          </>
        ) : (
          <>
            <button className="login" onClick={() => { setMessage(''); setModal('login') }}>Iniciar sesión</button>
            <button className="button small" onClick={() => { setMessage(''); setModal('register') }}>Registrarse</button>
          </>
        )}
        <button className="mobile-menu" aria-label="Abrir menú" onClick={() => setMenu(!menu)}>{menu ? <X /> : <Menu />}</button>
      </div>
    </header>
  )
}
