"use client";
import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { MerchantShell, useAuth } from "@/components/auth";
import { SlugField } from "@/components/slug-field";
import { Alert, Button, Card, Field, Input, Select, Textarea } from "@/components/ui";
import { api, ApiError, errorMessage } from "@/lib/api";
import { deriveSlug } from "@/lib/format";
import type { Status } from "@/lib/types";

function Onboarding() {
  const router = useRouter();
  const { auth, store, storeChecked, setStore } = useAuth();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const [description, setDescription] = useState("");
  const [status, setStatus] = useState<Status>("DRAFT");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { if (storeChecked && store) router.replace("/dashboard"); }, [storeChecked, store, router]);
  const staffBlocked = auth?.role === "STAFF";

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) { setErrors({ name: "Enter your store name." }); return; }
    setBusy(true); setFormError(null); setErrors({});
    try {
      const { store: created } = await api.createStore({
        name: name.trim(),
        ...(slug.trim() ? { slug: slug.trim() } : {}),
        ...(description.trim() ? { description: description.trim() } : {}),
        status,
      });
      setStore(created);
      router.replace("/dashboard");
    } catch (err) {
      if (err instanceof ApiError) setErrors(err.fieldErrors);
      setFormError(errorMessage(err));
    } finally { setBusy(false); }
  };

  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="text-3xl font-bold tracking-tight">Create your store</h1>
      <p className="mt-2 text-ink-soft">Name it, pick its address, and start adding products. You can change these later.</p>
      <Card className="mt-6">
        {staffBlocked ? (
          <Alert tone="warning">Your role (STAFF) cannot create a store. Ask the store owner or an admin to finish setup.</Alert>
        ) : (
          <form onSubmit={submit} noValidate className="space-y-4">
            {formError ? <Alert>{formError}</Alert> : null}
            <Field label="Store name" htmlFor="store-name" error={errors.name}>
              <Input id="store-name" value={name} autoComplete="organization"
                onChange={(e) => { setName(e.target.value); if (!slugTouched) setSlug(deriveSlug(e.target.value)); }}
                aria-invalid={!!errors.name} />
            </Field>
            <SlugField value={slug} error={errors.slug}
              onChange={(v) => { setSlugTouched(true); setSlug(v); }} />
            <Field label="Description (optional)" htmlFor="description" error={errors.description}>
              <Textarea id="description" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={2000} />
            </Field>
            <Field label="Visibility" htmlFor="status" hint="Draft stores are hidden from customers until published.">
              <Select id="status" value={status} onChange={(e) => setStatus(e.target.value as Status)}>
                <option value="DRAFT">Draft — hidden</option>
                <option value="PUBLISHED">Published — visible to customers</option>
              </Select>
            </Field>
            <Button type="submit" loading={busy}>Create store</Button>
          </form>
        )}
      </Card>
    </div>
  );
}
export default function OnboardingPage() {
  return <MerchantShell><Onboarding /></MerchantShell>;
}
