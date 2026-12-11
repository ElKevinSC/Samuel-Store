import { ShoppingCart } from 'lucide-react'
import { money } from '@/data/catalog'
import { useStore } from '@/store/StoreProvider'
import { stockProblem } from './cart-rules'

export function CartPanel() {
  const { cart, unitPrice, cartTotal, changeCartQuantity, clearCart, openCheckout, stockByKey, showToast } = useStore()
  if (cart.length === 0) return null

  function increase(productId: string, quantity: number) {
    const line = cart.find(l => l.product.id === productId)
    const problem = line ? stockProblem(cart, line.product, stockByKey) : null
    if (problem) { showToast(problem); return }
    changeCartQuantity(productId, quantity + 1)
  }

  return (
    <div className="cart-panel">
      <h3 className="cart-title"><ShoppingCart size={18} aria-hidden="true" /> Mi carrito <span>({cart.length} {cart.length === 1 ? 'paquete' : 'paquetes'})</span></h3>

      {cart.map(item => (
        <div key={item.product.id} className="cart-line">
          <div>
            <strong>{item.product.detail || item.product.name}</strong>
            <p>{money(unitPrice(item.product) * item.quantity)}</p>
          </div>
          <div className="cart-qty">
            <button aria-label="Quitar uno" onClick={() => changeCartQuantity(item.product.id, item.quantity - 1)}>−</button>
            <span aria-live="polite">{item.quantity}</span>
            <button aria-label="Agregar uno" onClick={() => increase(item.product.id, item.quantity)}>+</button>
          </div>
        </div>
      ))}

      <div className="cart-total"><span>Total</span><strong>{money(cartTotal)}</strong></div>

      <div className="cart-actions">
        <button className="button" onClick={() => openCheckout('El carrito está listo.')}>
          Continuar al pago
        </button>
        <button className="button secondary small" onClick={clearCart}>
          Vaciar carrito
        </button>
      </div>
    </div>
  )
}
