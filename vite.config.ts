import { defineConfig, loadEnv, type Plugin, type ViteDevServer } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { fileURLToPath } from 'node:url'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { InlineConfig } from 'vitest/node'

/**
 * Dev-only: serves netlify/functions/<name>.ts at /api/<name> so the app can be run with plain
 * `npm run dev`. In production Netlify serves the same files (see netlify.toml redirect).
 */
function netlifyFunctionsDev(): Plugin {
  return {
    name: 'netlify-functions-dev',
    apply: 'serve',
    configureServer(server: ViteDevServer) {
      server.middlewares.use('/api', async (req: IncomingMessage, res: ServerResponse, next) => {
        const name = (req.url ?? '').split('?')[0]!.replace(/^\//, '')
        if (!/^[a-z0-9-]+$/.test(name)) return next()
        try {
          const mod = await server.ssrLoadModule(`/netlify/functions/${name}.ts`)
          const chunks: Buffer[] = []
          for await (const c of req) chunks.push(c as Buffer)
          const request = new Request(`http://${req.headers.host}${req.url}`, {
            method: req.method,
            headers: req.headers as Record<string, string>,
            body: ['GET', 'HEAD'].includes(req.method ?? 'GET') ? undefined : Buffer.concat(chunks),
          })
          const response: Response = await mod.default(request, {})
          res.statusCode = response.status
          response.headers.forEach((v, k) => res.setHeader(k, v))
          res.end(Buffer.from(await response.arrayBuffer()))
        } catch (e) {
          console.error(e)
          res.statusCode = 500
          res.end(JSON.stringify({ error: 'Function failed' }))
        }
      })
    },
  }
}

/**
 * Build-only: emits /sw.js from src/pwa/sw.js with this build's id and the list of built code files to
 * precache, so the installed app opens offline and updates on the next visit after a deploy.
 */
function rollcallServiceWorker(): Plugin {
  return {
    name: 'rollcall-service-worker',
    apply: 'build',
    generateBundle(_options, bundle) {
      const files = Object.keys(bundle).filter((f) => /\.(js|css|woff2)$/.test(f)).sort().map((f) => `/${f}`)
      const id = createHash('sha256').update(files.join('\n')).digest('hex').slice(0, 12)
      const source = readFileSync(fileURLToPath(new URL('./src/pwa/sw.js', import.meta.url)), 'utf8')
        .replace("'__BUILD_ID__'", JSON.stringify(id))
        .replace('__PRECACHE__', JSON.stringify(files))
      this.emitFile({ type: 'asset', fileName: 'sw.js', source })
      // Open tabs poll this to notice a new deploy (see src/pwa/updates.tsx).
      this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ release: RELEASE }) })
    },
  }
}

// Netlify sets COMMIT_REF during builds; locally the build time stands in.
const RELEASE = process.env.COMMIT_REF?.slice(0, 12) || `local-${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '')}`

export default defineConfig(({ mode }) => {
  // Make server-only variables from .env.local visible to functions in dev (never to the client bundle).
  Object.assign(process.env, loadEnv(mode, process.cwd(), ''))
  return {
    define: { __RELEASE__: JSON.stringify(RELEASE) },
    plugins: [react(), tailwindcss(), netlifyFunctionsDev(), rollcallServiceWorker()],
    resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
    server: { port: 5173, strictPort: true, host: 'localhost' },
    build: {
      rolldownOptions: {
        output: {
          // Long-lived vendor chunks: they change rarely, so browsers keep them cached across deploys.
          codeSplitting: {
            groups: [
              { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler|react-router)[\\/]/ },
              { name: 'supabase', test: /node_modules[\\/]@supabase[\\/]/ },
              { name: 'ui', test: /node_modules[\\/](@radix-ui|@floating-ui|lucide-react|sonner|tailwind-merge|clsx)[\\/]/ },
              { name: 'query', test: /node_modules[\\/]@tanstack[\\/]/ },
            ],
          },
        },
      },
    },
    test: { environment: 'node', include: ['src/**/*.test.ts', 'netlify/**/*.test.ts'] } satisfies InlineConfig,
  }
})
