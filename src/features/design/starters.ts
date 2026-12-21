import { makeElement, type DesignElement, type TemplateData } from './model'

/** Built-in starting points. Using one copies it into the organization's own designs. */
export interface Starter extends TemplateData { id: string; description: string }

const t = (w: number, h: number, extra: Partial<DesignElement> & { type: DesignElement['type'] }) => makeElement(extra.type, w, h, extra)

function classic(): Starter {
  const w = 3.375, h = 2.333
  return {
    id: 'classic', name: 'Classic name tag', category: 'General', description: 'Colored header, big first name, last name and barcode.',
    width_in: w, height_in: h, back_mode: 'schedule', back: null,
    front: { background: '#ffffff', elements: [
      t(w, h, { type: 'rect', x: 0, y: 0, w, h: 0.5, fill: '#4f46e5', strokeWidth: 0, cornerRadius: 0, name: 'Header band' }),
      t(w, h, { type: 'text', x: 0.15, y: 0.08, w: w - 0.3, h: 0.34, text: '{{organization}}', fontSize: 11, bold: true, fill: '#ffffff', uppercase: true, letterSpacing: 1 }),
      t(w, h, { type: 'text', x: 0.15, y: 0.62, w: w - 0.3, h: 0.6, text: '{{display_name}}', fontSize: 34, bold: true, fill: '#0f172a' }),
      t(w, h, { type: 'text', x: 0.15, y: 1.2, w: w - 0.3, h: 0.3, text: '{{last_name}}', fontSize: 14, fill: '#475569' }),
      t(w, h, { type: 'barcode', x: 0.79, y: 1.6, w: 1.8, h: 0.6 }),
    ] },
  }
}

function school(): Starter {
  const w = 3.5, h = 2.25
  return {
    id: 'school', name: 'Student ID badge', category: 'School', description: 'Logo, name, grade and a scannable barcode.',
    width_in: w, height_in: h, back_mode: 'schedule', back: null,
    front: { background: '#f8fafc', elements: [
      t(w, h, { type: 'rect', x: 0, y: 0, w: 0.18, h, fill: '#0ea5e9', strokeWidth: 0, cornerRadius: 0, name: 'Side stripe' }),
      t(w, h, { type: 'logo', x: 0.35, y: 0.2, w: 0.6, h: 0.6 }),
      t(w, h, { type: 'text', x: 1.05, y: 0.25, w: 2.3, h: 0.5, text: '{{organization}}', fontSize: 10, bold: true, fill: '#0369a1', align: 'left' }),
      t(w, h, { type: 'text', x: 0.35, y: 0.9, w: 3, h: 0.5, text: '{{full_name}}', fontSize: 24, bold: true, fill: '#0f172a', align: 'left' }),
      t(w, h, { type: 'text', x: 0.35, y: 1.38, w: 1.4, h: 0.25, text: 'Grade {{grade}}', fontSize: 10, fill: '#475569', align: 'left' }),
      t(w, h, { type: 'barcode', x: 1.6, y: 1.45, w: 1.75, h: 0.62 }),
    ] },
  }
}

function conference(): Starter {
  const w = 4, h = 3
  return {
    id: 'conference', name: 'Event badge', category: 'Conference', description: 'Large name, affiliation line and QR code.',
    width_in: w, height_in: h, back_mode: 'none', back: null,
    front: { background: '#ffffff', elements: [
      t(w, h, { type: 'rect', x: 0, y: h - 0.45, w, h: 0.45, fill: '#111827', strokeWidth: 0, cornerRadius: 0, name: 'Footer band' }),
      t(w, h, { type: 'text', x: 0.25, y: 0.25, w: 3.5, h: 0.3, text: '{{organization}}', fontSize: 11, fill: '#6b7280', uppercase: true, letterSpacing: 1.5 }),
      t(w, h, { type: 'text', x: 0.25, y: 0.7, w: 3.5, h: 0.8, text: '{{display_name}}', fontSize: 44, bold: true, fill: '#111827' }),
      t(w, h, { type: 'text', x: 0.25, y: 1.5, w: 3.5, h: 0.35, text: '{{last_name}}', fontSize: 18, fill: '#374151' }),
      t(w, h, { type: 'qrcode', x: 1.6, y: 1.85, w: 0.65, h: 0.65 }),
      t(w, h, { type: 'text', x: 0.25, y: h - 0.4, w: 3.5, h: 0.35, text: 'ATTENDEE', fontSize: 12, bold: true, fill: '#ffffff', letterSpacing: 3 }),
    ] },
  }
}

