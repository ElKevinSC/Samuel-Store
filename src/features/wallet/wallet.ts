// Saldo de clientes y revendedores: tipos y lecturas. El saldo solo cambia con
// funciones de la base de datos (ver Supabase/TIENDA_REAL/12_saldo.sql).
import type { Supabase } from '@/lib/supabase'
import { signedReceiptUrl } from '@/lib/receipts'
import type { Order } from '@/store/types'

/** Recarga mínima de saldo (sin mínimo: cualquier cantidad desde Q0.01). */
export const WALLET_MIN_TOPUP = 0.01

/** Marca que la base de datos pone en los pedidos pagados con saldo. */
export const BALANCE_REFERENCE = 'SALDO'
export const isBalanceOrder = (o: Pick<Order, 'reference_nc'>) => (o.reference_nc ?? '').startsWith(BALANCE_REFERENCE)

export type WalletTopup = {
  id: string
  user_id: string
  amount: number
  reference_nc: string
  deposit_date: string
  receipt_path: string
  status: 'pending' | 'approved' | 'rejected'
  credited: number | null
  note: string | null
  created_at: string
  reviewed_at: string | null
  receipt_signed_url?: string | null
}

export type WalletMovement = {
  id: string
  user_id: string
  amount: number
  kind: 'topup' | 'purchase' | 'renewal' | 'refund' | 'adjust'
  balance_after: number
  order_id: string | null
  note: string | null
  created_at: string
}

export type WalletRow = { user_id: string; balance: number; updated_at: string }

export const MOVEMENT_LABEL: Record<WalletMovement['kind'], string> = {
  topup: 'Recarga de saldo',
  purchase: 'Compra',
  renewal: 'Renovación',
  refund: 'Devolución',
  adjust: 'Ajuste',
}

export const TOPUP_STATUS_LABEL: Record<WalletTopup['status'], string> = {
  pending: 'En revisión',
  approved: 'Aprobada',
  rejected: 'Rechazada',
}

const TOPUP_FIELDS = 'id,user_id,amount,reference_nc,deposit_date,receipt_path,status,credited,note,created_at,reviewed_at'
const MOVEMENT_FIELDS = 'id,user_id,amount,kind,balance_after,order_id,note,created_at'

const num = <T extends { amount: number }>(r: T): T => ({ ...r, amount: Number(r.amount) })

/** Saldo del usuario. null si la función de saldo aún no existe en Supabase. */
export async function fetchBalance(sb: Supabase, uid: string): Promise<number | null> {
  const { data, error } = await sb.from('wallets').select('balance').eq('user_id', uid).maybeSingle()
  if (error) return null
  return Number((data as { balance?: number } | null)?.balance ?? 0)
}

export async function fetchMyWallet(sb: Supabase, uid: string) {
  const [t, m] = await Promise.all([
    sb.from('wallet_topups').select(TOPUP_FIELDS).eq('user_id', uid).order('created_at', { ascending: false }).limit(20),
    sb.from('wallet_movements').select(MOVEMENT_FIELDS).eq('user_id', uid).order('created_at', { ascending: false }).limit(1000),
  ])
  return {
    topups: ((t.data ?? []) as WalletTopup[]).map(num),
    movements: ((m.data ?? []) as WalletMovement[]).map(r => ({ ...num(r), balance_after: Number(r.balance_after) })),
    error: t.error ?? m.error,
  }
}

/** Todo lo que necesita el administrador: recargas, saldos y movimientos recientes. */
export async function fetchAdminWallet(sb: Supabase) {
  const [t, w, m] = await Promise.all([
    sb.from('wallet_topups').select(TOPUP_FIELDS).order('created_at', { ascending: false }).limit(200),
    sb.from('wallets').select('user_id,balance,updated_at').order('balance', { ascending: false }),
    sb.from('wallet_movements').select(MOVEMENT_FIELDS).order('created_at', { ascending: false }).limit(2000),
  ])
  const topups = await Promise.all(((t.data ?? []) as WalletTopup[]).map(async r => ({
    ...num(r),
    receipt_signed_url: r.status === 'pending' ? await signedReceiptUrl(sb, r.receipt_path) : null,
  })))
  return {
    topups,
    wallets: ((w.data ?? []) as WalletRow[]).map(r => ({ ...r, balance: Number(r.balance) })),
    movements: ((m.data ?? []) as WalletMovement[]).map(r => ({ ...num(r), balance_after: Number(r.balance_after) })),
    error: t.error ?? w.error ?? m.error,
  }
}
