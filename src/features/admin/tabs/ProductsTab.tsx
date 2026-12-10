// Crear y editar productos, y qué dato pide cada juego o plataforma.
import { useState } from 'react'
import { money } from '@/data/catalog'
import { getGameLogo, getStreamingLogo } from '@/data/logos'
import { STREAM_TYPE_LABEL, streamTypeOf } from '@/features/streaming/streaming'
import { useStore } from '@/store/StoreProvider'
import type { Product, StreamType } from '@/store/types'
import type { AdminData } from '../useAdminData'
import { useProductCosts } from '../profit'

type Section = 'Videojuegos' | 'Streaming'
type Contact = 'player_id' | 'whatsapp'
type ListFilter = 'all' | 'nocost' | Section
const CONTACT_LABEL: Record<string, string> = { player_id: 'ID de jugador', whatsapp: 'WhatsApp' }

const PencilIcon = () => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4z" /></svg>
const ChevronIcon = ({ open }: { open: boolean }) => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" style={{ transform: open ? 'rotate(180deg)' : 'none', transition: 'transform .2s' }}><path d="M6 9l6 6 6-6" /></svg>
const emptyDraft = { game_name: '', name: '', price: '', reseller_price: '', duration_days: '', active: true, image_url: '', stream_type: 'profile' as StreamType, cost: '', plan: '' }

/** Ganancia y margen de un precio con un costo. */
const gain = (price: number, cost: number) => ({ q: price - cost, pct: price > 0 ? Math.round((price - cost) / price * 100) : 0 })

const checkboxStyle = { width: 22, height: 22, minWidth: 22, margin: 0, padding: 0, flex: '0 0 22px' }

