/** Code 128 barcode as an SVG string (vector, prints crisply). Loaded on demand. */
export async function barcodeSvg(value: string, opts: { height?: number; includeText?: boolean } = {}): Promise<string> {
  const { toSVG } = await import('bwip-js')
  return toSVG({ bcid: 'code128', text: value, height: opts.height ?? 10, includetext: opts.includeText ?? true, textxalign: 'center', textsize: 9, paddingwidth: 2, paddingheight: 1 })
}
