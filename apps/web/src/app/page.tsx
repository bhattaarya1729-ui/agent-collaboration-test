"use client";
import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button, ButtonLink, Input, Logo } from "@/components/ui";
import { useAuth } from "@/components/auth";

const FEATURES = [
  {
    title: "Catalogue that sells both ways",
    body: "Retail and wholesale pricing, minimum order quantities, variants with live stock and enquiry-only products — one catalogue for every kind of buyer.",
    icon: <path d="M4 7h16M4 12h16M4 17h10" />,
  },
  {
    title: "Orders, payments, GST",
    body: "Guest checkout with COD, manual and online payments, webhook-confirmed orders, refunds and GST-ready totals computed by the backend.",
    icon: <><rect x="3" y="6" width="18" height="13" rx="2" /><path d="M3 10h18" /></>,
  },
  {
    title: "Team & roles, enforced",
    body: "Invite admins and staff with real permissions. Tenant isolation and authorisation are enforced by the backend, not just hidden in the UI.",
    icon: <><circle cx="9" cy="8" r="3.5" /><path d="M3 20c0-3.3 2.7-5 6-5s6 1.7 6 5M16 5.5a3.5 3.5 0 0 1 0 6.5M21 20c0-2.8-1.8-4.4-4.5-4.9" /></>,
  },
];

