"use client";
import { useState, type FormEvent } from "react";
import { Alert, Button, Field, Input, Select } from "./ui";
import { api, ApiError, errorMessage } from "@/lib/api";
import { gstinError, phoneError } from "@/lib/commerce";
import { emailError } from "@/lib/format";
import type { Customer, CustomerStatus, CustomerType } from "@/lib/types";

/** Customer create/edit (contract fields only; delete is OWNER/ADMIN). */
export function CustomerForm({ existing, onSaved, onCancel }: {
  existing?: Customer;
  onSaved: (customer: Customer) => void;
  onCancel?: () => void;
}) {
  const [name, setName] = useState(existing?.name ?? "");
  const [email, setEmail] = useState(existing?.email ?? "");
  const [phone, setPhone] = useState(existing?.phone ?? "");
  const [gstin, setGstin] = useState(existing?.gstin ?? "");
  const [customerType, setCustomerType] = useState<CustomerType>(existing?.customerType ?? "RETAIL");
  const [status, setStatus] = useState<CustomerStatus>(existing?.status ?? "ACTIVE");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const prefix = existing ? "cust-edit" : "cust-new";

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const local: Record<string, string> = {};
    if (!name.trim()) local.name = "Enter the customer name.";
    if (email.trim() && emailError(email)) local.email = emailError(email)!;
    const ph = phoneError(phone); if (ph) local.phone = ph;
    const gs = gstinError(gstin); if (gs) local.gstin = gs;
    setErrors(local);
    if (Object.keys(local).length) return;
    setBusy(true); setFormError(null);
    const payload = {
      name: name.trim(),
      email: email.trim() ? email.trim() : null,
      phone: phone.trim() ? phone.trim() : null,
      gstin: gstin.trim() ? gstin.trim().toUpperCase() : null,
      customerType, status,
    };
    try {
      const { customer } = existing
        ? await api.updateCustomer(existing.id, payload)
        : await api.createCustomer(payload);
      onSaved(customer);
    } catch (err) {
      if (err instanceof ApiError) setErrors(err.fieldErrors);
      setFormError(errorMessage(err));
    } finally { setBusy(false); }
  };

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      {formError ? <Alert>{formError}</Alert> : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Name" htmlFor={`${prefix}-name`} error={errors.name}>
          <Input id={`${prefix}-name`} value={name} maxLength={200} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Email (optional)" htmlFor={`${prefix}-email`} error={errors.email}
          hint="Unique in your store when set.">
          <Input id={`${prefix}-email`} type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label="Phone (optional)" htmlFor={`${prefix}-phone`} error={errors.phone}>
          <Input id={`${prefix}-phone`} value={phone} maxLength={20} onChange={(e) => setPhone(e.target.value)} />
        </Field>
        <Field label="GSTIN (optional)" htmlFor={`${prefix}-gstin`} error={errors.gstin}>
          <Input id={`${prefix}-gstin`} value={gstin} maxLength={15} onChange={(e) => setGstin(e.target.value)} />
        </Field>
        <Field label="Customer type" htmlFor={`${prefix}-type`}>
          <Select id={`${prefix}-type`} value={customerType}
            onChange={(e) => setCustomerType(e.target.value as CustomerType)}>
            <option value="RETAIL">Retail</option>
            <option value="WHOLESALE">Wholesale</option>
          </Select>
        </Field>
        <Field label="Status" htmlFor={`${prefix}-status`}
          hint="Blocked customers cannot check out.">
          <Select id={`${prefix}-status`} value={status}
            onChange={(e) => setStatus(e.target.value as CustomerStatus)}>
            <option value="ACTIVE">Active</option>
            <option value="BLOCKED">Blocked</option>
          </Select>
        </Field>
      </div>
      <div className="flex gap-3">
        <Button type="submit" loading={busy}>{existing ? "Save customer" : "Add customer"}</Button>
        {onCancel ? <Button type="button" variant="secondary" onClick={onCancel}>Cancel</Button> : null}
      </div>
    </form>
  );
}
