"use client";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import { api, errorMessage, onUnauthorized } from "@/lib/api";
import type { AuthResponse, Store } from "@/lib/types";
import { Alert, LoadingRows, Logo } from "./ui";

interface AuthState {
  auth: AuthResponse | null;
  store: Store | null;
  storeChecked: boolean;
  loading: boolean;
  refresh: () => Promise<void>;
  setAuth: (a: AuthResponse | null) => void;
  setStore: (s: Store | null) => void;
}
const Ctx = createContext<AuthState | null>(null);
export const useAuth = () => {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useAuth outside provider");
  return ctx;
};

export function AuthProvider({ children }: { children: ReactNode }) {
  const [auth, setAuth] = useState<AuthResponse | null>(null);
  const [store, setStore] = useState<Store | null>(null);
  const [storeChecked, setStoreChecked] = useState(false);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const me = await api.me();
      setAuth(me);
      try {
        const { store: s } = await api.myStore();
        setStore(s);
      } catch {
        setStore(null);
      }
      setStoreChecked(true);
    } catch {
      setAuth(null);
      setStore(null);
      setStoreChecked(false);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => onUnauthorized(() => { setAuth(null); setStore(null); }), []);

  return (
    <Ctx.Provider value={{ auth, store, storeChecked, loading, refresh, setAuth, setStore }}>
      {children}
    </Ctx.Provider>
  );
}

/** Authenticated shell: sidebar/topbar, verification banner, logout. Guards are UX only. */
export function MerchantShell({ children }: { children: ReactNode }) {
  const { auth, store, loading, setAuth, setStore } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const [resendMsg, setResendMsg] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    if (!loading && !auth) router.replace(`/login?next=${encodeURIComponent(pathname)}`);
  }, [loading, auth, pathname, router]);

  if (loading || !auth) {
    return <main id="main" className="mx-auto max-w-5xl px-4 py-10"><LoadingRows label="Restoring your session" /></main>;
  }
  const role = auth.role;
  const nav = [
    { href: "/dashboard", label: "Dashboard" },
    { href: "/dashboard/products", label: "Products" },
    { href: "/dashboard/categories", label: "Categories" },
    { href: "/dashboard/orders", label: "Orders" },
    { href: "/dashboard/customers", label: "Customers" },
    ...(role === "OWNER" ? [{ href: "/dashboard/settings/payments", label: "Payments" }] : []),
    ...(role !== "STAFF" ? [{ href: "/dashboard/settings/store", label: "Store settings" }] : []),
    ...(role !== "STAFF" ? [{ href: "/dashboard/settings/team", label: "Team" }] : []),
  ];
  const logout = async () => {
    await api.logout().catch(() => undefined);
    setAuth(null); setStore(null);
    router.replace("/login");
  };
  const resend = async () => {
    try {
      const r = await api.resendVerification(auth.user.email);
      setResendMsg(r.message);
    } catch (err) {
      setResendMsg(errorMessage(err));
    }
  };

  const isActive = (href: string) =>
    pathname === href || (href !== "/dashboard" && pathname.startsWith(`${href}/`));
  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[17rem_1fr]">
      <aside className="bg-ink-mesh relative overflow-hidden text-white lg:sticky lg:top-0 lg:h-screen">
        <div aria-hidden className="bg-grid-dark absolute inset-0" />
        <div className="relative flex items-center justify-between px-5 py-5">
          <Link href="/dashboard" aria-label="Shopfront dashboard home"><Logo dark /></Link>
          <button className="rounded-xl bg-white/10 px-3.5 py-2 text-sm font-semibold ring-1 ring-inset ring-white/20 lg:hidden"
            aria-expanded={menuOpen} onClick={() => setMenuOpen((v) => !v)}>Menu</button>
        </div>
        <nav aria-label="Merchant" className={`${menuOpen ? "block" : "hidden"} relative px-3 pb-5 lg:block`}>
          <p className="px-3 pb-3 text-[11px] font-bold uppercase tracking-[0.14em] text-white/55">
            {auth.tenant.name} · {role}
          </p>
          <ul className="space-y-1">
            {nav.map((item) => (
              <li key={item.href}>
                <Link href={item.href} onClick={() => setMenuOpen(false)}
                  aria-current={isActive(item.href) ? "page" : undefined}
                  className={`flex items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-sm font-semibold transition ${isActive(item.href) ? "bg-brand text-white shadow-[0_10px_24px_-10px_oklch(0.43_0.2_290/0.9)]" : "text-white/70 hover:bg-white/10 hover:text-white"}`}>
                  <span aria-hidden className={`h-1.5 w-1.5 rounded-full ${isActive(item.href) ? "bg-ember" : "bg-white/30"}`} />
                  {item.label}
                </Link>
              </li>
            ))}
            {store ? (
              <li>
                <Link href={`/store/${store.slug}`} className="flex items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-sm font-semibold text-white/70 transition hover:bg-white/10 hover:text-white">
                  <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-white/30" />
                  View storefront
                </Link>
              </li>
            ) : null}
          </ul>
          <div className="glass mt-6 rounded-2xl p-4">
            <p className="truncate text-sm font-bold text-white">{auth.user.name}</p>
            <p className="truncate text-xs text-white/60">{auth.user.email}</p>
            <button onClick={logout} className="mt-3 inline-flex min-h-10 items-center rounded-lg bg-white/10 px-3.5 text-sm font-semibold text-white ring-1 ring-inset ring-white/20 transition hover:bg-white/20">
              Log out
            </button>
          </div>
        </nav>
      </aside>
      <main id="main" className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 lg:px-10 lg:py-10">
        {!auth.user.emailVerified ? (
          <div className="mb-6">
            <Alert tone="warning">
              Please verify your email address to secure your account.{" "}
              <button className="font-bold underline" onClick={resend}>Resend verification email</button>
              {resendMsg ? <span className="mt-1 block">{resendMsg}</span> : null}
            </Alert>
          </div>
        ) : null}
        {children}
      </main>
    </div>
  );
}

