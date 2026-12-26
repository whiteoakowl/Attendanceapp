import { useEffect } from 'react'
import { isRouteErrorResponse, Link, useRouteError } from 'react-router'
import { AlertTriangle } from 'lucide-react'
import { isStaleChunkError, reloadForNewVersion, reportError } from '@/lib/monitoring'

/** Router error boundary: reports the crash, reloads once if the app was updated, and offers a way out. */
export function RouteError() {
  const error = useRouteError()
  const stale = isStaleChunkError(error)
  const notFound = isRouteErrorResponse(error) && error.status === 404
  useEffect(() => {
    if (stale) { if (reloadForNewVersion()) return }
    else if (!notFound) reportError(error, 'route')
  }, [error, stale, notFound])

  return (
    <div className="flex min-h-full items-center justify-center p-6">
      <div className="max-w-sm text-center">
        <span className="mx-auto flex size-11 items-center justify-center rounded-full bg-late text-late-ink"><AlertTriangle className="size-5" /></span>
        <h1 className="mt-3 text-lg font-semibold text-ink">{stale ? 'Rollcall was updated' : notFound ? 'Page not found' : 'Something went wrong'}</h1>
        <p className="mt-1 text-sm text-muted">
          {stale ? 'Reload to use the latest version.' : notFound ? 'This page does not exist.' : 'The problem was reported automatically. Reload the page to try again. Nothing you saved has been lost.'}
        </p>
        <div className="mt-4 flex justify-center gap-2">
          <button type="button" className="btn-primary" onClick={() => window.location.reload()}>Reload</button>
          <Link to="/app" className="btn-secondary">Go to dashboard</Link>
        </div>
      </div>
    </div>
  )
}
