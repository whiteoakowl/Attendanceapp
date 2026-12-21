import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import {
  ArrowRight, BarChart3, CalendarX2, Check, ClipboardCheck, IdCard, Mail, Menu, MonitorSmartphone, Phone, ScanLine,
  ShieldCheck, Smartphone, Users, WifiOff, X,
} from 'lucide-react'
import { Brand } from '@/app/layouts/AuthLayout'
import { useAuth } from '@/app/auth'
import { cn } from '@/lib/cn'
import { usePublicPlans } from '@/features/billing/api'
import { IntervalToggle, PlanCards } from '@/features/billing/PlanCards'
import type { Interval } from '@/features/billing/types'
import { Spinner } from '@/design-system'

/** Public marketing site. Every image is a real screenshot of the app (see scripts/marketing-screens.mjs). */
export function HomePage() {
  return (
    <div className="min-h-dvh bg-surface text-ink">
      <Nav />
      <main>
        <Hero />
        <Overview />
        <Features />
        <Demos />
        <Pricing />
        <Faq />
        <Contact />
      </main>
      <Footer />
    </div>
  )
}

const SECTIONS = [['Features', '#features'], ['See it work', '#demos'], ['Pricing', '#pricing'], ['FAQ', '#faq'], ['Contact', '#contact']] as const

function Nav() {
  const { session } = useAuth()
  const [open, setOpen] = useState(false)
  const cta = session ? (
    <Link to="/app" className="btn-primary">Open app <ArrowRight className="size-4" /></Link>
  ) : (
    <>
      <Link to="/login" className="btn-ghost">Log in</Link>
      <Link to="/register" className="btn-primary">Get started</Link>
    </>
  )
  return (
    <header className="sticky top-0 z-40 border-b border-line/70 bg-surface/85 backdrop-blur">
      <nav aria-label="Site" className="mx-auto flex h-14 max-w-6xl items-center gap-6 px-4 sm:px-6">
        <Brand />
        <ul className="hidden items-center gap-5 text-sm font-medium text-ink-2 md:flex">
          {SECTIONS.map(([label, href]) => <li key={href}><a href={href} className="hover:text-ink">{label}</a></li>)}
        </ul>
        <div className="ml-auto hidden items-center gap-2 md:flex">{cta}</div>
        <button className="ml-auto flex size-9 items-center justify-center rounded-control hover:bg-subtle md:hidden" aria-label={open ? 'Close menu' : 'Open menu'} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          {open ? <X className="size-5" /> : <Menu className="size-5" />}
        </button>
      </nav>
      {open && (
        <div className="border-t border-line bg-surface px-4 py-3 md:hidden">
          <ul className="flex flex-col gap-1 text-base font-medium">
            {SECTIONS.map(([label, href]) => <li key={href}><a href={href} onClick={() => setOpen(false)} className="block rounded-control px-2 py-2 hover:bg-subtle">{label}</a></li>)}
          </ul>
          <div className="mt-3 flex gap-2">{cta}</div>
        </div>
      )}
    </header>
  )
}

function Hero() {
  const { session } = useAuth()
  return (
    <section className="relative overflow-hidden">
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-[520px] bg-[radial-gradient(60%_60%_at_50%_0%,rgb(79_70_229/0.12),transparent)]" />
      <div className="relative mx-auto max-w-6xl px-4 pt-14 pb-10 text-center sm:px-6 sm:pt-20">
        <p className="inline-flex items-center gap-1.5 rounded-full border border-accent/20 bg-accent-soft px-3 py-1 text-xs font-semibold text-accent-ink">
          <ScanLine className="size-3.5" /> Attendance for schools, clubs and programs
        </p>
        <h1 className="mx-auto mt-5 max-w-3xl text-4xl leading-[1.1] font-semibold tracking-tight text-balance sm:text-5xl">
          Take attendance in seconds. Keep every record straight.
        </h1>
        <p className="mx-auto mt-4 max-w-2xl text-base leading-relaxed text-muted text-pretty sm:text-lg">
          Rollcall checks members in by ID, barcode, camera or self-service kiosk, keeps class and group attendance in live spreadsheets, collects absence notes from families and turns it all into reports you can print or export.
        </p>
        <div className="mt-7 flex flex-wrap justify-center gap-3">
          <Link to={session ? '/app' : '/register'} className="btn-primary btn-lg">{session ? 'Open app' : 'Get started'} <ArrowRight className="size-4" /></Link>
          <a href="#pricing" className="btn-secondary btn-lg">View pricing</a>
          {!session && <Link to="/login" className="btn-ghost btn-lg">Log in</Link>}
        </div>
        <Shot src="/marketing/dashboard.jpg" alt="The Rollcall dashboard showing today's attendance totals, a 14-day chart and recent check-ins" eager className="mt-12" />
      </div>
    </section>
  )
}