export function ProductsTab({ data }: { data: AdminData }) {
  const { supabase, isAdmin, loading, setLoading, setMessage, showToast, refreshProducts, refreshAdmin } = useStore()
  const { productGroups, contactRows } = data
  const { costs, reload: reloadCosts } = useProductCosts(supabase)
  const costOf = (id: string) => costs?.get(id) ?? null
  const noCost = costs ? data.productGroups.flatMap(g => g.items).filter(p => p.active && costOf(p.id) === null).length : 0
  const losing = costs ? data.productGroups.flatMap(g => g.items).filter(p => { const c = costOf(p.id); return p.active && c !== null && (Number(p.reseller_price) < c || Number(p.price) < c) }).length : 0

  // Crear
  const [newCategory, setNewCategory] = useState<Section>('Videojuegos')
  const [newContact, setNewContact] = useState<Contact>('player_id')
  const [newDuration, setNewDuration] = useState('30')
  const [newStreamType, setNewStreamType] = useState<StreamType>('profile')
  const [gameName, setGameName] = useState('')
  const [packageName, setPackageName] = useState('')
  const [newType, setNewType] = useState('')
  const [newLogo, setNewLogo] = useState('')
  const [price, setPrice] = useState('')
  const [resellerPrice, setResellerPrice] = useState('')
  // Editar
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editDraft, setEditDraft] = useState(emptyDraft)
  // Lista: búsqueda, filtro y grupos abiertos (solo visual, no se guarda).
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<ListFilter>('all')
  const [openGroups, setOpenGroups] = useState<Set<string>>(() => new Set())
  const toggleGroup = (key: string) => setOpenGroups(prev => {
    const next = new Set(prev)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    return next
  })
  const q = query.trim().toLowerCase()
  const visibleGroups = productGroups
    .filter(g => filter === 'all' || filter === 'nocost' || g.category === filter)
    .map(g => {
      const gameMatch = !q || g.game.toLowerCase().includes(q)
      const items = g.items.filter(pr =>
        (filter !== 'nocost' || (pr.active && costOf(pr.id) === null)) &&
        (gameMatch || (pr.detail || pr.name).toLowerCase().includes(q)))
      return { ...g, items }
    })
    .filter(g => g.items.length > 0)
  const forceOpen = q !== '' || filter === 'nocost'
  const contactOf = (key: string) => contactRows.find(r => r.key === key)
  const logoOf = (g: { game: string; category: string; items: Product[] }) =>
    g.items.find(i => i.image_url)?.image_url || (g.category === 'Streaming' ? getStreamingLogo(g.game) : getGameLogo(g.game))
  const newLogoPreview = /^https:\/\//i.test(newLogo.trim()) ? newLogo.trim() : (gameName.trim() ? (newCategory === 'Streaming' ? getStreamingLogo(gameName) : getGameLogo(gameName)) : undefined)

  async function saveProduct() {
    if (!isAdmin) return
    const isStreamNew = newCategory === 'Streaming'
    const days = Number(newDuration || 0)
    if (!gameName.trim() || (!isStreamNew && !packageName.trim()) || (isStreamNew && days < 1) || Number(price) <= 0) {
      setMessage(isStreamNew ? 'Escribe la plataforma, la duración en días y un precio válido.' : 'Escribe juego, paquete y precio válido.')
      return
    }
    const newLogoUrl = newLogo.trim()
    if (newLogoUrl && !/^https:\/\//i.test(newLogoUrl)) {
      setMessage('El enlace del logo debe empezar con https://')
      return
    }
    const productLabel = isStreamNew ? (newType.trim() ? `${gameName.trim()} – ${newType.trim()} (${days} días)` : `${gameName.trim()} – ${days} días`) : packageName.trim()
    setLoading(true)
    const { error } = await supabase.from('products').insert({
      name: productLabel,
      detail: productLabel,
      game_name: gameName.trim(),
      category: newCategory,
      contact_type: newContact,
      duration_days: isStreamNew ? days : null,
      image_url: newLogoUrl || null,
      price: Number(price),
      reseller_price: Number(resellerPrice || price),
      active: true,
      ...(isStreamNew ? { stream_type: newStreamType } : {}),
    })
    setLoading(false)
    if (error) setMessage(`Error al guardar producto: ${error.message}`)
    else {
      setMessage('Producto guardado.')
      setGameName('')
      setPackageName('')
      setNewType('')
      setNewLogo('')
      setPrice('')
      setResellerPrice('')
      await refreshProducts()
      await refreshAdmin()
    }
  }

  function startEdit(pr: Product) {
    setEditingId(pr.id)
    setEditDraft({
      game_name: pr.game_name || '',
      name: pr.detail || pr.name,
      price: String(pr.price),
      reseller_price: String(pr.reseller_price),
      duration_days: pr.duration_days ? String(pr.duration_days) : '',
      active: pr.active,
      image_url: pr.image_url || '',
      stream_type: streamTypeOf(pr),
      plan: pr.plan ?? '',
      cost: costOf(pr.id) === null ? '' : String(costOf(pr.id)),
    })
  }

  async function saveEdit(pr: Product) {
    if (!isAdmin) return
    const priceN = Number(editDraft.price)
    const resellerN = Number(editDraft.reseller_price)
    const days = Number(editDraft.duration_days)
    if (!editDraft.game_name.trim() || !editDraft.name.trim() || !(priceN > 0) || !(resellerN > 0)) {
      showToast('Completa plataforma o juego, nombre y precios mayores a 0.')
      return
    }
    if (pr.category === 'Streaming' && !(days >= 1)) {
      showToast('Escribe la duración en días.')
      return
    }
    const logoUrl = editDraft.image_url.trim()
    if (logoUrl && !/^https:\/\//i.test(logoUrl)) {
      showToast('El enlace del logo debe empezar con https://')
      return
    }
    const costN = editDraft.cost.trim() === '' ? null : Number(editDraft.cost)
    if (costN !== null && !(costN >= 0)) {
      showToast('El costo debe ser 0 o más (o déjalo vacío).')
      return
    }
    const patch: Record<string, string | number | boolean | null> = {
      game_name: editDraft.game_name.trim(),
      name: editDraft.name.trim(),
      detail: editDraft.name.trim(),
      price: priceN,
      reseller_price: resellerN,
      active: editDraft.active,
      image_url: logoUrl || null,
    }
    if (pr.category === 'Streaming') {
      patch.duration_days = days
      patch.stream_type = editDraft.stream_type
    }
    // Plan (archivo SQL 17): solo si cambió, para no fallar si aún no se corrió.
    const newPlan = pr.category === 'Streaming' ? editDraft.plan.trim() || null : null
    if (newPlan !== (pr.plan?.trim() || null)) patch.plan = newPlan
    const { error } = await supabase.from('products').update(patch).eq('id', pr.id)
    if (error) {
      showToast(/plan/i.test(error.message) ? 'Para usar planes, primero corre el archivo SQL 17 en Supabase.' : `No se pudo guardar: ${error.message}`)
      return
    }
    // Costo (archivo SQL 16): solo si cambió.
    if (costs && costN !== costOf(pr.id)) {
      const { error: ce } = await supabase.rpc('admin_set_product_cost', { p_product_id: pr.id, p_cost: costN })
      if (ce) showToast(`Se guardó el producto, pero no el costo: ${ce.message}`)
      await reloadCosts()
    }
    if (logoUrl !== (pr.image_url || '')) {
      await supabase.from('products').update({ image_url: logoUrl || null }).eq('category', pr.category).eq('game_name', editDraft.game_name.trim())
    }
    showToast('Producto actualizado')
    setEditingId(null)
    await refreshProducts()
    await refreshAdmin()
  }

  async function setGameContact(category: string, game: string, value: string) {
    if (!isAdmin) return
    const { error } = await supabase.from('products').update({ contact_type: value }).eq('category', category).eq('game_name', game)
    if (error) showToast(`No se pudo cambiar: ${error.message}`)
    else {
      showToast('Guardado')
      await refreshProducts()
    }
  }

  return (
    <>
      <div className="admin-form pt-card" style={{ marginTop: 20 }}>
        <h3>Crear juego o paquete</h3>

        <div className="pt-group-block">
          <span className="pt-step">1 · El juego</span>
          <div className="pt-field">
            <span className="pt-label" id="pt-section-label">Sección</span>
            <div className="pt-segment" role="group" aria-labelledby="pt-section-label">
              {(['Videojuegos', 'Streaming'] as Section[]).map(v => (
                <button key={v} type="button" aria-pressed={newCategory === v} className={newCategory === v ? 'on' : ''}
                  onClick={() => { setNewCategory(v); setNewContact(v === 'Streaming' ? 'whatsapp' : 'player_id') }}>{v}</button>
              ))}
            </div>
          </div>

          <div className="pt-logo-row">
            <div className="pt-logo-preview" aria-hidden="true">
              {newLogoPreview ? <img src={newLogoPreview} alt="" /> : <span>{(gameName.trim()[0] || '?').toUpperCase()}</span>}
            </div>
            <label className="pt-field" style={{ flex: 1, minWidth: 0 }}>
              <span className="pt-label">{newCategory === 'Streaming' ? 'Plataforma' : 'Nombre del juego'}</span>
              <input placeholder={newCategory === 'Streaming' ? 'Ej. Disney' : 'Ej. Free Fire'} value={gameName} onChange={e => setGameName(e.target.value)} />
            </label>
          </div>

          <label className="pt-field">
            <span className="pt-label">Logo <small>(enlace https, opcional)</small></span>
            <input placeholder="https://…" value={newLogo} onChange={e => setNewLogo(e.target.value)} />
          </label>

          <div className="pt-field">
            <span className="pt-label" id="pt-contact-label">El cliente debe dar</span>
            <div className="pt-chips" role="group" aria-labelledby="pt-contact-label">
              {(['player_id', 'whatsapp'] as Contact[]).map(v => (
                <button key={v} type="button" aria-pressed={newContact === v} className={newContact === v ? 'on' : ''} onClick={() => setNewContact(v)}>
                  {v === 'player_id' ? 'ID de jugador' : 'Número de WhatsApp'}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="pt-group-block">
          <span className="pt-step">2 · {newCategory === 'Streaming' ? 'El plan' : 'El paquete'}</span>
          {newCategory === 'Videojuegos' && (
            <label className="pt-field">
              <span className="pt-label">Nombre del paquete</span>
              <input placeholder="Ej. 1000 Diamantes" value={packageName} onChange={e => setPackageName(e.target.value)} />
            </label>
          )}
          {newCategory === 'Streaming' && (
            <div className="pt-grid2">
              <label className="pt-field">
                <span className="pt-label">Duración (días)</span>
                <input type="number" min="1" placeholder="Ej. 30" value={newDuration} onChange={e => setNewDuration(e.target.value)} />
              </label>
              <label className="pt-field">
                <span className="pt-label">Se entrega como</span>
                <select value={newStreamType} onChange={e => { const v = e.target.value as StreamType; setNewStreamType(v); if (!newType.trim() || newType === STREAM_TYPE_LABEL.profile || newType === STREAM_TYPE_LABEL.full) setNewType(STREAM_TYPE_LABEL[v]) }}>
                  <option value="profile">Perfil</option>
                  <option value="full">Cuenta completa</option>
                </select>
              </label>
            </div>
          )}
          {newCategory === 'Streaming' && (
            <label className="pt-field">
              <span className="pt-label">Tipo <small>(opcional)</small></span>
              <input placeholder="Ej. Perfil, Cuenta completa" value={newType} onChange={e => setNewType(e.target.value)} />
            </label>
          )}
          <div className="pt-grid2">
            <label className="pt-field">
              <span className="pt-label">Precio cliente (Q)</span>
              <input type="number" inputMode="decimal" min="0.01" step="0.01" placeholder="0.00" value={price} onChange={e => setPrice(e.target.value)} />
            </label>
            <label className="pt-field">
              <span className="pt-label">Precio revendedor (Q)</span>
              <input type="number" inputMode="decimal" min="0" step="0.01" placeholder={price || '0.00'} value={resellerPrice} onChange={e => setResellerPrice(e.target.value)} />
            </label>
          </div>
          <p className="pt-hint">El costo lo agregas después en la lista, con el lápiz.</p>
        </div>

        <div className="pt-preview">
          <span className="pt-step">Así lo verá el cliente</span>
          <div className="pt-preview-card">
            <div className="pt-logo-preview small" aria-hidden="true">
              {newLogoPreview ? <img src={newLogoPreview} alt="" /> : <span>{(gameName.trim()[0] || '?').toUpperCase()}</span>}
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <strong>{gameName.trim() || (newCategory === 'Streaming' ? 'Plataforma' : 'Juego')}</strong>
              <p>
                {newCategory === 'Streaming'
                  ? (newType.trim() ? `${newType.trim()} (${newDuration || '…'} días)` : `${newDuration || '…'} días`)
                  : (packageName.trim() || 'Paquete')}
                {Number(price) > 0 ? ` · ${money(Number(price))}` : ''}
              </p>
            </div>
            <span className="pt-pill">Pide {newContact === 'player_id' ? 'ID' : 'WhatsApp'}</span>
          </div>
          {newCategory === 'Streaming' && <p className="pt-hint">La cuenta se toma sola del inventario de {gameName.trim() || 'la plataforma'} ({STREAM_TYPE_LABEL[newStreamType].toLowerCase()}) al aprobar el pago.</p>}
        </div>

        <button className="button pt-save" disabled={loading} onClick={() => { void saveProduct() }}>Guardar producto</button>
      </div>

      <div className="admin-form pt-card" style={{ marginTop: 20 }}>
        <h3>Productos</h3>
        <p className="pt-hint">Los pedidos ya hechos no cambian; los precios nuevos aplican a compras y renovaciones nuevas. Para unir dos plataformas, ponles el mismo nombre en "Plataforma o juego".</p>
        {!costs && <p className="pt-hint" style={{ color: '#ffb020' }}>Para ver costos y ganancia aquí, corre los archivos SQL 11 y 16.</p>}
        {costs && losing > 0 && <p className="warn-line">🔴 {losing} con pérdida</p>}

        <label className="pt-search">
          <span className="pt-sr">Buscar producto</span>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M20 20l-4-4" /></svg>
          <input type="search" placeholder="Buscar juego o paquete" value={query} onChange={e => setQuery(e.target.value)} />
        </label>

        <div className="pt-filters" role="group" aria-label="Filtrar productos">
          <button type="button" aria-pressed={filter === 'all'} className={filter === 'all' ? 'on' : ''} onClick={() => setFilter('all')}>Todos</button>
          {costs && noCost > 0 && <button type="button" aria-pressed={filter === 'nocost'} className={`warn ${filter === 'nocost' ? 'on' : ''}`} onClick={() => setFilter(filter === 'nocost' ? 'all' : 'nocost')}>Sin costo · {noCost}</button>}
          <button type="button" aria-pressed={filter === 'Videojuegos'} className={filter === 'Videojuegos' ? 'on' : ''} onClick={() => setFilter('Videojuegos')}>Videojuegos</button>
          <button type="button" aria-pressed={filter === 'Streaming'} className={filter === 'Streaming' ? 'on' : ''} onClick={() => setFilter('Streaming')}>Streaming</button>
        </div>

        <div className="pt-list">
          {visibleGroups.map(g => {
            const isOpen = forceOpen || openGroups.has(g.key)
            const contact = contactOf(g.key)
            const logo = logoOf(g)
            return (
              <section key={g.key} className="pt-gcard">
                <button type="button" className="pt-ghead" aria-expanded={isOpen} onClick={() => toggleGroup(g.key)}>
                  <div className="pt-logo-preview small" aria-hidden="true">{logo ? <img src={logo} alt="" /> : <span>{(g.game[0] || '?').toUpperCase()}</span>}</div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <strong>{g.game}</strong>
                    <small>{g.category}{contact ? ` · pide ${CONTACT_LABEL[contact.contact] ?? contact.contact}` : ''} · {g.items.length} {g.items.length === 1 ? 'paquete' : 'paquetes'}</small>
                  </div>
                  <ChevronIcon open={isOpen} />
                </button>
                {isOpen && (
                  <div>
                    {contact && (
                      <label className="pt-contact-row">
                        <span>El cliente debe dar</span>
                        <select value={contact.contact} onChange={e => { void setGameContact(contact.category, contact.game, e.target.value) }}>
                          <option value="player_id">ID de jugador</option>
                          <option value="whatsapp">WhatsApp</option>
                        </select>
                      </label>
                    )}
                    {g.items.map(pr => (
                      <div key={pr.id} className="pt-item" style={{ opacity: pr.active || editingId === pr.id ? 1 : 0.6 }}>
                        {editingId === pr.id ? (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                            <label className="pt-field"><span className="pt-label">Plataforma o juego</span><input value={editDraft.game_name} onChange={e => setEditDraft(d => ({ ...d, game_name: e.target.value }))} /></label>
                            <label className="pt-field"><span className="pt-label">Nombre del paquete</span><input value={editDraft.name} onChange={e => setEditDraft(d => ({ ...d, name: e.target.value }))} /></label>
                            <label className="pt-field"><span className="pt-label">Logo <small>(enlace https, opcional)</small></span><input value={editDraft.image_url} onChange={e => setEditDraft(d => ({ ...d, image_url: e.target.value }))} /></label>
                            <div className={costs ? 'pt-grid3' : 'pt-grid2'}>
                              <label className="pt-field"><span className="pt-label">Cliente (Q)</span><input type="number" inputMode="decimal" min="0.01" step="0.01" value={editDraft.price} onChange={e => setEditDraft(d => ({ ...d, price: e.target.value }))} /></label>
                              <label className="pt-field"><span className="pt-label">Revendedor (Q)</span><input type="number" inputMode="decimal" min="0.01" step="0.01" value={editDraft.reseller_price} onChange={e => setEditDraft(d => ({ ...d, reseller_price: e.target.value }))} /></label>
                              {costs && <label className="pt-field"><span className="pt-label">Costo (Q)</span><input type="number" inputMode="decimal" min="0" step="0.01" placeholder="Vacío" value={editDraft.cost} onChange={e => setEditDraft(d => ({ ...d, cost: e.target.value }))} /></label>}
                            </div>
                            {costs && editDraft.cost.trim() !== '' && Number(editDraft.cost) >= 0 && (() => {
                              const c = Number(editDraft.cost), cl = gain(Number(editDraft.price), c), rv = gain(Number(editDraft.reseller_price), c)
                              return (
                                <div className="profit-list" style={{ marginTop: 0 }}>
                                  <div className="profit-row"><span>Ganancia cliente</span><strong style={{ color: cl.q < 0 ? '#ff6b6b' : '#25d366' }}>{money(cl.q)} ({cl.pct}%)</strong></div>
                                  <div className="profit-row"><span>Ganancia revendedor</span><strong style={{ color: rv.q < 0 ? '#ff6b6b' : '#25d366' }}>{money(rv.q)} ({rv.pct}%)</strong></div>
                                  <div className="profit-row"><span>Revendedor después del 5% (al facturar)</span><strong>{money(rv.q - Number(editDraft.reseller_price) * 0.05)}</strong></div>
                                  {(rv.q < 0 || cl.q < 0) && <p style={{ color: '#ff6b6b', margin: 0, fontSize: 13 }}>⚠️ Un precio está por debajo del costo: pierdes en cada venta.</p>}
                                </div>
                              )
                            })()}
                            {pr.category === 'Streaming' && <label className="pt-field"><span className="pt-label">Duración (días)</span><input type="number" min="1" value={editDraft.duration_days} onChange={e => setEditDraft(d => ({ ...d, duration_days: e.target.value }))} /></label>}
                            {pr.category === 'Streaming' && (
                              <label className="pt-field">
                                <span className="pt-label">Plan <small>(opcional)</small></span>
                                <input placeholder="Ej. Platino o Estándar · vacío si no tiene plan" value={editDraft.plan} onChange={e => setEditDraft(d => ({ ...d, plan: e.target.value }))} />
                                <small style={{ opacity: 0.75, fontWeight: 400 }}>
                                  {editDraft.plan.trim()
                                    ? `En el inventario, sus cuentas van en «${(editDraft.game_name || 'Plataforma').trim()} · ${editDraft.plan.trim()}». Solo se entregan a quien compre este plan.`
                                    : 'Sin plan: usa las cuentas de la plataforma.'}
                                </small>
                              </label>
                            )}
                            {pr.category === 'Streaming' && (
                              <label className="pt-field">
                                <span className="pt-label">Se entrega como</span>
                                <select value={editDraft.stream_type} onChange={e => setEditDraft(d => ({ ...d, stream_type: e.target.value as StreamType }))}>
                                  <option value="profile">Perfil</option>
                                  <option value="full">Cuenta completa</option>
                                </select>
                              </label>
                            )}
                            <label style={{ display: 'flex', flexDirection: 'row', gap: 10, alignItems: 'center' }}>
                              <input type="checkbox" checked={editDraft.active} onChange={e => setEditDraft(d => ({ ...d, active: e.target.checked }))} style={checkboxStyle} />
                              <span>Visible en la tienda</span>
                            </label>
                            <div style={{ display: 'flex', gap: 8 }}>
                              <button className="button small" onClick={() => { void saveEdit(pr) }}>Guardar</button>
                              <button className="button secondary small" onClick={() => setEditingId(null)}>Cancelar</button>
                            </div>
                          </div>
                        ) : (
                          <div className="pt-item-row">
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <strong className="pt-item-name">{pr.detail || pr.name}</strong>
                              {pr.plan ? <span className="mini-badge" style={{ color: '#7cc8ff', marginLeft: 6 }}>Plan {pr.plan}</span> : null}
                              {!pr.active && <span className="mini-badge" style={{ color: '#97a3b6', marginLeft: 6 }}>Oculto</span>}
                              <div className="pt-prices">
                                <span>Cliente <b>{money(Number(pr.price))}</b></span>
                                <span>Rev. <b>{money(Number(pr.reseller_price))}</b></span>
                                {costs && costOf(pr.id) !== null && <span>Costo <b>{money(costOf(pr.id) as number)}</b></span>}
                                {pr.category === 'Streaming' && <span>{STREAM_TYPE_LABEL[streamTypeOf(pr)]}</span>}
                              </div>
                              {costs && (() => {
                                const c = costOf(pr.id)
                                if (c === null) return <button type="button" className="pt-nocost" onClick={() => startEdit(pr)}>Sin costo · agregar</button>
                                const cl = gain(Number(pr.price), c), rv = gain(Number(pr.reseller_price), c)
                                const bad = cl.q < 0 || rv.q < 0
                                return <p className="pt-gain" style={{ color: bad ? '#ff6b6b' : '#4ade80' }}>Ganas {money(cl.q)} · {money(rv.q)} rev.{bad ? ' · ⚠️ con pérdida' : ''}</p>
                              })()}
                            </div>
                            <button type="button" className="pt-edit" aria-label={`Editar ${pr.detail || pr.name}`} onClick={() => startEdit(pr)}><PencilIcon /></button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )
          })}
          {productGroups.length === 0 && <p>Aún no hay productos.</p>}
          {productGroups.length > 0 && visibleGroups.length === 0 && <p className="pt-hint">No hay productos con ese filtro.</p>}
        </div>
      </div>
    </>
  )
}
