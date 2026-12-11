import { Gamepad2, Tv } from 'lucide-react'
import { getGameLogo, getStreamingLogo } from '@/data/logos'

type Props = {
  section: 'Videojuegos' | 'Streaming'
  games: string[]
  logoByGame: Map<string, string>
  onSelect: (game: string) => void
  /** true mientras llega el catálogo: se muestran tarjetas de carga en vez del aviso de vacío. */
  loading?: boolean
}

/** Tarjetas de juegos o plataformas de la sección elegida. */
export function CategoryGrid({ section, games, logoByGame, onSelect, loading = false }: Props) {
  if (loading) {
    return (
      <div className="category-grid" aria-busy="true" aria-label="Cargando catálogo">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="category-card category-card--loading" aria-hidden="true">
            <span className="skeleton skeleton-logo" />
            <span className="skeleton skeleton-line" />
            <span className="skeleton skeleton-line short" />
          </div>
        ))}
      </div>
    )
  }

  return (
    <div className="category-grid">
      {games.length === 0 ? (
        <p className="empty-note">Todavía no hay {section === 'Streaming' ? 'plataformas' : 'juegos'} disponibles.</p>
      ) : (
        games.map(game => {
          const logo = logoByGame.get(game) ?? (section === 'Videojuegos' ? getGameLogo(game) : getStreamingLogo(game))
          return (
            <button key={game} className="category-card" onClick={() => onSelect(game)}>
              <span className="category-icon category-logo">
                {logo ? (
                  <img src={logo} alt={`Logo de ${game}`} loading="lazy" />
                ) : (
                  section === 'Streaming' ? <Tv size={27} /> : <Gamepad2 size={27} />
                )}
              </span>
              <h3>{game}</h3>
              <p>{section === 'Streaming' ? 'Ver perfiles disponibles' : 'Ver paquetes de recarga'}</p>
            </button>
          )
        })
      )}
    </div>
  )
}
