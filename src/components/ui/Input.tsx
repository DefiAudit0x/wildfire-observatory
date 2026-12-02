import { useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { cn } from "../../lib/cn";
export interface FieldProps { label: string; error?: string; description?: string; loading?: boolean; wrapperClassName?: string }
type ControlProps = InputHTMLAttributes<HTMLInputElement> | TextareaHTMLAttributes<HTMLTextAreaElement> | SelectHTMLAttributes<HTMLSelectElement>;
function useField(props: FieldProps & ControlProps) {
  const generatedId = useId();
  const id = props.id ?? generatedId;
  const describedBy = [props["aria-describedby"], props.description ? `${id}-description` : null, props.error ? `${id}-error` : null].filter(Boolean).join(" ") || undefined;
  return { id, "aria-describedby": describedBy, "aria-invalid": props.error ? true : props["aria-invalid"], "aria-busy": props.loading || undefined };
}
function Field({ label, error, description, wrapperClassName, id, dir, children }: FieldProps & { id: string; dir?: string; children: ReactNode }) {
  return <div dir={dir} className={cn("grid gap-2 text-start text-label text-foreground", wrapperClassName)}><label htmlFor={id} className="font-normal">{label}</label>{children}{description && <p id={`${id}-description`} className="text-muted">{description}</p>}{error && <p id={`${id}-error`} className="text-danger-text">{error}</p>}</div>;
}
export type InputProps = InputHTMLAttributes<HTMLInputElement> & FieldProps;
export function Input({ label, error, description, loading, wrapperClassName, className, ...props }: InputProps) {
  const field = useField({ ...props, label, error, description, loading });
  return <Field {...{ label, error, description, wrapperClassName }} dir={props.dir} id={field.id}><input {...props} {...field} disabled={props.disabled || loading} className={cn("ui-control ui-focus", className)} /></Field>;
}
export type TextareaProps = TextareaHTMLAttributes<HTMLTextAreaElement> & FieldProps;
export function Textarea({ label, error, description, loading, wrapperClassName, className, ...props }: TextareaProps) {
  const field = useField({ ...props, label, error, description, loading });
  return <Field {...{ label, error, description, wrapperClassName }} dir={props.dir} id={field.id}><textarea rows={4} {...props} {...field} disabled={props.disabled || loading} className={cn("ui-control ui-focus", className)} /></Field>;
}
export type SelectProps = SelectHTMLAttributes<HTMLSelectElement> & FieldProps;
export function Select({ label, error, description, loading, wrapperClassName, className, children, ...props }: SelectProps) {
  const field = useField({ ...props, label, error, description, loading });
  return <Field {...{ label, error, description, wrapperClassName }} dir={props.dir} id={field.id}><select {...props} {...field} disabled={props.disabled || loading} className={cn("ui-control ui-focus", className)}>{children}</select></Field>;
}
