// Iniciar sesión, registrarse, recuperar y cambiar contraseña.
import { DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useStore } from '@/store/StoreProvider'
import type { AuthDraft } from './useAuthDraft'

/** Mensajes de Supabase más comunes, en español. */
function friendlyAuthError(message: string): string {
  const m = message.toLowerCase()
  if (m.includes('invalid login credentials')) return 'Correo o contraseña incorrectos.'
  if (m.includes('email not confirmed')) return 'Confirma tu correo con el enlace que te enviamos y vuelve a intentar.'
  if (m.includes('already registered')) return 'Ese correo ya tiene cuenta. Inicia sesión o recupera tu contraseña.'
  if (m.includes('password should be at least')) return 'La contraseña debe tener al menos 6 caracteres.'
  if (m.includes('rate limit') || m.includes('too many')) return 'Demasiados intentos. Espera un momento y vuelve a intentar.'
  return message
}

export function LoginRegisterDialog({ auth }: { auth: AuthDraft }) {
  const { supabase, modal, setModal, loading, setLoading, message, setMessage } = useStore()
  const isLogin = modal === 'login'

  async function submitAuth() {
    setLoading(true)
    setMessage('')
    if (!isLogin) {
      const { error } = await supabase.auth.signUp({
        email: auth.email.trim(),
        password: auth.password,
        options: { data: { full_name: auth.fullName.trim() } },
      })
      setMessage(error ? friendlyAuthError(error.message) : 'Cuenta creada. Revisa tu correo para confirmar si se solicita.')
    } else {
      const { error } = await supabase.auth.signInWithPassword({ email: auth.email.trim(), password: auth.password })
      if (error) setMessage(friendlyAuthError(error.message))
      else {
        setModal(null)
        auth.setPassword('')
      }
    }
    setLoading(false)
  }

  // Cambiar entre entrar y registrarse conserva el aviso (por ejemplo, "inicia sesión para comprar").
  const switchTo = (next: 'login' | 'register') => setModal(next)

  return (
    <>
      <DialogHeader>
        <DialogTitle>{isLogin ? 'Iniciar sesión' : 'Crear cuenta'}</DialogTitle>
        <DialogDescription>
          {isLogin ? 'Entra con tu correo para comprar y ver tus pedidos.' : 'Regístrate gratis para comprar recargas y streaming.'}
        </DialogDescription>
      </DialogHeader>
      <form className="auth-form" onSubmit={e => { e.preventDefault(); void submitAuth() }}>
        {message && <p className="auth-notice" role="status">{message}</p>}
        {!isLogin && <label>Nombre completo<input autoComplete="name" value={auth.fullName} onChange={e => auth.setFullName(e.target.value)} /></label>}
        <label>Correo<input type="email" autoComplete="email" required value={auth.email} onChange={e => auth.setEmail(e.target.value)} /></label>
        <label>Contraseña<input type="password" autoComplete={isLogin ? 'current-password' : 'new-password'} required value={auth.password} onChange={e => auth.setPassword(e.target.value)} /></label>
        <button type="submit" className="button" disabled={loading}>{loading ? 'Procesando...' : isLogin ? 'Entrar' : 'Crear cuenta'}</button>
        {isLogin && <button type="button" className="auth-link" onClick={() => { setMessage(''); setModal('forgot') }}>¿Olvidaste tu contraseña?</button>}
        <p className="auth-switch">
          {isLogin ? '¿No tienes cuenta?' : '¿Ya tienes cuenta?'}{' '}
          <button type="button" className="auth-link" onClick={() => switchTo(isLogin ? 'register' : 'login')}>
            {isLogin ? 'Crear cuenta gratis' : 'Iniciar sesión'}
          </button>
        </p>
      </form>
    </>
  )
}

export function ForgotPasswordDialog({ auth }: { auth: AuthDraft }) {
  const { supabase, setModal, loading, setLoading, message, setMessage } = useStore()

  async function sendReset() {
    if (!auth.email.trim()) {
      setMessage('Escribe tu correo.')
      return
    }
    setLoading(true)
    const { error } = await supabase.auth.resetPasswordForEmail(auth.email.trim(), { redirectTo: `${window.location.origin}/?auth_action=recover` })
    setLoading(false)
    setMessage(error ? error.message : 'Si ese correo tiene cuenta, te enviamos un enlace para cambiar tu contraseña. Revisa también la carpeta de spam.')
  }

  return (
    <>
      <DialogHeader><DialogTitle>Recuperar contraseña</DialogTitle><DialogDescription>Te enviaremos un enlace a tu correo.</DialogDescription></DialogHeader>
      <div className="auth-form">
        <label>Correo<input type="email" value={auth.email} onChange={e => auth.setEmail(e.target.value)} /></label>
        <button className="button" disabled={loading} onClick={() => { void sendReset() }}>{loading ? 'Enviando...' : 'Enviar enlace'}</button>
        <button className="button secondary small" onClick={() => { setMessage(''); setModal('login') }}>Volver a iniciar sesión</button>
        {message && <p role="status">{message}</p>}
      </div>
    </>
  )
}

export function NewPasswordDialog({ auth }: { auth: AuthDraft }) {
  const { supabase, setModal, loading, setLoading, message, setMessage, showToast } = useStore()

  async function savePassword() {
    if (auth.newPass.length < 8) {
      setMessage('La contraseña debe tener al menos 8 caracteres.')
      return
    }
    setLoading(true)
    const { error } = await supabase.auth.updateUser({ password: auth.newPass })
    setLoading(false)
    if (error) {
      setMessage(error.message)
      return
    }
    auth.setNewPass('')
    setMessage('')
    setModal(null)
    if (new URLSearchParams(window.location.search).has('auth_action')) {
      window.history.replaceState(window.history.state, '', window.location.pathname)
    }
    showToast('Contraseña actualizada')
  }

  return (
    <>
      <DialogHeader><DialogTitle>Nueva contraseña</DialogTitle><DialogDescription>Escribe una contraseña nueva de al menos 8 caracteres.</DialogDescription></DialogHeader>
      <div className="auth-form">
        <label>Nueva contraseña<input type="password" value={auth.newPass} onChange={e => auth.setNewPass(e.target.value)} /></label>
        <button className="button" disabled={loading} onClick={() => { void savePassword() }}>{loading ? 'Guardando...' : 'Guardar contraseña'}</button>
        {message && <p role="status">{message}</p>}
      </div>
    </>
  )
}
