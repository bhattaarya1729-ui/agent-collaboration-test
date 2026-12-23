/**
 * Reserved store slugs (Stage 2). These would collide with platform routes /
 * future subdomains (www, api, admin, …) or impersonate platform functions.
 * Enforced on store create/update and reported by slug-availability.
 * Documented in docs/api-contract.md — keep the two lists in sync.
 */
export const RESERVED_SLUGS: ReadonlySet<string> = new Set([
  'www', 'api', 'admin', 'app', 'dashboard', 'login', 'register', 'logout',
  'signup', 'signin', 'auth', 'account', 'settings', 'support', 'help',
  'blog', 'about', 'contact', 'pricing', 'terms', 'privacy', 'legal',
  'store', 'stores', 'shop', 'cart', 'checkout', 'orders', 'products',
  'public', 'static', 'assets', 'cdn', 'mail', 'email', 'platform',
  'root', 'system', 'internal', 'health', 'status', 'docs', 'developers',
  'merchant', 'merchants', 'seller', 'sellers', 'vendor', 'vendors',
  'billing', 'payments', 'webhook', 'webhooks', 'oauth', 'callback',
  'verify', 'reset', 'invite', 'invitations', 'onboarding', 'home',
  'index', 'test', 'demo', 'null', 'undefined',
]);

export const isReservedSlug = (slug: string): boolean => RESERVED_SLUGS.has(slug);
