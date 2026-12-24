"use client";
import Link from "next/link";
import { cloneElement, isValidElement, useEffect, useId, useRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";

const btnBase =
  "inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-55 min-h-11";
const btnVariants = {
  primary: "bg-accent text-white hover:bg-accent-strong shadow-sm",
  secondary: "bg-surface text-ink border border-line hover:bg-accent-soft",
  danger: "bg-danger text-white hover:opacity-90",
  ghost: "text-ink-soft hover:bg-accent-soft hover:text-ink",
};
export function Button({
  variant = "primary", loading, children, ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof btnVariants; loading?: boolean }) {
  return (
    <button className={`${btnBase} ${btnVariants[variant]}`} disabled={loading || props.disabled} aria-busy={loading || undefined} {...props}>
      {loading ? <span aria-hidden className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" /> : null}
      {children}
    </button>
  );
}
export function ButtonLink({ href, variant = "primary", children }: { href: string; variant?: keyof typeof btnVariants; children: ReactNode }) {
  return <Link href={href} className={`${btnBase} ${btnVariants[variant]}`}>{children}</Link>;
}

export function Field({ label, error, hint, children, htmlFor }: {
  label: string; error?: string; hint?: string; children: ReactNode; htmlFor: string;
}) {
  const describedBy = error ? `${htmlFor}-error` : hint ? `${htmlFor}-hint` : undefined;
  const control = isValidElement(children)
    ? cloneElement(children as React.ReactElement<Record<string, unknown>>, {
        "aria-describedby": describedBy,
        ...(error ? { "aria-invalid": true } : {}),
      })
    : children;
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="block text-sm font-medium">{label}</label>
      {control}
      {hint && !error ? <p id={`${htmlFor}-hint`} className="text-xs text-ink-soft">{hint}</p> : null}
      {error ? <p id={`${htmlFor}-error`} role="alert" className="text-sm font-medium text-danger">{error}</p> : null}
    </div>
  );
}
const inputCls =
  "w-full rounded-lg border border-line bg-surface px-3.5 py-2.5 text-base text-ink placeholder:text-ink-soft/60 min-h-11 aria-[invalid=true]:border-danger";
export function Input(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={inputCls} {...props} />;
}
export function Textarea(props: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={inputCls} rows={4} {...props} />;
}
export function Select(props: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={inputCls} {...props} />;
}

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <section className={`rounded-[var(--radius-card)] border border-line bg-surface p-5 shadow-[0_1px_2px_oklch(0.22_0.03_260/0.05)] ${className}`}>{children}</section>;
}
export function Badge({ tone, children }: { tone: "success" | "neutral" | "warning" | "danger"; children: ReactNode }) {
  const tones = {
    success: "bg-success-soft text-success",
    neutral: "bg-accent-soft text-ink-soft",
    warning: "bg-warning-soft text-warning",
    danger: "bg-danger-soft text-danger",
  };
  return <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${tones[tone]}`}>{children}</span>;
}
export function Alert({ tone = "danger", children }: { tone?: "danger" | "success" | "warning"; children: ReactNode }) {
  const tones = { danger: "bg-danger-soft text-danger", success: "bg-success-soft text-success", warning: "bg-warning-soft text-warning" };
  return <div role={tone === "danger" ? "alert" : "status"} className={`rounded-lg px-4 py-3 text-sm font-medium ${tones[tone]}`}>{children}</div>;
}
export function EmptyState({ title, body, action }: { title: string; body: string; action?: ReactNode }) {
  return (
    <div className="rounded-[var(--radius-card)] border border-dashed border-line bg-surface px-6 py-12 text-center">
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="mx-auto mt-2 max-w-md text-sm text-ink-soft">{body}</p>
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}
export function LoadingRows({ rows = 4, label = "Loading" }: { rows?: number; label?: string }) {
  return (
    <div role="status" aria-label={label} className="space-y-3">
      {Array.from({ length: rows }).map((_, i) => <div key={i} className="skeleton h-14 w-full" />)}
    </div>
  );
}
export function Pagination({ page, totalPages, onPage }: { page: number; totalPages: number; onPage: (p: number) => void }) {
  if (totalPages <= 1) return null;
  return (
    <nav aria-label="Pagination" className="mt-6 flex items-center justify-between">
      <Button variant="secondary" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</Button>
      <span className="text-sm text-ink-soft">Page {page} of {totalPages}</span>
      <Button variant="secondary" disabled={page >= totalPages} onClick={() => onPage(page + 1)}>Next</Button>
    </nav>
  );
}
export function ConfirmDialog({ open, title, body, confirmLabel, busy, onCancel, onConfirm }: {
  open: boolean; title: string; body: string; confirmLabel: string; busy?: boolean;
  onCancel: () => void; onConfirm: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open ]);
  return (
    <dialog ref={ref} onCancel={onCancel} aria-labelledby={titleId}
      className="w-[min(92vw,26rem)] rounded-[var(--radius-card)] border border-line bg-surface p-0 text-ink shadow-xl backdrop:bg-ink/40">
      <div className="p-6">
        <h2 id={titleId} className="text-lg font-semibold">{title}</h2>
        <p className="mt-2 text-sm text-ink-soft">{body}</p>
        <div className="mt-6 flex justify-end gap-3">
          <Button variant="secondary" onClick={onCancel} autoFocus>Cancel</Button>
          <Button variant="danger" loading={busy} onClick={onConfirm}>{confirmLabel}</Button>
        </div>
      </div>
    </dialog>
  );
}
export function Logo({ dark = false }: { dark?: boolean }) {
  return (
    <span className={`inline-flex items-center gap-2 font-bold tracking-tight ${dark ? "text-white" : "text-ink"}`}>
      <span aria-hidden className="grid h-8 w-8 place-items-center rounded-lg bg-accent text-white">S</span>
      Shopfront
    </span>
  );
}
