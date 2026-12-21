import type { CellValue } from '@/lib/files'
import { downloadBlob } from '@/lib/files'

export interface PdfReport {
  title: string
  subtitle: string[]
  organization: string
  table: CellValue[][]
  landscape?: boolean
  /** Attendance status of a body cell, for colored cells (monthly grid, status columns). */
  statusAt?: (row: number, col: number) => string | null
  align?: ('left' | 'right' | 'center')[]
  fileName: string
}

const FILL: Record<string, [number, number, number]> = {
  present: [220, 252, 231], late: [254, 243, 199], absent: [254, 226, 226], not_checked_in: [241, 245, 249],
}

/** Builds a US Letter PDF table with header, page numbers and generated time. jsPDF loads on demand. */
export async function buildPdf(r: PdfReport): Promise<Blob> {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')])
  const doc = new jsPDF({ orientation: r.landscape ? 'landscape' : 'portrait', unit: 'pt', format: 'letter' })
  const W = doc.internal.pageSize.getWidth()
  const H = doc.internal.pageSize.getHeight()
  const M = 36
  const [head, ...body] = r.table
  const cols = head?.length ?? 0
  // Wide tables (monthly grid) get a smaller font so every column fits.
  const fontSize = cols > 30 ? 6 : cols > 14 ? 7 : 8
  const text = (v: CellValue) => (v === null || v === undefined ? '' : v instanceof Date ? v.toLocaleString() : String(v))

  doc.setFont('helvetica', 'bold'); doc.setFontSize(13)
  doc.text(r.title, M, M + 4, { maxWidth: W - 2 * M })
  doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.setTextColor(100)
  const sub = [r.organization, ...r.subtitle].filter(Boolean)
  sub.forEach((line, i) => doc.text(line, M, M + 20 + i * 11, { maxWidth: W - 2 * M }))
  doc.setTextColor(0)
  const startY = M + 28 + sub.length * 11

  autoTable(doc, {
    head: [head?.map(text) ?? []],
    body: body.map((row) => row.map(text)),
    startY,
    margin: { left: M, right: M, top: M, bottom: M },
    theme: 'grid',
    styles: { font: 'helvetica', fontSize, cellPadding: cols > 30 ? 1.5 : 3, lineColor: [226, 232, 240], lineWidth: 0.4, overflow: 'linebreak', valign: 'middle' },
    headStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: 'bold' },
    columnStyles: Object.fromEntries((r.align ?? []).map((a, i) => [i, { halign: a }])),
    didParseCell: (data) => {
      if (data.section !== 'body' || !r.statusAt) return
      const st = r.statusAt(data.row.index, data.column.index)
      if (st && FILL[st]) data.cell.styles.fillColor = FILL[st]
    },
    didDrawPage: () => {
      doc.setFontSize(7.5); doc.setTextColor(120)
      const page = doc.getCurrentPageInfo().pageNumber
      doc.text(`Generated ${new Date().toLocaleString()}`, M, H - 18)
      doc.text(`Page ${page}`, W - M, H - 18, { align: 'right' })
      doc.setTextColor(0)
    },
  })
  if (body.length === 0) {
    doc.setFontSize(9); doc.setTextColor(100)
    doc.text('No records match these filters.', M, startY + 36)
  }
  return doc.output('blob')
}

export async function exportPdf(r: PdfReport) {
  downloadBlob(await buildPdf(r), r.fileName)
}
