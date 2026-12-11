// Después de `vite build`: copia la página base de la tienda (_shell.html) como
// index.html. Cloudflare (Pages o Workers) sirve index.html en la raíz y lo usa
// como respaldo para cualquier ruta, así la tienda abre igual en cualquier enlace.
// En Netlify no se genera _shell.html y este paso no hace nada.
import { copyFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'

const out = join(process.cwd(), 'dist', 'client')
const shell = join(out, '_shell.html')

if (existsSync(shell)) {
  copyFileSync(shell, join(out, 'index.html'))
  console.log('index.html listo para Cloudflare')
}
