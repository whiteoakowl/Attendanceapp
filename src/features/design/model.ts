/** Name tag design documents. All geometry is in inches; font sizes in points. */

export type ElementType = 'text' | 'rect' | 'ellipse' | 'line' | 'image' | 'logo' | 'barcode' | 'qrcode' | 'schedule'
interface Base { id: string; type: ElementType; name?: string; x: number; y: number; w: number; h: number; rotation: number; opacity: number; locked?: boolean; hidden?: boolean }
export interface TextEl extends Base {
  type: 'text'
  text: string
  fontFamily: string
  fontSize: number
  bold?: boolean
  italic?: boolean
  underline?: boolean
  uppercase?: boolean
  fill: string
  align: 'left' | 'center' | 'right'
  verticalAlign: 'top' | 'middle' | 'bottom'
  lineHeight: number
  letterSpacing: number
  autoFit: boolean
}
export interface ShapeEl extends Base { type: 'rect' | 'ellipse'; fill: string; stroke: string; strokeWidth: number; cornerRadius?: number }
export interface LineEl extends Base { type: 'line'; stroke: string; strokeWidth: number; dash?: boolean }
export interface ImageEl extends Base { type: 'image' | 'logo'; src?: string; fit: 'contain' | 'cover' }
export interface CodeEl extends Base { type: 'barcode' | 'qrcode'; value: string; showText: boolean; color: string }
export interface ScheduleEl extends Base { type: 'schedule'; title: string; fontSize: number; fill: string; accent: string; fontFamily: string }
export type DesignElement = TextEl | ShapeEl | LineEl | ImageEl | CodeEl | ScheduleEl
export interface DesignDoc { background: string; elements: DesignElement[] }
export type BackMode = 'none' | 'design' | 'schedule'

export interface TemplateData { name: string; category: string; width_in: number; height_in: number; front: DesignDoc; back: DesignDoc | null; back_mode: BackMode }

// ------------------------------------------------------------------ merge data
export interface MergeClass { name: string; meeting_days: number[]; start_time: string | null; end_time: string | null; location: string | null; teacher: string | null }
export interface MergeStudent {
  first_name: string; last_name: string; preferred_name: string | null; student_code: string; barcode_value: string | null
  grade: string | null; guardian_name: string | null; classes: MergeClass[]
}
export interface MergeContext { student: MergeStudent; orgName: string; logoUrl: string | null; date?: string }

export const MERGE_FIELDS: { key: string; label: string }[] = [
  { key: 'display_name', label: 'Display name (preferred or first)' },
  { key: 'first_name', label: 'First name' },
  { key: 'last_name', label: 'Last name' },
  { key: 'full_name', label: 'Full name' },
  { key: 'preferred_name', label: 'Preferred name' },
  { key: 'student_id', label: 'Student ID' },
  { key: 'barcode', label: 'Barcode value' },
  { key: 'grade', label: 'Grade' },
  { key: 'guardian_name', label: 'Parent/guardian' },
  { key: 'classes', label: 'Class list' },
  { key: 'organization', label: 'Organization name' },
  { key: 'date', label: 'Today’s date' },
]

export const SAMPLE_STUDENT: MergeStudent = {
  first_name: 'Alexandra', last_name: 'Johnson', preferred_name: 'Alex', student_code: '204518', barcode_value: '204518', grade: '5',
  guardian_name: 'Maria Johnson',
  classes: [
    { name: 'Robotics Club', meeting_days: [1, 3], start_time: '15:30', end_time: '16:30', location: 'Room 12', teacher: 'Mr. Patel' },
    { name: 'Choir', meeting_days: [2, 4], start_time: '08:00', end_time: '08:45', location: 'Music Hall', teacher: 'Ms. Lee' },
  ],
}

export function mergeValues(ctx: MergeContext): Record<string, string> {
  const s = ctx.student
  return {
    display_name: s.preferred_name || s.first_name,
    first_name: s.first_name,
    last_name: s.last_name,
    full_name: `${s.preferred_name || s.first_name} ${s.last_name}`,
    preferred_name: s.preferred_name ?? '',
    student_id: s.student_code,
    barcode: s.barcode_value || s.student_code,
    grade: s.grade ?? '',
    guardian_name: s.guardian_name ?? '',
    classes: s.classes.map((c) => c.name).join(', '),
    organization: ctx.orgName,
    date: ctx.date ?? new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }),
  }
}

