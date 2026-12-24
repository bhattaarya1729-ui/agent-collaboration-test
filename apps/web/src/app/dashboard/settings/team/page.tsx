"use client";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { MerchantShell, useAuth } from "@/components/auth";
import { Alert, Badge, Button, Card, ConfirmDialog, EmptyState, Field, Input, LoadingRows, Select } from "@/components/ui";
import { api, ApiError, errorMessage } from "@/lib/api";
import { emailError, formatDate } from "@/lib/format";
import type { Invitation } from "@/lib/types";

function Team() {
  const { auth } = useAuth();
  const isOwner = auth?.role === "OWNER";
  const [invitations, setInvitations] = useState<Invitation[] | null>(null);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"ADMIN" | "STAFF">("STAFF");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [toRevoke, setToRevoke] = useState<Invitation | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await api.listInvitations();
      setInvitations(r.invitations);
    } catch (err) { setError(errorMessage(err)); setInvitations([]); }
  }, []);
  useEffect(() => { if (auth && auth.role !== "STAFF") void load(); }, [auth, load]);

  if (auth?.role === "STAFF") {
    return <Alert tone="warning">Your role (STAFF) cannot view or manage team invitations.</Alert>;
  }
  const invite = async (e: FormEvent) => {
    e.preventDefault();
    const em = emailError(email);
    if (em) { setError(em); return; }
    setBusy(true); setError(null); setNotice(null);
    try {
      await api.createInvitation(email.trim(), role);
      setNotice(`Invitation sent to ${email.trim()} as ${role}. It expires in 7 days.`);
      setEmail("");
      await load();
    } catch (err) {
      setError(err instanceof ApiError && err.status === 409
        ? "That email already has a pending invitation or is already a member."
        : errorMessage(err));
    } finally { setBusy(false); }
  };
  const revoke = async () => {
    if (!toRevoke) return;
    setBusy(true);
    try {
      await api.revokeInvitation(toRevoke.id);
      setNotice(`Invitation for ${toRevoke.email} revoked.`);
      setToRevoke(null);
      await load();
    } catch (err) { setError(errorMessage(err)); } finally { setBusy(false); }
  };

  return (
    <div className="mx-auto max-w-3xl">
      <h1 className="text-4xl font-extrabold">Team</h1>
      <p className="mt-2 text-ink-soft">
        Admins can manage the store and delete products. Staff can create and edit products.
        Only the owner can invite or revoke team members.
      </p>
      {notice ? <div className="mt-4"><Alert tone="success">{notice}</Alert></div> : null}
      {error ? <div className="mt-4"><Alert>{error}</Alert></div> : null}

      {isOwner ? (
        <Card className="mt-6">
          <h2 className="font-semibold">Invite a team member</h2>
          <form onSubmit={invite} noValidate className="mt-4 grid gap-4 sm:grid-cols-[1fr_10rem_auto] sm:items-end">
            <Field label="Email" htmlFor="invite-email">
              <Input id="invite-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </Field>
            <Field label="Role" htmlFor="invite-role">
              <Select id="invite-role" value={role} onChange={(e) => setRole(e.target.value as "ADMIN" | "STAFF")}>
                <option value="STAFF">Staff</option>
                <option value="ADMIN">Admin</option>
              </Select>
            </Field>
            <Button type="submit" loading={busy}>Send invite</Button>
          </form>
        </Card>
      ) : (
        <div className="mt-6"><Alert tone="warning">Only the owner can send or revoke invitations. You can see pending invitations below.</Alert></div>
      )}

      <section aria-labelledby="pending" className="mt-8">
        <h2 id="pending" className="mb-3 text-lg font-semibold">Pending invitations</h2>
        {invitations === null ? <LoadingRows rows={3} label="Loading invitations" /> : null}
        {invitations !== null && invitations.length === 0 ? (
          <EmptyState title="No pending invitations" body="Invitations you send will appear here until they are accepted, revoked or expire." />
        ) : null}
        {invitations && invitations.length > 0 ? (
          <ul className="divide-y divide-line/70 overflow-hidden rounded-[var(--radius-card)] border border-line/80 bg-surface shadow-[var(--shadow-card)]">
            {invitations.map((inv) => (
              <li key={inv.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                <div>
                  <p className="font-semibold">{inv.email}</p>
                  <p className="text-sm text-ink-soft">{inv.role} · expires {formatDate(inv.expiresAt)}</p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge tone={inv.status === "EXPIRED" ? "danger" : "warning"}>{inv.status}</Badge>
                  {isOwner ? <Button variant="ghost" onClick={() => setToRevoke(inv)}>Revoke</Button> : null}
                </div>
              </li>
            ))}
          </ul>
        ) : null}
      </section>
      <ConfirmDialog open={!!toRevoke} title="Revoke invitation?"
        body={toRevoke ? `The invitation link for ${toRevoke.email} will stop working.` : ""}
        confirmLabel="Revoke" busy={busy}
        onCancel={() => setToRevoke(null)} onConfirm={() => void revoke()} />
    </div>
  );
}
export default function TeamPage() {
  return <MerchantShell><Team /></MerchantShell>;
}
