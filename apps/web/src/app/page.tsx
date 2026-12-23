"use client";
import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button, ButtonLink, Input, Logo } from "@/components/ui";
import { useAuth } from "@/components/auth";

export default function HomePage() {
  const { auth } = useAuth();
  const router = useRouter();
  const [slug, setSlug] = useState("");
  const visit = (e: FormEvent) => {
    e.preventDefault();
    const s = slug.trim().toLowerCase();
    if (s) router.push(`/store/${encodeURIComponent(s)}`);
  };
  return (
    <div id="main" className="min-h-screen">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-4 py-5 sm:px-6">
        <Logo />
        <nav aria-label="Account" className="flex items-center gap-2">
          {auth ? (
            <ButtonLink href="/dashboard">Open dashboard</ButtonLink>
          ) : (
            <>
              <ButtonLink href="/login" variant="ghost">Log in</ButtonLink>
              <ButtonLink href="/register">Create your store</ButtonLink>
            </>
          )}
        </nav>
      </header>
      <main className="mx-auto max-w-6xl px-4 pb-20 pt-10 sm:px-6 lg:pt-16">
        <div className="rise max-w-3xl">
          <p className="text-sm font-bold uppercase tracking-[0.14em] text-accent">For retail, wholesale &amp; D2C</p>
          <h1 className="mt-4 text-4xl font-bold leading-[1.05] tracking-tight sm:text-6xl">
            Your store, online in minutes — not weeks.
          </h1>
          <p className="mt-5 max-w-2xl text-lg text-ink-soft">
            Register, create your store, add products and share your storefront link.
            Prices in rupees, tenant-isolated data, and a dashboard your team can actually use.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <ButtonLink href={auth ? "/dashboard" : "/register"}>Start selling</ButtonLink>
            <ButtonLink href="/login" variant="secondary">Merchant login</ButtonLink>
          </div>
        </div>

        <section aria-labelledby="visit-store" className="mt-16 max-w-xl rounded-[var(--radius-card)] border border-line bg-surface p-6 shadow-sm">
          <h2 id="visit-store" className="text-lg font-semibold">Visit a storefront</h2>
          <p className="mt-1 text-sm text-ink-soft">Enter a store slug to see its published products.</p>
          <form onSubmit={visit} className="mt-4 flex flex-col gap-3 sm:flex-row">
            <label className="sr-only" htmlFor="store-slug">Store slug</label>
            <Input id="store-slug" value={slug} onChange={(e) => setSlug(e.target.value)}
              placeholder="e.g. acme-traders" autoComplete="off" />
            <Button type="submit">Visit store</Button>
          </form>
        </section>

        <section aria-label="What you get" className="mt-14 grid gap-4 sm:grid-cols-3">
          {[
            ["Product management", "Draft and published products, variants with stock, SKU and rupee pricing."],
            ["Team & roles", "Invite admins and staff. Permissions are enforced by the backend, not just hidden in the UI."],
            ["Public storefront", "Only published stores and products are visible to customers — drafts stay private."],
          ].map(([title, body]) => (
            <article key={title} className="rounded-[var(--radius-card)] border border-line bg-surface p-6">
              <h2 className="font-semibold">{title}</h2>
              <p className="mt-2 text-sm leading-6 text-ink-soft">{body}</p>
            </article>
          ))}
        </section>
        <p className="mt-12 text-sm text-ink-soft">
          Already selling with us? <Link className="font-semibold text-accent underline" href="/login">Log in to your dashboard</Link>.
        </p>
      </main>
    </div>
  );
}
