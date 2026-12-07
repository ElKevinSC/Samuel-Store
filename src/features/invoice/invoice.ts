// Facturación (FEL). Todo depende del archivo SQL 16; si no está o la
// facturación está apagada, la tienda funciona igual que antes.
import { useEffect, useState } from 'react'
import type { Supabase } from '@/lib/supabase'

export type InvoicingConfig = { enabled: boolean; since: string | null }

/** La SAT no permite "consumidor final" desde este monto. */
export const CF_LIMIT = 2500

let cache: Promise<InvoicingConfig> | null = null

export function loadInvoicing(sb: Supabase, force = false): Promise<InvoicingConfig> {
  if (!cache || force) {
    cache = Promise.resolve(sb.rpc('ss_invoicing')).then(({ data, error }) => {
      const d = (data ?? {}) as { enabled?: boolean; since?: string | null }
      return error ? { enabled: false, since: null } : { enabled: d.enabled === true, since: d.since ?? null }
    }, () => ({ enabled: false, since: null }))
  }
  return cache
}

/** ¿Está encendida la facturación? Empieza en apagada mientras carga. */
export function useInvoicing(sb: Supabase): InvoicingConfig {
  const [cfg, setCfg] = useState<InvoicingConfig>({ enabled: false, since: null })
  useEffect(() => { let alive = true; void loadInvoicing(sb).then(c => { if (alive) setCfg(c) }); return () => { alive = false } }, [sb])
  return cfg
}

/** Mismo formato que la base de datos: 'CF', números con K opcional o DPI. */
export function cleanNit(v: string): string {
  const s = v.replace(/[\s.-]/g, '').toUpperCase()
  return s === 'C/F' || s === 'CONSUMIDORFINAL' ? 'CF' : s
}

/** Para mostrar: NIT con guion antes del dígito verificador (el DPI va igual). */
export function formatNit(nit: string | null | undefined): string {
  const s = String(nit ?? '')
  if (!s || s === 'CF' || /^[0-9]{13}$/.test(s) || s.length < 2) return s
  return `${s.slice(0, -1)}-${s.slice(-1)}`
}

export type InvoiceDraft = { want: boolean; kind: 'cf' | 'nit'; nit: string; name: string }

export const emptyInvoice: InvoiceDraft = { want: false, kind: 'cf', nit: '', name: '' }

/** Problema con los datos de factura, o null si están bien (o no pidió factura). */
export function invoiceProblem(d: InvoiceDraft, total: number): string | null {
  if (!d.want) return null
  if (d.kind === 'cf') return total >= CF_LIMIT ? `Las compras de ${'Q' + CF_LIMIT.toLocaleString('es-GT')} o más necesitan NIT o DPI.` : null
  const nit = cleanNit(d.nit)
  if (!/^[0-9]{1,12}K?$/.test(nit) && !/^[0-9]{13}$/.test(nit)) return 'Escribe un NIT o DPI válido.'
  if (!d.name.trim()) return 'Escribe el nombre que va en la factura.'
  return null
}

/** Guarda los datos de factura en un pedido. Devuelve el error o null. */
export async function saveOrderInvoice(sb: Supabase, orderId: string, d: InvoiceDraft): Promise<string | null> {
  const { error } = await sb.rpc('set_order_invoice', {
    p_order_id: orderId,
    p_nit: d.kind === 'cf' ? 'CF' : cleanNit(d.nit),
    p_name: d.kind === 'cf' ? '' : d.name.trim(),
  })
  return error ? error.message : null
}

export type InvoicePref = { asked: boolean; nit: string | null; name: string | null }

/** Lo que el cliente respondió: si ya se le preguntó y con qué datos quiere factura. */
export async function myInvoicePref(sb: Supabase): Promise<InvoicePref | null> {
  const { data, error } = await sb.rpc('my_invoice_defaults')
  if (error || !data) return null
  const d = data as { nit?: string | null; name?: string | null; asked?: boolean }
  return { asked: d.asked === true, nit: d.nit ?? null, name: d.name ?? null }
}

/** Borrador listo para comprar a partir de lo guardado. */
export function draftFromPref(p: InvoicePref | null): InvoiceDraft {
  if (!p?.nit) return { ...emptyInvoice }
  return p.nit === 'CF' ? { want: true, kind: 'cf', nit: '', name: '' } : { want: true, kind: 'nit', nit: p.nit, name: p.name ?? '' }
}

/** Guarda la respuesta: quiere factura (con estos datos) o no. Devuelve el error o null. */
export async function saveInvoicePref(sb: Supabase, d: InvoiceDraft): Promise<string | null> {
  const { error } = await sb.rpc('set_invoice_pref', {
    p_want: d.want,
    p_nit: d.want ? (d.kind === 'cf' ? 'CF' : cleanNit(d.nit)) : null,
    p_name: d.want && d.kind === 'nit' ? d.name.trim() : '',
  })
  return error ? error.message : null
}
