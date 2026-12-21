/** Spreadsheet import/export helpers. XLSX code is loaded on demand. */

export interface ParsedSheet { headers: string[]; rows: string[][] }

const MAX_BYTES = 10 * 1024 * 1024

export async function parseSpreadsheet(file: File): Promise<ParsedSheet> {
  if (file.size > MAX_BYTES) throw new Error('File is larger than 10 MB.')
  const name = file.name.toLowerCase()
  let table: string[][]
  if (name.endsWith('.csv') || name.endsWith('.txt') || file.type === 'text/csv') {
    const Papa = (await import('papaparse')).default
    const text = await file.text()
    const res = Papa.parse<string[]>(text.replace(/^\uFEFF/, ''), { skipEmptyLines: 'greedy' })
    if (res.errors.length && !res.data.length) throw new Error(`Could not read CSV: ${res.errors[0]!.message}`)
    table = res.data.map((r) => r.map((c) => String(c ?? '').trim()))
  } else if (name.endsWith('.xlsx')) {
    const { readSheet } = await import('read-excel-file/browser')
    const data = await readSheet(file)
    table = data.map((r) => r.map((c) => (c === null || c === undefined ? '' : c instanceof Date ? c.toISOString().slice(0, 10) : String(c).trim())))
  } else {
    throw new Error('Use a .csv or .xlsx file.')
  }
  table = table.filter((r) => r.some((c) => c !== ''))
  if (table.length < 2) throw new Error('The file needs a header row and at least one data row.')
  const width = Math.max(...table.map((r) => r.length))
  const headers = table[0]!.map((h, i) => h || `Column ${i + 1}`)
  while (headers.length < width) headers.push(`Column ${headers.length + 1}`)
  return { headers, rows: table.slice(1).map((r) => Array.from({ length: width }, (_, i) => r[i] ?? '')) }
}

export function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob)
  const a = Object.assign(document.createElement('a'), { href: url, download: fileName })
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export type CellValue = string | number | boolean | Date | null | undefined

/** Prevents spreadsheet formula injection when values are opened in Excel/Sheets. */
export function safeCell(v: CellValue): CellValue {
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(v)) return `'${v}`
  return v
}

export function toCsv(rows: CellValue[][]): string {
  const esc = (v: CellValue) => {
    const s = v instanceof Date ? v.toISOString() : v === null || v === undefined ? '' : String(safeCell(v))
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  return '\uFEFF' + rows.map((r) => r.map(esc).join(',')).join('\r\n')
}

export function exportCsv(rows: CellValue[][], fileName: string) {
  downloadBlob(new Blob([toCsv(rows)], { type: 'text/csv;charset=utf-8' }), fileName)
}

export async function exportXlsx(rows: CellValue[][], fileName: string, sheet = 'Sheet1', widths?: number[]) {
  const writeXlsxFile = (await import('write-excel-file/browser')).default
  const data = rows.map((r, i) => r.map((v) => (v === null || v === undefined ? null : i === 0 ? { value: String(v), fontWeight: 'bold' as const } : safeCell(v))))
  const blob = await writeXlsxFile(data as never, { sheet: sheet.slice(0, 31), columns: widths?.map((width) => ({ width })), stickyRowsCount: 1 } as never).toBlob()
  downloadBlob(blob, fileName)
}
