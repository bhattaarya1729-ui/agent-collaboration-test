"use client";
import { useState, type FormEvent } from "react";
import Link from "next/link";
import { AuthCard } from "@/components/auth";
import { Alert, Button, Field, Input } from "@/components/ui";
import { api, errorMessage } from "@/lib/api";
import { emailError } from "@/lib/format";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const em = emailError(email);
    if (em) { setError(em); return; }
    setBusy(true); setError(null);
    try {
      const r = await api.forgotPassword(email.trim());
      setMsg(r.message);
    } catch (err) { setError(errorMessage(err)); } finally { setBusy(false); }
  };
  return (
    <AuthCard title="Reset your password" subtitle="We will email you a reset link if an account exists for that address.">
      {msg ? <Alert tone="success">{msg}</Alert> : (
        <form onSubmit={submit} noValidate className="space-y-4">
          {error ? <Alert>{error}</Alert> : null}
          <Field label="Email" htmlFor="email">
            <Input id="email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Button type="submit" loading={busy} className="w-full">Send reset link</Button>
        </form>
      )}
      <p className="mt-5 text-center text-sm text-ink-soft">
        <Link className="font-semibold text-accent-strong underline decoration-accent/40 underline-offset-4 hover:decoration-accent" href="/login">Back to login</Link>
      </p>
    </AuthCard>
  );
}
