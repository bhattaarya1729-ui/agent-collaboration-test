"use client";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Alert, Badge, Button, Card, ConfirmDialog, Field, Input, LoadingRows, Select } from "./ui";
import { api, ApiError, errorMessage } from "@/lib/api";
import { formatDelta, movementLabel, wholesaleError } from "@/lib/catalogue";
import { formatDate, formatPaise, paiseToRupeeInput, parseRupeesToPaise } from "@/lib/format";
import type { InventoryMovement, Product, StockReason, Variant } from "@/lib/types";

/**
 * Stage 3 variant CRUD + inventory ledger for an existing product.
 * All roles create/update/adjust stock; delete is OWNER/ADMIN (contract RBAC).
 * Stock PATCH sends the new absolute quantity; the backend writes the movement.
 */
export function VariantManager({ product, canDelete }: { product: Product; canDelete: boolean }) {
  const [variants, setVariants] = useState<Variant[]>(product.variants);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<Variant | null>(null);
  const [busy, setBusy] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [ledgerId, setLedgerId] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const { product: fresh } = await api.getProduct(product.id);
    setVariants(fresh.variants);
  }, [product.id]);

  const remove = async () => {
    if (!toDelete) return;
    setBusy(true); setError(null);
    try {
      await api.deleteVariant(product.id, toDelete.id);
      setNotice(`Variant “${toDelete.name}” deleted.`);
      setToDelete(null);
      await refresh();
    } catch (err) { setError(errorMessage(err)); } finally { setBusy(false); }
  };

  return (
    <Card>
      <h2 className="font-semibold">Variants &amp; inventory</h2>
      <p className="mt-1 text-sm text-ink-soft">
        Stock lives on variants. Changing stock records an entry in the inventory ledger.
        {canDelete ? "" : " Your role can add and edit variants but not delete them."}
      </p>
      {notice ? <div className="mt-3"><Alert tone="success">{notice}</Alert></div> : null}
      {error ? <div className="mt-3"><Alert>{error}</Alert></div> : null}

      {variants.length === 0 ? (
        <p className="mt-4 text-sm text-ink-soft">No variants yet. Add one below to track stock and variant pricing.</p>
      ) : (
        <ul className="mt-4 divide-y divide-line">
          {variants.map((v) => (
            <li key={v.id} className="py-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-medium">{v.name} <span className="text-sm text-ink-soft">· SKU {v.sku}</span></p>
                  <p className="text-sm text-ink-soft">
                    {formatPaise(v.pricePaise)}
                    {v.wholesalePricePaise != null ? ` · wholesale ${formatPaise(v.wholesalePricePaise)}` : ""}
                    {" · "}{v.stock} in stock
                  </p>
                </div>
                <div className="flex flex-wrap gap-1">
                  <Button type="button" variant="ghost"
                    aria-expanded={ledgerId === v.id}
                    onClick={() => setLedgerId(ledgerId === v.id ? null : v.id)}>
                    {ledgerId === v.id ? "Hide history" : "Stock history"}
                  </Button>
                  <Button type="button" variant="ghost"
                    aria-expanded={editingId === v.id}
                    onClick={() => setEditingId(editingId === v.id ? null : v.id)}>
                    {editingId === v.id ? "Close" : `Edit ${v.name}`}
                  </Button>
                  {canDelete ? (
                    <Button type="button" variant="ghost" onClick={() => setToDelete(v)}>
                      Delete {v.name}
                    </Button>
                  ) : null}
                </div>
              </div>
              {editingId === v.id ? (
                <VariantForm
                  productId={product.id} existing={v}
                  onDone={async (msg) => { setNotice(msg); setEditingId(null); await refresh(); }}
                />
              ) : null}
              {ledgerId === v.id ? <MovementLedger productId={product.id} variant={v} /> : null}
            </li>
          ))}
        </ul>
      )}

      <div className="mt-5 border-t border-line pt-5">
        <h3 className="text-sm font-semibold">Add variant</h3>
        <VariantForm productId={product.id}
          onDone={async (msg) => { setNotice(msg); await refresh(); }} />
      </div>

      <ConfirmDialog open={!!toDelete} title="Delete variant?"
        body={toDelete ? `“${toDelete.name}” (SKU ${toDelete.sku}) and its stock history will be permanently deleted.` : ""}
        confirmLabel="Delete variant" busy={busy}
        onCancel={() => setToDelete(null)} onConfirm={() => void remove()} />
    </Card>
  );
}

