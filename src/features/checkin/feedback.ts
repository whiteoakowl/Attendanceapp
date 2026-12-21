let ctx: AudioContext | null = null
const SOUND_KEY = 'rc.scanSound'
export const soundEnabled = () => localStorage.getItem(SOUND_KEY) !== '0'
export const setSoundEnabled = (on: boolean) => localStorage.setItem(SOUND_KEY, on ? '1' : '0')

/** Short confirmation tone + vibration. Kind: success, warning (duplicate/late), error. */
export function feedback(kind: 'success' | 'warning' | 'error') {
  if (navigator.vibrate) navigator.vibrate(kind === 'success' ? 40 : [60, 40, 60])
  if (!soundEnabled()) return
  try {
    ctx ??= new AudioContext()
    const tones = { success: [880], warning: [660, 660], error: [220, 180] }[kind]
    tones.forEach((f, i) => {
      const o = ctx!.createOscillator(), g = ctx!.createGain()
      const t = ctx!.currentTime + i * 0.14
      o.frequency.value = f; o.type = 'sine'
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.2, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12)
      o.connect(g).connect(ctx!.destination); o.start(t); o.stop(t + 0.13)
    })
  } catch { /* audio unavailable */ }
}
