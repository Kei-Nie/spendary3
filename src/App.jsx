import { useEffect, useRef, useState } from 'react'
import './App.css'

const categories = [
  { id: 'food', label: '餐饮', color: '#ae543d' },
  { id: 'travel', label: '交通', color: '#596e7b' },
  { id: 'shopping', label: '购物', color: '#9a6c21' },
  { id: 'life', label: '生活', color: '#64764d' },
  { id: 'other', label: '其他', color: '#806779' },
]

const storageKey = 'spendary.expenses.v1'

const currency = new Intl.NumberFormat('zh-CN', {
  style: 'currency',
  currency: 'CNY',
})

const dateLabel = new Intl.DateTimeFormat('zh-CN', {
  month: 'long',
  day: 'numeric',
  weekday: 'long',
})

function dayKey(date) {
  return [date.getFullYear(), date.getMonth(), date.getDate()].join('-')
}

function formatAmount(cents) {
  return currency.format(cents / 100)
}

function readAmount(value) {
  const normalized = value.trim().replace(',', '.')
  if (!/^(?:\d{1,9}(?:\.\d{0,2})?|\.\d{1,2})$/.test(normalized)) return 0
  const [whole, fraction = ''] = normalized.split('.')
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'))
}

function readExpenses() {
  try {
    const saved = JSON.parse(window.localStorage.getItem(storageKey))
    if (!Array.isArray(saved)) return []
    return saved.filter((entry) =>
      typeof entry?.id === 'string' &&
      typeof entry.day === 'string' &&
      Number.isSafeInteger(entry.cents) &&
      entry.cents > 0 &&
      categories.some((category) => category.id === entry.category) &&
      typeof entry.note === 'string',
    )
  } catch {
    return []
  }
}

function App() {
  const [expenses, setExpenses] = useState(readExpenses)
  const [removed, setRemoved] = useState(null)
  const [storageError, setStorageError] = useState(false)
  const [screen, setScreen] = useState('map')
  const [today, setToday] = useState(() => new Date())
  const [newDot, setNewDot] = useState(null)
  const [selected, setSelected] = useState(null)
  const addButton = useRef(null)
  const restoreAddFocus = useRef(false)
  const dialog = useRef(null)

  useEffect(() => {
    const timer = window.setInterval(() => setToday(new Date()), 30_000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    function syncExpenses(event) {
      if (event.storageArea === window.localStorage && (event.key === storageKey || event.key === null)) {
        setExpenses(readExpenses())
        setStorageError(false)
      }
    }

    window.addEventListener('storage', syncExpenses)
    return () => window.removeEventListener('storage', syncExpenses)
  }, [])

  useEffect(() => {
    if (selected && !expenses.some((entry) => entry.id === selected.id)) {
      dialog.current.close()
    }
  }, [expenses, selected])

  useEffect(() => {
    if (screen === 'map' && restoreAddFocus.current) {
      restoreAddFocus.current = false
      addButton.current?.focus()
    }
  }, [screen])

  function returnToMap() {
    restoreAddFocus.current = true
    setScreen('map')
  }

  function updateExpenses(next) {
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(next))
      setStorageError(false)
    } catch {
      setStorageError(true)
    }
    setExpenses(next)
  }

  function saveExpense(fields) {
    const now = new Date()
    const entry = { ...fields, id: crypto.randomUUID(), day: dayKey(now) }
    setToday(now)
    updateExpenses([...expenses, entry])
    setNewDot(entry.id)
    returnToMap()
  }

  function openDetails(entry) {
    setSelected(entry)
    dialog.current.showModal()
  }

  function deleteExpense() {
    const index = expenses.findIndex((entry) => entry.id === selected.id)
    if (index === -1) return
    updateExpenses(expenses.filter((entry) => entry.id !== selected.id))
    setRemoved({ entry: selected, index })
    dialog.current.close()
    addButton.current?.focus()
  }

  function undoDelete() {
    const next = [...expenses]
    next.splice(removed.index, 0, removed.entry)
    updateExpenses(next)
    setRemoved(null)
    addButton.current?.focus()
  }

  const entries = expenses.filter((entry) => entry.day === dayKey(today))
  const total = entries.reduce((sum, entry) => sum + entry.cents, 0)
  const selectedCategory = categories.find((category) => category.id === selected?.category)

  return (
    <div className="app">
      <header className="masthead shell">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true"><i /><i /><i /><i /></span>
          <span>Spendary</span>
        </div>
        <span className="masthead-caption">消费日记</span>
      </header>

      {screen === 'add' ? (
        <ExpenseForm onBack={returnToMap} onSave={saveExpense} />
      ) : (
        <main className="shell diary">
          <div className="day-heading">
            <div>
              <p className="date">{today.getFullYear()}年 · {dateLabel.format(today)}</p>
              <h1>今天的消费地图</h1>
            </div>
            <div className="day-total" aria-live="polite">
              <span>今日总额</span>
              <strong>{formatAmount(total)}</strong>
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
                  <p>今天还没有记录</p>
                  <span>记下第一笔消费，地图上就会出现一颗圆点。</span>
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
              <button className="text-button" type="button" onClick={undoDelete}>撤销</button>
            </div>
          )}
          {storageError && (
            <p className="error" role="alert">无法写入本地存储，刷新后可能恢复到此前保存的记录。</p>
          )}
          <div className="map-action">
            <button className="primary add-button" ref={addButton} onClick={() => setScreen('add')}>
              <span aria-hidden="true" className="plus">+</span> 记一笔
            </button>
          </div>
        </main>
      )}

      <dialog ref={dialog} className="detail-dialog" aria-labelledby="detail-title" onClose={() => setSelected(null)}>
        <div className="detail-header">
          <h2 id="detail-title">消费详情</h2>
          <button className="close" aria-label="关闭详情" onClick={() => dialog.current.close()}>×</button>
        </div>
        {selected && (
          <>
            <p className="detail-amount">{formatAmount(selected.cents)}</p>
            <p className="detail-category">
              <span className="swatch" style={{ '--dot-color': selectedCategory.color }} />
              {selectedCategory.label}
            </p>
            {selected.note && <p className="detail-note">{selected.note}</p>}
            <button className="text-button delete-button" type="button" onClick={deleteExpense}>删除这笔消费</button>
          </>
        )}
      </dialog>
    </div>
  )
}

function ExpenseForm({ onBack, onSave }) {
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
    onSave({ cents, category, note: note.trim() })
  }

  return (
    <main className="shell entry">
      <button className="back" onClick={onBack}><span aria-hidden="true">←</span> 返回地图</button>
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
        <button type="submit" className="primary save-button">保存消费</button>
      </form>
    </main>
  )
}

export default App