/** Replaces {{field}} tokens. Unknown fields are left visible so mistakes show up in the preview. */
export function fillMerge(text: string, values: Record<string, string>) {
  return text.replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (m, k: string) => (k in values ? values[k]! : m))
}

const DAY = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
export function formatClock(t: string | null) {
  if (!t) return ''
  const [h, m] = t.split(':').map(Number)
  return `${((h! + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h! < 12 ? 'AM' : 'PM'}`
}
export function scheduleLines(classes: MergeClass[]) {
  return [...classes].sort((a, b) => (a.meeting_days[0] ?? 9) - (b.meeting_days[0] ?? 9) || (a.start_time ?? '').localeCompare(b.start_time ?? '')).map((c) => ({
    when: [c.meeting_days.length ? c.meeting_days.map((d) => DAY[d]).join('/') : '', c.start_time ? `${formatClock(c.start_time)}${c.end_time ? `–${formatClock(c.end_time)}` : ''}` : ''].filter(Boolean).join(' '),
    name: c.name,
    where: [c.location, c.teacher].filter(Boolean).join(' · '),
  }))
}

// ------------------------------------------------------------------ element factories
let n = 0
export const newId = () => `e${Date.now().toString(36)}${(n++).toString(36)}`

export function makeElement(type: ElementType, w: number, h: number, extra: Partial<DesignElement> = {}): DesignElement {
  const base = { id: newId(), rotation: 0, opacity: 1 }
  const box = (bw: number, bh: number) => ({ w: Math.min(bw, w * 0.9), h: Math.min(bh, h * 0.9), x: (w - Math.min(bw, w * 0.9)) / 2, y: (h - Math.min(bh, h * 0.9)) / 2 })
  const el: DesignElement = (() => {
    switch (type) {
      case 'text': return { ...base, ...box(w * 0.8, 0.5), type, text: 'Text', fontFamily: 'Inter', fontSize: 18, fill: '#0f172a', align: 'center', verticalAlign: 'middle', lineHeight: 1.1, letterSpacing: 0, autoFit: true }
      case 'rect': return { ...base, ...box(1, 0.6), type, fill: '#e0e7ff', stroke: '#4f46e5', strokeWidth: 0, cornerRadius: 0.05 }
      case 'ellipse': return { ...base, ...box(0.8, 0.8), type, fill: '#fef3c7', stroke: '#d97706', strokeWidth: 0 }
      case 'line': return { ...base, ...box(w * 0.7, 0.05), type, stroke: '#0f172a', strokeWidth: 1.5 }
      case 'image': return { ...base, ...box(1, 1), type, fit: 'contain' }
      case 'logo': return { ...base, ...box(0.7, 0.7), type, fit: 'contain' }
      case 'barcode': return { ...base, ...box(1.8, 0.55), type, value: '{{barcode}}', showText: true, color: '#000000' }
      case 'qrcode': return { ...base, ...box(0.8, 0.8), type, value: '{{barcode}}', showText: false, color: '#000000' }
      case 'schedule': return { ...base, ...box(w * 0.88, h * 0.7), type, title: 'My schedule', fontSize: 8, fill: '#0f172a', accent: '#4f46e5', fontFamily: 'Inter' }
    }
  })()
  return { ...el, ...extra } as DesignElement
}

export const FONTS = ['Inter', 'Arial', 'Helvetica', 'Georgia', 'Times New Roman', 'Verdana', 'Trebuchet MS', 'Courier New', 'Impact']

export const ELEMENT_LABEL: Record<ElementType, string> = {
  text: 'Text', rect: 'Rectangle', ellipse: 'Ellipse', line: 'Line', image: 'Image', logo: 'Logo', barcode: 'Barcode', qrcode: 'QR code', schedule: 'Schedule',
}
export const elementLabel = (e: DesignElement) => e.name || (e.type === 'text' ? (e as TextEl).text.slice(0, 24) || 'Text' : ELEMENT_LABEL[e.type])

