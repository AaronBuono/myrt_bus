// Price categories and customer codes. Shared by server and client: no DB imports here.
//
//   a  Community rate  only with a valid customer code (organisations.customer_code)
//   b  Standard rate   everyone else
//   c  No charge       organisations set to Cat C (Lions, RSL, Legacy), also by code

export type Category = "a" | "b" | "c";
export const CATEGORIES: Category[] = ["a", "b", "c"];

export function isCategory(v: unknown): v is Category {
  return v === "a" || v === "b" || v === "c";
}

/** Short label for staff tables, invoices and emails. */
export const CATEGORY_LABELS: Record<Category, string> = {
  a: "Cat A: Community rate",
  b: "Cat B: Standard rate",
  c: "Cat C: No charge",
};

/** Uppercase, no spaces. Codes compare case-insensitively. */
export function normaliseCustomerCode(input: string): string {
  return input.replace(/\s+/g, "").toUpperCase();
}

export const CUSTOMER_CODE = /^[A-Z0-9-]{2,20}$/;

/** The day rate for a category: A uses the community rate, B the standard rate, C nothing. */
export function rateFor(category: Category, zone: { rateA: number; rateB: number }): number {
  return category === "c" ? 0 : category === "a" ? zone.rateA : zone.rateB;
}
