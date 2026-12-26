// Uploads a folder written by scripts/backup-storage.mjs back into Supabase Storage (missing buckets are
// created with their saved settings; existing files are overwritten).
// Usage: SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… node scripts/restore-storage.mjs <folder>
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { createClient } from '@supabase/supabase-js'

const [dir] = process.argv.slice(2)
if (!dir || !process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
  console.error('Usage: SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… node scripts/restore-storage.mjs <folder>'); process.exit(1)
}
const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })
const walk = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]))
const saved = JSON.parse(readFileSync(join(dir, 'buckets.json'), 'utf8'))
const types = new Map(JSON.parse(readFileSync(join(dir, 'files.json'), 'utf8')).map((f) => [`${f.bucket}/${f.path}`, f.content_type]))
const { data: existing } = await db.storage.listBuckets()
let files = 0
for (const b of saved) {
  if (!existing?.some((e) => e.name === b.name)) {
    const { error } = await db.storage.createBucket(b.name, { public: b.public, fileSizeLimit: b.file_size_limit ?? undefined, allowedMimeTypes: b.allowed_mime_types ?? undefined })
    if (error) throw error
  }
  let paths = []
  try { paths = walk(join(dir, b.name)) } catch { continue }
  for (const file of paths) {
    const path = relative(join(dir, b.name), file).split('\\').join('/')
    const { error } = await db.storage.from(b.name).upload(path, readFileSync(file), { upsert: true, contentType: types.get(`${b.name}/${path}`) })
    if (error) throw new Error(`${b.name}/${path}: ${error.message}`)
    files++
  }
}
console.log(`Restored ${files} files into ${saved.length} buckets`)