function camp(): Starter {
  const w = 3.375, h = 2.333
  return {
    id: 'camp', name: 'Camp name tag', category: 'Camp', description: 'Friendly rounded shapes and the camper’s group.',
    width_in: w, height_in: h, back_mode: 'schedule', back: null,
    front: { background: '#fefce8', elements: [
      t(w, h, { type: 'ellipse', x: -0.5, y: -0.6, w: 1.6, h: 1.4, fill: '#fde047', strokeWidth: 0, name: 'Sun' }),
      t(w, h, { type: 'ellipse', x: 2.6, y: 1.7, w: 1.2, h: 1, fill: '#86efac', strokeWidth: 0, name: 'Bush' }),
      t(w, h, { type: 'text', x: 0.2, y: 0.55, w: w - 0.4, h: 0.7, text: '{{display_name}}', fontSize: 36, bold: true, fill: '#14532d', fontFamily: 'Trebuchet MS' }),
      t(w, h, { type: 'text', x: 0.2, y: 1.25, w: w - 0.4, h: 0.3, text: '{{classes}}', fontSize: 11, fill: '#166534', fontFamily: 'Trebuchet MS' }),
      t(w, h, { type: 'text', x: 0.2, y: 1.85, w: 2.2, h: 0.3, text: '{{organization}}', fontSize: 9, fill: '#3f6212', align: 'left', fontFamily: 'Trebuchet MS' }),
    ] },
  }
}

function church(): Starter {
  const w = 3.375, h = 2.333
  return {
    id: 'church', name: 'Children’s check-in tag', category: 'Church', description: 'Name, guardian and security code for pickup.',
    width_in: w, height_in: h, back_mode: 'none', back: null,
    front: { background: '#ffffff', elements: [
      t(w, h, { type: 'rect', x: 0.1, y: 0.1, w: w - 0.2, h: h - 0.2, fill: '#ffffff', stroke: '#7c3aed', strokeWidth: 2, cornerRadius: 0.15, name: 'Border' }),
      t(w, h, { type: 'text', x: 0.25, y: 0.25, w: w - 0.5, h: 0.6, text: '{{display_name}}', fontSize: 30, bold: true, fill: '#4c1d95' }),
      t(w, h, { type: 'text', x: 0.25, y: 0.85, w: w - 0.5, h: 0.3, text: 'Parent: {{guardian_name}}', fontSize: 10, fill: '#475569' }),
      t(w, h, { type: 'text', x: 0.25, y: 1.2, w: w - 0.5, h: 0.25, text: '{{date}}', fontSize: 9, fill: '#64748b' }),
      t(w, h, { type: 'barcode', x: 0.79, y: 1.5, w: 1.8, h: 0.6 }),
    ] },
  }
}

function sports(): Starter {
  const w = 2.125, h = 3.375
  return {
    id: 'sports', name: 'Team ID card (portrait)', category: 'Sports', description: 'Vertical card with team color block.',
    width_in: w, height_in: h, back_mode: 'schedule', back: null,
    front: { background: '#ffffff', elements: [
      t(w, h, { type: 'rect', x: 0, y: 0, w, h: 1.3, fill: '#dc2626', strokeWidth: 0, cornerRadius: 0, name: 'Team color' }),
      t(w, h, { type: 'logo', x: 0.66, y: 0.2, w: 0.8, h: 0.8 }),
      t(w, h, { type: 'text', x: 0.1, y: 1.45, w: w - 0.2, h: 0.45, text: '{{display_name}}', fontSize: 22, bold: true, fill: '#111827' }),
      t(w, h, { type: 'text', x: 0.1, y: 1.9, w: w - 0.2, h: 0.3, text: '{{last_name}}', fontSize: 13, fill: '#374151' }),
      t(w, h, { type: 'qrcode', x: 0.66, y: 2.35, w: 0.8, h: 0.8 }),
    ] },
  }
}

function blank(w: number, h: number): Starter {
  return { id: 'blank', name: 'Blank design', category: 'General', description: 'Start from an empty canvas.', width_in: w, height_in: h, back_mode: 'none', back: null, front: { background: '#ffffff', elements: [] } }
}

export const STARTERS: Starter[] = [classic(), school(), conference(), camp(), church(), sports()]
export const blankStarter = blank
export const STARTER_CATEGORIES = ['All', ...new Set(STARTERS.map((s) => s.category))]
