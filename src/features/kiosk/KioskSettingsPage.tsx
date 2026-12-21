import { useState } from 'react'
import { Link } from 'react-router'
import { ChevronDown } from 'lucide-react'
import { cn } from '@/lib/cn'
import { Alert, PageHeader, Panel, PanelHeader } from '@/design-system'
import { kioskUrl } from './api'

interface Guide { key: string; title: string; device: string; steps: string[]; note?: string }

const GUIDES: Guide[] = [
  {
    key: 'ipad', title: 'iPad or iPhone — Guided Access', device: 'iPadOS / iOS',
    steps: [
      'Open Settings → Accessibility → Guided Access and turn it on.',
      'Tap Passcode Settings → Set Guided Access Passcode. Use a different code from the kiosk exit PIN.',
      `In Safari, open ${'{url}'} and pair the device. Tap Share → Add to Home Screen if you want an app icon.`,
      'Open the kiosk, tap Start kiosk, then triple-click the top (or Home) button and tap Start.',
      'Optional: in Guided Access Options turn off the Sleep/Wake button and set Display Auto-Lock to Never in Settings → Display & Brightness.',
      'To leave: triple-click the top button, enter the Guided Access passcode, tap End.',
    ],
    note: 'Safari on iPad and iPhone does not support the full-screen web API, so the address bar may stay visible. Guided Access is what keeps people inside the kiosk.',
  },
  {
    key: 'android', title: 'Android tablet — App pinning', device: 'Android 9+',
    steps: [
      'Open Settings → Security (or Security & privacy → More security settings) → App pinning and turn it on, including “Ask for PIN before unpinning”.',
      `In Chrome, open ${'{url}'} and pair the device. Use ⋮ → Add to Home screen or Install app for a full-screen icon.`,
      'Open the kiosk and tap Start kiosk.',
      'Open Recent apps, tap the kiosk app icon at the top of its card and choose Pin.',
      'To leave: hold Back and Overview (or swipe up and hold), then enter the device PIN.',
    ],
    note: 'For fleets, a mobile device management (MDM) tool with a single-app or “lock task” kiosk mode gives stronger lock-down.',
  },
  {
    key: 'chromeos', title: 'Chromebook — managed kiosk', device: 'ChromeOS (managed by Google Admin)',
    steps: [
      'In the Google Admin console, go to Devices → Chrome → Apps & extensions → Kiosks.',
      `Add the kiosk as a web app with the URL ${'{url}'}.`,
      'Set it to auto-launch on the enrolled Chromebook.',
      'Pair the device once with a pairing code. The pairing is stored in the kiosk app’s browser storage.',
    ],
    note: 'Unmanaged Chromebooks can use full screen (Start kiosk) but cannot be locked to one app.',
  },
  {
    key: 'windows', title: 'Windows — Assigned Access with Microsoft Edge', device: 'Windows 10/11 Pro, Enterprise or Education',
    steps: [
      'Create a local standard user for the kiosk.',
      'Open Settings → Accounts → Other users → Set up a kiosk (Assigned Access).',
      'Choose Microsoft Edge, then “As a digital sign or interactive display”, and enter the kiosk URL.',
      'Sign in as the kiosk user once and pair the device with a pairing code.',
    ],
    note: 'Edge’s public-browsing kiosk mode clears storage between sessions and would lose the pairing. Use the digital sign or interactive display option.',
  },
  {
    key: 'mac', title: 'Mac or any computer — full screen only', device: 'Any desktop browser',
    steps: [
      `Open ${'{url}'}, pair the device and tap Start kiosk to go full screen.`,
      'Set the computer to never sleep and to sign in automatically to a dedicated user.',
      'Staff exit with the gear in the bottom-left corner (press and hold), then the exit PIN.',
    ],
    note: 'A browser in full screen can still be left with keyboard shortcuts (Esc, ⌘Tab, Alt+Tab). Use an operating-system kiosk feature where you need a real lock.',
  },
]

export function KioskSettingsPage() {
  const [open, setOpen] = useState<string | null>('ipad')
  const url = kioskUrl()
  return (
    <>
      <PageHeader title="Kiosk setup" description="Lock-down guides for each device type, hardware tips, and what the kiosk does and does not protect." />
      <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="flex flex-col gap-3">
          <Alert tone="info" title="What a web kiosk can and cannot do">
            The kiosk goes full screen where the browser allows it, hides all app navigation, resets after a period of inactivity and asks for an exit PIN.
            <b> A website cannot lock the device or stop someone from closing the browser.</b> For unattended kiosks, also turn on the device’s own lock-down
            feature below.
          </Alert>
          <Panel>
            {GUIDES.map((g) => (
              <section key={g.key} className="border-b border-line last:border-0">
                <button type="button" aria-expanded={open === g.key} onClick={() => setOpen(open === g.key ? null : g.key)}
                  className="flex w-full items-center justify-between gap-2 px-4 py-2.5 text-left">
                  <span><span className="block text-sm font-semibold">{g.title}</span><span className="block text-xs text-muted">{g.device}</span></span>
                  <ChevronDown className={cn('size-4 text-muted transition-transform', open === g.key && 'rotate-180')} />
                </button>
                {open === g.key && (
                  <div className="px-4 pb-3">
                    <ol className="list-decimal space-y-1 pl-5 text-sm">
                      {g.steps.map((s, i) => <li key={i}>{s.replace('{url}', url)}</li>)}
                    </ol>
                    {g.note && <p className="mt-2 text-xs text-muted">{g.note}</p>}
                  </div>
                )}
              </section>
            ))}
          </Panel>
        </div>
        <div className="flex flex-col gap-3">
          <Panel>
            <PanelHeader title="Getting a device ready" />
            <ol className="list-decimal space-y-1.5 px-4 pb-4 pl-9 text-sm">
              <li>Create and design a kiosk in <Link className="text-accent hover:underline" to="/app/kiosk">Kiosk Dashboard</Link>.</li>
              <li>Set an exit PIN in the designer (Exit PIN tab).</li>
              <li>Choose <b>Pair a device</b> and enter the code at <span className="font-mono text-xs">{url}</span> on the device.</li>
              <li>Tap <b>Start kiosk</b>, then turn on the device lock-down feature.</li>
            </ol>
          </Panel>
          <Panel>
            <PanelHeader title="Barcode scanners" />
            <ul className="list-disc space-y-1.5 px-4 pb-4 pl-9 text-sm">
              <li>USB and Bluetooth scanners work in keyboard (HID) mode. No driver is needed.</li>
              <li>Configure the scanner to send <b>Enter</b> after each code. This is the factory default on most scanners.</li>
              <li>Badges printed from the Name Tag Designer use Code 128 barcodes or QR codes, which every common scanner reads.</li>
              <li>Camera scanning needs HTTPS and camera permission. On iPad and iPhone, use Safari.</li>
            </ul>
          </Panel>
          <Panel>
            <PanelHeader title="Privacy and offline" />
            <ul className="list-disc space-y-1.5 px-4 pb-4 pl-9 text-sm">
              <li>Kiosks never download the member list. After a scan they show only the name format you choose.</li>
              <li>Devices hold a random token, and only its hash is stored. Unpair a lost device in Kiosk Dashboard to stop it immediately.</li>
              <li>If the internet drops, scans are saved on the device with an on-screen “Offline” banner and are sent automatically when it is back. Times are kept from the original scan, up to 24 hours.</li>
            </ul>
          </Panel>
        </div>
      </div>
    </>
  )
}
