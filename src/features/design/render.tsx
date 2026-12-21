import { forwardRef, useMemo } from 'react'
import { Ellipse, Group, Image as KImage, Line, Rect, Text, type KonvaNodeEvents } from 'react-konva'
import type Konva from 'konva'
import { codeCanvas, useBwip, useImage } from './assets'
import { fillMerge, mergeValues, scheduleLines, type CodeEl, type DesignDoc, type DesignElement, type ImageEl, type MergeContext, type ScheduleEl, type TextEl } from './model'

export const PPI = 96
export const PT = PPI / 72

const fontStyle = (t: TextEl) => [t.italic && 'italic', t.bold && 'bold'].filter(Boolean).join(' ') || 'normal'

let measureCtx: CanvasRenderingContext2D | null = null
/** Largest font size (≤ requested) at which the text fits the box, word-wrapped. */
export function fitFontSize(text: string, t: TextEl, boxW: number, boxH: number) {
  measureCtx ??= document.createElement('canvas').getContext('2d')
  const ctx = measureCtx!
  let size = t.fontSize * PT
  const words = text.split(/\s+/)
  const fits = (px: number) => {
    ctx.font = `${fontStyle(t)} ${px}px "${t.fontFamily}"`
    const space = ctx.measureText(' ').width
    const ls = t.letterSpacing
    const width = (s: string) => ctx.measureText(s).width + ls * s.length
    let lines = 1, line = 0
    for (const w of words) {
      const ww = width(w)
      if (ww > boxW) return false
      if (line === 0) line = ww
      else if (line + space + ww <= boxW) line += space + ww
      else { lines++; line = ww }
    }
    const explicit = text.split('\n').length
    return Math.max(lines, explicit) * px * t.lineHeight <= boxH + 0.5
  }
  while (size > 4 && !fits(size)) size *= 0.94
  return size
}

function TextNode({ el, values, ppi }: { el: TextEl; values: Record<string, string>; ppi: number }) {
  let text = fillMerge(el.text, values)
  if (el.uppercase) text = text.toUpperCase()
  const w = el.w * ppi, h = el.h * ppi
  const size = el.autoFit ? fitFontSize(text, el, w, h) * (ppi / PPI) : el.fontSize * PT * (ppi / PPI)
  return <Text text={text} width={w} height={h} fontFamily={el.fontFamily} fontSize={size} fontStyle={fontStyle(el)} textDecoration={el.underline ? 'underline' : ''}
    fill={el.fill} align={el.align} verticalAlign={el.verticalAlign} lineHeight={el.lineHeight} letterSpacing={el.letterSpacing * (ppi / PPI)} wrap="word" listening={false} />
}

function fitRect(iw: number, ih: number, bw: number, bh: number, fit: 'contain' | 'cover') {
  const s = fit === 'contain' ? Math.min(bw / iw, bh / ih) : Math.max(bw / iw, bh / ih)
  const w = iw * s, h = ih * s
  if (fit === 'contain') return { x: (bw - w) / 2, y: (bh - h) / 2, width: w, height: h }
  const crop = { x: (w - bw) / 2 / s, y: (h - bh) / 2 / s, width: bw / s, height: bh / s }
  return { x: 0, y: 0, width: bw, height: bh, crop }
}

function ImageNode({ el, ctx, ppi, placeholder }: { el: ImageEl; ctx: MergeContext; ppi: number; placeholder: boolean }) {
  const url = el.type === 'logo' ? ctx.logoUrl : el.src
  const img = useImage(url)
  const w = el.w * ppi, h = el.h * ppi
  if (!img || !img.naturalWidth) {
    return placeholder ? <Group listening={false}><Rect width={w} height={h} fill="#f1f5f9" stroke="#cbd5e1" dash={[4, 3]} strokeWidth={1} />
      <Text width={w} height={h} align="center" verticalAlign="middle" text={el.type === 'logo' ? (url ? 'Loading…' : 'Logo\n(add in Settings)') : 'Image'} fontSize={Math.min(11, h / 3)} fill="#64748b" /></Group> : null
  }
  return <KImage image={img} {...fitRect(img.naturalWidth, img.naturalHeight, w, h, el.fit)} listening={false} />
}

function CodeNode({ el, values, ppi, placeholder }: { el: CodeEl; values: Record<string, string>; ppi: number; placeholder: boolean }) {
  const ready = useBwip()
  const value = fillMerge(el.value, values)
  const canvas = ready ? codeCanvas(el.type, value, el.color, el.showText) : null
  const w = el.w * ppi, h = el.h * ppi
  if (!canvas) return placeholder ? <Group listening={false}><Rect width={w} height={h} fill="#fef2f2" stroke="#fca5a5" strokeWidth={1} /><Text width={w} height={h} align="center" verticalAlign="middle" fontSize={10} fill="#b91c1c" text={ready ? 'Cannot encode value' : '…'} /></Group> : null
  return <KImage image={canvas} {...fitRect(canvas.width, canvas.height, w, h, 'contain')} listening={false} />
}

