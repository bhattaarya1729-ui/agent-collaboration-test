import { describe, expect, it } from "vitest";
import { extractFieldErrors } from "@/lib/api";
import { deriveSlug, emailError, formatPaise, parseRupeesToPaise, passwordError, slugError } from "@/lib/format";

describe("money (integer paise, INR)", () => {
  it("formats paise as rupees", () => {
    expect(formatPaise(49900)).toContain("499");
    expect(formatPaise(49950)).toContain("499.50");
    expect(formatPaise(0)).toContain("0");
  });
  it("parses rupee inputs to integer paise", () => {
    expect(parseRupeesToPaise("499")).toBe(49900);
    expect(parseRupeesToPaise("499.5")).toBe(49950);
    expect(parseRupeesToPaise("₹1,299.00")).toBe(129900);
    expect(parseRupeesToPaise("0.01")).toBe(1);
  });
  it("rejects floats beyond 2dp, negatives and junk", () => {
    expect(parseRupeesToPaise("1.234")).toBeNull();
    expect(parseRupeesToPaise("-5")).toBeNull();
    expect(parseRupeesToPaise("abc")).toBeNull();
    expect(parseRupeesToPaise("")).toBeNull();
  });
});

describe("error mapping (agreed envelope)", () => {
  it("maps details.properties.<field>.errors", () => {
    const errors = extractFieldErrors({
      errors: [],
      properties: {
        email: { errors: ["Invalid email address"] },
        variants: { errors: [], properties: { "0": { errors: [], properties: { sku: { errors: ["Required"] } } } } },
      },
    });
    expect(errors.email).toBe("Invalid email address");
    expect(errors["variants.0.sku"]).toBe("Required");
  });
  it("handles null details", () => {
    expect(extractFieldErrors(null)).toEqual({});
  });
});

describe("validation mirrors contract rules", () => {
  it("slug rules 3-63, lowercase hyphenated", () => {
    expect(slugError("acme-traders")).toBeNull();
    expect(slugError("ab")).not.toBeNull();
    expect(slugError("Acme")).not.toBeNull();
    expect(slugError("-acme")).not.toBeNull();
    expect(slugError("acme--traders")).not.toBeNull();
  });
  it("derives slugs from names", () => {
    expect(deriveSlug("Acme Traders & Co.")).toBe("acme-traders-co");
  });
  it("password 10-128, email shape", () => {
    expect(passwordError("short")).not.toBeNull();
    expect(passwordError("long-enough-password")).toBeNull();
    expect(emailError("a@b.co")).toBeNull();
    expect(emailError("nope")).not.toBeNull();
  });
});
