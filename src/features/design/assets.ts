import { useEffect, useState } from 'react'

/** Shared image cache so editor, thumbnails and print rendering load each image once. */
const images = new Map<string, { img: HTMLImageElement; ready: Promise<HTMLImageElement>; loaded: boolean; failed: boolean }>()

export function loadImage(url: string) {
  let entry = images.get(url)
  if (!entry) {
    const img = new Image()
    img.crossOrigin = 'anonymous' // required so the canvas can be exported to PDF
    const e = { img, loaded: false, failed: false, ready: Promise.resolve(img) }
    e.ready = new Promise<HTMLImageElement>((resolve) => {
      img.onload = () => { e.loaded = true; resolve(img) }
      img.onerror = () => { e.failed = true; resolve(img) }
    })
    img.src = url
    images.set(url, e)
    entry = e
  }
  return entry.ready
}

export function cachedImage(url: string | null | undefined) {
  if (!url) return undefined
  const e = images.get(url)
  return e?.loaded ? e.img : undefined
}

export function useImage(url: string | null | undefined) {
  const [, force] = useState(0)
  useEffect(() => {
    if (!url || cachedImage(url)) return
    let on = true
    void loadImage(url).then(() => on && force((n) => n + 1))
    return () => { on = false }
  }, [url])
  return cachedImage(url)
}

// ------------------------------------------------------------------ barcodes / QR codes
type Bwip = typeof import('bwip-js')
let bwip: Bwip | null = null
let bwipLoading: Promise<Bwip> | null = null
export function ensureBwip() {
  bwipLoading ??= import('bwip-js').then((m) => (bwip = m))
  return bwipLoading
}
const codes = new Map<string, HTMLCanvasElement | null>()

/** Barcode/QR as a canvas (synchronous once bwip-js is loaded). Returns null for values the symbology can't encode. */
export function codeCanvas(kind: 'barcode' | 'qrcode', value: string, color: string, showText: boolean) {
  if (!bwip || !value) return null
  const key = `${kind}|${value}|${color}|${showText}`
  if (codes.has(key)) return codes.get(key)!
  let canvas: HTMLCanvasElement | null = document.createElement('canvas')
  try {
    bwip.toCanvas(canvas, kind === 'qrcode'
      ? { bcid: 'qrcode', text: value, scale: 6, barcolor: color.replace('#', '') }
      : { bcid: 'code128', text: value, scale: 4, height: 12, includetext: showText, textxalign: 'center', textsize: 10, barcolor: color.replace('#', ''), textcolor: color.replace('#', '') })
  } catch { canvas = null }
  codes.set(key, canvas)
  return canvas
}

export function useBwip() {
  const [ready, setReady] = useState(!!bwip)
  useEffect(() => { if (!ready) void ensureBwip().then(() => setReady(true)) }, [ready])
  return ready
}
