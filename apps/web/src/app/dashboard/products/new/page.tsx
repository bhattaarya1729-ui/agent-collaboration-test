"use client";
import { MerchantShell } from "@/components/auth";
import { ProductForm } from "@/components/product-form";

export default function NewProductPage() {
  return (
    <MerchantShell>
      <h1 className="mb-6 text-4xl font-extrabold">Add product</h1>
      <ProductForm />
    </MerchantShell>
  );
}
