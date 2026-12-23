import { Badge } from "./ui";
import {
  customerTypeLabel, orderStatusLabel, orderStatusTone, paymentMethodLabel, taxRateLabel,
} from "@/lib/commerce";
import { formatDate, formatPaise } from "@/lib/format";
import type { Order, OrderItem, OrderStatus, PaymentMethod, PublicOrder } from "@/lib/types";

export function OrderStatusBadge({ status }: { status: OrderStatus }) {
  return <Badge tone={orderStatusTone(status)}>{orderStatusLabel(status)}</Badge>;
}
export function PaymentMethodText({ method }: { method: PaymentMethod }) {
  return <span>{paymentMethodLabel(method)}</span>;
}

/** Snapshot lines exactly as the backend froze them at checkout. */
export function OrderItemsTable({ items }: { items: OrderItem[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[34rem] text-left text-sm">
        <caption className="sr-only">Order items</caption>
        <thead>
          <tr className="border-b border-line text-ink-soft">
            <th scope="col" className="py-2 pr-3 font-semibold">Item</th>
            <th scope="col" className="py-2 pr-3 font-semibold">Qty</th>
            <th scope="col" className="py-2 pr-3 font-semibold">Unit price</th>
            <th scope="col" className="py-2 pr-3 font-semibold">Tax</th>
            <th scope="col" className="py-2 text-right font-semibold">Line total</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {items.map((i) => (
            <tr key={i.id}>
              <td className="py-3 pr-3">
                <span className="font-medium">{i.productName}</span>
                <span className="block text-ink-soft">
                  {i.variantName} · SKU {i.sku} · {customerTypeLabel(i.purchaseTypeApplied)} price
                </span>
              </td>
              <td className="py-3 pr-3">{i.quantity}</td>
              <td className="py-3 pr-3">{formatPaise(i.unitPricePaise)}</td>
              <td className="py-3 pr-3">
                {formatPaise(i.taxPaise)}
                <span className="block text-ink-soft">{taxRateLabel(i.taxRateBps)}</span>
              </td>
              <td className="py-3 text-right font-semibold">{formatPaise(i.lineTotalPaise)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Backend totals only — never recomputed client-side. */
export function TotalsBlock({ subtotalPaise, taxPaise, totalPaise }: {
  subtotalPaise: number; taxPaise: number; totalPaise: number;
}) {
  return (
    <dl className="space-y-1.5 text-sm">
      <div className="flex justify-between"><dt className="text-ink-soft">Subtotal</dt><dd>{formatPaise(subtotalPaise)}</dd></div>
      <div className="flex justify-between"><dt className="text-ink-soft">GST</dt><dd>{formatPaise(taxPaise)}</dd></div>
      <div className="flex justify-between border-t border-line pt-2 text-base font-bold">
        <dt>Total</dt><dd>{formatPaise(totalPaise)}</dd>
      </div>
    </dl>
  );
}

export function OrderTimeline({ order }: { order: Order | PublicOrder }) {
  const steps: [string, string | null][] = [
    ["Placed", order.createdAt],
    ["Confirmed", order.confirmedAt],
    ["Shipped", order.shippedAt],
    ["Delivered", order.deliveredAt],
    ["Cancelled", order.cancelledAt],
  ];
  return (
    <ol className="space-y-2 text-sm">
      {steps.filter(([, at]) => at).map(([label, at]) => (
        <li key={label} className="flex justify-between gap-4">
          <span className="font-medium">{label}</span>
          <span className="text-ink-soft">{formatDate(at!)}</span>
        </li>
      ))}
    </ol>
  );
}
