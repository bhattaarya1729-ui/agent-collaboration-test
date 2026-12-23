"use client";
import { use, useEffect, useState } from "react";
import { MerchantShell } from "@/components/auth";
import { ProductForm } from "@/components/product-form";
import { Alert, ButtonLink, LoadingRows } from "@/components/ui";
import { api, ApiError, errorMessage } from "@/lib/api";
import type { Product } from "@/lib/types";

function Edit({ id }: { id: string }) {
  const [product, setProduct] = useState<Product | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.getProduct(id)
      .then((r) => setProduct(r.product))
      .catch((err) => setError(err instanceof ApiError && err.status === 404 ? "Product not found." : errorMessage(err)));
  }, [id]);
  if (error) return <div className="space-y-4"><Alert>{error}</Alert><ButtonLink href="/dashboard/products" variant="secondary">Back to products</ButtonLink></div>;
  if (!product) return <LoadingRows label="Loading product" />;
  return (
    <>
      <h1 className="mb-6 text-3xl font-bold tracking-tight">Edit product</h1>
      <ProductForm existing={product} />
    </>
  );
}
export default function EditProductPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <MerchantShell><Edit id={id} /></MerchantShell>;
}
