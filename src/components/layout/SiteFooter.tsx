import { STORE_WHATSAPP } from '@/lib/whatsapp'
import { useStore } from '@/store/StoreProvider'

export function SiteFooter() {
  const { setModal, setMessage } = useStore()
  const open = (m: 'legal' | 'privacy' | 'terms') => { setMessage(''); setModal(m) }

  return (
    <footer className="site-footer wrap">
      <img className="footer-logo" src="/images/samuel-store-logo.jpg" alt="Samuel Store" loading="lazy" />
      <h3>Síguenos en @SamuelStoreGt</h3>
      <div className="social-links">
        <a href="https://www.facebook.com/SamuelStoreGt" target="_blank" rel="noreferrer">Facebook</a>
        <a href="https://www.instagram.com/SamuelStoreGt" target="_blank" rel="noreferrer">Instagram</a>
        <a href="https://www.tiktok.com/@SamuelStoreGt" target="_blank" rel="noreferrer">TikTok</a>
        <a href={`https://wa.me/${STORE_WHATSAPP}`} target="_blank" rel="noreferrer">WhatsApp</a>
      </div>
      <p className="legal-links">
        <button onClick={() => open('legal')}>Aviso legal</button>
        <button onClick={() => open('privacy')}>Política de privacidad</button>
        <button onClick={() => open('terms')}>Términos y condiciones</button>
      </p>
      <p className="footer-copy">
        © {new Date().getFullYear()} Samuel Store. Todos los derechos reservados. Guatemala.
      </p>
      <p className="footer-note">
        Free Fire, Blood Strike y Roblox son marcas de sus respectivos dueños. Samuel Store no está afiliada a ellos.
      </p>
    </footer>
  )
}
