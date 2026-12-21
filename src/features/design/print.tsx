import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { Layer, Stage } from 'react-konva'
import type Konva from 'konva'
import { PDFDocument, rgb, StandardFonts, type PDFPage } from 'pdf-lib'
import { ensureBwip, loadImage } from './assets'
import { backDoc, PPI, TagContent } from './render'
import { backSlots, frontSlots, type DesignDoc, type MergeContext, type SheetLayout, type Slot } from './model'
import type { TemplateRow } from './api'
import type { StudentWithSchedule } from './api'

export interface PrintOptions {
  template: TemplateRow
  students: StudentWithSchedule[]
  layout: SheetLayout
  sides: 'front' | 'both' | 'back'
  flip: 'long' | 'short'
  backOffset: { x: number; y: number }
  cropMarks: boolean
  skip: number
  copies: number
  dpi: number
  orgName: string
  logoUrl: string | null
  onProgress?: (done: number, total: number) => void
  signal?: AbortSignal
}

/** Resolves the effective layout: "single" uses the tag's own size as the page. */
export function effectiveLayout(l: SheetLayout, t: { width_in: number; height_in: number }): SheetLayout {
  if (l.id === 'single') return { ...l, pageW: t.width_in, pageH: t.height_in, tagW: t.width_in, tagH: t.height_in }
  if (l.id === 'custom') return { ...l, tagW: t.width_in, tagH: t.height_in }
  return l
}

/** Renders tags to PNG with the same components the editor uses. */
async function makeRasterizer() {
  const host = document.createElement('div')
  host.style.cssText = 'position:fixed;left:-20000px;top:0;pointer-events:none'
  document.body.append(host)
  const root = createRoot(host)
  let stage: Konva.Stage | null = null
  return {
    async render(doc: DesignDoc, ctx: MergeContext, w: number, h: number, dpi: number) {
      flushSync(() => root.render(
        <Stage ref={(s) => { stage = s }} width={w * PPI} height={h * PPI}><Layer><TagContent doc={doc} ctx={ctx} widthIn={w} heightIn={h} ppi={PPI} /></Layer></Stage>,
      ))
      const canvas = stage!.toCanvas({ pixelRatio: dpi / PPI })
      const blob = await new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('Could not render a tag'))), 'image/png'))
      return new Uint8Array(await blob.arrayBuffer())
    },
    destroy() { root.unmount(); host.remove() },
  }
}

async function preload(docs: (DesignDoc | null)[], logoUrl: string | null) {
  const urls = new Set<string>()
  for (const d of docs) for (const e of d?.elements ?? []) {
    if (e.type === 'image' && e.src) urls.add(e.src)
    if (e.type === 'logo' && logoUrl) urls.add(logoUrl)
  }
  await Promise.all([...urls].map(loadImage))
  if (docs.some((d) => d?.elements.some((e) => e.type === 'barcode' || e.type === 'qrcode'))) await ensureBwip()
  await document.fonts.ready
}

const pt = (inches: number) => inches * 72

function place(page: PDFPage, pageH: number, img: Awaited<ReturnType<PDFDocument['embedPng']>>, slot: Slot, tagW: number, tagH: number) {
  // Scale the tag to fit the label (keeps proportions) and center it.
  const s = Math.min(slot.w / tagW, slot.h / tagH)
  const w = tagW * s, h = tagH * s
  const x = slot.x + (slot.w - w) / 2, y = slot.y + (slot.h - h) / 2
  page.drawImage(img, { x: pt(x), y: pt(pageH - y - h), width: pt(w), height: pt(h) })
}

function drawCropMarks(page: PDFPage, pageH: number, slot: Slot) {
  const len = 0.15, gap = 0.04
  const lines: [number, number, number, number][] = []
  for (const [cx, cy, dx, dy] of [[slot.x, slot.y, -1, -1], [slot.x + slot.w, slot.y, 1, -1], [slot.x, slot.y + slot.h, -1, 1], [slot.x + slot.w, slot.y + slot.h, 1, 1]] as const) {
    lines.push([cx + dx * gap, cy, cx + dx * (gap + len), cy], [cx, cy + dy * gap, cx, cy + dy * (gap + len)])
  }
  for (const [x1, y1, x2, y2] of lines) page.drawLine({ start: { x: pt(x1), y: pt(pageH - y1) }, end: { x: pt(x2), y: pt(pageH - y2) }, thickness: 0.4, color: rgb(0.35, 0.35, 0.35) })
}

export interface PrintJob { tags: { student: StudentWithSchedule }[]; sheets: number; perSheet: number }
export function planJob(students: StudentWithSchedule[], layout: SheetLayout, skip: number, copies: number): PrintJob {
  const perSheet = layout.cols * layout.rows
  const tags = students.flatMap((s) => Array.from({ length: copies }, () => ({ student: s })))
  return { tags, perSheet, sheets: tags.length ? Math.ceil((tags.length + Math.min(skip, perSheet - 1)) / perSheet) : 0 }
}

