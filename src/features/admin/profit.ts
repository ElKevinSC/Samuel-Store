// Ganancia y costos para el panel (archivos SQL 11 y 16). Si faltan, se
// devuelve null y el panel lo dice sin romper nada.
import { useCallback, useEffect, useState } from 'react'
import type { Supabase } from '@/lib/supabase'

export type ProfitProduct = { nombre: string; unidades: number; ventas: number; ganancia: number | null; falta_costo: boolean }
export type Profit = {
  ventas: number
  pedidos: number
  ventas_con_costo: number
  costo: number
  ganancia: number
  lineas_sin_costo: number
  productos: ProfitProduct[]
}

export async function fetchProfit(sb: Supabase, from: string, to: string): Promise<{ data: Profit | null; error: string }> {
  const { data, error } = await sb.rpc('admin_ganancias', { p_desde: from, p_hasta: to })
  if (error || !data) return { data: null, error: error?.message ?? 'Sin datos' }
  const d = data as Profit
  return {
    data: {
      ventas: Number(d.ventas), pedidos: Number(d.pedidos), ventas_con_costo: Number(d.ventas_con_costo),
      costo: Number(d.costo), ganancia: Number(d.ganancia), lineas_sin_costo: Number(d.lineas_sin_costo),
      productos: (d.productos ?? []).map(p => ({ ...p, unidades: Number(p.unidades), ventas: Number(p.ventas), ganancia: p.ganancia === null ? null : Number(p.ganancia) })),
    },
    error: '',
  }
}

export function useProfit(sb: Supabase, from: string, to: string) {
  const [state, setState] = useState<{ data: Profit | null; error: string; loading: boolean }>({ data: null, error: '', loading: true })
  const reload = useCallback(async () => {
    setState(s => ({ ...s, loading: true }))
    const r = await fetchProfit(sb, from, to)
    setState({ ...r, loading: false })
  }, [sb, from, to])
  useEffect(() => { void reload() }, [reload])
  return { ...state, reload }
}

/** Costo de cada producto por id (null = sin costo). null si falta el SQL. */
export function useProductCosts(sb: Supabase) {
  const [costs, setCosts] = useState<Map<string, number | null> | null>(null)
  const reload = useCallback(async () => {
    const { data, error } = await sb.rpc('admin_product_costs')
    if (error || !Array.isArray(data)) { setCosts(null); return }
    setCosts(new Map((data as { id: string; cost: number | null }[]).map(x => [x.id, x.cost === null ? null : Number(x.cost)])))
  }, [sb])
  useEffect(() => { void reload() }, [reload])
  return { costs, reload }
}

/** Rango de fechas (Guatemala, AAAA-MM-DD) para cada periodo. */
export type Period = 'hoy' | 'semana' | 'mes' | 'mes_pasado'
export function periodRange(p: Period, today: string): [string, string] {
  const d = new Date(`${today}T12:00:00Z`)
  const iso = (x: Date) => x.toISOString().slice(0, 10)
  if (p === 'hoy') return [today, today]
  if (p === 'semana') { const s = new Date(d); s.setUTCDate(s.getUTCDate() - 6); return [iso(s), today] }
  const y = d.getUTCFullYear(), m = d.getUTCMonth()
  if (p === 'mes') return [iso(new Date(Date.UTC(y, m, 1, 12))), today]
  return [iso(new Date(Date.UTC(y, m - 1, 1, 12))), iso(new Date(Date.UTC(y, m, 0, 12)))]
}
