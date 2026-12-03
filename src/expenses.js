import { createClient } from '@supabase/supabase-js'
import { supabase, supabaseKey, supabaseUrl } from './supabase.js'

export const categories = [
  { id: 'food', label: '餐饮', color: '#ae543d' },
  { id: 'travel', label: '交通', color: '#596e7b' },
  { id: 'shopping', label: '购物', color: '#9a6c21' },
  { id: 'life', label: '生活', color: '#64764d' },
  { id: 'other', label: '其他', color: '#806779' },
]

const legacyKey = 'spendary.expenses.v1'
const claimKey = 'spendary.expenses.migration-owner.v1'
const expenseColumns = 'id,owner_id,cents,category,note,expense_date'

export function expenseDate(date) {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-')
}

function fromRow(row) {
  return {
    id: row.id,
    cents: row.cents,
    category: row.category,
    note: row.note ?? '',
    day: row.expense_date,
  }
}

export function expensesFor(userId) {
  const client = createClient(supabaseUrl, supabaseKey, {
    async accessToken() {
      const { data: { session }, error } = await supabase.auth.getSession()
      if (error || session?.user.id !== userId) throw new Error('Account changed')
      return session.access_token
    },
  })

  return {
    async list(day, signal) {
      const entries = []
      const pageSize = 200
      while (true) {
        const { data, error } = await client.from('expenses')
          .select(expenseColumns)
          .eq('owner_id', userId)
          .eq('expense_date', day)
          .order('created_at')
          .order('id')
          .range(entries.length, entries.length + pageSize - 1)
          .abortSignal(signal)
        if (error) throw error
        entries.push(...data.map(fromRow))
        if (data.length < pageSize) return entries
      }
    },

    async save(entry) {
      const { data, error } = await client.from('expenses').upsert({
        id: entry.id,
        cents: entry.cents,
        category: entry.category,
        note: entry.note,
        expense_date: entry.day,
      }, { onConflict: 'id', ignoreDuplicates: true }).select(expenseColumns).maybeSingle()

      if (error) throw error
      let row = data
      if (!row) {
        const existing = await client.from('expenses')
          .select(expenseColumns).eq('owner_id', userId).eq('id', entry.id).maybeSingle()
        if (existing.error) throw existing.error
        row = existing.data
      }

      if (!row || row.owner_id !== userId || row.id !== entry.id || row.cents !== entry.cents ||
          row.category !== entry.category || (row.note ?? '') !== entry.note || row.expense_date !== entry.day) {
        throw new Error('Could not verify the cloud expense')
      }
      return fromRow(row)
    },

    async remove(id) {
      const { error } = await client.from('expenses')
        .delete().eq('owner_id', userId).eq('id', id)
      if (error) throw error
    },
  }
}

function readLegacyExpense(entry) {
  const match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(entry?.day)
  if (!match || typeof entry.id !== 'string' ||
      !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(entry.id) ||
      !Number.isSafeInteger(entry.cents) || entry.cents < 1 || entry.cents > 99_999_999_999 ||
      !categories.some(({ id }) => id === entry.category) || typeof entry.note !== 'string') {
    throw new Error('Invalid legacy expense')
  }

  // The previous date key stored the local month starting at zero.
  const [, year, month, day] = match
  const date = new Date(Number(year), Number(month), Number(day))
  if (date.getFullYear() !== Number(year) || date.getMonth() !== Number(month) ||
      date.getDate() !== Number(day)) throw new Error('Invalid legacy date')
  return { ...entry, id: entry.id.toLowerCase(), day: expenseDate(date) }
}

export function hasLocalExpenseBackup() {
  try {
    const value = window.localStorage.getItem(legacyKey)
    return value !== null && !/^\[\s*\]$/.test(value.trim())
  } catch {
    return false
  }
}

export async function migrateLocalExpenses(userId, api, signal) {
  if (window.localStorage.getItem(legacyKey) === null) return

  // Serialize the claim and import across tabs. In an unsupported browser, leave the legacy copy intact.
  await navigator.locks.request(legacyKey, { signal }, async () => {
    const snapshot = window.localStorage.getItem(legacyKey)
    if (snapshot === null) return

    const owner = window.localStorage.getItem(claimKey)
    if (owner && owner !== userId) return

    const entries = JSON.parse(snapshot).map(readLegacyExpense)
    signal.throwIfAborted()
    window.localStorage.setItem(claimKey, userId)

    // Sequential writes preserve the legacy order. Stable IDs let a retry verify rows already committed.
    for (const entry of entries) {
      signal.throwIfAborted()
      await api.save(entry)
    }

    signal.throwIfAborted()
    if (window.localStorage.getItem(legacyKey) !== snapshot) {
      throw new Error('Local expenses changed during import')
    }
    window.localStorage.removeItem(legacyKey)
    window.localStorage.removeItem(claimKey)
  })
}
