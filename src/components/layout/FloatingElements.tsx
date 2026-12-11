// Elementos fijos en pantalla: botón de WhatsApp, aviso flotante (toast),
// botón del carrito y aviso de cookies.
import { useEffect, useState } from 'react'
import { MessageCircle, ShoppingCart } from 'lucide-react'
import { STORE_WHATSAPP } from '@/lib/whatsapp'
import { useStore } from '@/store/StoreProvider'

/** Abajo a la izquierda (el carrito va a la derecha). Se esconde con una ventana abierta y para el administrador. */
export function FloatingWhatsApp() {
  const { modal, isAdmin } = useStore()
  if (modal || isAdmin) return null
  return (
    <a
      href={`https://wa.me/${STORE_WHATSAPP}`}
      target="_blank"
      rel="noreferrer"
      aria-label="Escríbenos por WhatsApp"
      className="floating-whatsapp"
    >
      <MessageCircle size={18} aria-hidden="true" /> WhatsApp
    </a>
  )
}

export function ToastMessage() {
  const { toast } = useStore()
  if (!toast) return null
  return (
    <div role="status" className="toast-message">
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
      className="floating-cart"
    >
      <ShoppingCart size={24} />
      <span className="floating-cart-count">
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
    <div className="cookie-banner">
      <p>Usamos el almacenamiento del navegador solo para mantener tu sesión. No usamos cookies de publicidad. Más información en la <button type="button" onClick={() => setModal('privacy')}>política de privacidad</button>.</p>
      <button className="button small" onClick={() => { try { localStorage.setItem('cookies_ok', '1') } catch { /* nada */ } setCookieOk(true) }}>Entendido</button>
    </div>
  )
}