function Overview() {
  const points = [
    { icon: ClipboardCheck, title: 'One record per member, per session', text: 'Every check-in, correction and absence lands in the same history, with who changed what and when.' },
    { icon: Users, title: 'Group and class attendance, kept separate', text: 'Arriving at the building and attending a class are tracked independently, so neither overwrites the other.' },
    { icon: ShieldCheck, title: 'Private by default', text: 'Member data is only visible to your staff. Families use a code-locked absence form that never lists your roster.' },
  ]
  return (
    <section className="border-y border-line bg-canvas">
      <div className="mx-auto grid max-w-6xl gap-10 px-4 py-16 sm:px-6 lg:grid-cols-[1fr_1.15fr] lg:items-center">
        <div>
          <h2 className="text-3xl font-semibold tracking-tight text-balance">Built for the front desk, the classroom and the office</h2>
          <p className="mt-3 text-base leading-relaxed text-muted">Staff check people in from any browser. Teachers mark classes in a spreadsheet that updates live as students scan. Administrators see the whole day at a glance and export what they need.</p>
          <ul className="mt-6 flex flex-col gap-5">
            {points.map((p) => (
              <li key={p.title} className="flex gap-3">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-panel bg-surface text-accent shadow-sm ring-1 ring-line"><p.icon className="size-4.5" /></span>
                <span><span className="block font-semibold text-ink">{p.title}</span><span className="mt-0.5 block text-sm text-muted">{p.text}</span></span>
              </li>
            ))}
          </ul>
        </div>
        <Shot src="/marketing/members.jpg" alt="The member roster listing members with their IDs, grades, classes and guardians" />
      </div>
    </section>
  )
}

const FEATURES = [
  { icon: ScanLine, title: 'Check-in four ways', text: 'Type an ID, use a USB or Bluetooth barcode scanner, scan with the device camera, or let members check themselves in at a kiosk.' },
  { icon: ClipboardCheck, title: 'Live attendance spreadsheets', text: 'One sheet per class and one for the whole group. Click any cell to correct it; every change is kept in the history.' },
  { icon: MonitorSmartphone, title: 'Self-service kiosks', text: 'Design a kiosk screen, pair a tablet with a one-time code and exit with a PIN. Works with on-screen keypad, camera or scanner.' },
  { icon: IdCard, title: 'Name tag designer', text: 'Drag-and-drop badges with names, logos, barcodes and QR codes. Print on Avery sheets with each member’s schedule on the back.' },
  { icon: CalendarX2, title: 'Absence form for families', text: 'A mobile-friendly form locked with an access code you share. Submissions arrive for review, without duplicates.' },
  { icon: BarChart3, title: 'Reports and exports', text: 'Daily, monthly, member and absence reports. Print them or download PDF, Excel and CSV, straight from your records.' },
  { icon: WifiOff, title: 'Honest about connectivity', text: 'If the connection drops, scans are saved on the device and clearly shown as waiting to sync until they are delivered.' },
  { icon: Smartphone, title: 'Install it like an app', text: 'Add Rollcall to the home screen on phones, tablets and computers for a full-screen experience. No app store needed.' },
]

