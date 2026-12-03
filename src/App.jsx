import { useEffect, useRef, useState } from 'react'
import Account from './Account.jsx'
import { categories, expenseDate, expensesFor, hasLocalExpenseBackup, migrateLocalExpenses } from './expenses.js'
import { supabase } from './supabase.js'
import './App.css'

const currency = new Intl.NumberFormat('zh-CN', {
  style: 'currency',
  currency: 'CNY',
})

const dateLabel = new Intl.DateTimeFormat('zh-CN', {
  month: 'long',
  day: 'numeric',
  weekday: 'long',
})

function formatAmount(cents) {
  return currency.format(cents / 100)
}

function readAmount(value) {
  const normalized = value.trim().replace(',', '.')
  if (!/^(?:\d{1,9}(?:\.\d{0,2})?|\.\d{1,2})$/.test(normalized)) return 0
  const [whole, fraction = ''] = normalized.split('.')
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'))
}

function App() {
  const [session, setSession] = useState(undefined)
  const accountDialog = useRef(null)

  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession)
    })
    return () => subscription.unsubscribe()
  }, [])

  const userId = session?.user.id

  return (
    <div className="app">
      <header className="masthead shell">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true"><i /><i /><i /><i /></span>
          <span>Spendary</span>
        </div>
        <Account dialog={accountDialog} session={session} setSession={setSession} />
      </header>
      <ExpenseDiary
        key={userId ?? 'signed-out'}
        userId={userId}
        checkingSession={session === undefined}
        onRequestLogin={() => accountDialog.current.showModal()}
      />
    </div>
  )
}