function VariantForm({ productId, existing, onDone }: {
  productId: string; existing?: Variant; onDone: (msg: string) => Promise<void>;
}) {
  const prefix = existing ? `ev-${existing.id}` : "nv";
  const [name, setName] = useState(existing?.name ?? "");
  const [sku, setSku] = useState(existing?.sku ?? "");
  const [price, setPrice] = useState(existing ? paiseToRupeeInput(existing.pricePaise) : "");
  const [wholesale, setWholesale] = useState(
    existing?.wholesalePricePaise != null ? paiseToRupeeInput(existing.wholesalePricePaise) : "");
  const [stock, setStock] = useState(String(existing?.stock ?? 0));
  const [reason, setReason] = useState<StockReason>("ADJUSTMENT");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const local: Record<string, string> = {};
    if (!name.trim()) local.name = "Variant name is required.";
    if (!sku.trim()) local.sku = "Variant SKU is required.";
    const pricePaise = parseRupeesToPaise(price);
    if (pricePaise === null) local.pricePaise = "Enter a valid variant price.";
    const wholesalePaise = wholesale.trim() ? parseRupeesToPaise(wholesale) : null;
    if (wholesale.trim() && wholesalePaise === null) local.wholesalePricePaise = "Enter a valid wholesale price.";
    const wErr = wholesaleError(pricePaise, wholesalePaise);
    if (wErr && !local.wholesalePricePaise) local.wholesalePricePaise = wErr;
    const stockNum = Number(stock);
    if (!Number.isInteger(stockNum) || stockNum < 0) local.stock = "Stock must be a whole number, 0 or more.";
    setErrors(local);
    if (Object.keys(local).length) return;
    setBusy(true); setFormError(null);
    try {
      if (existing) {
        const stockChanged = stockNum !== existing.stock;
        await api.updateVariant(productId, existing.id, {
          name: name.trim(), sku: sku.trim(), pricePaise, wholesalePricePaise: wholesalePaise,
          stock: stockNum, ...(stockChanged ? { stockReason: reason } : {}),
        });
        await onDone(stockChanged
          ? `Variant “${name.trim()}” updated; stock ${existing.stock} → ${stockNum} recorded in the ledger.`
          : `Variant “${name.trim()}” updated.`);
      } else {
        await api.createVariant(productId, {
          name: name.trim(), sku: sku.trim(), pricePaise,
          ...(wholesalePaise !== null ? { wholesalePricePaise: wholesalePaise } : {}),
          stock: stockNum,
        });
        setName(""); setSku(""); setPrice(""); setWholesale(""); setStock("0");
        await onDone(`Variant “${name.trim()}” added with ${stockNum} in stock.`);
      }
    } catch (err) {
      if (err instanceof ApiError) setErrors(err.fieldErrors);
      setFormError(errorMessage(err));
    } finally { setBusy(false); }
  };

  return (
    <form onSubmit={submit} noValidate className="mt-3 rounded-lg border border-line p-4">
      {formError ? <div className="mb-3"><Alert>{formError}</Alert></div> : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={existing ? "Variant name" : "Name"} htmlFor={`${prefix}-name`} error={errors.name}>
          <Input id={`${prefix}-name`} value={name} maxLength={120} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label={existing ? "Variant SKU" : "SKU"} htmlFor={`${prefix}-sku`} error={errors.sku}>
          <Input id={`${prefix}-sku`} value={sku} maxLength={64} onChange={(e) => setSku(e.target.value)} />
        </Field>
        <Field label={existing ? "Variant price (₹)" : "Price (₹)"} htmlFor={`${prefix}-price`} error={errors.pricePaise}>
          <Input id={`${prefix}-price`} inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />
        </Field>
        <Field label="Variant wholesale price (₹, optional)" htmlFor={`${prefix}-wholesale`} error={errors.wholesalePricePaise}
          hint="Overrides the product wholesale price for this variant.">
          <Input id={`${prefix}-wholesale`} inputMode="decimal" value={wholesale} onChange={(e) => setWholesale(e.target.value)} />
        </Field>
        <Field label={existing ? "Stock (new quantity)" : "Stock"} htmlFor={`${prefix}-stock`} error={errors.stock}>
          <Input id={`${prefix}-stock`} inputMode="numeric" value={stock} onChange={(e) => setStock(e.target.value)} />
        </Field>
        {existing ? (
          <Field label="Reason for stock change" htmlFor={`${prefix}-reason`}>
            <Select id={`${prefix}-reason`} value={reason} onChange={(e) => setReason(e.target.value as StockReason)}>
              <option value="ADJUSTMENT">Adjustment</option>
              <option value="RESTOCK">Restock</option>
              <option value="CORRECTION">Correction</option>
            </Select>
          </Field>
        ) : null}
      </div>
      <div className="mt-4">
        <Button type="submit" variant={existing ? "primary" : "secondary"} loading={busy}>
          {existing ? "Save variant" : "Add variant"}
        </Button>
      </div>
    </form>
  );
}

function MovementLedger({ productId, variant }: { productId: string; variant: Variant }) {
  const [movements, setMovements] = useState<InventoryMovement[] | null>(null);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (p: number) => {
    setError(null);
    try {
      const r = await api.listMovements(productId, variant.id, p, 10);
      setMovements((prev) => (p === 1 ? r.movements : [...(prev ?? []), ...r.movements]));
      setTotalPages(r.pagination.totalPages);
      setPage(p);
    } catch (err) { setError(errorMessage(err)); setMovements([]); }
  }, [productId, variant.id]);
  useEffect(() => { void load(1); }, [load]);

  return (
    <div className="mt-3 rounded-lg bg-accent-soft/50 p-4" aria-label={`Stock history for ${variant.name}`}>
      <h3 className="text-sm font-semibold">Stock history — {variant.name}</h3>
      {error ? <div className="mt-2"><Alert>{error} <button className="font-bold underline" onClick={() => void load(1)}>Retry</button></Alert></div> : null}
      {movements === null ? <div className="mt-3"><LoadingRows rows={2} label="Loading stock history" /></div> : null}
      {movements !== null && movements.length === 0 && !error ? (
        <p className="mt-2 text-sm text-ink-soft">No stock movements recorded yet.</p>
      ) : null}
      {movements && movements.length > 0 ? (
        <ul className="mt-2 divide-y divide-line text-sm">
          {movements.map((m) => (
            <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span>{movementLabel(m.reason)}</span>
              <span className="flex items-center gap-3">
                <Badge tone={m.delta > 0 ? "success" : m.delta < 0 ? "danger" : "neutral"}>{formatDelta(m.delta)}</Badge>
                <time dateTime={m.createdAt} className="text-ink-soft">{formatDate(m.createdAt)}</time>
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {page < totalPages ? (
        <div className="mt-3">
          <Button type="button" variant="secondary" onClick={() => void load(page + 1)}>Load older movements</Button>
        </div>
      ) : null}
    </div>
  );
}
