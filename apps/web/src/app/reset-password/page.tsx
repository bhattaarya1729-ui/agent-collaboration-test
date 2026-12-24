"use client";
import { Suspense, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AuthCard } from "@/components/auth";
import { Alert, Button, Field, Input } from "@/components/ui";
import { api, errorMessage } from "@/lib/api";
import { passwordError } from "@/lib/format";

function ResetForm() {
  const token = useSearchParams().get("token") ?? "";
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(token ? null : "This reset link is missing its token. Request a new one.");
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const pw = passwordError(password);
    if (pw) { setError(pw); return; }
    setBusy(true); setError(null);
    try {
      await api.resetPassword(token, password);
      router.replace("/login");
    } catch (err) { setError(errorMessage(err)); } finally { setBusy(false); }
  };
  return (
    <AuthCard title="Choose a new password" subtitle="Resetting signs you out everywhere.">
      <form onSubmit={submit} noValidate className="space-y-4">
        {error ? <Alert>{error}</Alert> : null}
        <Field label="New password" htmlFor="password" hint="At least 10 characters.">
          <Input id="password" type="password" autoComplete="new-password" value={password}
            onChange={(e) => setPassword(e.target.value)} disabled={!token} />
        </Field>
        <Button type="submit" loading={busy} disabled={!token} className="w-full">Reset password</Button>
      </form>
      <p className="mt-5 text-center text-sm text-ink-soft">
        <Link className="font-semibold text-accent-strong underline decoration-accent/40 underline-offset-4 hover:decoration-accent" href="/forgot-password">Request a new link</Link>
      </p>
    </AuthCard>
  );
}
export default function ResetPasswordPage() {
  return <Suspense><ResetForm /></Suspense>;
}
