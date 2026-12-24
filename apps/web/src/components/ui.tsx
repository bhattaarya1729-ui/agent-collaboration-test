"use client";
import Link from "next/link";
import { cloneElement, isValidElement, useEffect, useId, useRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";

const btnBase =
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl px-5 py-2.5 text-sm font-semibold transition duration-200 disabled:cursor-not-allowed disabled:opacity-55 min-h-11 active:translate-y-px";
const btnVariants = {
  primary: "bg-brand text-white shadow-[0_10px_24px_-10px_oklch(0.43_0.2_290/0.7)] hover:shadow-[0_14px_30px_-10px_oklch(0.43_0.2_290/0.8)] hover:-translate-y-px",
  secondary: "bg-surface text-ink border border-line shadow-sm hover:border-accent/50 hover:bg-accent-soft",
  danger: "bg-danger text-white shadow-sm hover:opacity-90",
  ghost: "text-ink-soft hover:bg-accent-soft hover:text-ink",
};
export function Button({
  variant = "primary", loading, children, className = "", ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof btnVariants; loading?: boolean }) {
  return (
    <button className={`${btnBase} ${btnVariants[variant]} ${className}`} disabled={loading || props.disabled} aria-busy={loading || undefined} {...props}>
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
      <label htmlFor={htmlFor} className="block text-sm font-semibold">{label}</label>
      {control}
      {hint && !error ? <p id={`${htmlFor}-hint`} className="text-xs text-ink-soft">{hint}</p> : null}
      {error ? <p id={`${htmlFor}-error`} role="alert" className="text-sm font-medium text-danger">{error}</p> : null}
    </div>
  );
}
const inputCls =
  "w-full rounded-xl border border-line bg-surface px-4 py-2.5 text-base text-ink shadow-[inset_0_1px_2px_oklch(0.21_0.045_285/0.04)] transition placeholder:text-ink-soft/60 min-h-11 hover:border-accent/40 focus:border-accent focus:outline-none focus:ring-4 focus:ring-accent/15 aria-[invalid=true]:border-danger aria-[invalid=true]:ring-danger/10";
export function Input({ className = "", ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={`${inputCls} ${className}`} {...props} />;
}
export function Textarea({ className = "", ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={`${inputCls} ${className}`} rows={4} {...props} />;
}
export function Select({ className = "", ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={`${inputCls} ${className}`} {...props} />;
}

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <section className={`rounded-[var(--radius-card)] border border-line/80 bg-surface p-5 shadow-[var(--shadow-card)] ${className}`}>{children}</section>;
}
export function Badge({ tone, children }: { tone: "success" | "neutral" | "warning" | "danger"; children: ReactNode }) {
  const tones = {
    success: "bg-success-soft text-success ring-success/25",
    neutral: "bg-accent-soft text-accent-strong ring-accent/20",
    warning: "bg-warning-soft text-warning ring-warning/25",
    danger: "bg-danger-soft text-danger ring-danger/25",
  };
  return <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${tones[tone]}`}><span aria-hidden className="h-1.5 w-1.5 rounded-full bg-current" />{children}</span>;
}
export function Alert({ tone = "danger", children }: { tone?: "danger" | "success" | "warning"; children: ReactNode }) {
  const tones = { danger: "bg-danger-soft text-danger ring-danger/25", success: "bg-success-soft text-success ring-success/25", warning: "bg-warning-soft text-warning ring-warning/30" };
  return <div role={tone === "danger" ? "alert" : "status"} className={`rounded-2xl px-4 py-3 text-sm font-medium ring-1 ring-inset ${tones[tone]}`}>{children}</div>;
}
export function EmptyState({ title, body, action }: { title: string; body: string; action?: ReactNode }) {
  return (
    <div className="rounded-[var(--radius-card)] border border-dashed border-accent/30 bg-gradient-to-b from-accent-soft/60 to-surface px-6 py-12 text-center">
      <div aria-hidden className="mx-auto mb-4 grid h-12 w-12 place-items-center rounded-2xl bg-brand text-white shadow-[0_10px_24px_-10px_oklch(0.43_0.2_290/0.7)]">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.2 2.2M16.2 16.2l2.2 2.2M18.4 5.6l-2.2 2.2M7.8 16.2l-2.2 2.2"/></svg>
      </div>
      <h2 className="text-lg font-bold">{title}</h2>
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
      className="w-[min(92vw,26rem)] rounded-[1.5rem] border border-line bg-surface p-0 text-ink shadow-[var(--shadow-lift)] backdrop:bg-ink/50 backdrop:backdrop-blur-sm">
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
    <span className={`inline-flex items-center gap-2.5 font-display text-lg font-extrabold tracking-tight ${dark ? "text-white" : "text-ink"}`}>
      <span aria-hidden className="bg-brand grid h-9 w-9 place-items-center rounded-xl text-white shadow-[0_10px_24px_-10px_oklch(0.43_0.2_290/0.8)]">
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 8h15l-1.5 9h-12z"/><path d="M6 8L5 3H2"/><circle cx="9" cy="20" r="1.6"/><circle cx="17" cy="20" r="1.6"/></svg>
      </span>
      <span>Shop<span className={dark ? "text-gradient" : "text-gradient-ink"}>front</span></span>
    </span>
  );
}
