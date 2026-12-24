"use client";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { MerchantShell } from "@/components/auth";
import { CustomerForm } from "@/components/customer-form";
import { Alert, Badge, Button, Card, EmptyState, Field, Input, LoadingRows, Pagination, Select } from "@/components/ui";
import { api, errorMessage } from "@/lib/api";
import { customerTypeLabel } from "@/lib/commerce";
import type { Customer, CustomerStatus, CustomerType } from "@/lib/types";

function Customers() {
  const [customers, setCustomers] = useState<Customer[] | null>(null);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<CustomerStatus | "">("");
  const [customerType, setCustomerType] = useState<CustomerType | "">("");
  const [showForm, setShowForm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const r = await api.listCustomers({
        page, pageSize: 20, search: search || undefined,
        status: status || undefined, customerType: customerType || undefined,
      });
      setCustomers(r.customers); setTotal(r.pagination.total); setTotalPages(r.pagination.totalPages);
    } catch (err) { setError(errorMessage(err)); setCustomers([]); }
  }, [page, search, status, customerType]);
  useEffect(() => { void load(); }, [load]);

  const submitSearch = (e: FormEvent) => { e.preventDefault(); setPage(1); setSearch(searchInput.trim()); };
  const hasFilters = Boolean(search || status || customerType);

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-4xl font-extrabold">Customers</h1>
          <p className="mt-1 text-sm text-ink-soft">
            {total} customer{total === 1 ? "" : "s"} · guest checkout creates records automatically
          </p>
        </div>
        <Button onClick={() => setShowForm((v) => !v)}>{showForm ? "Close" : "Add customer"}</Button>
      </div>
      {msg ? <div className="mt-4"><Alert tone="success">{msg}</Alert></div> : null}
      {error ? <div className="mt-4"><Alert>{error}</Alert></div> : null}
      {showForm ? (
        <Card className="mt-5">
          <h2 className="mb-4 font-semibold">Add customer</h2>
          <CustomerForm
            onSaved={(c) => { setShowForm(false); setMsg(`Customer ${c.name} added.`); void load(); }}
            onCancel={() => setShowForm(false)} />
        </Card>
      ) : null}
      <form onSubmit={submitSearch} className="mt-5 flex max-w-xl gap-2" role="search">
        <div className="flex-1">
          <label htmlFor="customers-search" className="sr-only">Search customers</label>
          <Input id="customers-search" type="search" value={searchInput} maxLength={200}
            placeholder="Search by name, email or phone"
            onChange={(e) => setSearchInput(e.target.value)} />
        </div>
        <Button type="submit" variant="secondary">Search</Button>
        {hasFilters ? (
          <Button type="button" variant="ghost"
            onClick={() => { setSearchInput(""); setSearch(""); setStatus(""); setCustomerType(""); setPage(1); }}>
            Clear
          </Button>
        ) : null}
      </form>
      <div className="mt-4 grid max-w-xl gap-4 sm:grid-cols-2">
        <Field label="Filter by status" htmlFor="customers-status">
          <Select id="customers-status" value={status}
            onChange={(e) => { setStatus(e.target.value as CustomerStatus | ""); setPage(1); }}>
            <option value="">All statuses</option>
            <option value="ACTIVE">Active</option>
            <option value="BLOCKED">Blocked</option>
          </Select>
        </Field>
        <Field label="Filter by type" htmlFor="customers-type">
          <Select id="customers-type" value={customerType}
            onChange={(e) => { setCustomerType(e.target.value as CustomerType | ""); setPage(1); }}>
            <option value="">All types</option>
            <option value="RETAIL">Retail</option>
            <option value="WHOLESALE">Wholesale</option>
          </Select>
        </Field>
      </div>
      <div className="mt-5">
        {customers === null ? <LoadingRows label="Loading customers" /> : customers.length === 0 ? (
          <EmptyState title={hasFilters ? "No customers match" : "No customers yet"}
            body={hasFilters ? "Try a different search or filter."
              : "Add a customer, or wait for guest checkout to create records automatically."} />
        ) : (
          <ul className="divide-y divide-line/70 overflow-hidden rounded-[var(--radius-card)] border border-line/80 bg-surface shadow-[var(--shadow-card)]">
            {customers.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                <div className="min-w-0">
                  <Link className="font-semibold hover:underline" href={`/dashboard/customers/${c.id}`}>{c.name}</Link>
                  <p className="text-sm text-ink-soft">
                    {[c.email, c.phone, c.gstin ? `GSTIN ${c.gstin}` : null].filter(Boolean).join(" · ") || "No contact details"}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge tone="neutral">{customerTypeLabel(c.customerType)}</Badge>
                  <Badge tone={c.status === "ACTIVE" ? "success" : "danger"}>
                    {c.status === "ACTIVE" ? "Active" : "Blocked"}
                  </Badge>
                </div>
              </li>
            ))}
          </ul>
        )}
        <Pagination page={page} totalPages={totalPages} onPage={setPage} />
      </div>
    </div>
  );
}
export default function CustomersPage() {
  return <MerchantShell><Customers /></MerchantShell>;
}
