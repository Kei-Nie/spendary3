import { useRef, useState } from 'react'
import { supabase } from './supabase.js'

const messages = {
  email_address_not_authorized: 'Supabase 当前仅向项目团队邮箱发送确认邮件。',
  email_address_invalid: '请输入有效的邮箱地址。',
  email_not_confirmed: '请先完成邮箱确认，再回来登录。',
  invalid_credentials: '邮箱或密码有误。',
  over_email_send_rate_limit: '邮件发送过于频繁，请稍后再试。',
  over_request_rate_limit: '请求过于频繁，请稍后再试。',
  user_already_exists: '这个邮箱已注册，可以直接登录。',
  weak_password: '密码强度不足，请换一个更强的密码。',
}

export default function Account({ dialog, session, setSession }) {
  const confirmInput = useRef(null)
  const [mode, setMode] = useState('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [mismatch, setMismatch] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [pending, setPending] = useState(false)
  const signingUp = mode === 'signup'

  function clearPasswords() {
    setPassword('')
    setConfirmation('')
    setMismatch(false)
  }

  function switchMode() {
    setMode(signingUp ? 'login' : 'signup')
    clearPasswords()
    setError('')
    setNotice('')
  }

  function resetDialog() {
    setMode('login')
    setEmail('')
    clearPasswords()
    setError('')
    setNotice('')
  }

  async function submit(event) {
    event.preventDefault()
    setError('')
    setNotice('')
    if (signingUp && password !== confirmation) {
      setMismatch(true)
      confirmInput.current?.focus()
      return
    }

    setPending(true)
    try {
      const credentials = { email: email.trim(), password }
      const { data, error: authError } = signingUp
        ? await supabase.auth.signUp({
            ...credentials,
            options: { emailRedirectTo: new URL(import.meta.env.BASE_URL, window.location.origin).href },
          })
        : await supabase.auth.signInWithPassword(credentials)

      if (authError) {
        setError(messages[authError.code] ?? '账号请求未完成，请稍后再试。')
        return
      }

      clearPasswords()
      if (data.session) {
        setSession(data.session)
      } else if (signingUp) {
        setMode('login')
        setNotice('请查收确认邮件。确认邮箱后，回到 Spendary 登录。')
      }
    } catch {
      setError('暂时无法连接账号服务，请稍后再试。')
    } finally {
      setPending(false)
    }
  }

  async function signOut() {
    setError('')
    setPending(true)
    try {
      const { error: authError } = await supabase.auth.signOut({ scope: 'local' })
      if (authError) {
        setError('退出登录失败，请稍后再试。')
        return
      }
      resetDialog()
      setSession(null)
      setNotice('已退出登录。')
    } catch {
      setError('退出登录失败，请稍后再试。')
    } finally {
      setPending(false)
    }
  }

  return (
    <>
      <button
        type="button"
        className="account-button"
        disabled={session === undefined}
        onClick={() => dialog.current.showModal()}
      >
        {session ? '我的账号' : '登录 / 注册'}
      </button>
      <dialog
        ref={dialog}
        className="detail-dialog account-dialog"
        aria-labelledby="account-title"
        onClose={resetDialog}
        onCancel={(event) => { if (pending) event.preventDefault() }}
      >
        <div className="detail-header">
          <h2 id="account-title">{session ? '我的账号' : signingUp ? '创建账号' : '登录 Spendary'}</h2>
          <button type="button" className="close" aria-label="关闭账号" disabled={pending} onClick={() => dialog.current.close()}>×</button>
        </div>
        {session ? (
          <div className="account-form">
            <p className="account-email">{session.user.email}</p>
            {error && <p className="error" role="alert">{error}</p>}
            <button type="button" className="primary" disabled={pending} onClick={signOut}>
              {pending ? '正在退出…' : '退出登录'}
            </button>
          </div>
        ) : (
          <form className="account-form" onSubmit={submit} aria-busy={pending}>
            {notice && <p className="account-notice" role="status">{notice}</p>}
            <div className="form-section">
              <label htmlFor="account-email">邮箱</label>
              <input id="account-email" type="email" autoComplete="username" required value={email}
                onChange={(event) => setEmail(event.target.value)} disabled={pending} />
            </div>
            <div className="form-section">
              <label htmlFor="account-password">密码</label>
              <input id="account-password" type="password" autoComplete={signingUp ? 'new-password' : 'current-password'}
                required minLength={signingUp ? 6 : undefined} value={password} disabled={pending}
                onChange={(event) => { setPassword(event.target.value); setMismatch(false) }} />
            </div>
            {signingUp && (
              <div className="form-section">
                <label htmlFor="account-confirmation">再次输入密码</label>
                <input id="account-confirmation" ref={confirmInput} type="password" autoComplete="new-password"
                  required value={confirmation} disabled={pending} aria-invalid={mismatch || undefined}
                  aria-describedby={mismatch ? 'account-password-error' : undefined}
                  onChange={(event) => { setConfirmation(event.target.value); setMismatch(false) }} />
                {mismatch && <p className="error" id="account-password-error" role="alert">两次输入的密码不一致。</p>}
              </div>
            )}
            {error && <p className="error" role="alert">{error}</p>}
            <button type="submit" className="primary" disabled={pending}>
              {pending ? '正在提交…' : signingUp ? '创建账号' : '登录'}
            </button>
            <button type="button" className="text-button" disabled={pending} onClick={switchMode}>
              {signingUp ? '已有账号？去登录' : '第一次使用？创建账号'}
            </button>
          </form>
        )}
      </dialog>
    </>
  )
}