function ExpenseDiary({ userId, checkingSession, onRequestLogin }) {
  const [api] = useState(() => userId ? expensesFor(userId) : null)
  const [records, setRecords] = useState(null)
  const [removed, setRemoved] = useState(null)
  const [error, setError] = useState('')
  const [loadError, setLoadError] = useState('')
  const [migrationError, setMigrationError] = useState(false)
  const [revision, setRevision] = useState(0)
  const [busy, setBusy] = useState(false)
  const [screen, setScreen] = useState('map')
  const [today, setToday] = useState(() => new Date())
  const [newDot, setNewDot] = useState(null)
  const [selected, setSelected] = useState(null)
  const addButton = useRef(null)
  const restoreAddFocus = useRef(false)
  const dialog = useRef(null)
  const channel = useRef(null)
  const imported = useRef(false)
  const restoredPositions = useRef(new Map())
  const day = expenseDate(today)

  useEffect(() => {
    const timer = window.setInterval(() => setToday(new Date()), 30_000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    if (!userId) return
    const refresh = () => setRevision((value) => value + 1)
    const updates = typeof BroadcastChannel === 'function'
      ? new BroadcastChannel('spendary.expenses.' + userId)
      : null
    channel.current = updates
    updates?.addEventListener('message', refresh)
    window.addEventListener('focus', refresh)
    return () => {
      window.removeEventListener('focus', refresh)
      channel.current = null
      updates?.close()
    }
  }, [userId])

  useEffect(() => {
    if (!api || busy) return

    const controller = new AbortController()
    const { signal } = controller

    async function load() {
      if (!imported.current) {
        try {
          await migrateLocalExpenses(userId, api, signal)
          if (signal.aborted) return
          imported.current = true
          setMigrationError(false)
        } catch {
          if (signal.aborted) return
          setMigrationError(true)
        }
      }

      try {
        const entries = await api.list(day, signal)
        if (signal.aborted) return
        for (const [id, index] of restoredPositions.current) {
          const currentIndex = entries.findIndex((entry) => entry.id === id)
          if (currentIndex !== -1) entries.splice(index, 0, ...entries.splice(currentIndex, 1))
        }
        setRecords({ day, entries })
        setLoadError('')
      } catch {
        if (!signal.aborted) setLoadError('暂时无法读取云端消费记录，请重试。')
      }
    }

    void load()
    return () => controller.abort()
  }, [api, busy, day, revision, userId])

  useEffect(() => {
    if (selected && records?.day === day && !records.entries.some((entry) => entry.id === selected.id)) {
      dialog.current.close()
    }
  }, [day, records, selected])

  useEffect(() => {
    if (screen === 'map' && !busy && restoreAddFocus.current) {
      restoreAddFocus.current = false
      addButton.current?.focus()
    }
  }, [busy, screen])

  function returnToMap() {
    restoreAddFocus.current = true
    setScreen('map')
  }

  function openAdd() {
    if (!api) {
      onRequestLogin()
      return
    }
    setError('')
    setScreen('add')
  }

  async function saveExpense(fields) {
    setBusy(true)
    setError('')
    const now = new Date()
    try {
      const entry = await api.save({ ...fields, day: expenseDate(now) })
      setToday(now)
      setRecords((current) => {
        const entries = current?.day === entry.day ? current.entries : []
        return { day: entry.day, entries: [...entries.filter((item) => item.id !== entry.id), entry] }
      })
      setNewDot(entry.id)
      returnToMap()
      channel.current?.postMessage('changed')
    } catch {
      setError('保存失败，填写的内容还在，请重试。')
    } finally {
      setBusy(false)
    }
  }

  function openDetails(entry) {
    setError('')
    setSelected(entry)
    dialog.current.showModal()
  }

  async function deleteExpense() {
    if (migrationError) return
    setBusy(true)
    setError('')
    try {
      await api.remove(selected.id)
      const index = records.entries.findIndex((entry) => entry.id === selected.id)
      restoredPositions.current.delete(selected.id)
      setRecords((current) => ({ ...current, entries: current.entries.filter((entry) => entry.id !== selected.id) }))
      setRemoved({ entry: selected, index })
      dialog.current.close()
      restoreAddFocus.current = true
      channel.current?.postMessage('changed')
    } catch {
      setError('删除失败，请重试。')
    } finally {
      setBusy(false)
    }
  }

  async function undoDelete() {
    setBusy(true)
    setError('')
    try {
      const entry = await api.save(removed.entry)
      restoredPositions.current.set(entry.id, removed.index)
      setRecords((current) => {
        if (current?.day !== entry.day || current.entries.some((item) => item.id === entry.id)) return current
        const entries = [...current.entries]
        entries.splice(removed.index, 0, entry)
        return { ...current, entries }
      })
      setRemoved(null)
      restoreAddFocus.current = true
      channel.current?.postMessage('changed')
    } catch {
      setError('撤销失败，请重试。')
    } finally {
      setBusy(false)
    }
  }

  const loading = Boolean(api && records?.day !== day && !loadError)
  const entries = records?.day === day ? records.entries : []
  const total = entries.reduce((sum, entry) => sum + entry.cents, 0)
  const selectedCategory = categories.find((category) => category.id === selected?.category)

  return (
    <>
      {screen === 'add' ? (
        <ExpenseForm onBack={returnToMap} onSave={saveExpense} busy={busy} error={error} />
      ) : (
        <main className="shell diary">
          <div className="day-heading">
            <div>
              <p className="date">{today.getFullYear()}年 · {dateLabel.format(today)}</p>
              <h1>今天的消费地图</h1>
            </div>
            <div className="day-total" aria-live="polite">
              <span>今日总额</span>
              <strong>{loading || (loadError && records?.day !== day) ? '—' : formatAmount(total)}</strong>
            </div>
          </div>

          <section className="map-card" aria-labelledby="map-label">
            <div className="map-header">
              <h2 id="map-label">消费圆点</h2>
              <span>{entries.length} 笔</span>
            </div>
            <div className="map-paper">
              {entries.length === 0 ? (
                <div className="empty">
                  <div className="empty-circle" aria-hidden="true" />
                  {checkingSession || loading ? (
                    <p role="status">正在加载消费记录…</p>
                  ) : !api ? (
                    <>
                      <p>登录后查看消费记录</p>
                      {hasLocalExpenseBackup() && <span>此浏览器有待导入的旧记录，登录后会导入当前账号。</span>}
                    </>
                  ) : loadError ? (
                    <p>云端消费记录暂不可用</p>
                  ) : (
                    <>
                      <p>今天还没有记录</p>
                      <span>记下第一笔消费，地图上就会出现一颗圆点。</span>
                    </>
                  )}
                </div>
              ) : (
                <ul className="dots" aria-label="按记录顺序排列的消费">
                  {entries.map((entry) => {
                    const category = categories.find((item) => item.id === entry.category)
                    return (
                      <li key={entry.id}>
                        <button
                          className={entry.id === newDot ? 'dot dot-new' : 'dot'}
                          style={{ '--dot-color': category.color }}
                          aria-label={`${category.label}，${formatAmount(entry.cents)}，查看详情`}
                          onClick={() => openDetails(entry)}
                          onAnimationEnd={() => setNewDot((current) => current === entry.id ? null : current)}
                        >
                          <span />
                        </button>
                      </li>
                    )
                  })}
                </ul>
              )}
            </div>
            <ul className="legend" aria-label="类别颜色">
              {categories.map((category) => (
                <li key={category.id}>
                  <span className="swatch" style={{ '--dot-color': category.color }} />
                  {category.label}
                </li>
              ))}
            </ul>
          </section>

          {removed && (
            <div className="delete-notice">
              <span role="status">已删除一笔消费</span>
              <button className="text-button" type="button" disabled={busy} onClick={undoDelete}>撤销</button>
            </div>
          )}
          {(migrationError || loadError) && (
            <div className="delete-notice">
              <p className="error" role="alert">
                {migrationError ? '旧记录尚未全部导入，浏览器副本仍保留。' : loadError}
              </p>
              <button className="text-button" type="button" disabled={busy} onClick={() => setRevision((value) => value + 1)}>重试</button>
            </div>
          )}
          {error && !selected && <p className="error" role="alert">{error}</p>}
          <div className="map-action">
            <button className="primary add-button" ref={addButton} disabled={checkingSession || loading || busy} onClick={openAdd}>
              <span aria-hidden="true" className="plus">+</span> 记一笔
            </button>
          </div>
        </main>
      )}

      <dialog ref={dialog} className="detail-dialog" aria-labelledby="detail-title" onClose={() => { setSelected(null); setError('') }} onCancel={(event) => { if (busy) event.preventDefault() }}>
        <div className="detail-header">
          <h2 id="detail-title">消费详情</h2>
          <button className="close" aria-label="关闭详情" disabled={busy} onClick={() => dialog.current.close()}>×</button>
        </div>
        {selected && (
          <>
            <p className="detail-amount">{formatAmount(selected.cents)}</p>
            <p className="detail-category">
              <span className="swatch" style={{ '--dot-color': selectedCategory.color }} />
              {selectedCategory.label}
            </p>
            {selected.note && <p className="detail-note">{selected.note}</p>}
            {error && <p className="error" role="alert">{error}</p>}
            {migrationError && <p className="error">完成旧记录导入后即可删除。</p>}
            <button className="text-button delete-button" type="button" disabled={busy || migrationError} onClick={deleteExpense}>删除这笔消费</button>
          </>
        )}
      </dialog>
    </>
  )
}

function ExpenseForm({ onBack, onSave, busy, error }) {
  const [id] = useState(() => crypto.randomUUID())
  const [amount, setAmount] = useState('')
  const [category, setCategory] = useState('')
  const [note, setNote] = useState('')
  const [attempted, setAttempted] = useState(false)
  const amountInput = useRef(null)
  const firstCategory = useRef(null)
  const title = useRef(null)
  const cents = readAmount(amount)
  const amountError = attempted && !cents
  const categoryError = attempted && !category

  useEffect(() => {
    title.current?.focus()
  }, [])

  function submit(event) {
    event.preventDefault()
    setAttempted(true)
    if (!cents) {
      amountInput.current.focus()
      return
    }
    if (!category) {
      firstCategory.current.focus()
      return
    }
    onSave({ id, cents, category, note: note.trim() })
  }

  return (
    <main className="shell entry">
      <button className="back" disabled={busy} onClick={onBack}><span aria-hidden="true">←</span> 返回地图</button>
      <h1 ref={title} tabIndex={-1}>记一笔消费</h1>
      <form className="entry-form" onSubmit={submit} noValidate>
        <div className="form-section">
          <label htmlFor="amount">金额</label>
          <div className={amountError ? 'amount-field invalid' : 'amount-field'}>
            <span aria-hidden="true">¥</span>
            <input
              id="amount"
              ref={amountInput}
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              inputMode="decimal"
              autoComplete="off"
              placeholder="0.00"
              required
              aria-invalid={amountError || undefined}
              aria-describedby={amountError ? 'amount-error' : undefined}
            />
          </div>
          {amountError && <p className="error" id="amount-error" role="alert">请输入大于 0 的金额，最多 9 位整数和 2 位小数。</p>}
        </div>
        <fieldset className="form-section" aria-describedby={categoryError ? 'category-error' : undefined}>
          <legend>类别</legend>
          <div className="category-options">
            {categories.map((item, index) => (
              <label key={item.id} className="category-option">
                <input
                  type="radio"
                  name="category"
                  value={item.id}
                  ref={index === 0 ? firstCategory : undefined}
                  checked={category === item.id}
                  onChange={() => setCategory(item.id)}
                  required
                />
                <span className="category-chip">
                  <span className="swatch" style={{ '--dot-color': item.color }} />
                  {item.label}
                </span>
              </label>
            ))}
          </div>
          {categoryError && <p className="error" id="category-error" role="alert">请选择一个消费类别。</p>}
        </fieldset>
        <div className="form-section">
          <label htmlFor="note">备注 <span className="optional">选填</span></label>
          <textarea id="note" value={note} onChange={(event) => setNote(event.target.value)} rows={3} />
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        <button type="submit" className="primary save-button" disabled={busy}>
          {busy ? '正在保存…' : '保存消费'}
        </button>
      </form>
    </main>
  )
}

export default App
