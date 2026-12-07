/** plain: sin caja con scroll propio (cuando va dentro de un desplegable). */
export function StreamingConditions({ plain = false }: { plain?: boolean } = {}) {
  return (
    <div style={plain ? { fontSize: 13, lineHeight: 1.5, display: 'grid', gap: 8 } : { background: '#111', padding: 12, borderRadius: 8, fontSize: 13, lineHeight: 1.5, maxHeight: 220, overflowY: 'auto' }}>
      <p><strong>CONDICIONES DEL SERVICIO</strong></p>
      <p><strong>PERFILES DE STREAMING</strong></p>
      <p><strong>1. PERFIL = 1 DISPOSITIVO</strong><br />El perfil es de uso personal y exclusivo. No puede utilizarse en otros dispositivos, aunque sea en diferentes horarios.</p>
      <p><strong>2. RESPETA LA CONFIGURACIÓN ASIGNADA</strong><br />No está permitido agregar, eliminar o modificar perfiles, contraseñas o PIN.</p>
      <p><strong>3. RENOVACIÓN DEL SERVICIO</strong><br />Para renovar su servicio, debe realizar el pago antes de llegar a la fecha de vencimiento.</p>
      <p><strong>4. IMPORTANTE</strong><br />El incumplimiento de estas condiciones ocasionará la cancelación inmediata del servicio, sin reposición ni devolución de dinero.</p>
      <p><strong>MENSAJE FINAL</strong><br />Gracias por respetar las condiciones y hacer un uso adecuado del servicio.</p>
    </div>
  )
}

/** Condiciones dentro de un desplegable cerrado, para no ocupar la pantalla. */
export function ConditionsToggle() {
  return (
    <details className="conditions-toggle">
      <summary>📋 Ver condiciones del servicio</summary>
      <StreamingConditions plain />
    </details>
  )
}
