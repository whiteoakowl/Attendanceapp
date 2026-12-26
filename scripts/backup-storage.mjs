// Downloads every object in every Supabase Storage bucket to a local folder (used by the nightly backup
// workflow, and to restore: scripts/restore-storage.mjs uploads the same layout back).
// Usage: SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… node scripts/backup-storage.mjs <folder>
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { createClient } from '@supabase/supabase-js'

const [out = 'storage-backup'] = process.argv.slice(2)
const url = process.env.SUPABASE_URL
const key = process.env.SUPABASE_SERVICE_ROLE_KEY
if (!url || !key) { console.error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required'); process.exit(1) }
const db = createClient(url, key, { auth: { persistSession: false } })
mkdirSync(out, { recursive: true })

async function* walk(bucket, prefix = '') {
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await db.storage.from(bucket).list(prefix, { limit: 1000, offset })
    if (error) throw error
    for (const item of data) {
      const path = prefix ? `${prefix}/${item.name}` : item.name
      if (item.id === null) yield* walk(bucket, path) // folder
      else yield path
    }
    if (data.length < 1000) break
  }
}

const { data: buckets, error } = await db.storage.listBuckets()
if (error) throw error
let files = 0
const manifest = []
for (const b of buckets) {
  for await (const path of walk(b.name)) {
    const { data, error: dl } = await db.storage.from(b.name).download(path)
    if (dl) throw new Error(`${b.name}/${path}: ${dl.message}`)
    const target = join(out, b.name, path)
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, Buffer.from(await data.arrayBuffer()))
    manifest.push({ bucket: b.name, path, content_type: data.type || 'application/octet-stream' })
    files++
  }
}
writeFileSync(join(out, 'buckets.json'), JSON.stringify(buckets.map(({ name, public: isPublic, file_size_limit, allowed_mime_types }) => ({ name, public: isPublic, file_size_limit, allowed_mime_types })), null, 2))
writeFileSync(join(out, 'files.json'), JSON.stringify(manifest, null, 2))
console.log(`Backed up ${files} files from ${buckets.length} buckets to ${out}`)
