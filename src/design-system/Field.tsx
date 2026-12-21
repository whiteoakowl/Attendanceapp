import { forwardRef, useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes, cloneElement, isValidElement, type ReactElement } from 'react'
import { ChevronDown } from 'lucide-react'
import { cn } from '@/lib/cn'

const control =
  'w-full rounded-control border border-line bg-surface text-base text-ink transition-colors ' +
  'hover:border-line-strong focus:border-accent focus:outline-none focus:ring-3 focus:ring-accent/15 ' +
  'disabled:bg-subtle disabled:text-muted aria-[invalid=true]:border-danger aria-[invalid=true]:focus:ring-danger/15'

type InputProps = InputHTMLAttributes<HTMLInputElement> & { inputSize?: 'sm' | 'md' | 'lg'; leading?: ReactNode }

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input({ className, inputSize = 'md', leading, ...rest }, ref) {
  const h = { sm: 'h-7 text-sm', md: 'h-8', lg: 'h-10' }[inputSize]
  if (leading) {
    return (
      <div className="relative">
        <span className="pointer-events-none absolute inset-y-0 left-2.5 flex items-center text-faint">{leading}</span>
        <input ref={ref} className={cn(control, h, 'pl-8 pr-2.5', className)} {...rest} />
      </div>
    )
  }
  return <input ref={ref} className={cn(control, h, 'px-2.5', className)} {...rest} />
})

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, ...rest }, ref) {
  return <textarea ref={ref} className={cn(control, 'min-h-20 px-2.5 py-1.5', className)} {...rest} />
})

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement> & { inputSize?: 'sm' | 'md' | 'lg' }>(
  function Select({ className, inputSize = 'md', children, ...rest }, ref) {
    const h = { sm: 'h-7 text-sm', md: 'h-8', lg: 'h-10' }[inputSize]
    return (
      <div className="relative">
        <select ref={ref} className={cn(control, h, 'appearance-none pl-2.5 pr-8', className)} {...rest}>
          {children}
        </select>
        <ChevronDown className="pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2 text-faint" />
      </div>
    )
  },
)

export const Checkbox = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { label: ReactNode }>(
  function Checkbox({ label, className, id, ...rest }, ref) {
    const auto = useId()
    const cid = id ?? auto
    return (
      <label htmlFor={cid} className={cn('flex items-start gap-2 text-sm text-ink-2', className)}>
        <input ref={ref} id={cid} type="checkbox" className="mt-0.5 size-4 shrink-0 rounded border-line-strong accent-accent" {...rest} />
        <span>{label}</span>
      </label>
    )
  },
)

interface FieldProps {
  label: ReactNode
  error?: string
  hint?: ReactNode
  required?: boolean
  className?: string
  children: ReactElement<Record<string, unknown>>
}

/** Label + control + error/hint, with ids and aria wired automatically. */
export function Field({ label, error, hint, required, className, children }: FieldProps) {
  const id = useId()
  const describedBy = error ? `${id}-err` : hint ? `${id}-hint` : undefined
  const child = isValidElement(children)
    ? cloneElement(children, { id, 'aria-invalid': error ? true : undefined, 'aria-describedby': describedBy })
    : children
  return (
    <div className={cn('flex flex-col gap-1', className)}>
      <label htmlFor={id} className="text-sm font-medium text-ink-2">
        {label}
        {required && <span aria-hidden className="ml-0.5 text-danger">*</span>}
      </label>
      {child}
      {error ? (
        <p id={`${id}-err`} className="text-xs text-danger">{error}</p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-xs text-muted">{hint}</p>
      ) : null}
    </div>
  )
}
