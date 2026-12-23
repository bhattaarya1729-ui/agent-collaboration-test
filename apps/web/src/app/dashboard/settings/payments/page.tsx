"use client";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { MerchantShell, useAuth } from "@/components/auth";
import { Alert, Badge, Button, Card, ConfirmDialog, Field, Input, LoadingRows } from "@/components/ui";
import { api, API_BASE, ApiError, errorMessage } from "@/lib/api";
import { paymentConfigError, razorpayKeyMode } from "@/lib/commerce";
import { formatDate } from "@/lib/format";
import type { PaymentConfig } from "@/lib/types";

/**
 * Razorpay configuration (contract: OWNER only; secrets are encrypted at
 * rest and never returned — only a masked key id + webhook path come back).
 * Secret inputs are write-only: cleared after save, never stored locally,
 * never displayed. Each merchant uses their own Razorpay account; online
 * orders confirm only via the signed webhook at the URL shown here.
 */
function PaymentsSettings() {
  const { auth, store } = useAuth();
  const [config, setConfig] = useState<PaymentConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [keyId, setKeyId] = useState("");
  const [keySecret, setKeySecret] = useState("");
  const [webhookSecret, setWebhookSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const load = useCallback(async () => {
    try {
      setConfig((await api.getPaymentConfig()).config);
    } catch (err) { setError(errorMessage(err)); } finally { setLoading(false); }
  }, []);
  useEffect(() => { if (auth?.role === "OWNER") void load(); else setLoading(false); }, [auth?.role, load]);

  if (auth?.role !== "OWNER") {
    return (
      <div className="mx-auto max-w-2xl">
        <h1 className="text-3xl font-bold tracking-tight">Payments</h1>
        <div className="mt-4">
          <Alert tone="warning">
            Only the store owner can view or change payment gateway settings.
          </Alert>
        </div>
      </div>
    );
  }
  if (loading) return <LoadingRows label="Loading payment settings" />;

  const webhookUrl = config?.configured && config.webhookPath
    ? `${API_BASE}${config.webhookPath}`
    : store ? `${API_BASE}/api/v1/webhooks/razorpay/${store.slug}` : null;
  const mode = razorpayKeyMode(keyId.trim());

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const local = paymentConfigError({ keyId, keySecret, webhookSecret });
    setErrors(local);
    if (Object.keys(local).length) return;
    setBusy(true); setError(null); setMsg(null);
    try {
      const { config: saved } = await api.putPaymentConfig({
        provider: "RAZORPAY", keyId: keyId.trim(), keySecret, webhookSecret,
      });
      setConfig(saved);
      setKeyId(""); setKeySecret(""); setWebhookSecret("");
      setMsg("Payment settings saved. Secrets are stored encrypted and are never shown again.");
    } catch (err) {
      if (err instanceof ApiError) setErrors(err.fieldErrors);
      setError(errorMessage(err));
    } finally { setBusy(false); }
  };
  const remove = async () => {
    setBusy(true); setError(null); setMsg(null);
    try {
      await api.deletePaymentConfig();
      setConfig({ configured: false });
      setMsg("Payment configuration removed. Online checkout is now unavailable; cash on delivery and manual payment still work.");
    } catch (err) { setError(errorMessage(err)); } finally { setBusy(false); setConfirmDelete(false); }
  };

  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="text-3xl font-bold tracking-tight">Payments</h1>
      <p className="mt-2 text-ink-soft">
        Connect your own Razorpay account to accept online payments. Money goes to your
        Razorpay account — the platform never holds it. Orders are confirmed only when
        Razorpay sends the signed payment webhook, never from the checkout window alone.
      </p>
      {msg ? <div className="mt-4"><Alert tone="success">{msg}</Alert></div> : null}
      {error ? <div className="mt-4"><Alert>{error}</Alert></div> : null}

      <Card className="mt-6">
        <h2 className="font-semibold">Current configuration</h2>
        {config?.configured ? (
          <dl className="mt-3 space-y-1.5 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <dt className="text-ink-soft">Status</dt>
              <dd><Badge tone="success">Configured</Badge></dd>
              <dd className="text-ink-soft">{config.provider} · key {config.keyIdMasked} · updated {formatDate(config.updatedAt)}</dd>
            </div>
            {webhookUrl ? (
              <div>
                <dt className="text-ink-soft">Webhook URL (set this in your Razorpay dashboard)</dt>
                <dd className="mt-1 break-all rounded-lg bg-accent-soft px-3 py-2 font-mono text-xs">{webhookUrl}</dd>
              </div>
            ) : null}
          </dl>
        ) : (
          <p className="mt-2 text-sm text-ink-soft">
            <Badge tone="warning">Not configured</Badge>{" "}
            Online checkout will tell customers it is unavailable until you save Razorpay
            credentials below. Cash on delivery and manual payment work without it.
          </p>
        )}
        {webhookUrl && !config?.configured ? (
          <p className="mt-3 text-sm text-ink-soft">
            Your webhook URL will be{" "}
            <span className="break-all font-mono text-xs">{webhookUrl}</span> — add it in
            Razorpay with the same webhook secret you save here.
          </p>
        ) : null}
      </Card>

      <Card className="mt-6">
        <h2 className="font-semibold">{config?.configured ? "Replace credentials" : "Connect Razorpay"}</h2>
        <p className="mt-1 text-sm text-ink-soft">
          Use test-mode keys (<span className="font-mono text-xs">rzp_test_…</span>) to try
          checkout safely, then replace them with live keys when you are ready. All three
          values are required every time; secrets cannot be read back.
        </p>
        <form onSubmit={submit} noValidate className="mt-4 space-y-4">
          <Field label="Razorpay key ID" htmlFor="pay-key-id" error={errors.keyId}
            hint={mode === "test" ? "Test-mode key — no real money will move."
              : mode === "live" ? "Live key — real payments will be accepted." : undefined}>
            <Input id="pay-key-id" value={keyId} autoComplete="off" maxLength={128}
              placeholder="rzp_test_…" onChange={(e) => setKeyId(e.target.value)} />
          </Field>
          <Field label="Razorpay key secret" htmlFor="pay-key-secret" error={errors.keySecret}>
            <Input id="pay-key-secret" type="password" value={keySecret} autoComplete="new-password"
              maxLength={256} onChange={(e) => setKeySecret(e.target.value)} />
          </Field>
          <Field label="Webhook secret" htmlFor="pay-webhook-secret" error={errors.webhookSecret}
            hint="The secret you set for the webhook URL above in Razorpay. Used to verify payment confirmations.">
            <Input id="pay-webhook-secret" type="password" value={webhookSecret} autoComplete="new-password"
              maxLength={256} onChange={(e) => setWebhookSecret(e.target.value)} />
          </Field>
          <Button type="submit" loading={busy}>Save payment settings</Button>
        </form>
      </Card>

      {config?.configured ? (
        <Card className="mt-6">
          <h2 className="font-semibold">Remove configuration</h2>
          <p className="mt-1 text-sm text-ink-soft">
            Online checkout becomes unavailable immediately. Existing orders are unaffected.
          </p>
          <div className="mt-4">
            <Button variant="danger" onClick={() => setConfirmDelete(true)}>Remove payment configuration</Button>
          </div>
        </Card>
      ) : null}
      <ConfirmDialog open={confirmDelete} title="Remove payment configuration?"
        body="Online checkout will stop working until you save credentials again."
        confirmLabel="Remove configuration" busy={busy}
        onCancel={() => setConfirmDelete(false)} onConfirm={() => void remove()} />
    </div>
  );
}
export default function PaymentsSettingsPage() {
  return <MerchantShell><PaymentsSettings /></MerchantShell>;
}
