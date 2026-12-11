// Página principal: arma las secciones. La lógica vive en cada sección.
import { useEffect, useState } from 'react'
import { StoreDialogs } from '@/components/StoreDialogs'
import { CookieBanner, FloatingCartButton, FloatingWhatsApp, ToastMessage } from '@/components/layout/FloatingElements'
import { HelpSection } from '@/components/layout/HelpSection'
import { HeroSection } from '@/components/layout/HeroSection'
import { SiteFooter } from '@/components/layout/SiteFooter'
import { SiteHeader } from '@/components/layout/SiteHeader'
import { AdminPanel } from '@/features/admin/AdminPanel'
import { CatalogSection } from '@/features/catalog/CatalogSection'
import { ResellerPanel } from '@/features/reseller/ResellerPanel'
import { CustomerExpiringSection } from '@/features/streaming/ExpiringSubscriptions'
import { ExpiryAlert } from '@/features/streaming/ExpiryAlert'
import { useStore } from '@/store/StoreProvider'

export function HomePage() {
  const { user, isAdmin, isReseller } = useStore()
  // El panel de administración solo se abre desde "Administrar" (#admin) y reemplaza a la tienda.
  const [adminView, setAdminView] = useState(false)
  useEffect(() => {
    const sync = () => setAdminView(window.location.hash === '#admin')
    sync()
    window.addEventListener('hashchange', sync)
    return () => window.removeEventListener('hashchange', sync)
  }, [])
  const showAdmin = isAdmin && adminView
  return (
    <div className="storefront">
      <SiteHeader />
      <main>
        {showAdmin ? (
          <>
            <div className="wrap" style={{ paddingTop: 20 }}>
              <a className="button secondary small" href="#inicio">← Volver a la tienda</a>
            </div>
            <AdminPanel />
          </>
        ) : (
          <>
            {user && !isAdmin && <ExpiryAlert />}
            <HeroSection />
            {user && !isReseller && !isAdmin && <CustomerExpiringSection />}
            <CatalogSection />
            <HelpSection />
            {user && isReseller && !isAdmin && <ResellerPanel />}
          </>
        )}
      </main>
      <SiteFooter />
      <FloatingWhatsApp />
      <ToastMessage />
      <FloatingCartButton />
      <CookieBanner />
      <StoreDialogs />
    </div>
  )
}