function ScheduleNode({ el, ctx, ppi }: { el: ScheduleEl; ctx: MergeContext; ppi: number }) {
  const w = el.w * ppi, h = el.h * ppi
  const fs = el.fontSize * PT * (ppi / PPI)
  const lines = scheduleLines(ctx.student.classes)
  let y = 0
  const nodes: React.ReactNode[] = []
  if (el.title) { nodes.push(<Text key="t" y={0} width={w} text={el.title} fontFamily={el.fontFamily} fontSize={fs * 1.35} fontStyle="bold" fill={el.accent} />); y += fs * 1.35 * 1.4 }
  if (!lines.length) nodes.push(<Text key="none" y={y} width={w} text="No classes scheduled" fontFamily={el.fontFamily} fontSize={fs} fill={el.fill} opacity={0.7} />)
  lines.forEach((l, i) => {
    if (y + fs * 1.2 > h) return
    nodes.push(<Rect key={`b${i}`} x={0} y={y + fs * 0.15} width={Math.max(2, fs * 0.25)} height={fs * (l.where ? 2.25 : 1.15)} fill={el.accent} cornerRadius={1} />)
    nodes.push(<Text key={`a${i}`} x={fs * 0.6} y={y} width={w - fs * 0.6} text={`${l.name}${l.when ? `  ·  ${l.when}` : ''}`} fontFamily={el.fontFamily} fontSize={fs} fontStyle="bold" fill={el.fill} wrap="none" ellipsis />)
    y += fs * 1.15
    if (l.where) { nodes.push(<Text key={`c${i}`} x={fs * 0.6} y={y} width={w - fs * 0.6} text={l.where} fontFamily={el.fontFamily} fontSize={fs * 0.9} fill={el.fill} opacity={0.75} wrap="none" ellipsis />); y += fs * 1.1 }
    y += fs * 0.45
  })
  return <Group clipX={0} clipY={0} clipWidth={w} clipHeight={h} listening={false}>{nodes}</Group>
}

export function ElementBody({ el, ctx, values, ppi, placeholder = false }: { el: DesignElement; ctx: MergeContext; values: Record<string, string>; ppi: number; placeholder?: boolean }) {
  const w = el.w * ppi, h = el.h * ppi
  switch (el.type) {
    case 'text': return <TextNode el={el} values={values} ppi={ppi} />
    case 'rect': return <Rect width={w} height={h} fill={el.fill} stroke={el.strokeWidth ? el.stroke : undefined} strokeWidth={el.strokeWidth * PT * (ppi / PPI)} cornerRadius={(el.cornerRadius ?? 0) * ppi} listening={false} />
    case 'ellipse': return <Ellipse x={w / 2} y={h / 2} radiusX={w / 2} radiusY={h / 2} fill={el.fill} stroke={el.strokeWidth ? el.stroke : undefined} strokeWidth={el.strokeWidth * PT * (ppi / PPI)} listening={false} />
    case 'line': return <Line points={[0, h / 2, w, h / 2]} stroke={el.stroke} strokeWidth={el.strokeWidth * PT * (ppi / PPI)} dash={el.dash ? [6, 4] : undefined} lineCap="round" listening={false} />
    case 'image': case 'logo': return <ImageNode el={el} ctx={ctx} ppi={ppi} placeholder={placeholder} />
    case 'barcode': case 'qrcode': return <CodeNode el={el} values={values} ppi={ppi} placeholder={placeholder} />
    case 'schedule': return <ScheduleNode el={el} ctx={ctx} ppi={ppi} />
  }
}

/** Positioned element: a Group at (x, y) with rotation; the hit area is a transparent rect. */
export const ElementGroup = forwardRef<Konva.Group, { el: DesignElement; ctx: MergeContext; values: Record<string, string>; ppi: number; placeholder?: boolean } & Konva.GroupConfig & KonvaNodeEvents>(
  function ElementGroup({ el, ctx, values, ppi, placeholder, ...rest }, ref) {
    if (el.hidden) return null
    return (
      <Group ref={ref} id={el.id} x={el.x * ppi} y={el.y * ppi} rotation={el.rotation} opacity={el.opacity} {...rest}>
        <Rect width={el.w * ppi} height={el.h * ppi} fill="transparent" />
        <ElementBody el={el} ctx={ctx} values={values} ppi={ppi} placeholder={placeholder} />
      </Group>
    )
  })

/** Non-interactive rendering of one side (thumbnails, preview, print). */
export function TagContent({ doc, ctx, widthIn, heightIn, ppi, placeholder = false }: { doc: DesignDoc; ctx: MergeContext; widthIn: number; heightIn: number; ppi: number; placeholder?: boolean }) {
  const values = useMemo(() => fillValues(ctx), [ctx])
  return (
    <Group clipX={0} clipY={0} clipWidth={widthIn * ppi} clipHeight={heightIn * ppi} listening={false}>
      <Rect width={widthIn * ppi} height={heightIn * ppi} fill={doc.background} />
      {doc.elements.map((el) => <ElementGroup key={el.id} el={el} ctx={ctx} values={values} ppi={ppi} placeholder={placeholder} listening={false} />)}
    </Group>
  )
}

export const fillValues = (ctx: MergeContext) => mergeValues(ctx)

/** The back side to render for a template, given its mode. A schedule back is generated. */
export function backDoc(mode: string, back: DesignDoc | null, w: number, h: number): DesignDoc | null {
  if (mode === 'design') return back ?? { background: '#ffffff', elements: [] }
  if (mode === 'schedule') return { background: '#ffffff', elements: [{ id: 'auto-schedule', type: 'schedule', x: 0.15, y: 0.15, w: w - 0.3, h: h - 0.3, rotation: 0, opacity: 1, title: 'My schedule', fontSize: Math.max(7, Math.min(10, h * 3.5)), fill: '#0f172a', accent: '#4f46e5', fontFamily: 'Inter' }] }
  return null
}
