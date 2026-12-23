"use client";
import { useEffect, useState, type FormEvent } from "react";
import { MerchantShell, useAuth } from "@/components/auth";
import { SlugField } from "@/components/slug-field";
import { Alert, Button, Card, Field, Input, LoadingRows, Select, Textarea } from "@/components/ui";
import { api, ApiError, errorMessage } from "@/lib/api";
import type { Status } from "@/lib/types";
import { gstinError } from "@/lib/commerce";

function StoreSettings() {
  const { auth, store, setStore } = useAuth();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [description, setDescription] = useState("");
  const [status, setStatus] = useState<Status>("DRAFT");
  const [gstin, setGstin] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (store) {
      setName(store.name); setSlug(store.slug);
      setDescription(store.description ?? ""); setStatus(store.status); setGstin(store.gstin ?? "");
    }
  }, [store]);

  if (auth?.role === "STAFF") {
    return <Alert tone="warning">Your role (STAFF) cannot change store settings. Ask the owner or an admin.</Alert>;
  }
  if (!store) return <LoadingRows label="Loading store settings" />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const gs = gstinError(gstin);
    if (gs) { setErrors({ gstin: gs }); return; }
    setBusy(true); setError(null); setMsg(null); setErrors({});
    try {
      const { store: updated } = await api.updateStore({
        name: name.trim(), slug: slug.trim(),
        description: description.trim() ? description.trim() : null, status,
        gstin: gstin.trim() ? gstin.trim().toUpperCase() : null,
      });
      setStore(updated);
      setMsg("Store settings saved.");
    } catch (err) {
      if (err instanceof ApiError) setErrors(err.fieldErrors);
      setError(errorMessage(err));
    } finally { setBusy(false); }
  };

  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="text-3xl font-bold tracking-tight">Store settings</h1>
      <p className="mt-2 text-ink-soft">Your storefront lives at <span className="font-semibold">/store/{store.slug}</span>. Changing the slug changes that address with no redirect.</p>
      <Card className="mt-6">
        <form onSubmit={submit} noValidate className="space-y-4">
          {msg ? <Alert tone="success">{msg}</Alert> : null}
          {error ? <Alert>{error}</Alert> : null}
          <Field label="Store name" htmlFor="s-name" error={errors.name}>
            <Input id="s-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />
          </Field>
          <SlugField value={slug} onChange={setSlug} error={errors.slug} currentSlug={store.slug} />
          <Field label="Description" htmlFor="s-desc" error={errors.description}>
            <Textarea id="s-desc" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={2000} />
          </Field>
          <Field label="GSTIN (optional)" htmlFor="s-gstin" error={errors.gstin}
            hint="Shown on your storefront and used for B2B invoicing.">
            <Input id="s-gstin" value={gstin} maxLength={15} onChange={(e) => setGstin(e.target.value)} />
          </Field>
          <Field label="Visibility" htmlFor="s-status">
            <Select id="s-status" value={status} onChange={(e) => setStatus(e.target.value as Status)}>
              <option value="DRAFT">Draft — hidden</option>
              <option value="PUBLISHED">Published — visible to customers</option>
            </Select>
          </Field>
          <Button type="submit" loading={busy}>Save settings</Button>
        </form>
      </Card>
    </div>
  );
}
export default function StoreSettingsPage() {
  return <MerchantShell><StoreSettings /></MerchantShell>;
}