function DashboardPreview() {
  return (
    <div aria-hidden className="glass floaty relative rounded-[1.75rem] p-5 shadow-[0_40px_80px_-32px_oklch(0_0_0/0.6)]">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-white/60">Today at your store</p>
          <p className="mt-1 font-display text-2xl font-extrabold text-white">Orders &amp; catalogue</p>
        </div>
        <span className="rounded-full bg-success-soft px-3 py-1 text-xs font-bold text-success">Store published</span>
      </div>
      <div className="mt-5 grid grid-cols-3 gap-3">
        {[["Products", "128"], ["Orders", "46"], ["Customers", "312"]].map(([label, value]) => (
          <div key={label} className="rounded-2xl bg-white/10 p-3.5 ring-1 ring-inset ring-white/10">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-white/60">{label}</p>
            <p className="mt-0.5 font-display text-xl font-extrabold text-white">{value}</p>
          </div>
        ))}
      </div>
      <div className="mt-3 space-y-2">
        {[["ORD-000128 · Priya Sharma", "₹2,998", "bg-ember"], ["ORD-000127 · City Wholesale", "₹18,450", "bg-accent"], ["ORD-000126 · Rahul Verma", "₹749", "bg-success"]].map(([label, amount, dot]) => (
          <div key={label} className="flex items-center justify-between rounded-2xl bg-white/10 px-4 py-3 ring-1 ring-inset ring-white/10">
            <span className="flex min-w-0 items-center gap-2.5 text-sm font-medium text-white">
              <span className={`h-2 w-2 shrink-0 rounded-full ${dot}`} />
              <span className="truncate">{label}</span>
            </span>
            <span className="font-display text-sm font-bold text-white">{amount}</span>
          </div>
        ))}
      </div>
      <p className="mt-4 text-xs text-white/50">Illustrative preview of the merchant dashboard.</p>
    </div>
  );
}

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
      <div className="bg-ink-mesh relative overflow-hidden text-white">
        <div aria-hidden className="bg-grid-dark absolute inset-0" />
        <header className="relative mx-auto flex max-w-6xl items-center justify-between px-4 py-5 sm:px-6">
          <Logo dark />
          <nav aria-label="Account" className="flex items-center gap-2">
            {auth ? (
              <ButtonLink href="/dashboard">Open dashboard</ButtonLink>
            ) : (
              <>
                <Link href="/login" className="inline-flex min-h-11 items-center whitespace-nowrap rounded-xl px-3 text-sm font-semibold text-white/85 sm:px-4 transition hover:bg-white/10 hover:text-white">Log in</Link>
                <ButtonLink href="/register">Create your store</ButtonLink>
              </>
            )}
          </nav>
        </header>
        <div className="relative mx-auto grid max-w-6xl items-center gap-12 px-4 pb-24 pt-10 sm:px-6 lg:grid-cols-[1.05fr_0.95fr] lg:pb-32 lg:pt-16">
          <div className="rise">
            <p className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3.5 py-1.5 text-xs font-bold uppercase tracking-[0.14em] text-white/85 ring-1 ring-inset ring-white/15">
              <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-ember" />
              For retail, wholesale &amp; D2C
            </p>
            <h1 className="mt-6 text-5xl font-extrabold leading-[1.02] sm:text-6xl lg:text-7xl">
              Your store, online in <span className="text-gradient">minutes</span> — not weeks.
            </h1>
            <p className="mt-6 max-w-xl text-lg leading-8 text-white/75">
              Register, create your store, add products and share your storefront link.
              Prices in rupees, tenant-isolated data, and a dashboard your team can actually use.
            </p>
            <div className="mt-9 flex flex-wrap gap-3">
              <ButtonLink href={auth ? "/dashboard" : "/register"}>Start selling</ButtonLink>
              <Link href="/login" className="inline-flex min-h-11 items-center rounded-xl bg-white/10 px-5 text-sm font-semibold text-white ring-1 ring-inset ring-white/20 transition hover:bg-white/20">
                Merchant login
              </Link>
            </div>
            <ul className="mt-9 flex flex-wrap gap-x-6 gap-y-2 text-sm font-medium text-white/70">
              {["No code needed", "Retail + wholesale", "COD & online payments"].map((t) => (
                <li key={t} className="flex items-center gap-2">
                  <svg aria-hidden width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" className="text-ember"><path d="M4 12.5l5 5L20 6.5" /></svg>
                  {t}
                </li>
              ))}
            </ul>
          </div>
          <div className="rise rise-2">
            <DashboardPreview />
          </div>
        </div>
      </div>
      <main>

      <section aria-labelledby="visit-store" className="relative mx-auto -mt-12 max-w-6xl px-4 sm:px-6">
        <div className="rise rise-1 rounded-[1.75rem] border border-line/80 bg-surface p-6 shadow-[var(--shadow-lift)] sm:p-8">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h2 id="visit-store" className="text-2xl font-extrabold">Visit a storefront</h2>
              <p className="mt-1 text-sm text-ink-soft">Enter a store slug to see its published products.</p>
            </div>
            <form onSubmit={visit} className="flex w-full max-w-xl flex-col gap-3 sm:flex-row">
              <label className="sr-only" htmlFor="store-slug">Store slug</label>
              <Input id="store-slug" value={slug} onChange={(e) => setSlug(e.target.value)}
                placeholder="e.g. acme-traders" autoComplete="off" />
              <Button type="submit">Visit store</Button>
            </form>
          </div>
        </div>
      </section>

      <section aria-label="What you get" className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
        <h2 className="max-w-2xl text-3xl font-extrabold sm:text-4xl">
          Everything a growing business needs to <span className="text-gradient-ink">sell everywhere</span>
        </h2>
        <div className="mt-10 grid gap-5 md:grid-cols-3">
          {FEATURES.map((f) => (
            <article key={f.title} className="card-hover rounded-[var(--radius-card)] border border-line/80 bg-surface p-7 shadow-[var(--shadow-card)]">
              <div aria-hidden className="bg-brand grid h-12 w-12 place-items-center rounded-2xl text-white shadow-[0_10px_24px_-10px_oklch(0.43_0.2_290/0.7)]">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{f.icon}</svg>
              </div>
              <h3 className="mt-5 text-lg font-bold">{f.title}</h3>
              <p className="mt-2 text-sm leading-6 text-ink-soft">{f.body}</p>
            </article>
          ))}
        </div>

        <div className="bg-ink-mesh relative mt-16 overflow-hidden rounded-[2rem] px-6 py-12 text-center text-white sm:px-12">
          <div aria-hidden className="bg-grid-dark absolute inset-0" />
          <div className="relative">
            <h2 className="mx-auto max-w-2xl text-3xl font-extrabold sm:text-4xl">
              Open your storefront <span className="text-gradient">today</span>
            </h2>
            <p className="mx-auto mt-3 max-w-xl text-white/75">
              Create your account, publish your first product, and share your link — your customers can order in minutes.
            </p>
            <div className="mt-8 flex flex-wrap justify-center gap-3">
              <ButtonLink href={auth ? "/dashboard" : "/register"}>Create your store</ButtonLink>
              <Link href="/login" className="inline-flex min-h-11 items-center rounded-xl bg-white/10 px-5 text-sm font-semibold text-white ring-1 ring-inset ring-white/20 transition hover:bg-white/20">
                Log in to your dashboard
              </Link>
            </div>
          </div>
        </div>
        <footer className="flex flex-wrap items-center justify-between gap-3 py-10 text-sm text-ink-soft">
          <Logo />
          <p>Built for retail, wholesale, distributors, manufacturers and D2C brands.</p>
        </footer>
      </section>
      </main>
    </div>
  );
}
