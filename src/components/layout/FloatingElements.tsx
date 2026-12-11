// Elementos fijos en pantalla: botón de WhatsApp, aviso flotante (toast),
// botón del carrito y aviso de cookies.
import { useEffect, useState } from 'react'
import { MessageCircle, ShoppingCart } from 'lucide-react'
import { STORE_WHATSAPP } from '@/lib/whatsapp'
import { useStore } from '@/store/StoreProvider'

/** A la izquierda, para que no lo tape el letrero de Netlify. Se esconde con una ventana abierta y para el administrador. */
export function FloatingWhatsApp() {
  const { modal, isAdmin } = useStore()
  if (modal || isAdmin) return null
  return (
    <a
      href={`https://wa.me/${STORE_WHATSAPP}`}
      target="_blank"
      rel="noreferrer"
      aria-label="Escríbenos por WhatsApp"
      style={{ position: 'fixed', left: 14, bottom: 16, zIndex: 50, display: 'inline-flex', alignItems: 'center', gap: 7, minHeight: 44, background: '#25d366', color: '#06291a', fontSize: 14, fontWeight: 700, padding: '0 14px 0 11px', borderRadius: 999, boxShadow: '0 4px 14px rgba(0,0,0,.4)' }}
    >
      <MessageCircle size={18} aria-hidden="true" /> WhatsApp
    </a>
  )
}

export function ToastMessage() {
  const { toast } = useStore()
  if (!toast) return null
  return (
    <div role="status" style={{ position: 'fixed', left: 16, right: 16, bottom: 140, zIndex: 60, background: '#0b1320', border: '1px solid #00a3ff', color: '#fff', padding: '12px 16px', borderRadius: 12, textAlign: 'center' }}>
      {toast}
    </div>
  )
}

export function FloatingCartButton() {
  const { cart, openCheckout, modal } = useStore()
  if (cart.length === 0 || modal) return null
  return (
    <button
      aria-label="Ver carrito"
      onClick={() => openCheckout()}
      style={{ position: 'fixed', right: 16, bottom: 76, zIndex: 50, background: '#00a3ff', color: '#fff', width: 56, height: 56, borderRadius: 999, display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 4px 14px rgba(0,0,0,.4)' }}
    >
      <ShoppingCart size={24} />
      <span style={{ position: 'absolute', top: -4, right: -4, background: '#f06675', color: '#fff', fontSize: 12, fontWeight: 700, minWidth: 22, height: 22, borderRadius: 999, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        {cart.reduce((t, item) => t + item.quantity, 0)}
      </span>
    </button>
  )
}

export function CookieBanner() {
  const { setModal } = useStore()
  const [cookieOk, setCookieOk] = useState(true)
  useEffect(() => {
    try { if (!localStorage.getItem('cookies_ok')) setCookieOk(false) } catch { /* nada */ }
  }, [])
  if (cookieOk) return null
  return (
    <div style={{ position: 'fixed', left: 0, right: 0, bottom: 0, zIndex: 70, background: '#0b1320', borderTop: '1px solid #00a3ff', padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
      <p style={{ fontSize: 13 }}>Usamos el almacenamiento del navegador solo para mantener tu sesión. No usamos cookies de publicidad. Más información en la <button type="button" onClick={() => setModal('privacy')} style={{ textDecoration: 'underline' }}>política de privacidad</button>.</p>
      <button className="button small" onClick={() => { try { localStorage.setItem('cookies_ok', '1') } catch { /* nada */ } setCookieOk(true) }}>Entendido</button>
    </div>
  )
}
