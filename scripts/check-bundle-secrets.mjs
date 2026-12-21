// Fails the build if server-only secret names or a service-role JWT leaked into the client bundle.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

const FORBIDDEN = ['SUPABASE_SERVICE_ROLE_KEY', 'TELNYX_API_KEY', 'FORM_TOKEN_SECRET', 'TURNSTILE_SECRET_KEY', 'SQUARE_ACCESS_TOKEN', 'SQUARE_WEBHOOK_SIGNATURE_KEY', '"role":"service_role"']
const walk = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]))
const hits = []
for (const file of walk('dist')) {
  if (!/\.(js|html|css|json|webmanifest)$/.test(file)) continue
  const text = readFileSync(file, 'utf8')
  for (const word of FORBIDDEN) if (text.includes(word)) hits.push(`${file}: ${word}`)
  // decode any JWT-looking strings and check their role claim
  for (const m of text.matchAll(/eyJ[A-Za-z0-9_-]+\.(eyJ[A-Za-z0-9_-]+)\.[A-Za-z0-9_-]+/g)) {
    try {
      const payload = JSON.parse(Buffer.from(m[1], 'base64url').toString())
      if (payload.role === 'service_role') hits.push(`${file}: service_role JWT`)
    } catch { /* not a JWT */ }
  }
}
if (hits.length) {
  console.error('Secret leak check FAILED:\n' + hits.join('\n'))
  process.exit(1)
}
console.log('Secret leak check passed.')
