import type { MetadataRoute } from "next";

/** Merchant/auth surfaces stay out of search; public storefronts are indexable. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: ["/", "/store/"],
      disallow: [
        "/dashboard",
        "/login",
        "/register",
        "/onboarding",
        "/forgot-password",
        "/reset-password",
        "/verify-email",
        "/invitations",
      ],
    },
  };
}
