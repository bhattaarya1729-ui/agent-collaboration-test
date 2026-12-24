"use client";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { MerchantShell, useAuth } from "@/components/auth";
import {
  Alert, Badge, Button, Card, ConfirmDialog, EmptyState, Field, Input, LoadingRows, Select,
} from "@/components/ui";
import { api, ApiError, errorMessage } from "@/lib/api";
import {
  buildCategoryTree, categoryDescendantIds, flattenCategoryTree,
} from "@/lib/catalogue";
import { deriveSlug, slugError } from "@/lib/format";
import type { Category, Status } from "@/lib/types";

/**
 * Stage 3 categories: nested (max depth 5, backend-enforced), flat list from
 * the API rendered as a tree. OWNER/ADMIN write; STAFF read-only (contract RBAC).
 * Deleting unassigns products and promotes children to roots (backend).
 */
function Categories() {
  const { auth } = useAuth();
  const canWrite = auth?.role !== "STAFF";
  const [categories, setCategories] = useState<Category[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editing, setEditing] = useState<Category | null>(null);
  const [toDelete, setToDelete] = useState<Category | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const r = await api.listCategories();
      setCategories(r.categories);
    } catch (err) { setError(errorMessage(err)); setCategories([]); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const remove = async () => {
    if (!toDelete) return;
    setBusy(true); setError(null);
    try {
      await api.deleteCategory(toDelete.id);
      setNotice(`Category “${toDelete.name}” deleted. Its products are now uncategorized and any subcategories moved to the top level.`);
      setToDelete(null);
      if (editing?.id === toDelete.id) setEditing(null);
      await load();
    } catch (err) { setError(errorMessage(err)); } finally { setBusy(false); }
  };

  const flat = categories ? flattenCategoryTree(buildCategoryTree(categories)) : [];

  return (
    <div>
      <h1 className="text-4xl font-extrabold">Categories</h1>
      <p className="mt-1 max-w-2xl text-sm text-ink-soft">
        Organise products into nested categories (up to 5 levels). Published categories
        appear on your storefront for browsing and filtering.
        {canWrite ? "" : " Your role can view categories but not change them."}
      </p>
      {notice ? <div className="mt-4"><Alert tone="success">{notice}</Alert></div> : null}
      {error ? (
        <div className="mt-4"><Alert>{error} <button className="font-bold underline" onClick={() => void load()}>Retry</button></Alert></div>
      ) : null}

      <div className="mt-6 grid items-start gap-6 lg:grid-cols-[1fr_22rem]">
        <div>
          {categories === null ? <LoadingRows label="Loading categories" /> : null}
          {categories !== null && categories.length === 0 && !error ? (
            <EmptyState title="No categories yet"
              body={canWrite
                ? "Create your first category, then assign products to it from the product form."
                : "No categories have been created yet. Ask an owner or admin to add some."} />
          ) : null}
          {flat.length > 0 ? (
            <ul className="divide-y divide-line/70 overflow-hidden rounded-[var(--radius-card)] border border-line/80 bg-surface shadow-[var(--shadow-card)]" aria-label="Category tree">
              {flat.map(({ category: c, depth }) => (
                <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 py-3 pr-4"
                  style={{ paddingLeft: `${1 + (depth - 1) * 1.5}rem` }}>
                  <div className="min-w-0">
                    <p className="font-medium">
                      {depth > 1 ? <span aria-hidden className="text-ink-soft">↳ </span> : null}
                      {c.name}
                    </p>
                    <p className="text-xs text-ink-soft">/{c.slug} · sort order {c.sortOrder} · level {depth}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge tone={c.status === "PUBLISHED" ? "success" : "neutral"}>
                      {c.status === "PUBLISHED" ? "Published" : "Draft"}
                    </Badge>
                    {canWrite ? (
                      <>
                        <Button variant="ghost" onClick={() => setEditing(c)}>Edit {c.name}</Button>
                        <Button variant="ghost" onClick={() => setToDelete(c)}>Delete {c.name}</Button>
                      </>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          ) : null}
        </div>

        {canWrite && categories !== null ? (
          <Card>
            <h2 className="font-semibold">{editing ? `Edit category` : "New category"}</h2>
            <CategoryForm
              key={editing?.id ?? "new"}
              categories={categories}
              existing={editing ?? undefined}
              onCancel={editing ? () => setEditing(null) : undefined}
              onDone={async (msg) => { setNotice(msg); setEditing(null); await load(); }}
            />
          </Card>
        ) : null}
      </div>

      <ConfirmDialog open={!!toDelete} title="Delete category?"
        body={toDelete
          ? `“${toDelete.name}” will be deleted. Products in it become uncategorized (they are not deleted) and subcategories move to the top level.`
          : ""}
        confirmLabel="Delete category" busy={busy}
        onCancel={() => setToDelete(null)} onConfirm={() => void remove()} />
    </div>
  );
}

function CategoryForm({ categories, existing, onDone, onCancel }: {
  categories: Category[];
  existing?: Category;
  onDone: (msg: string) => Promise<void>;
  onCancel?: () => void;
}) {
  const [name, setName] = useState(existing?.name ?? "");
  const [slug, setSlug] = useState(existing?.slug ?? "");
  const [slugTouched, setSlugTouched] = useState(!!existing);
  const [parentId, setParentId] = useState(existing?.parentId ?? "");
  const [sortOrder, setSortOrder] = useState(String(existing?.sortOrder ?? 0));
  const [status, setStatus] = useState<Status>(existing?.status ?? "PUBLISHED");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const excluded = existing ? categoryDescendantIds(categories, existing.id) : new Set<string>();
  const parentOptions = flattenCategoryTree(buildCategoryTree(categories))
    .filter(({ category: c, depth }) => !excluded.has(c.id) && depth < 5);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const local: Record<string, string> = {};
    if (!name.trim()) local.name = "Enter a category name.";
    const effectiveSlug = slug.trim() || deriveSlug(name);
    if (slug.trim()) {
      const err = slugError(slug.trim());
      if (err) local.slug = err;
    } else if (effectiveSlug && slugError(effectiveSlug)) {
      local.slug = "Could not derive a valid slug from that name — enter one manually.";
    }
    const sort = Number(sortOrder);
    if (!Number.isInteger(sort) || sort < 0) local.sortOrder = "Sort order must be a whole number, 0 or more.";
    setErrors(local);
    if (Object.keys(local).length) return;
    setBusy(true); setFormError(null);
    try {
      if (existing) {
        await api.updateCategory(existing.id, {
          name: name.trim(), slug: effectiveSlug,
          parentId: parentId || null, sortOrder: sort, status,
        });
        await onDone(`Category “${name.trim()}” updated.`);
      } else {
        await api.createCategory({
          name: name.trim(),
          ...(slug.trim() ? { slug: slug.trim() } : {}),
          ...(parentId ? { parentId } : {}),
          sortOrder: sort, status,
        });
        setName(""); setSlug(""); setSlugTouched(false); setParentId(""); setSortOrder("0"); setStatus("PUBLISHED");
        await onDone(`Category “${name.trim()}” created.`);
      }
    } catch (err) {
      if (err instanceof ApiError) setErrors(err.fieldErrors);
      setFormError(errorMessage(err));
    } finally { setBusy(false); }
  };

  return (
    <form onSubmit={submit} noValidate className="mt-4 space-y-4">
      {formError ? <Alert>{formError}</Alert> : null}
      <Field label="Category name" htmlFor="c-name" error={errors.name}>
        <Input id="c-name" value={name} maxLength={120} aria-invalid={!!errors.name}
          onChange={(e) => {
            setName(e.target.value);
            if (!slugTouched) setSlug(deriveSlug(e.target.value));
          }} />
      </Field>
      <Field label="Category slug" htmlFor="c-slug" error={errors.slug}
        hint="Used in storefront category filters. Unique within your store.">
        <Input id="c-slug" value={slug} maxLength={63} aria-invalid={!!errors.slug}
          onChange={(e) => { setSlug(e.target.value); setSlugTouched(true); }} />
      </Field>
      <Field label="Parent category" htmlFor="c-parent" error={errors.parentId}
        hint="Top level, or nested under another category (max 5 levels).">
        <Select id="c-parent" value={parentId} onChange={(e) => setParentId(e.target.value)}>
          <option value="">Top level (no parent)</option>
          {parentOptions.map(({ category: c, depth }) => (
            <option key={c.id} value={c.id}>{"  ".repeat(depth - 1)}{c.name}</option>
          ))}
        </Select>
      </Field>
      <Field label="Sort order" htmlFor="c-sort" error={errors.sortOrder} hint="Lower numbers appear first.">
        <Input id="c-sort" inputMode="numeric" value={sortOrder} onChange={(e) => setSortOrder(e.target.value)} />
      </Field>
      <Field label="Category status" htmlFor="c-status"
        hint="Draft categories are hidden from the storefront.">
        <Select id="c-status" value={status} onChange={(e) => setStatus(e.target.value as Status)}>
          <option value="PUBLISHED">Published — visible on storefront</option>
          <option value="DRAFT">Draft — hidden</option>
        </Select>
      </Field>
      <div className="flex gap-2">
        <Button type="submit" loading={busy}>{existing ? "Save category" : "Create category"}</Button>
        {onCancel ? <Button type="button" variant="secondary" onClick={onCancel}>Cancel</Button> : null}
      </div>
    </form>
  );
}

export default function CategoriesPage() {
  return <MerchantShell><Categories /></MerchantShell>;
}
