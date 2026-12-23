"use client";
import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Alert, Button, Card, Field, Input, Select, Textarea } from "./ui";
import { api, ApiError, errorMessage } from "@/lib/api";
import { formatPaise, paiseToRupeeInput, parseRupeesToPaise } from "@/lib/format";
import type { Product, Status } from "@/lib/types";

interface VariantDraft { name: string; sku: string; price: string; stock: string }

export function ProductForm({ existing }: { existing?: Product }) {
  const router = useRouter();
  const [name, setName] = useState(existing?.name ?? "");
  const [sku, setSku] = useState(existing?.sku ?? "");
  const [price, setPrice] = useState(existing ? paiseToRupeeInput(existing.pricePaise) : "");
  const [compareAt, setCompareAt] = useState(
    existing?.compareAtPricePaise != null ? paiseToRupeeInput(existing.compareAtPricePaise) : "",
  );
  const [description, setDescription] = useState(existing?.description ?? "");
  const [status, setStatus] = useState<Status>(existing?.status ?? "DRAFT");
  const [variants, setVariants] = useState<VariantDraft[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const local: Record<string, string> = {};
    if (!name.trim()) local.name = "Enter a product name.";
    if (!sku.trim()) local.sku = "SKU is required.";
    const pricePaise = parseRupeesToPaise(price);
    if (pricePaise === null) local.pricePaise = "Enter a price like 499 or 499.50.";
    const compareAtPaise = compareAt.trim() ? parseRupeesToPaise(compareAt) : null;
    if (compareAt.trim() && compareAtPaise === null) local.compareAtPricePaise = "Enter a valid compare-at price.";
    const variantPayload = variants
      .filter((v) => v.name.trim() || v.sku.trim() || v.price.trim())
      .map((v, i) => {
        const vp = parseRupeesToPaise(v.price);
        if (!v.name.trim()) local[`variants.${i}.name`] = "Variant name is required.";
        if (!v.sku.trim()) local[`variants.${i}.sku`] = "Variant SKU is required.";
        if (vp === null) local[`variants.${i}.pricePaise`] = "Enter a valid variant price.";
        const stock = v.stock.trim() === "" ? 0 : Number(v.stock);
        if (!Number.isInteger(stock) || stock < 0) local[`variants.${i}.stock`] = "Stock must be a whole number, 0 or more.";
        return { name: v.name.trim(), sku: v.sku.trim(), pricePaise: vp ?? 0, stock };
      });
    setErrors(local);
    if (Object.keys(local).length) return;
    setBusy(true); setFormError(null);
    try {
      if (existing) {
        await api.updateProduct(existing.id, {
          name: name.trim(), sku: sku.trim(), pricePaise,
          compareAtPricePaise: compareAtPaise,
          description: description.trim() ? description.trim() : null,
          status,
        });
      } else {
        await api.createProduct({
          name: name.trim(), sku: sku.trim(), pricePaise,
          ...(compareAtPaise !== null ? { compareAtPricePaise: compareAtPaise } : {}),
          ...(description.trim() ? { description: description.trim() } : {}),
          status,
          ...(variantPayload.length ? { variants: variantPayload } : {}),
        });
      }
      router.replace("/dashboard/products");
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError) setErrors(err.fieldErrors);
      setFormError(errorMessage(err));
    } finally { setBusy(false); }
  };

  return (
    <form onSubmit={submit} noValidate className="space-y-6">
      {formError ? <Alert>{formError}</Alert> : null}
      <Card>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Product name" htmlFor="p-name" error={errors.name}>
            <Input id="p-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={200} aria-invalid={!!errors.name} />
          </Field>
          <Field label="SKU" htmlFor="p-sku" error={errors.sku} hint="Unique across your products and variants.">
            <Input id="p-sku" value={sku} onChange={(e) => setSku(e.target.value)} maxLength={64} aria-invalid={!!errors.sku} />
          </Field>
          <Field label="Price (₹)" htmlFor="p-price" error={errors.pricePaise}>
            <Input id="p-price" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="499.00" aria-invalid={!!errors.pricePaise} />
          </Field>
          <Field label="Compare-at price (₹, optional)" htmlFor="p-compare" error={errors.compareAtPricePaise}>
            <Input id="p-compare" inputMode="decimal" value={compareAt} onChange={(e) => setCompareAt(e.target.value)} placeholder="799.00" />
          </Field>
          <Field label="Status" htmlFor="p-status">
            <Select id="p-status" value={status} onChange={(e) => setStatus(e.target.value as Status)}>
              <option value="DRAFT">Draft — hidden</option>
              <option value="PUBLISHED">Published — visible on storefront</option>
            </Select>
          </Field>
        </div>
        <div className="mt-4">
          <Field label="Description (plain text)" htmlFor="p-desc" error={errors.description}>
            <Textarea id="p-desc" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={5000} rows={5} />
          </Field>
        </div>
      </Card>

      <Card>
        <h2 className="font-semibold">Variants</h2>
        {existing ? (
          existing.variants.length ? (
            <>
              <p className="mt-1 text-sm text-ink-soft">Variants are created with the product and cannot be edited yet.</p>
              <ul className="mt-4 divide-y divide-line">
                {existing.variants.map((v) => (
                  <li key={v.id} className="flex flex-wrap justify-between gap-2 py-3 text-sm">
                    <span className="font-medium">{v.name} <span className="text-ink-soft">· SKU {v.sku}</span></span>
                    <span>{formatPaise(v.pricePaise)} · {v.stock} in stock</span>
                  </li>
                ))}
              </ul>
            </>
          ) : <p className="mt-1 text-sm text-ink-soft">This product has no variants. Variants can only be added when a product is created.</p>
        ) : (
          <>
            <p className="mt-1 text-sm text-ink-soft">Optional. Variants are created with the product and cannot be edited later yet, so check SKUs, prices and stock before saving.</p>
            <div className="mt-4 space-y-4">
              {variants.map((v, i) => (
                <fieldset key={i} className="grid gap-3 rounded-lg border border-line p-4 sm:grid-cols-2">
                  <legend className="px-1 text-sm font-semibold">Variant {i + 1}</legend>
                  <Field label="Name" htmlFor={`v-name-${i}`} error={errors[`variants.${i}.name`]}>
                    <Input id={`v-name-${i}`} value={v.name} maxLength={120}
                      onChange={(e) => setVariants((vs) => vs.map((x, j) => j === i ? { ...x, name: e.target.value } : x))} />
                  </Field>
                  <Field label="SKU" htmlFor={`v-sku-${i}`} error={errors[`variants.${i}.sku`]}>
                    <Input id={`v-sku-${i}`} value={v.sku} maxLength={64}
                      onChange={(e) => setVariants((vs) => vs.map((x, j) => j === i ? { ...x, sku: e.target.value } : x))} />
                  </Field>
                  <Field label="Price (₹)" htmlFor={`v-price-${i}`} error={errors[`variants.${i}.pricePaise`]}>
                    <Input id={`v-price-${i}`} inputMode="decimal" value={v.price}
                      onChange={(e) => setVariants((vs) => vs.map((x, j) => j === i ? { ...x, price: e.target.value } : x))} />
                  </Field>
                  <Field label="Stock" htmlFor={`v-stock-${i}`} error={errors[`variants.${i}.stock`]}>
                    <Input id={`v-stock-${i}`} inputMode="numeric" value={v.stock}
                      onChange={(e) => setVariants((vs) => vs.map((x, j) => j === i ? { ...x, stock: e.target.value } : x))} />
                  </Field>
                  <div>
                    <Button type="button" variant="ghost" onClick={() => setVariants((vs) => vs.filter((_, j) => j !== i))}>
                      Remove variant
                    </Button>
                  </div>
                </fieldset>
              ))}
              <Button type="button" variant="secondary"
                onClick={() => setVariants((vs) => [...vs, { name: "", sku: "", price: "", stock: "0" }])}>
                Add variant
              </Button>
            </div>
          </>
        )}
      </Card>

      <div className="flex gap-3">
        <Button type="submit" loading={busy}>{existing ? "Save changes" : "Create product"}</Button>
        <Button type="button" variant="secondary" onClick={() => router.push("/dashboard/products")}>Cancel</Button>
      </div>
    </form>
  );
}
