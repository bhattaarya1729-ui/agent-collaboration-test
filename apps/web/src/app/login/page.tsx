"use client";
import { Suspense, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AuthCard, useAuth } from "@/components/auth";
import { Alert, Button, Field, Input } from "@/components/ui";
import { api, ApiError, errorMessage } from "@/lib/api";

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const { setAuth, refresh } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const next = params.get("next");
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      const auth = await api.login({ email: email.trim(), password });
      setAuth(auth);
      await refresh();
      router.replace(next && next.startsWith("/") ? next : "/dashboard");
    } catch (err) {
      setError(err instanceof ApiError && err.status === 401 ? "Invalid email or password." : errorMessage(err));
    } finally { setBusy(false); }
  };
  return (
    <AuthCard title="Welcome back" subtitle="Log in to manage your store.">
      {next ? <div className="mb-4"><Alert tone="warning">Your session expired or you need to log in to continue.</Alert></div> : null}
      <form onSubmit={submit} noValidate className="space-y-4">
        {error ? <Alert>{error}</Alert> : null}
        <Field label="Email" htmlFor="email">
          <Input id="email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </Field>
        <Field label="Password" htmlFor="password">
          <Input id="password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </Field>
        <div className="text-right">
          <Link className="text-sm font-semibold text-accent-strong underline decoration-accent/40 underline-offset-4 hover:decoration-accent" href="/forgot-password">Forgot password?</Link>
        </div>
        <Button type="submit" loading={busy} className="w-full">Log in</Button>
      </form>
      <p className="mt-5 text-center text-sm text-ink-soft">
        New here? <Link className="font-semibold text-accent-strong underline decoration-accent/40 underline-offset-4 hover:decoration-accent" href="/register">Create your store</Link>
      </p>
    </AuthCard>
  );
}
export default function LoginPage() {
  return <Suspense><LoginForm /></Suspense>;
}
