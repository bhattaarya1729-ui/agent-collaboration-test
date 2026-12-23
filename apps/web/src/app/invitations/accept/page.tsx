"use client";
import { Suspense, useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { AuthCard, useAuth } from "@/components/auth";
import { Alert, Button, Field, Input } from "@/components/ui";
import { api, ApiError, errorMessage } from "@/lib/api";
import { passwordError } from "@/lib/format";

function AcceptForm() {
  const token = useSearchParams().get("token") ?? "";
  const router = useRouter();
  const { setAuth, refresh } = useAuth();
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(token ? null : "This invitation link is missing its token.");
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    // Existing accounts may leave name/password blank (contract: ignored).
    if ((name || password) && passwordError(password)) { setError(passwordError(password)); return; }
    setBusy(true); setError(null);
    try {
      const auth = await api.acceptInvitation({
        token,
        ...(name.trim() ? { name: name.trim() } : {}),
        ...(password ? { password } : {}),
      });
      setAuth(auth);
      await refresh();
      router.replace("/dashboard");
    } catch (err) {
      if (err instanceof ApiError && err.fieldErrors.name) setError("New accounts need a name and a password of at least 10 characters.");
      else if (err instanceof ApiError && err.fieldErrors.password) setError(err.fieldErrors.password);
      else setError(errorMessage(err));
    } finally { setBusy(false); }
  };
  return (
    <AuthCard title="Accept your invitation" subtitle="Join the team. New here? Add your name and choose a password. Already have an account? Just accept.">
      <form onSubmit={submit} noValidate className="space-y-4">
        {error ? <Alert>{error}</Alert> : null}
        <Field label="Your name (new accounts)" htmlFor="name">
          <Input id="name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} disabled={!token} />
        </Field>
        <Field label="Password (new accounts)" htmlFor="password" hint="At least 10 characters.">
          <Input id="password" type="password" autoComplete="new-password" value={password}
            onChange={(e) => setPassword(e.target.value)} disabled={!token} />
        </Field>
        <Button type="submit" loading={busy} disabled={!token} className="w-full">Accept invitation</Button>
      </form>
    </AuthCard>
  );
}
export default function AcceptInvitationPage() {
  return <Suspense><AcceptForm /></Suspense>;
}
