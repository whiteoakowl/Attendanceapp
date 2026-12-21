import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Group, Layer, Line, Rect, Stage, Transformer } from 'react-konva'
import type Konva from 'konva'
import { ElementGroup, fillValues, PPI, TagContent, backDoc } from './render'
import { clamp, round3, type DesignDoc, type DesignElement, type MergeContext } from './model'

export interface EditorHandle { selected: string[] }

interface Props {
  doc: DesignDoc
  widthIn: number
  heightIn: number
  ctx: MergeContext
  zoom: number
  selected: string[]
  readOnly?: boolean
  onSelect: (ids: string[]) => void
  /** Commit element changes (one undo step). */
  onChange: (patches: Record<string, Partial<DesignElement>>) => void
  showGuides: boolean
}

const SNAP_PX = 6
const RULER = 22

/** The design canvas: rulers, page, elements, selection/transform handles and smart guides. */
export function DesignCanvas({ doc, widthIn, heightIn, ctx, zoom, selected, readOnly, onSelect, onChange, showGuides }: Props) {
  const wrap = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: 800, h: 600 })
  useEffect(() => {
    const el = wrap.current!
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const ppi = PPI * zoom
  const pageW = widthIn * ppi, pageH = heightIn * ppi
  const ox = Math.max(RULER + 24, Math.round((size.w - pageW) / 2))
  const oy = Math.max(RULER + 24, Math.round((size.h - pageH) / 2))
  const values = useMemo(() => fillValues(ctx), [ctx])
  const stageW = Math.max(size.w, ox + pageW + 40), stageH = Math.max(size.h, oy + pageH + 40)

  const layer = useRef<Konva.Layer>(null)
  const tr = useRef<Konva.Transformer>(null)
  useEffect(() => {
    const t = tr.current
    if (!t || !layer.current) return
    const nodes = selected.map((id) => layer.current!.findOne(`#${id}`)).filter((n): n is Konva.Node => !!n)
    t.nodes(nodes.filter((n) => !doc.elements.find((e) => e.id === n.id())?.locked))
    t.getLayer()?.batchDraw()
  }, [selected, doc, zoom])

  const [guides, setGuides] = useState<{ v: number[]; h: number[] }>({ v: [], h: [] })
  const dragStart = useRef<Map<string, { x: number; y: number }>>(new Map())

  /** Snap the dragged node's bounding box to page edges/center and other elements. Returns adjusted position (px). */
  const snap = (id: string, x: number, y: number, w: number, h: number) => {
    const vs = [0, pageW / 2, pageW], hs = [0, pageH / 2, pageH]
    for (const e of doc.elements) {
      if (e.id === id || selected.includes(e.id) || e.hidden) continue
      vs.push(e.x * ppi, (e.x + e.w / 2) * ppi, (e.x + e.w) * ppi)
      hs.push(e.y * ppi, (e.y + e.h / 2) * ppi, (e.y + e.h) * ppi)
    }
    const best = (edges: number[], targets: number[]) => {
      let out: { d: number; at: number } | null = null
      for (const edge of edges) for (const t of targets) {
        const d = t - edge
        if (Math.abs(d) <= SNAP_PX && (!out || Math.abs(d) < Math.abs(out.d))) out = { d, at: t }
      }
      return out
    }
    const bx = best([x, x + w / 2, x + w], vs), by = best([y, y + h / 2, y + h], hs)
    setGuides({ v: bx ? [bx.at] : [], h: by ? [by.at] : [] })
    return { x: x + (bx?.d ?? 0), y: y + (by?.d ?? 0) }
  }

  const onDragStart = (el: DesignElement) => {
    if (!selected.includes(el.id)) onSelect([el.id])
    dragStart.current = new Map(doc.elements.filter((e) => selected.includes(e.id) || e.id === el.id).map((e) => [e.id, { x: e.x * ppi, y: e.y * ppi }]))
  }
  const onDragMove = (el: DesignElement, node: Konva.Node) => {
    const rot = node.rotation()
    if (showGuides && Math.abs(rot % 90) < 0.01) {
      const s = snap(el.id, node.x(), node.y(), el.w * ppi, el.h * ppi)
      node.position(s)
    }
    const start = dragStart.current.get(el.id)
    if (!start) return
    const dx = node.x() - start.x, dy = node.y() - start.y
    for (const [id, p] of dragStart.current) if (id !== el.id) layer.current?.findOne(`#${id}`)?.position({ x: p.x + dx, y: p.y + dy })
  }
  const onDragEnd = () => {
    setGuides({ v: [], h: [] })
    const patches: Record<string, Partial<DesignElement>> = {}
    for (const id of dragStart.current.keys()) {
      const n = layer.current?.findOne(`#${id}`)
      if (n) patches[id] = { x: round3(n.x() / ppi), y: round3(n.y() / ppi) }
    }
    dragStart.current = new Map()
    onChange(patches)
  }
  const onTransformEnd = () => {
    const patches: Record<string, Partial<DesignElement>> = {}
    for (const n of tr.current?.nodes() ?? []) {
      const el = doc.elements.find((e) => e.id === n.id())
      if (!el) continue
      const sx = n.scaleX(), sy = n.scaleY()
      n.scale({ x: 1, y: 1 })
      patches[el.id] = {
        x: round3(n.x() / ppi), y: round3(n.y() / ppi), rotation: Math.round(n.rotation() * 10) / 10,
        w: round3(Math.max(0.05, el.w * sx)), h: round3(Math.max(el.type === 'line' ? 0.02 : 0.05, el.h * sy)),
      }
    }
    onChange(patches)
  }

  return (
    <div ref={wrap} className="relative size-full overflow-auto bg-[#eef0f4]" data-testid="design-canvas">
      <Stage width={stageW} height={stageH}
        onMouseDown={(e) => { if (e.target === e.target.getStage() || e.target.name() === 'page-bg') onSelect([]) }}
        onTouchStart={(e) => { if (e.target === e.target.getStage() || e.target.name() === 'page-bg') onSelect([]) }}>
        <Layer ref={layer}>
          <Group x={ox} y={oy}>
            <Rect width={pageW} height={pageH} fill={doc.background} shadowColor="#0f172a" shadowOpacity={0.12} shadowBlur={14} shadowOffsetY={3} name="page-bg" />
            <Group clipX={0} clipY={0} clipWidth={pageW} clipHeight={pageH}>
              {doc.elements.map((el) => (
                <ElementGroup key={el.id} el={el} ctx={ctx} values={values} ppi={ppi} placeholder
                  draggable={!readOnly && !el.locked}
                  onMouseDown={(e: Konva.KonvaEventObject<MouseEvent>) => { if (readOnly) return; e.cancelBubble = true; const multi = e.evt.shiftKey || e.evt.metaKey || e.evt.ctrlKey; onSelect(multi ? (selected.includes(el.id) ? selected.filter((s) => s !== el.id) : [...selected, el.id]) : selected.includes(el.id) ? selected : [el.id]) }}
                  onTap={(e: Konva.KonvaEventObject<Event>) => { if (readOnly) return; e.cancelBubble = true; onSelect([el.id]) }}
                  onDragStart={() => onDragStart(el)}
                  onDragMove={(e: Konva.KonvaEventObject<DragEvent>) => onDragMove(el, e.target)}
                  onDragEnd={onDragEnd}
                  onTransformEnd={onTransformEnd} />
              ))}
            </Group>
            {/* Selection outlines for locked items, which have no handles */}
            {doc.elements.filter((e) => selected.includes(e.id) && e.locked).map((e) => <Rect key={e.id} x={e.x * ppi} y={e.y * ppi} width={e.w * ppi} height={e.h * ppi} rotation={e.rotation} stroke="#94a3b8" dash={[4, 3]} strokeWidth={1} listening={false} />)}
            {guides.v.map((x, i) => <Line key={`v${i}`} points={[x, -20, x, pageH + 20]} stroke="#ec4899" strokeWidth={1} dash={[4, 3]} listening={false} />)}
            {guides.h.map((y, i) => <Line key={`h${i}`} points={[-20, y, pageW + 20, y]} stroke="#ec4899" strokeWidth={1} dash={[4, 3]} listening={false} />)}
            {!readOnly && (
              <Transformer ref={tr} rotationSnaps={[0, 45, 90, 135, 180, 225, 270, 315]} rotationSnapTolerance={4} anchorSize={8} borderStroke="#4f46e5" anchorStroke="#4f46e5" anchorCornerRadius={2}
                keepRatio={false} ignoreStroke flipEnabled={false}
                boundBoxFunc={(oldB, newB) => (Math.abs(newB.width) < 4 || Math.abs(newB.height) < 2 ? oldB : newB)} />
            )}
          </Group>
        </Layer>
      </Stage>
      <Rulers ox={ox} oy={oy} ppi={ppi} widthIn={widthIn} heightIn={heightIn} />
    </div>
  )
}

/** Inch rulers along the top and left edges, aligned with the page origin. */
function Rulers({ ox, oy, ppi, widthIn, heightIn }: { ox: number; oy: number; ppi: number; widthIn: number; heightIn: number }) {
  const step = ppi >= 140 ? 0.125 : ppi >= 70 ? 0.25 : 0.5
  const ticks = (len: number) => Array.from({ length: Math.floor(len / step) + 1 }, (_, i) => i * step)
  return (
    <>
      <svg className="pointer-events-none absolute top-0 left-0" width={ox + widthIn * ppi + 30} height={RULER} aria-hidden>
        <rect width="100%" height={RULER} fill="#f8fafc" />
        {ticks(widthIn).map((t) => {
          const major = Math.abs(t - Math.round(t)) < 1e-6, half = Math.abs(t * 2 - Math.round(t * 2)) < 1e-6
          return <g key={t}><line x1={ox + t * ppi} x2={ox + t * ppi} y1={major ? 6 : half ? 12 : 16} y2={RULER} stroke="#94a3b8" />{major && <text x={ox + t * ppi + 3} y={11} fontSize={9} fill="#64748b">{t}</text>}</g>
        })}
        <line x1={0} x2="100%" y1={RULER - 0.5} y2={RULER - 0.5} stroke="#e2e8f0" />
      </svg>
      <svg className="pointer-events-none absolute top-0 left-0" width={RULER} height={oy + heightIn * ppi + 30} aria-hidden>
        <rect width={RULER} height="100%" fill="#f8fafc" />
        {ticks(heightIn).map((t) => {
          const major = Math.abs(t - Math.round(t)) < 1e-6, half = Math.abs(t * 2 - Math.round(t * 2)) < 1e-6
          return <g key={t}><line y1={oy + t * ppi} y2={oy + t * ppi} x1={major ? 6 : half ? 12 : 16} x2={RULER} stroke="#94a3b8" />{major && <text x={3} y={oy + t * ppi + 10} fontSize={9} fill="#64748b">{t}</text>}</g>
        })}
        <line y1={0} y2="100%" x1={RULER - 0.5} x2={RULER - 0.5} stroke="#e2e8f0" />
      </svg>
    </>
  )
}

/** Small static rendering for galleries and the print preview. */
export function TagThumb({ doc, widthIn, heightIn, ctx, maxW = 220, maxH = 160 }: { doc: DesignDoc; widthIn: number; heightIn: number; ctx: MergeContext; maxW?: number; maxH?: number }) {
  const ppi = Math.min(maxW / widthIn, maxH / heightIn)
  return (
    <Stage width={widthIn * ppi} height={heightIn * ppi} listening={false}>
      <Layer listening={false}><TagContent doc={doc} ctx={ctx} widthIn={widthIn} heightIn={heightIn} ppi={ppi} placeholder /></Layer>
    </Stage>
  )
}

export { backDoc }

/** Keep element boxes inside a sensible range after page resizes. */
export function clampToPage(doc: DesignDoc, w: number, h: number): DesignDoc {
  return { ...doc, elements: doc.elements.map((e) => ({ ...e, x: clamp(e.x, -e.w + 0.1, w - 0.1), y: clamp(e.y, -e.h + 0.1, h - 0.1) })) }
}

export function useStableCallback<T extends (...a: never[]) => unknown>(fn: T) {
  const ref = useRef(fn)
  useEffect(() => { ref.current = fn })
  return useCallback((...a: Parameters<T>) => ref.current(...a), []) as T
}
