"use client";
import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AuthCard, useAuth } from "@/components/auth";
import { Alert, Button, Field, Input } from "@/components/ui";
import { api, ApiError, errorMessage } from "@/lib/api";
import { emailError, passwordError } from "@/lib/format";

export default function RegisterPage() {
  const router = useRouter();
  const { setAuth } = useAuth();
  const [form, setForm] = useState({ name: "", email: "", password: "", tenantName: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const local: Record<string, string> = {};
    if (!form.name.trim()) local.name = "Enter your name.";
    if (!form.tenantName.trim()) local.tenantName = "Enter your business name.";
    const em = emailError(form.email); if (em) local.email = em;
    const pw = passwordError(form.password); if (pw) local.password = pw;
    setErrors(local);
    if (Object.keys(local).length) return;
    setBusy(true); setFormError(null);
    try {
      const auth = await api.register({ ...form, email: form.email.trim() });
      setAuth(auth);
      router.replace("/onboarding/store");
    } catch (err) {
      if (err instanceof ApiError) setErrors(err.fieldErrors);
      setFormError(
        err instanceof ApiError && err.status === 409
          ? "An account with this email may already exist. Try logging in."
          : errorMessage(err),
      );
    } finally { setBusy(false); }
  };

  return (
    <AuthCard title="Create your account" subtitle="Set up your business, then create your store.">
      <form onSubmit={submit} noValidate className="space-y-4">
        {formError ? <Alert>{formError}</Alert> : null}
        <Field label="Your name" htmlFor="name" error={errors.name}>
          <Input id="name" autoComplete="name" value={form.name} onChange={set("name")} aria-invalid={!!errors.name} />
        </Field>
        <Field label="Business name" htmlFor="tenantName" error={errors.tenantName}>
          <Input id="tenantName" autoComplete="organization" value={form.tenantName} onChange={set("tenantName")} aria-invalid={!!errors.tenantName} />
        </Field>
        <Field label="Email" htmlFor="email" error={errors.email}>
          <Input id="email" type="email" autoComplete="email" value={form.email} onChange={set("email")} aria-invalid={!!errors.email} />
        </Field>
        <Field label="Password" htmlFor="password" error={errors.password} hint="At least 10 characters.">
          <Input id="password" type="password" autoComplete="new-password" value={form.password} onChange={set("password")} aria-invalid={!!errors.password} />
        </Field>
        <Button type="submit" loading={busy} className="w-full">Create account</Button>
      </form>
      <p className="mt-5 text-center text-sm text-ink-soft">
        Already have an account? <Link className="font-semibold text-accent-strong underline decoration-accent/40 underline-offset-4 hover:decoration-accent" href="/login">Log in</Link>
      </p>
    </AuthCard>
  );
}
