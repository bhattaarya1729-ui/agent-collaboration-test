import { describe, expect, it } from "vitest";
import {
  addToCartError, allowedOrderTransitions, bpsToTaxPercent, defaultCartQuantity,
  gstinError, isTerminalOrderStatus, orderStatusLabel, paymentConfigError,
  paymentMethodLabel, phoneError, pincodeError, quantityError, razorpayKeyMode,
  shouldPollOrder, taxPercentToBps, taxRateLabel,
} from "@/lib/commerce";

describe("order state machine + RBAC (contract)", () => {
  it("STAFF can confirm and ship only", () => {
    expect(allowedOrderTransitions("PENDING_PAYMENT", "STAFF")).toEqual(["CONFIRMED"]);
    expect(allowedOrderTransitions("CONFIRMED", "STAFF")).toEqual(["SHIPPED"]);
    expect(allowedOrderTransitions("SHIPPED", "STAFF")).toEqual([]);
  });
  it("OWNER/ADMIN additionally deliver and cancel", () => {
    expect(allowedOrderTransitions("PENDING_PAYMENT", "OWNER")).toEqual(["CONFIRMED", "CANCELLED"]);
    expect(allowedOrderTransitions("CONFIRMED", "ADMIN")).toEqual(["SHIPPED", "CANCELLED"]);
    expect(allowedOrderTransitions("SHIPPED", "ADMIN")).toEqual(["DELIVERED"]);
  });
  it("terminal states offer no transitions; REFUNDED is webhook-only", () => {
    for (const s of ["DELIVERED", "CANCELLED", "REFUNDED"] as const) {
      expect(allowedOrderTransitions(s, "OWNER")).toEqual([]);
      expect(isTerminalOrderStatus(s)).toBe(true);
    }
    expect(allowedOrderTransitions("CONFIRMED", null)).toEqual([]);
  });
  it("labels contracted statuses and methods", () => {
    expect(orderStatusLabel("PENDING_PAYMENT")).toBe("Pending payment");
    expect(paymentMethodLabel("COD")).toBe("Cash on delivery");
    expect(paymentMethodLabel("ONLINE")).toContain("Razorpay");
  });
  it("polls only pending ONLINE orders (webhook confirmation)", () => {
    expect(shouldPollOrder("PENDING_PAYMENT", "ONLINE")).toBe(true);
    expect(shouldPollOrder("PENDING_PAYMENT", "COD")).toBe(false);
    expect(shouldPollOrder("CONFIRMED", "ONLINE")).toBe(false);
  });
});

describe("add-to-cart pricing-rule mirror", () => {
  const base = { minOrderQty: 5, quantity: 1, variantCount: 1 };
  it("enquiry-only is never cartable", () => {
    expect(addToCartError({ ...base, purchaseType: "ENQUIRY_ONLY", customerType: "WHOLESALE", quantity: 9 }))
      .toContain("enquiry only");
  });
  it("wholesale-only needs wholesale customer and MOQ", () => {
    expect(addToCartError({ ...base, purchaseType: "WHOLESALE", customerType: "RETAIL", quantity: 9 }))
      .toContain("wholesale");
    expect(addToCartError({ ...base, purchaseType: "WHOLESALE", customerType: "WHOLESALE", quantity: 2 }))
      .toContain("Minimum order quantity");
    expect(addToCartError({ ...base, purchaseType: "WHOLESALE", customerType: "WHOLESALE", quantity: 5 }))
      .toBeNull();
  });
  it("retail/BOTH below MOQ is allowed (retail price applies server-side)", () => {
    expect(addToCartError({ ...base, purchaseType: "BOTH", customerType: "WHOLESALE", quantity: 1 })).toBeNull();
    expect(addToCartError({ ...base, purchaseType: "RETAIL", customerType: "RETAIL", quantity: 1 })).toBeNull();
  });
  it("no variants / bad quantity blocked", () => {
    expect(addToCartError({ ...base, purchaseType: "BOTH", customerType: "RETAIL", variantCount: 0 }))
      .toContain("no purchasable options");
    expect(quantityError("0")).not.toBeNull();
    expect(quantityError("2.5")).not.toBeNull();
    expect(quantityError("3")).toBeNull();
  });
  it("default quantity respects wholesale MOQ", () => {
    expect(defaultCartQuantity("WHOLESALE", 10)).toBe(10);
    expect(defaultCartQuantity("BOTH", 10)).toBe(1);
  });
});

describe("checkout field validation mirrors", () => {
  it("GSTIN format", () => {
    expect(gstinError("")).toBeNull();
    expect(gstinError("27AAAPL1234C1Z5")).toBeNull();
    expect(gstinError("27aaapl1234c1z5")).toBeNull();
    expect(gstinError("BAD")).not.toBeNull();
  });
  it("pincode and phone", () => {
    expect(pincodeError("411001")).toBeNull();
    expect(pincodeError("011001")).not.toBeNull();
    expect(pincodeError("41101")).not.toBeNull();
    expect(phoneError("")).toBeNull();
    expect(phoneError("123")).not.toBeNull();
    expect(phoneError("+91 98765 43210")).toBeNull();
  });
});

describe("GST rate percent <-> basis points", () => {
  it("converts both ways", () => {
    expect(taxPercentToBps("18")).toBe(1800);
    expect(taxPercentToBps("2.5")).toBe(250);
    expect(taxPercentToBps("0")).toBe(0);
    expect(taxPercentToBps("101")).toBeNull();
    expect(taxPercentToBps("abc")).toBeNull();
    expect(bpsToTaxPercent(1800)).toBe("18");
    expect(bpsToTaxPercent(250)).toBe("2.5");
    expect(bpsToTaxPercent(undefined)).toBe("0");
    expect(taxRateLabel(1800)).toBe("18% GST");
  });
});

describe("payment config helpers", () => {
  it("detects test vs live keys for messaging", () => {
    expect(razorpayKeyMode("rzp_test_abc")).toBe("test");
    expect(razorpayKeyMode("rzp_live_abc")).toBe("live");
    expect(razorpayKeyMode("nope")).toBe("unknown");
  });
  it("requires all three values at contracted lengths", () => {
    expect(paymentConfigError({ keyId: "", keySecret: "", webhookSecret: "" }))
      .toEqual(expect.objectContaining({ keyId: expect.any(String), keySecret: expect.any(String), webhookSecret: expect.any(String) }));
    expect(paymentConfigError({ keyId: "rzp_test_123456", keySecret: "secret123", webhookSecret: "hooksecret1" }))
      .toEqual({});
  });
});
