// Renders the PWA icons (public/icons/*.png) from the Rollcall mark. Usage: node scripts/render-icons.mjs
import { createRequire } from 'node:module'
const { chromium } = createRequire(import.meta.url)('playwright')

const check = (stroke) => `<path d="M9 16.5l4.5 4.5L23 11.5" fill="none" stroke="#fff" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round"/>`
// "any" icons keep the rounded tile; maskable and Apple icons are full-bleed with the mark inside the safe zone.
const rounded = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#4f46e5"/>${check(3)}</svg>`
const bleed = (scale) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" fill="#4f46e5"/><g transform="translate(16 16) scale(${scale}) translate(-16 -16)">${check(3)}</g></svg>`
const icons = [
  ['icon-192.png', 192, rounded], ['icon-512.png', 512, rounded],
  ['maskable-512.png', 512, bleed(0.72)], ['apple-touch-icon.png', 180, bleed(0.85)],
]
const browser = await chromium.launch()
const page = await browser.newPage()
for (const [name, size, svg] of icons) {
  await page.setViewportSize({ width: size, height: size })
  await page.setContent(`<html><body style="margin:0;background:transparent">${svg.replace('<svg ', `<svg width="${size}" height="${size}" `)}</body></html>`)
  await page.screenshot({ path: `public/icons/${name}`, omitBackground: true })
}
await browser.close()
console.log('icons written')