// ------------------------------------------------------------------ sizes and sheets
export interface TagSize { id: string; label: string; w: number; h: number }
export const TAG_SIZES: TagSize[] = [
  { id: 'avery-5395', label: 'Avery 5395 adhesive badge · 3⅜ × 2⅓ in', w: 3.375, h: 2.333 },
  { id: 'avery-5392', label: 'Avery 5392 insert badge · 4 × 3 in', w: 4, h: 3 },
  { id: 'avery-5390', label: 'Avery 5390 insert badge · 3½ × 2¼ in', w: 3.5, h: 2.25 },
  { id: 'cr80', label: 'ID card (CR80) · 3⅜ × 2⅛ in', w: 3.375, h: 2.125 },
  { id: 'cr80-portrait', label: 'ID card portrait · 2⅛ × 3⅜ in', w: 2.125, h: 3.375 },
  { id: 'lanyard-4x6', label: 'Lanyard badge · 4 × 6 in', w: 4, h: 6 },
  { id: 'label-4x2', label: 'Shipping label · 4 × 2 in', w: 4, h: 2 },
]

export interface SheetLayout { id: string; label: string; pageW: number; pageH: number; cols: number; rows: number; marginLeft: number; marginTop: number; gapX: number; gapY: number; tagW: number; tagH: number }
export const SHEETS: SheetLayout[] = [
  { id: 'avery-5395', label: 'Avery 5395 / 8395 (8 per sheet)', pageW: 8.5, pageH: 11, cols: 2, rows: 4, marginLeft: 0.6875, marginTop: 0.5938, gapX: 0.375, gapY: 0.1667, tagW: 3.375, tagH: 2.333 },
  { id: 'avery-5392', label: 'Avery 5392 / 74536 (6 per sheet)', pageW: 8.5, pageH: 11, cols: 2, rows: 3, marginLeft: 0.25, marginTop: 1, gapX: 0, gapY: 0, tagW: 4, tagH: 3 },
  { id: 'avery-5390', label: 'Avery 5390 / 74459 (8 per sheet)', pageW: 8.5, pageH: 11, cols: 2, rows: 4, marginLeft: 0.75, marginTop: 1, gapX: 0, gapY: 0, tagW: 3.5, tagH: 2.25 },
  { id: 'cards-10', label: 'Business-card sheet, 10 per page (Avery 8371)', pageW: 8.5, pageH: 11, cols: 2, rows: 5, marginLeft: 0.75, marginTop: 0.5, gapX: 0, gapY: 0, tagW: 3.5, tagH: 2 },
  { id: 'single', label: 'One per page (badge or card printer)', pageW: 0, pageH: 0, cols: 1, rows: 1, marginLeft: 0, marginTop: 0, gapX: 0, gapY: 0, tagW: 0, tagH: 0 },
  { id: 'custom', label: 'Custom grid on Letter paper', pageW: 8.5, pageH: 11, cols: 2, rows: 4, marginLeft: 0.5, marginTop: 0.5, gapX: 0.25, gapY: 0.25, tagW: 3.375, tagH: 2.333 },
]

export interface Slot { x: number; y: number; w: number; h: number }
/** Positions of each tag on a sheet (inches from the top-left of the page). */
export function frontSlots(l: SheetLayout): Slot[] {
  const out: Slot[] = []
  for (let r = 0; r < l.rows; r++) for (let c = 0; c < l.cols; c++)
    out.push({ x: l.marginLeft + c * (l.tagW + l.gapX), y: l.marginTop + r * (l.tagH + l.gapY), w: l.tagW, h: l.tagH })
  return out
}

/**
 * Where to print the back of each front slot so it lands behind it when the sheet is printed duplex.
 * Long-edge flip (book style) mirrors horizontally; short-edge flip (notepad style) mirrors vertically.
 * The printer keeps the back upright in both cases, so content itself is not rotated.
 */
export function backSlots(l: SheetLayout, flip: 'long' | 'short', offset = { x: 0, y: 0 }): Slot[] {
  return frontSlots(l).map((s) => ({
    w: s.w, h: s.h,
    x: (flip === 'long' ? l.pageW - s.x - s.w : s.x) + offset.x,
    y: (flip === 'short' ? l.pageH - s.y - s.h : s.y) + offset.y,
  }))
}

/** True when the tags fit on the page (with 1/100 in tolerance). */
export function layoutFits(l: SheetLayout) {
  const right = l.marginLeft + l.cols * l.tagW + (l.cols - 1) * l.gapX
  const bottom = l.marginTop + l.rows * l.tagH + (l.rows - 1) * l.gapY
  return right <= l.pageW + 0.01 && bottom <= l.pageH + 0.01
}

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
export const round3 = (v: number) => Math.round(v * 1000) / 1000