export async function buildPdf(o: PrintOptions) {
  const t = o.template
  const layout = effectiveLayout(o.layout, t)
  const back = backDoc(t.back_mode, t.back, t.width_in, t.height_in)
  const wantFront = o.sides !== 'back', wantBack = o.sides !== 'front' && !!back
  await preload([t.front, back], o.logoUrl)
  const { tags, perSheet } = planJob(o.students, layout, o.skip, o.copies)
  const skip = Math.min(o.skip, perSheet - 1)
  const fronts = frontSlots(layout), backs = backSlots(layout, o.flip, o.backOffset)
  const pdf = await PDFDocument.create()
  pdf.setTitle(`${t.name} — name tags`)
  pdf.setCreator('Rollcall')
  const r = await makeRasterizer()
  const total = tags.length * ((wantFront ? 1 : 0) + (wantBack ? 1 : 0))
  let done = 0
  try {
    for (let start = 0, sheet = 0; start < tags.length; sheet++) {
      const first = sheet === 0 ? skip : 0
      const batch = tags.slice(start, start + perSheet - first)
      start += batch.length
      const frontPage = wantFront ? pdf.addPage([pt(layout.pageW), pt(layout.pageH)]) : null
      const backPage = wantBack ? pdf.addPage([pt(layout.pageW), pt(layout.pageH)]) : null
      for (const [i, tag] of batch.entries()) {
        if (o.signal?.aborted) throw new DOMException('Cancelled', 'AbortError')
        const slot = first + i
        const ctx: MergeContext = { student: tag.student, orgName: o.orgName, logoUrl: o.logoUrl }
        if (frontPage) {
          const png = await pdf.embedPng(await r.render(t.front, ctx, t.width_in, t.height_in, o.dpi))
          place(frontPage, layout.pageH, png, fronts[slot]!, t.width_in, t.height_in)
          if (o.cropMarks) drawCropMarks(frontPage, layout.pageH, fronts[slot]!)
          o.onProgress?.(++done, total)
        }
        if (backPage && back) {
          const png = await pdf.embedPng(await r.render(back, ctx, t.width_in, t.height_in, o.dpi))
          place(backPage, layout.pageH, png, backs[slot]!, t.width_in, t.height_in)
          o.onProgress?.(++done, total)
        }
        if (i % 4 === 3) await new Promise((res) => setTimeout(res, 0)) // keep the page responsive
      }
    }
  } finally { r.destroy() }
  return new Blob([await pdf.save() as BlobPart], { type: 'application/pdf' })
}

/** One sheet with numbered outlines on the front and the matching back positions, for duplex alignment. */
export async function buildTestPage(layout: SheetLayout, flip: 'long' | 'short', backOffset: { x: number; y: number }) {
  const pdf = await PDFDocument.create()
  const font = await pdf.embedFont(StandardFonts.Helvetica)
  const fronts = frontSlots(layout), backs = backSlots(layout, flip, backOffset)
  for (const [side, slots] of [['FRONT', fronts], ['BACK', backs]] as const) {
    const page = pdf.addPage([pt(layout.pageW), pt(layout.pageH)])
    page.drawText(`${side} — alignment test (${flip}-edge flip). Hold the printed sheet to a light: outlines should line up.`, { x: 18, y: pt(layout.pageH) - 14, size: 7, font, color: rgb(0.3, 0.3, 0.3) })
    slots.forEach((s, i) => {
      page.drawRectangle({ x: pt(s.x), y: pt(layout.pageH - s.y - s.h), width: pt(s.w), height: pt(s.h), borderColor: rgb(0.31, 0.27, 0.9), borderWidth: 0.75 })
      page.drawLine({ start: { x: pt(s.x + s.w / 2), y: pt(layout.pageH - s.y) }, end: { x: pt(s.x + s.w / 2), y: pt(layout.pageH - s.y - s.h) }, thickness: 0.3, color: rgb(0.6, 0.6, 0.6) })
      page.drawLine({ start: { x: pt(s.x), y: pt(layout.pageH - s.y - s.h / 2) }, end: { x: pt(s.x + s.w), y: pt(layout.pageH - s.y - s.h / 2) }, thickness: 0.3, color: rgb(0.6, 0.6, 0.6) })
      page.drawText(`${side === 'FRONT' ? '' : 'Back of '}${i + 1}`, { x: pt(s.x) + 6, y: pt(layout.pageH - s.y) - 14, size: 10, font })
    })
  }
  return new Blob([await pdf.save() as BlobPart], { type: 'application/pdf' })
}
