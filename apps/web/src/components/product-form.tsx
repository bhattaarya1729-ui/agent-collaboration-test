"use client";
import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Alert, Button, Card, Field, Input, Select, Textarea } from "./ui";
import { useAuth } from "./auth";
import { ImageManager } from "./image-manager";
import { VariantManager } from "./variant-manager";
import { api, ApiError, errorMessage } from "@/lib/api";
import {
  buildCategoryTree, categoryPathLabel, flattenCategoryTree, minOrderQtyError,
  PURCHASE_TYPES, wholesaleError,
} from "@/lib/catalogue";
import { paiseToRupeeInput, parseRupeesToPaise } from "@/lib/format";
import { bpsToTaxPercent, taxPercentToBps } from "@/lib/commerce";
import type { Category, Product, PurchaseType, Status } from "@/lib/types";

interface VariantDraft { name: string; sku: string; price: string; wholesale: string; stock: string }

/**
 * Product create/edit incl. Stage 3: category assignment, retail/wholesale
 * pricing + MOQ + purchase type. Existing products also get variant CRUD,
 * inventory ledger and image-metadata managers below the main form.
 * No quantity tiers exist in the contract, so none are offered.
 */
export function ProductForm({ existing }: { existing?: Product }) {
  const router = useRouter();
  const { auth } = useAuth();
  const canDelete = auth?.role !== "STAFF";
  const [name, setName] = useState(existing?.name ?? "");
  const [sku, setSku] = useState(existing?.sku ?? "");
  const [price, setPrice] = useState(existing ? paiseToRupeeInput(existing.pricePaise) : "");
  const [compareAt, setCompareAt] = useState(
    existing?.compareAtPricePaise != null ? paiseToRupeeInput(existing.compareAtPricePaise) : "",
  );
  const [description, setDescription] = useState(existing?.description ?? "");
  const [status, setStatus] = useState<Status>(existing?.status ?? "DRAFT");
  const [categoryId, setCategoryId] = useState(existing?.categoryId ?? existing?.category?.id ?? "");
  const [categories, setCategories] = useState<Category[] | null>(null);
  const [categoriesError, setCategoriesError] = useState<string | null>(null);
  const [purchaseType, setPurchaseType] = useState<PurchaseType>(existing?.purchaseType ?? "BOTH");
  const [wholesale, setWholesale] = useState(
    existing?.wholesalePricePaise != null ? paiseToRupeeInput(existing.wholesalePricePaise) : "");
  const [minOrderQty, setMinOrderQty] = useState(String(existing?.minOrderQty ?? 1));
  const [taxPercent, setTaxPercent] = useState(bpsToTaxPercent(existing?.taxRateBps));
  const [variants, setVariants] = useState<VariantDraft[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.listCategories()
      .then((r) => setCategories(r.categories))
      .catch((err) => { setCategories([]); setCategoriesError(errorMessage(err)); });
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const local: Record<string, string> = {};
    if (!name.trim()) local.name = "Enter a product name.";
    if (!sku.trim()) local.sku = "SKU is required.";
    const pricePaise = parseRupeesToPaise(price);
    if (pricePaise === null) local.pricePaise = "Enter a price like 499 or 499.50.";
    const compareAtPaise = compareAt.trim() ? parseRupeesToPaise(compareAt) : null;
    if (compareAt.trim() && compareAtPaise === null) local.compareAtPricePaise = "Enter a valid compare-at price.";
    const wholesalePaise = wholesale.trim() ? parseRupeesToPaise(wholesale) : null;
    if (wholesale.trim() && wholesalePaise === null) local.wholesalePricePaise = "Enter a valid wholesale price.";
    const wErr = wholesaleError(pricePaise, wholesalePaise);
    if (wErr && !local.wholesalePricePaise) local.wholesalePricePaise = wErr;
    const moqErr = minOrderQtyError(minOrderQty);
    if (moqErr) local.minOrderQty = moqErr;
    const taxRateBps = taxPercentToBps(taxPercent);
    if (taxRateBps === null) local.taxRateBps = "Enter a GST rate between 0 and 100, like 18 or 2.5.";
    const variantPayload = variants
      .filter((v) => v.name.trim() || v.sku.trim() || v.price.trim())
      .map((v, i) => {
        const vp = parseRupeesToPaise(v.price);
        if (!v.name.trim()) local[`variants.${i}.name`] = "Variant name is required.";
        if (!v.sku.trim()) local[`variants.${i}.sku`] = "Variant SKU is required.";
        if (vp === null) local[`variants.${i}.pricePaise`] = "Enter a valid variant price.";
        const vw = v.wholesale.trim() ? parseRupeesToPaise(v.wholesale) : null;
        if (v.wholesale.trim() && vw === null) local[`variants.${i}.wholesalePricePaise`] = "Enter a valid variant wholesale price.";
        const vwErr = wholesaleError(vp, vw);
        if (vwErr && !local[`variants.${i}.wholesalePricePaise`]) local[`variants.${i}.wholesalePricePaise`] = vwErr;
        const stock = v.stock.trim() === "" ? 0 : Number(v.stock);
        if (!Number.isInteger(stock) || stock < 0) local[`variants.${i}.stock`] = "Stock must be a whole number, 0 or more.";
        return {
          name: v.name.trim(), sku: v.sku.trim(), pricePaise: vp ?? 0, stock,
          ...(vw !== null ? { wholesalePricePaise: vw } : {}),
        };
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
          categoryId: categoryId || null,
          purchaseType,
          wholesalePricePaise: wholesalePaise,
          minOrderQty: Number(minOrderQty),
          taxRateBps: taxRateBps ?? 0,
        });
        router.replace("/dashboard/products");
      } else {
        await api.createProduct({
          name: name.trim(), sku: sku.trim(), pricePaise,
          ...(compareAtPaise !== null ? { compareAtPricePaise: compareAtPaise } : {}),
          ...(description.trim() ? { description: description.trim() } : {}),
          status,
          ...(categoryId ? { categoryId } : {}),
          purchaseType,
          ...(wholesalePaise !== null ? { wholesalePricePaise: wholesalePaise } : {}),
          minOrderQty: Number(minOrderQty),
          taxRateBps: taxRateBps ?? 0,
          ...(variantPayload.length ? { variants: variantPayload } : {}),
        });
        router.replace("/dashboard/products");
      }
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError) setErrors(err.fieldErrors);
      setFormError(errorMessage(err));
    } finally { setBusy(false); }
  };

  const flatCategories = categories ? flattenCategoryTree(buildCategoryTree(categories)) : [];

  return (
    <div className="space-y-6">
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
            <Field label="Price (₹)" htmlFor="p-price" error={errors.pricePaise} hint="Retail price.">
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
            <Field label="Category" htmlFor="p-category" error={errors.categoryId}
              hint={categories !== null && categories.length === 0
                ? "No categories yet — create one from the Categories page."
                : "Shown on the storefront when the category is published."}>
              <Select id="p-category" value={categoryId} disabled={categories === null}
                onChange={(e) => setCategoryId(e.target.value)}>
                <option value="">No category</option>
                {flatCategories.map(({ category: c, depth }) => (
                  <option key={c.id} value={c.id}>
                    {"  ".repeat(depth - 1)}{c.name}{c.status === "DRAFT" ? " (draft)" : ""}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          {categoriesError ? (
            <p className="mt-3 text-sm text-danger" role="alert">
              Could not load categories: {categoriesError}
            </p>
          ) : null}
          {categories !== null && categories.length === 0 && auth?.role !== "STAFF" ? (
            <p className="mt-3 text-sm text-ink-soft">
              <Link className="font-semibold text-accent-strong underline decoration-accent/40 underline-offset-4 hover:decoration-accent" href="/dashboard/categories">Create a category</Link>
              {" "}to organise your catalogue.
            </p>
          ) : null}
          {existing?.category && categories ? (
            <p className="mt-3 text-sm text-ink-soft">
              Current category: {categoryPathLabel(categories, existing.category.id) || existing.category.name}
            </p>
          ) : null}
          <div className="mt-4">
            <Field label="Description (plain text)" htmlFor="p-desc" error={errors.description}>
              <Textarea id="p-desc" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={5000} rows={5} />
            </Field>
          </div>
        </Card>

        <Card>
          <h2 className="font-semibold">Retail &amp; wholesale pricing</h2>
          <p className="mt-1 text-sm text-ink-soft">
            Wholesale price must not exceed the retail price. Wholesale prices are shown
            publicly on the storefront; enquiry-only products show an enquiry
            call-to-action instead of a buy price.
          </p>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <Field label="Purchase type" htmlFor="p-purchase-type" error={errors.purchaseType}
              hint={PURCHASE_TYPES.find((p) => p.value === purchaseType)?.hint}>
              <Select id="p-purchase-type" value={purchaseType}
                onChange={(e) => setPurchaseType(e.target.value as PurchaseType)}>
                {PURCHASE_TYPES.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
              </Select>
            </Field>
            <Field label="Wholesale price (₹, optional)" htmlFor="p-wholesale" error={errors.wholesalePricePaise}
              hint="Leave blank for no wholesale price (retail applies).">
              <Input id="p-wholesale" inputMode="decimal" value={wholesale}
                onChange={(e) => setWholesale(e.target.value)} placeholder="350.00"
                aria-invalid={!!errors.wholesalePricePaise} />
            </Field>
            <Field label="Minimum order quantity" htmlFor="p-moq" error={errors.minOrderQty}
              hint="Bulk/wholesale minimum. 1 means no minimum.">
              <Input id="p-moq" inputMode="numeric" value={minOrderQty}
                onChange={(e) => setMinOrderQty(e.target.value)} aria-invalid={!!errors.minOrderQty} />
            </Field>
            <Field label="GST rate (%)" htmlFor="p-tax" error={errors.taxRateBps}
              hint="Merchant-configured; confirm the applicable rate with your CA. 0 means no GST added at checkout.">
              <Input id="p-tax" inputMode="decimal" value={taxPercent}
                onChange={(e) => setTaxPercent(e.target.value)} aria-invalid={!!errors.taxRateBps} />
            </Field>
          </div>
        </Card>

        {!existing ? (
          <Card>
            <h2 className="font-semibold">Variants</h2>
            <p className="mt-1 text-sm text-ink-soft">
              Optional. You can also add, edit and delete variants — and manage stock,
              stock history and images — on the product page after creating it.
            </p>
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
                  <Field label="Variant wholesale price (₹, optional)" htmlFor={`v-wholesale-${i}`}
                    error={errors[`variants.${i}.wholesalePricePaise`]}>
                    <Input id={`v-wholesale-${i}`} inputMode="decimal" value={v.wholesale}
                      onChange={(e) => setVariants((vs) => vs.map((x, j) => j === i ? { ...x, wholesale: e.target.value } : x))} />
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
                onClick={() => setVariants((vs) => [...vs, { name: "", sku: "", price: "", wholesale: "", stock: "0" }])}>
                Add variant
              </Button>
            </div>
          </Card>
        ) : null}

        <div className="flex gap-3">
          <Button type="submit" loading={busy}>{existing ? "Save changes" : "Create product"}</Button>
          <Button type="button" variant="secondary" onClick={() => router.push("/dashboard/products")}>Cancel</Button>
        </div>
      </form>

      {existing ? (
        <>
          <VariantManager product={existing} canDelete={canDelete} />
          <ImageManager product={existing} canDelete={canDelete} />
        </>
      ) : null}
    </div>
  );
}
