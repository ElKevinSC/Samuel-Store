import { ShoppingCart } from 'lucide-react'
import { money } from '@/data/catalog'
import { stockBadge, stockForProduct } from '@/features/streaming/streaming'
import { useStore } from '@/store/StoreProvider'
import type { Product } from '@/store/types'
import { cartConflict, stockProblem } from './cart-rules'

/** Paquetes del juego o plataforma seleccionada. */
export function ProductGrid({ items }: { items: Product[] }) {
  const { user, cart, unitPrice, addToCart, showToast, askToSignIn, stockByKey } = useStore()

  function tryAdd(p: Product) {
    if (!user) {
      askToSignIn('Inicia sesión o crea una cuenta gratis para agregar productos al carrito.')
      return
    }
    const problem = cartConflict(cart, p) ?? stockProblem(cart, p, stockByKey)
    if (problem) {
      showToast(problem)
      return
    }
    addToCart(p)
  }

  return (
    <div className="product-grid">
      {items.length === 0 ? (
        <p className="empty-note">No hay paquetes disponibles por ahora.</p>
      ) : (
        items.map(p => {
          const badge = stockBadge(stockForProduct(stockByKey, p))
          const soldOut = badge?.text === 'Agotado'
          return (
            <article className="product-card" key={p.id}>
              <div className="product-info">
                <h3>{p.detail || p.name}</h3>
                {p.plan && !(p.detail || p.name).toLowerCase().includes(p.plan.toLowerCase()) && <p className="plan-tag">Plan {p.plan}</p>}
                {badge && <p className="stock-badge" style={{ color: badge.color }}>{badge.text}</p>}
                <div className="price-row">
                  <div>
                    <span className="price-caption">Precio</span>
                    <strong>{money(unitPrice(p))}</strong>
                  </div>
                  <button className="button small add-button" disabled={soldOut} aria-label={soldOut ? 'Agotado' : `Agregar ${p.detail || p.name} al carrito`} onClick={() => tryAdd(p)}>
                    <ShoppingCart size={16} aria-hidden="true" /> <span>{soldOut ? 'Agotado' : 'Agregar'}</span>
                  </button>
                </div>
              </div>
            </article>
          )
        })
      )}
    </div>
  )
}
