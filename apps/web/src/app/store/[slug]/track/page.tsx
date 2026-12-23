"use client";
import { use, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { StorefrontHeader } from "@/components/cart";
import { Button, Card, Field, Input } from "@/components/ui";

/** Tracking lookup: order number + tracking token (no email enumeration). */
function TrackForm({ slug }: { slug: string }) {
  const router = useRouter();
  const [orderNumber, setOrderNumber] = useState("");
  const [token, setToken] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const local: Record<string, string> = {};
    if (!/^ORD-[0-9]{6,}$/i.test(orderNumber.trim()))
      local.orderNumber = "Enter an order number like ORD-000001.";
    if (!token.trim()) local.token = "Enter the tracking token from your confirmation link.";
    setErrors(local);
    if (Object.keys(local).length) return;
    router.push(
      `/store/${slug}/orders/${orderNumber.trim().toUpperCase()}?token=${encodeURIComponent(token.trim())}`);
  };
  return (
    <Card className="mx-auto max-w-xl">
      <h1 className="text-2xl font-bold tracking-tight">Track your order</h1>
      <p className="mt-1 text-sm text-ink-soft">
        Use the order number and tracking token from your order confirmation link.
      </p>
      <form onSubmit={submit} noValidate className="mt-5 space-y-4">
        <Field label="Order number" htmlFor="track-number" error={errors.orderNumber}>
          <Input id="track-number" value={orderNumber} placeholder="ORD-000001"
            onChange={(e) => setOrderNumber(e.target.value)} />
        </Field>
        <Field label="Tracking token" htmlFor="track-token" error={errors.token}>
          <Input id="track-token" value={token} onChange={(e) => setToken(e.target.value)} />
        </Field>
        <Button type="submit">Track order</Button>
      </form>
    </Card>
  );
}
export default function TrackPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  return (
    <div id="main" className="min-h-screen">
      <StorefrontHeader slug={slug} />
      <main className="mx-auto max-w-6xl px-4 py-10 sm:px-6"><TrackForm slug={slug} /></main>
    </div>
  );
}
