"use client";
import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AuthCard } from "@/components/auth";
import { Alert, ButtonLink, LoadingRows } from "@/components/ui";
import { api, errorMessage } from "@/lib/api";

function Verify() {
  const [state, setState] = useState<"loading" | "ok" | "error">("loading");
  const [msg, setMsg] = useState("");
  const ran = useRef(false);
  useEffect(() => {
    if (ran.current) return;
    ran.current = true;
    const token = new URLSearchParams(window.location.search).get("token") ?? "";
    if (!token) { setState("error"); setMsg("This verification link is missing its token."); return; }
    api.verifyEmail(token)
      .then(() => setState("ok"))
      .catch((err) => { setState("error"); setMsg(errorMessage(err)); });
  }, []);
  return (
    <AuthCard title="Verify your email" subtitle="One moment while we confirm your address.">
      {state === "loading" ? <LoadingRows rows={2} label="Verifying email" /> : null}
      {state === "ok" ? (
        <div className="space-y-4">
          <Alert tone="success">Your email is verified.</Alert>
          <ButtonLink href="/dashboard">Go to dashboard</ButtonLink>
        </div>
      ) : null}
      {state === "error" ? (
        <div className="space-y-4">
          <Alert>{msg}</Alert>
          <p className="text-sm text-ink-soft">
            Log in and use “Resend verification email” in the banner, or{" "}
            <Link className="font-semibold text-accent-strong underline decoration-accent/40 underline-offset-4 hover:decoration-accent" href="/login">go to login</Link>.
          </p>
        </div>
      ) : null}
    </AuthCard>
  );
}
export default function VerifyEmailPage() {
  return <Suspense><Verify /></Suspense>;
}