export function AuthCard({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  return (
    <main id="main" className="grid min-h-screen lg:grid-cols-2">
      <section className="bg-ink-mesh relative overflow-hidden px-6 py-10 text-white sm:px-10 lg:flex lg:flex-col lg:justify-between lg:py-12">
        <div aria-hidden className="bg-grid-dark absolute inset-0" />
        <div className="relative">
          <Link href="/" aria-label="Shopfront home"><Logo dark /></Link>
        </div>
        <div className="relative mt-10 hidden lg:block">
          <h2 className="max-w-md text-4xl font-extrabold leading-tight">
            Sell retail. Sell wholesale. <span className="text-gradient">One storefront.</span>
          </h2>
          <ul className="mt-8 space-y-3.5 text-[15px] font-medium text-white/80">
            {["Catalogue with variants, stock and GST-ready pricing", "Guest checkout — COD, manual and online payments", "Team roles enforced by the backend"].map((t) => (
              <li key={t} className="flex items-start gap-3">
                <span aria-hidden className="bg-brand mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full">
                  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round"><path d="M4 12.5l5 5L20 6.5" /></svg>
                </span>
                {t}
              </li>
            ))}
          </ul>
        </div>
        <p className="relative mt-10 hidden text-sm text-white/50 lg:block">For retail, wholesale, distributors, manufacturers and D2C brands.</p>
      </section>
      <section className="flex items-center justify-center px-4 py-10 sm:px-8">
        <div className="rise w-full max-w-md rounded-[1.75rem] border border-line/80 bg-surface p-6 shadow-[var(--shadow-lift)] sm:p-9">
          <h1 className="text-3xl font-extrabold">{title}</h1>
          <p className="mt-2 text-sm leading-6 text-ink-soft">{subtitle}</p>
          <div className="mt-7">{children}</div>
        </div>
      </section>
    </main>
  );
}
