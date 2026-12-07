// Suscripciones de clientes: las que vencen (recordar / quitar acceso) y el buscador de todas.
import { ExpiringAccounts } from '@/features/inventory/ExpiringAccounts'
import { PurchasesBrowser } from '@/features/purchases/PurchasesBrowser'
import { useStore } from '@/store/StoreProvider'
import { AdminSubDetail } from '../AdminSubDetail'
import type { AdminData } from '../useAdminData'
import type { DeliveryDrafts } from '../useDeliveryDrafts'

export function SubscriptionsTab({ data, drafts }: { data: AdminData; drafts: DeliveryDrafts }) {
  const { orders } = useStore()
  return (
    <>
      <ExpiringAccounts data={data} />
      <div className="admin-form" style={{ marginTop: 20 }}>
        <h3>🎬 Todas las suscripciones</h3>
        <p style={{ fontSize: 13, opacity: 0.8, marginBottom: 12 }}>
          Las cuentas de streaming de tus clientes y revendedores. Busca por cliente, correo, perfil, PIN o plataforma.
        </p>
        <PurchasesBrowser
          orders={orders}
          mode="admin"
          renderStreamDetail={({ item, order }) => <AdminSubDetail item={item} order={order} drafts={drafts} showAccess compact />}
        />
      </div>
    </>
  )
}
