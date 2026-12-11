import { useMemo, useState } from 'react'
import { ArrowLeft, Gamepad2, RefreshCw, Tv } from 'lucide-react'
import { useStore } from '@/store/StoreProvider'
import { CartPanel } from './CartPanel'
import { CategoryGrid } from './CategoryGrid'
import { ProductGrid } from './ProductGrid'

type Section = 'Videojuegos' | 'Streaming'

export function CatalogSection() {
  const { products, productsLoaded, refreshProducts, refreshStock } = useStore()
  const [section, setSection] = useState<Section>('Videojuegos')
  const [selectedGame, setSelectedGame] = useState<string | null>(null)

  const logoByGame = useMemo(() => {
    const m = new Map<string, string>()
    for (const pr of products) {
      const g = pr.game_name || 'Otros'
      if (pr.category === section && pr.image_url && !m.has(g)) m.set(g, pr.image_url)
    }
    return m
  }, [products, section])
  const games = useMemo(() => Array.from(new Set(products.filter(p => p.category === section).map(p => p.game_name || 'Otros'))), [products, section])
  const gameProducts = useMemo(() => products.filter(p => p.category === section && (p.game_name || 'Otros') === selectedGame), [products, section, selectedGame])

  return (
    <section className="section catalog wrap" id="catalogo">
      <div className="section-heading">
        <div>
          <h2>{selectedGame ?? section}<span className="blue-text">.</span></h2>
          <p className="section-subtitle">
            {selectedGame
              ? 'Elige un paquete y agrégalo al carrito.'
              : section === 'Streaming' ? 'Elige una plataforma para ver sus planes.' : 'Elige un juego para ver sus recargas.'}
          </p>
        </div>
        {selectedGame && <button className="button secondary small" onClick={() => setSelectedGame(null)}><ArrowLeft size={16} /> {section === 'Streaming' ? 'Volver a plataformas' : 'Volver a juegos'}</button>}
        <button className="button secondary small" aria-label="Actualizar catálogo" onClick={() => { void refreshProducts(); void refreshStock() }}><RefreshCw size={15} /></button>
        <CartPanel />
      </div>

      <div className="catalog-tabs" role="tablist" aria-label="Secciones del catálogo">
        {(['Videojuegos', 'Streaming'] as const).map(sec => (
          <button
            key={sec}
            role="tab"
            aria-selected={section === sec}
            className={section === sec ? 'catalog-tab active' : 'catalog-tab'}
            onClick={() => { setSection(sec); setSelectedGame(null) }}
          >
            {sec === 'Streaming' ? <Tv size={16} /> : <Gamepad2 size={16} />} {sec}
          </button>
        ))}
      </div>

      {!selectedGame && <CategoryGrid section={section} games={games} logoByGame={logoByGame} onSelect={setSelectedGame} loading={!productsLoaded} />}
      {selectedGame && <ProductGrid items={gameProducts} />}
    </section>
  )
}
