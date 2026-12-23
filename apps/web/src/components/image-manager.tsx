"use client";
import { useCallback, useState, type FormEvent } from "react";
import { Alert, Button, Card, ConfirmDialog, Field, Input } from "./ui";
import { api, ApiError, errorMessage } from "@/lib/api";
import { httpsUrlError } from "@/lib/catalogue";
import type { Product, ProductImage } from "@/lib/types";

/**
 * Stage 3 product image metadata: merchant-supplied https URLs only.
 * There is no upload endpoint in the contract, so no upload control is faked.
 * All roles add/edit; delete is OWNER/ADMIN.
 */
export function ImageManager({ product, canDelete }: { product: Product; canDelete: boolean }) {
  const [images, setImages] = useState<ProductImage[]>(
    [...product.images].sort((a, b) => a.sortOrder - b.sortOrder));
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<ProductImage | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    const { product: fresh } = await api.getProduct(product.id);
    setImages([...fresh.images].sort((a, b) => a.sortOrder - b.sortOrder));
  }, [product.id]);

  const remove = async () => {
    if (!toDelete) return;
    setBusy(true); setError(null);
    try {
      await api.deleteImage(product.id, toDelete.id);
      setNotice("Image removed.");
      setToDelete(null);
      await refresh();
    } catch (err) { setError(errorMessage(err)); } finally { setBusy(false); }
  };

  return (
    <Card>
      <h2 className="font-semibold">Product images</h2>
      <p className="mt-1 text-sm text-ink-soft">
        Add https image URLs hosted elsewhere — direct upload is not available yet.
        The first image (lowest sort order) is the primary storefront image.
        {canDelete ? "" : " Your role can add and edit images but not delete them."}
      </p>
      {notice ? <div className="mt-3"><Alert tone="success">{notice}</Alert></div> : null}
      {error ? <div className="mt-3"><Alert>{error}</Alert></div> : null}
      {images.length === 0 ? (
        <p className="mt-4 text-sm text-ink-soft">No images yet. The storefront shows a placeholder until you add one.</p>
      ) : (
        <ul className="mt-4 space-y-3">
          {images.map((img, i) => (
            <li key={img.id} className="rounded-lg border border-line p-3">
              <div className="flex flex-wrap items-center gap-4">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={img.url} alt={img.altText ?? ""} loading="lazy"
                  className="h-16 w-16 rounded-lg object-cover" />
                <div className="min-w-0 flex-1 text-sm">
                  <p className="truncate font-medium">{img.altText ?? "No alt text"}{i === 0 ? " · primary" : ""}</p>
                  <p className="truncate text-ink-soft">{img.url}</p>
                  <p className="text-ink-soft">Sort order {img.sortOrder}</p>
                </div>
                <div className="flex gap-1">
                  <Button type="button" variant="ghost" aria-expanded={editingId === img.id}
                    onClick={() => setEditingId(editingId === img.id ? null : img.id)}>
                    {editingId === img.id ? "Close" : "Edit image"}
                  </Button>
                  {canDelete ? (
                    <Button type="button" variant="ghost" onClick={() => setToDelete(img)}>Delete image</Button>
                  ) : null}
                </div>
              </div>
              {editingId === img.id ? (
                <ImageForm productId={product.id} existing={img}
                  onDone={async (msg) => { setNotice(msg); setEditingId(null); await refresh(); }} />
              ) : null}
            </li>
          ))}
        </ul>
      )}
      <div className="mt-5 border-t border-line pt-5">
        <h3 className="text-sm font-semibold">Add image URL</h3>
        <ImageForm productId={product.id} nextSort={images.length}
          onDone={async (msg) => { setNotice(msg); await refresh(); }} />
      </div>
      <ConfirmDialog open={!!toDelete} title="Delete image?"
        body={toDelete ? `Remove this image (${toDelete.altText ?? toDelete.url}) from the product? The hosted file itself is not deleted.` : ""}
        confirmLabel="Delete image" busy={busy}
        onCancel={() => setToDelete(null)} onConfirm={() => void remove()} />
    </Card>
  );
}

function ImageForm({ productId, existing, nextSort = 0, onDone }: {
  productId: string; existing?: ProductImage; nextSort?: number; onDone: (msg: string) => Promise<void>;
}) {
  const prefix = existing ? `ei-${existing.id}` : "ni";
  const [url, setUrl] = useState(existing?.url ?? "");
  const [altText, setAltText] = useState(existing?.altText ?? "");
  const [sortOrder, setSortOrder] = useState(String(existing?.sortOrder ?? nextSort));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const local: Record<string, string> = {};
    const urlErr = httpsUrlError(url);
    if (urlErr) local.url = urlErr;
    const sort = Number(sortOrder);
    if (!Number.isInteger(sort) || sort < 0) local.sortOrder = "Sort order must be a whole number, 0 or more.";
    if (altText.length > 300) local.altText = "Alt text must be 300 characters or fewer.";
    setErrors(local);
    if (Object.keys(local).length) return;
    setBusy(true); setFormError(null);
    try {
      if (existing) {
        await api.updateImage(productId, existing.id, {
          url: url.trim(), altText: altText.trim() ? altText.trim() : null, sortOrder: sort,
        });
        await onDone("Image updated.");
      } else {
        await api.createImage(productId, {
          url: url.trim(),
          ...(altText.trim() ? { altText: altText.trim() } : {}),
          sortOrder: sort,
        });
        setUrl(""); setAltText(""); setSortOrder(String(sort + 1));
        await onDone("Image added.");
      }
    } catch (err) {
      if (err instanceof ApiError) setErrors(err.fieldErrors);
      setFormError(errorMessage(err));
    } finally { setBusy(false); }
  };

  return (
    <form onSubmit={submit} noValidate className="mt-3">
      {formError ? <div className="mb-3"><Alert>{formError}</Alert></div> : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Image URL (https)" htmlFor={`${prefix}-url`} error={errors.url}>
          <Input id={`${prefix}-url`} type="url" value={url} maxLength={2048}
            placeholder="https://cdn.example.com/product.jpg"
            onChange={(e) => setUrl(e.target.value)} aria-invalid={!!errors.url} />
        </Field>
        <Field label="Alt text (optional)" htmlFor={`${prefix}-alt`} error={errors.altText}
          hint="Describes the image for screen readers.">
          <Input id={`${prefix}-alt`} value={altText} maxLength={300} onChange={(e) => setAltText(e.target.value)} />
        </Field>
        <Field label="Sort order" htmlFor={`${prefix}-sort`} error={errors.sortOrder}>
          <Input id={`${prefix}-sort`} inputMode="numeric" value={sortOrder} onChange={(e) => setSortOrder(e.target.value)} />
        </Field>
      </div>
      <div className="mt-4">
        <Button type="submit" variant={existing ? "primary" : "secondary"} loading={busy}>
          {existing ? "Save image" : "Add image"}
        </Button>
      </div>
    </form>
  );
}
