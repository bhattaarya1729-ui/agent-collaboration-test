"use client";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import { api, errorMessage, onUnauthorized } from "@/lib/api";
import type { AuthResponse, Store } from "@/lib/types";
import { Alert, Button, LoadingRows, Logo } from "./ui";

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
  const { auth, store, loading, refresh, setAuth, setStore } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const [resendMsg, setResendMsg] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    if (!loading && !auth) router.replace(`/login?next=${encodeURIComponent(pathname)}`);
  }, [loading, auth, pathname, router]);

  if (loading || !auth) {
    return <main className="mx-auto max-w-5xl px-4 py-10"><LoadingRows label="Restoring your session" /></main>;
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

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[16rem_1fr]">
      <aside className="border-b border-line bg-surface lg:border-b-0 lg:border-r">
        <div className="flex items-center justify-between px-5 py-4">
          <Link href="/dashboard" aria-label="Shopfront dashboard home"><Logo /></Link>
          <button className="rounded-lg border border-line px-3 py-2 text-sm font-semibold lg:hidden"
            aria-expanded={menuOpen} onClick={() => setMenuOpen((v) => !v)}>Menu</button>
        </div>
        <nav aria-label="Merchant" className={`${menuOpen ? "block" : "hidden"} px-3 pb-4 lg:block`}>
          <p className="px-2 pb-2 text-xs font-semibold uppercase tracking-wide text-ink-soft">
            {auth.tenant.name} · {role}
          </p>
          <ul className="space-y-1">
            {nav.map((item) => (
              <li key={item.href}>
                <Link href={item.href} onClick={() => setMenuOpen(false)}
                  aria-current={pathname === item.href || (item.href !== "/dashboard" && pathname.startsWith(`${item.href}/`)) ? "page" : undefined}
                  className={`block rounded-lg px-3 py-2.5 text-sm font-medium ${pathname === item.href || (item.href !== "/dashboard" && pathname.startsWith(`${item.href}/`)) ? "bg-accent-soft text-accent-strong" : "text-ink-soft hover:bg-accent-soft hover:text-ink"}`}>
                  {item.label}
                </Link>
              </li>
            ))}
            {store ? (
              <li>
                <Link href={`/store/${store.slug}`} className="block rounded-lg px-3 py-2.5 text-sm font-medium text-ink-soft hover:bg-accent-soft hover:text-ink">
                  View storefront
                </Link>
              </li>
            ) : null}
          </ul>
          <div className="mt-6 border-t border-line px-2 pt-4">
            <p className="truncate text-sm font-medium">{auth.user.name}</p>
            <p className="truncate text-xs text-ink-soft">{auth.user.email}</p>
            <Button variant="ghost" onClick={logout} >Log out</Button>
          </div>
        </nav>
      </aside>
      <main className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 lg:px-10 lg:py-10">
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
        <span className="sr-only"><button onClick={() => void refresh()}>Refresh session</button></span>
      </main>
    </div>
  );
}

export function AuthCard({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center px-4 py-10">
      <Link href="/" className="mb-8 self-start" aria-label="Shopfront home"><Logo /></Link>
      <div className="rise rounded-[var(--radius-card)] border border-line bg-surface p-6 shadow-sm sm:p-8">
        <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
        <p className="mt-1.5 text-sm text-ink-soft">{subtitle}</p>
        <div className="mt-6">{children}</div>
      </div>
    </main>
  );
}
