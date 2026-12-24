"use client";
import { use, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { MerchantShell, useAuth } from "@/components/auth";
import { CustomerForm } from "@/components/customer-form";
import { Alert, Badge, Button, Card, ConfirmDialog, EmptyState, LoadingRows } from "@/components/ui";
import { api, ApiError, errorMessage } from "@/lib/api";
import { customerTypeLabel } from "@/lib/commerce";
import { formatDate } from "@/lib/format";
import type { Customer } from "@/lib/types";

function CustomerDetail({ id }: { id: string }) {
  const { auth } = useAuth();
  const router = useRouter();
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const canDelete = auth?.role === "OWNER" || auth?.role === "ADMIN";

  const load = useCallback(async () => {
    try {
      setCustomer((await api.getCustomer(id)).customer);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) setNotFound(true);
      else setError(errorMessage(err));
    } finally { setLoading(false); }
  }, [id]);
  useEffect(() => { void load(); }, [load]);

  if (loading) return <LoadingRows label="Loading customer" />;
  if (notFound || !customer) {
    return <EmptyState title="Customer not found" body="This customer does not exist in your store."
      action={<Link className="font-semibold text-accent-strong underline decoration-accent/40 underline-offset-4 hover:decoration-accent" href="/dashboard/customers">Back to customers</Link>} />;
  }
  const remove = async () => {
    setBusy(true); setError(null);
    try {
      await api.deleteCustomer(customer.id);
      router.replace("/dashboard/customers");
    } catch (err) { setError(errorMessage(err)); setBusy(false); setConfirmDelete(false); }
  };

  return (
    <div className="mx-auto max-w-2xl">
      <p><Link className="text-sm font-semibold text-accent-strong underline decoration-accent/40 underline-offset-4 hover:decoration-accent" href="/dashboard/customers">← Customers</Link></p>
      <h1 className="mt-2 flex flex-wrap items-center gap-3 text-4xl font-extrabold">
        {customer.name}
        <Badge tone="neutral">{customerTypeLabel(customer.customerType)}</Badge>
        <Badge tone={customer.status === "ACTIVE" ? "success" : "danger"}>
          {customer.status === "ACTIVE" ? "Active" : "Blocked"}
        </Badge>
      </h1>
      <p className="mt-1 text-sm text-ink-soft">Customer since {formatDate(customer.createdAt)}</p>
      {msg ? <div className="mt-4"><Alert tone="success">{msg}</Alert></div> : null}
      {error ? <div className="mt-4"><Alert>{error}</Alert></div> : null}
      <Card className="mt-6">
        <h2 className="mb-4 font-semibold">Customer details</h2>
        <CustomerForm key={customer.updatedAt} existing={customer}
          onSaved={(c) => { setCustomer(c); setMsg("Customer saved."); }} />
      </Card>
      {canDelete ? (
        <Card className="mt-6">
          <h2 className="font-semibold">Delete customer</h2>
          <p className="mt-1 text-sm text-ink-soft">
            Past orders keep their customer snapshot; only the customer record is removed.
          </p>
          <div className="mt-4">
            <Button variant="danger" onClick={() => setConfirmDelete(true)}>Delete customer</Button>
          </div>
        </Card>
      ) : (
        <p className="mt-4 text-sm text-ink-soft">Deleting customers requires an owner or admin.</p>
      )}
      <ConfirmDialog open={confirmDelete} title={`Delete ${customer.name}?`}
        body="Past orders keep their snapshot. This cannot be undone."
        confirmLabel="Delete customer" busy={busy}
        onCancel={() => setConfirmDelete(false)} onConfirm={() => void remove()} />
    </div>
  );
}
export default function CustomerDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <MerchantShell><CustomerDetail id={id} /></MerchantShell>;
}
