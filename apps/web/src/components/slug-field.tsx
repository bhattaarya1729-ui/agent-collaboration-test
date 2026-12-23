"use client";
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { slugError } from "@/lib/format";
import { Field, Input } from "./ui";

export function SlugField({ value, onChange, error, currentSlug }: {
  value: string; onChange: (v: string) => void; error?: string; currentSlug?: string;
}) {
  const [state, setState] = useState<"idle" | "checking" | "available" | "unavailable">("idle");
  const [reason, setReason] = useState<string | undefined>();
  const seq = useRef(0);

  useEffect(() => {
    const slug = value.trim();
    if (!slug || slugError(slug) || slug === currentSlug) { setState("idle"); return; }
    setState("checking");
    const id = ++seq.current;
    const t = setTimeout(() => {
      api.slugAvailability(slug)
        .then((r) => {
          if (seq.current !== id) return;
          setState(r.available ? "available" : "unavailable");
          setReason(r.reason);
        })
        .catch(() => { if (seq.current === id) setState("idle"); });
    }, 450);
    return () => clearTimeout(t);
  }, [value, currentSlug]);

  const local = value ? slugError(value.trim()) : null;
  const hint =
    state === "checking" ? "Checking availability…"
    : state === "available" ? `✓ /store/${value.trim()} is available`
    : state === "unavailable" ? `That slug is ${reason ?? "unavailable"}. Try another.`
    : "Lowercase letters, numbers and hyphens. This becomes your storefront address.";
  return (
    <Field label="Store slug" htmlFor="slug" error={error ?? local ?? undefined} hint={hint}>
      <Input id="slug" value={value} autoComplete="off" spellCheck={false}
        onChange={(e) => onChange(e.target.value.toLowerCase())}
        aria-invalid={!!(error || local) || state === "unavailable"} />
    </Field>
  );
}
