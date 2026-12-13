import { useId, type ButtonHTMLAttributes, type InputHTMLAttributes, type SelectHTMLAttributes, type TextareaHTMLAttributes, type ReactNode, type Ref } from 'react'
import { LoaderCircle } from 'lucide-react'
import type { Size, Tone } from './tokens'
import s from './ui.module.css'

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> { variant?: 'primary' | 'secondary' | 'ghost' | 'danger'; size?: Size; loading?: boolean }
export function Button({ variant = 'primary', size = 'md', loading = false, disabled, children, className = '', type = 'button', ...props }: ButtonProps) {
  return <button {...props} type={type} className={`${s.button} ${className}`} data-variant={variant} data-size={size} disabled={disabled || loading} aria-busy={loading || undefined}>{loading && <LoaderCircle className={s.spin} size={16} aria-hidden="true" />}{children}</button>
}
export interface IconButtonProps extends Omit<ButtonProps, 'children'> { label: string; children: ReactNode }
export function IconButton({ label, children, className = '', ...props }: IconButtonProps) { return <Button {...props} aria-label={label} className={`${s.iconButton} ${className}`}>{children}</Button> }

interface FieldProps { label: string; hint?: string; error?: string }
function Field({ label, hint, error, id, children }: FieldProps & { id: string; children: ReactNode }) {
  return <div className={s.field}><label htmlFor={id}>{label}</label>{children}{(error || hint) && <span id={`${id}-description`} className={error ? s.errorText : s.muted}>{error || hint}</span>}</div>
}
function description(id: string, hint?: string, error?: string, external?: string) { return [external, (hint || error) ? `${id}-description` : undefined].filter(Boolean).join(' ') || undefined }
export interface InputProps extends InputHTMLAttributes<HTMLInputElement>, FieldProps { ref?: Ref<HTMLInputElement> }
export function Input({ label, hint, error, id: provided, className = '', 'aria-describedby': described, ...props }: InputProps) {
  const generated = useId(); const id = provided || generated
  return <Field {...{ label, hint, error, id }}><input {...props} id={id} className={`${s.control} ${className}`} aria-invalid={error ? true : props['aria-invalid']} aria-describedby={description(id, hint, error, described)} /></Field>
}
export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement>, FieldProps { ref?: Ref<HTMLTextAreaElement> }
export function Textarea({ label, hint, error, id: provided, className = '', 'aria-describedby': described, ...props }: TextareaProps) {
  const generated = useId(); const id = provided || generated
  return <Field {...{ label, hint, error, id }}><textarea rows={4} {...props} id={id} className={`${s.control} ${className}`} aria-invalid={error ? true : props['aria-invalid']} aria-describedby={description(id, hint, error, described)} /></Field>
}
export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement>, FieldProps { ref?: Ref<HTMLSelectElement> }
export function Select({ label, hint, error, id: provided, className = '', 'aria-describedby': described, children, ...props }: SelectProps) {
  const generated = useId(); const id = provided || generated
  return <Field {...{ label, hint, error, id }}><select {...props} id={id} className={`${s.control} ${className}`} aria-invalid={error ? true : props['aria-invalid']} aria-describedby={description(id, hint, error, described)}>{children}</select></Field>
}
export type CheckboxProps = Omit<InputProps, 'type'>
export function Checkbox({ label, hint, error, id: provided, className = '', ...props }: CheckboxProps) {
  const generated = useId(); const id = provided || generated
  return <div className={s.field}><label className={s.choice} htmlFor={id}><input {...props} id={id} type="checkbox" className={className} aria-invalid={!!error} aria-describedby={description(id, hint, error, props['aria-describedby'])} /><span>{label}</span></label>{(error || hint) && <span id={`${id}-description`} className={error ? s.errorText : s.muted}>{error || hint}</span>}</div>
}
export type SwitchProps = Omit<CheckboxProps, 'role'>
export function Switch(props: SwitchProps) { return <div className={s.switch}><Checkbox {...props} role="switch" /></div> }
export interface RadioGroupProps extends FieldProps { name: string; options: { value: string; label: string; disabled?: boolean }[]; value?: string; defaultValue?: string; disabled?: boolean; onValueChange?: (value: string) => void }
export function RadioGroup({ label, name, options, value, defaultValue, disabled, error, hint, onValueChange }: RadioGroupProps) {
  const id = useId()
  return <fieldset className={s.radioGroup} disabled={disabled} aria-invalid={!!error} aria-describedby={description(id, hint, error)}><legend>{label}</legend>{options.map(option => <label className={s.choice} key={option.value}><input type="radio" name={name} value={option.value} checked={value === undefined ? undefined : value === option.value} defaultChecked={value === undefined ? defaultValue === option.value : undefined} disabled={option.disabled} onChange={() => onValueChange?.(option.value)} />{option.label}</label>)}{(hint || error) && <span id={`${id}-description`} className={error ? s.errorText : s.muted}>{error || hint}</span>}</fieldset>
}
export function Badge({ children, tone = 'neutral' }: { children: ReactNode; tone?: Tone }) { return <span className={s.badge} data-tone={tone}>{children}</span> }