function Features() {
  return (
    <section id="features" className="scroll-mt-16">
      <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
        <SectionHead eyebrow="Features" title="Everything attendance needs, nothing it doesn't" />
        <div className="mt-10 grid gap-px overflow-hidden rounded-modal border border-line bg-line sm:grid-cols-2 lg:grid-cols-4">
          {FEATURES.map((f) => (
            <div key={f.title} className="bg-surface p-5">
              <f.icon className="size-5 text-accent" />
              <h3 className="mt-3 font-semibold text-ink">{f.title}</h3>
              <p className="mt-1 text-sm leading-relaxed text-muted">{f.text}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}

const DEMOS: { id: string; label: string; icon: typeof ScanLine; title: string; text: string; points: string[]; img: string; alt: string; phone?: boolean }[] = [
  {
    id: 'attendance', label: 'Attendance', icon: ClipboardCheck, title: 'Attendance spreadsheets that fill themselves in',
    text: 'Dates appear as members check in. Late arrivals are marked automatically from each class’s start time, and staff can correct any cell.',
    points: ['Week, two-week and month views', 'Bulk-mark selected members', 'Every edit kept with who made it'],
    img: '/marketing/attendance.jpg', alt: 'A class attendance spreadsheet with present, late and absent marks for two weeks',
  },
  {
    id: 'checkin', label: 'Barcode check-in', icon: ScanLine, title: 'Scan a badge and you’re done',
    text: 'USB and Bluetooth scanners work anywhere on the page without clicking a field first. The camera reads printed barcodes and QR codes too.',
    points: ['Instant result with name and status', 'Check-in and check-out modes', 'Duplicate scans recognized, not double-counted'],
    img: '/marketing/checkin.jpg', alt: 'Check-in screen showing a successful scan result and a list of recent scans',
  },
  {
    id: 'kiosk', label: 'Kiosk', icon: MonitorSmartphone, title: 'A self-service kiosk you design',
    text: 'Choose a layout, colors and messages, preview every state, then pair a tablet with a one-time code. Members only see a first name and last initial.',
    points: ['Keypad, camera and scanner input', 'PIN-protected exit', 'Setup guides for Guided Access and kiosk modes'],
    img: '/marketing/kiosk.jpg', alt: 'Kiosk designer with layout and color settings beside a tablet preview of the check-in screen',
  },
  {
    id: 'nametags', label: 'Name tags', icon: IdCard, title: 'Badges with barcodes, printed in minutes',
    text: 'Start from a template or a blank canvas. Fields fill in from your roster, and the back can carry each member’s class schedule for duplex printing.',
    points: ['Avery and custom sizes', 'Barcode and QR elements', 'Alignment test page for your printer'],
    img: '/marketing/nametags.jpg', alt: 'Name tag designer showing a badge with a name, barcode and organization header',
  },
  {
    id: 'absence', label: 'Absence form', icon: CalendarX2, title: 'Absence notes without the phone calls',
    text: 'Share a link and an access code with families. They pick their student by first name and initial, choose a reason and submit. You approve or reject.',
    points: ['Locked with your access code', 'Custom questions', 'Repeat submissions do not create duplicates'],
    img: '/marketing/absence.jpg', alt: 'The absence form on a phone with student, date and reason fields', phone: true,
  },
  {
    id: 'reports', label: 'Reports', icon: BarChart3, title: 'Reports you can hand to anyone',
    text: 'Preview any report on screen, then print it or download PDF, Excel or CSV. Exports are generated from your records and logged.',
    points: ['Daily, monthly and member reports', 'Check-in and check-out logs', 'Class and member rosters'],
    img: '/marketing/reports.jpg', alt: 'Monthly attendance grid for the overall group with totals and attendance rate per member',
  },
]

function Demos() {
  const [active, setActive] = useState(DEMOS[0]!.id)
  const d = DEMOS.find((x) => x.id === active)!
  return (
    <section id="demos" className="scroll-mt-16 border-y border-line bg-canvas">
      <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
        <SectionHead eyebrow="See it work" title="Real screens from the app" sub="Every picture below is a screenshot of Rollcall, not a mock-up." />
        <div role="tablist" aria-label="Product demos" className="mt-8 flex gap-1 overflow-x-auto rounded-full border border-line bg-surface p-1 sm:mx-auto sm:w-fit">
          {DEMOS.map((x) => (
            <button key={x.id} role="tab" id={`demo-tab-${x.id}`} aria-selected={x.id === active} aria-controls={`demo-${x.id}`} onClick={() => setActive(x.id)}
              className={cn('inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-sm font-medium transition-colors', x.id === active ? 'bg-accent text-white' : 'text-ink-2 hover:bg-subtle')}>
              <x.icon className="size-4" />{x.label}
            </button>
          ))}
        </div>
        <div role="tabpanel" id={`demo-${d.id}`} aria-labelledby={`demo-tab-${d.id}`} className="mt-8 grid gap-8 lg:grid-cols-[0.8fr_1.4fr] lg:items-center">
          <div>
            <h3 className="text-2xl font-semibold tracking-tight">{d.title}</h3>
            <p className="mt-2 text-base leading-relaxed text-muted">{d.text}</p>
            <ul className="mt-4 flex flex-col gap-2">
              {d.points.map((p) => <li key={p} className="flex gap-2 text-sm text-ink-2"><Check className="mt-0.5 size-4 shrink-0 text-accent" />{p}</li>)}
            </ul>
          </div>
          {d.phone ? (
            <div className="flex justify-center">
              <div className="w-[260px] rounded-[2.2rem] border-[7px] border-ink bg-ink shadow-modal">
                <img src={d.img} alt={d.alt} width={390} height={780} loading="lazy" className="block rounded-[1.7rem]" />
              </div>
            </div>
          ) : <Shot src={d.img} alt={d.alt} />}
        </div>
      </div>
    </section>
  )
}

function Pricing() {
  const plans = usePublicPlans()
  const [interval, setBillingInterval] = useState<Interval>('monthly')
  const { session } = useAuth()
  const list = plans.data?.plans ?? []
  return (
    <section id="pricing" className="scroll-mt-16">
      <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
        <SectionHead eyebrow="Pricing" title="Simple plans for every size of program"
          sub={plans.data && plans.data.default_trial_days > 0 ? `Every new organization starts with a ${plans.data.default_trial_days}-day free trial once approved. No card needed to start.` : undefined} />
        {plans.isLoading ? <div className="mt-10 flex justify-center"><Spinner /></div> : plans.error ? (
          <p className="mt-10 text-center text-sm text-muted">Pricing could not be loaded. Please refresh the page.</p>
        ) : !list.length ? (
          <p className="mt-10 text-center text-sm text-muted">Plans are being finalized. <a href="#contact" className="font-medium text-accent hover:underline">Contact us</a> for pricing.</p>
        ) : (
          <>
            <div className="mt-8 flex justify-center"><IntervalToggle value={interval} onChange={setBillingInterval} plans={list} /></div>
            <div className="mx-auto mt-8 max-w-5xl">
              <PlanCards plans={list} interval={interval} action={(p) => (
                <Link to={session ? '/app/settings/billing' : '/register'} className={cn('w-full justify-center', p.is_featured ? 'btn-primary' : 'btn-secondary')}>
                  {session ? 'Choose in billing' : p.trial_days > 0 ? 'Start free trial' : 'Get started'}
                </Link>
              )} />
            </div>
            <p className="mt-6 text-center text-xs text-muted">Prices in {list[0]!.currency}. Payments are processed securely by Square. Cancel any time; your data stays available to view and export.</p>
          </>
        )}
      </div>
    </section>
  )
}

const FAQS: [string, ReactNode][] = [
  ['How do we get started?', 'Register your organization and verify your email. Our team reviews each new organization and lets you know by text message when it is approved (if you opted in). Your free trial starts at approval.'],
  ['What equipment do we need?', 'Any modern browser works. For barcode check-in, any USB or Bluetooth scanner that types like a keyboard works without setup, or use the camera on a phone, tablet or laptop.'],
  ['Can the kiosk stop people from leaving the app?', 'A website cannot lock a device on its own. Rollcall’s kiosk runs full-screen with a PIN-protected exit, and our setup guide shows how to use the device’s own lock-down features (Guided Access on iPad, screen pinning on Android, kiosk mode on Chromebooks and Windows) to keep it there.'],
  ['What happens if the internet goes down?', 'Scans taken at the check-in screen or a kiosk are saved on that device and shown as waiting to sync, then sent automatically when the connection returns. Nothing is silently dropped, and the screen always says when it is offline.'],
  ['Is there a mobile app?', 'Rollcall is a web app you can install to the home screen of phones, tablets and computers, where it opens full-screen like an app. It is not distributed through the App Store or Google Play.'],
  ['Who can see our members’ information?', 'Only staff you invite, with the role you give them. The family absence form is locked with your access code and only shows a first name and last initial when searching.'],
  ['What happens if we cancel or a payment fails?', 'After a failed payment you keep full access during a grace period while you update your card. If a subscription ends, your organization becomes read-only: everything stays available to view and export, but new attendance cannot be recorded until you subscribe again.'],
  ['Can we import our existing roster?', 'Yes. Upload a CSV or Excel file, match the columns, and review changes before anything is saved. Existing members are never overwritten without your confirmation.'],
]

function Faq() {
  return (
    <section id="faq" className="scroll-mt-16 border-t border-line bg-canvas">
      <div className="mx-auto max-w-3xl px-4 py-16 sm:px-6">
        <SectionHead eyebrow="FAQ" title="Questions, answered" />
        <div className="mt-8 divide-y divide-line rounded-modal border border-line bg-surface">
          {FAQS.map(([q, a]) => (
            <details key={q} className="group px-5 py-4 [&_summary::-webkit-details-marker]:hidden">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-semibold text-ink">
                {q}<span aria-hidden className="text-lg leading-none text-faint transition-transform group-open:rotate-45">+</span>
              </summary>
              <p className="mt-2 text-sm leading-relaxed text-muted">{a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  )
}

function Contact() {
  const { data } = usePublicPlans()
  const { session } = useAuth()
  return (
    <section id="contact" className="scroll-mt-16">
      <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
        <div className="grid gap-8 overflow-hidden rounded-modal bg-ink px-6 py-10 text-white sm:px-10 lg:grid-cols-[1.3fr_1fr] lg:items-center">
          <div>
            <h2 className="text-3xl font-semibold tracking-tight text-balance">Ready when your doors open</h2>
            <p className="mt-2 text-base text-white/70">Set up your roster, print badges and start checking people in today.</p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Link to={session ? '/app' : '/register'} className="btn-lg inline-flex items-center gap-2 rounded-control bg-white px-4 font-medium text-ink hover:bg-white/90">{session ? 'Open app' : 'Get started'} <ArrowRight className="size-4" /></Link>
              <a href="#pricing" className="btn-lg inline-flex items-center rounded-control border border-white/25 px-4 font-medium text-white hover:bg-white/10">View pricing</a>
            </div>
          </div>
          <div className="rounded-panel bg-white/5 p-5 ring-1 ring-white/10">
            <h3 className="font-semibold">Talk to us</h3>
            {data?.support_email || data?.support_phone ? (
              <ul className="mt-3 flex flex-col gap-2 text-sm">
                {data.support_email && <li><a href={`mailto:${data.support_email}`} className="inline-flex items-center gap-2 text-white/85 hover:text-white"><Mail className="size-4" />{data.support_email}</a></li>}
                {data.support_phone && <li><a href={`tel:${data.support_phone.replace(/[^\d+]/g, '')}`} className="inline-flex items-center gap-2 text-white/85 hover:text-white"><Phone className="size-4" />{data.support_phone}</a></li>}
              </ul>
            ) : <p className="mt-2 text-sm text-white/70">Questions about plans or setup? Register your organization and our team will reach out during approval.</p>}
          </div>
        </div>
      </div>
    </section>
  )
}

function Footer() {
  return (
    <footer className="border-t border-line">
      <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-8 text-sm text-muted sm:flex-row sm:items-center sm:px-6">
        <Brand />
        <nav aria-label="Legal" className="flex flex-wrap gap-x-5 gap-y-1 sm:ml-auto">
          <Link to="/terms" className="hover:text-ink">Terms of Service</Link>
          <Link to="/privacy" className="hover:text-ink">Privacy Policy</Link>
          <Link to="/login" className="hover:text-ink">Log in</Link>
          <Link to="/register" className="hover:text-ink">Get started</Link>
        </nav>
        <p>© {new Date().getFullYear()} Rollcall</p>
      </div>
    </footer>
  )
}

function SectionHead({ eyebrow, title, sub }: { eyebrow: string; title: string; sub?: string }) {
  return (
    <div className="mx-auto max-w-2xl text-center">
      <p className="text-xs font-semibold tracking-wider text-accent uppercase">{eyebrow}</p>
      <h2 className="mt-2 text-3xl font-semibold tracking-tight text-balance">{title}</h2>
      {sub && <p className="mt-2 text-base text-muted">{sub}</p>}
    </div>
  )
}

/** A screenshot in a light browser frame. */
function Shot({ src, alt, eager, className }: { src: string; alt: string; eager?: boolean; className?: string }) {
  return (
    <figure className={cn('overflow-hidden rounded-modal border border-line bg-surface shadow-modal', className)}>
      <div aria-hidden className="flex h-7 items-center gap-1.5 border-b border-line bg-subtle px-3">
        <span className="size-2.5 rounded-full bg-line-strong" /><span className="size-2.5 rounded-full bg-line-strong" /><span className="size-2.5 rounded-full bg-line-strong" />
      </div>
      <img src={src} alt={alt} width={2040} height={1230} loading={eager ? 'eager' : 'lazy'} fetchPriority={eager ? 'high' : undefined} className="block h-auto w-full" />
    </figure>
  )
}
