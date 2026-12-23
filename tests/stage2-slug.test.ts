import { beforeEach, describe, expect, it } from 'vitest';
import { api, clearMail, createStore, registerMerchant, resetDb } from './helpers.js';

beforeEach(async () => {
  await resetDb();
  clearMail();
});

describe('slug availability + reserved words', () => {
  it('available / taken / reserved / invalid, and own slug counts as available', async () => {
    const a = await registerMerchant();
    const store = await createStore(a.agent, { slug: 'my-shop', status: 'DRAFT' });
    const b = await registerMerchant();

    const free = await b.agent.get('/api/v1/stores/slug-availability?slug=free-shop');
    expect(free.status).toBe(200);
    expect(free.body).toEqual({ slug: 'free-shop', available: true });

    // Taken by another tenant's DRAFT store: RLS hides the row, the
    // SECURITY DEFINER check still reports it taken.
    const taken = await b.agent.get('/api/v1/stores/slug-availability?slug=my-shop');
    expect(taken.body).toEqual({ slug: 'my-shop', available: false, reason: 'taken' });

    // Own current slug: available (no-op rename).
    const own = await a.agent.get(`/api/v1/stores/slug-availability?slug=${store.slug}`);
    expect(own.body).toEqual({ slug: 'my-shop', available: true });

    for (const reserved of ['admin', 'api', 'www', 'dashboard', 'login']) {
      const res = await b.agent.get(`/api/v1/stores/slug-availability?slug=${reserved}`);
      expect(res.body).toEqual({ slug: reserved, available: false, reason: 'reserved' });
    }

    for (const invalid of ['ab', 'Bad_Slug', '-lead', 'trail-', 'double--hyphen']) {
      const res = await b.agent.get(
        `/api/v1/stores/slug-availability?slug=${encodeURIComponent(invalid)}`,
      );
      expect(res.status).toBe(200);
      expect(res.body.available).toBe(false);
      expect(res.body.reason).toBe('invalid');
    }

    // Missing slug param → 400; unauthenticated → 401.
    expect((await b.agent.get('/api/v1/stores/slug-availability')).status).toBe(400);
    expect((await api().get('/api/v1/stores/slug-availability?slug=free-shop')).status).toBe(401);
  });

  it('reserved slug rejected on create and update; auto-derived reserved gets -store suffix', async () => {
    const { agent } = await registerMerchant();
    const reserved = await agent.post('/api/v1/stores').send({ name: 'Admin', slug: 'admin' });
    expect(reserved.status).toBe(400);
    expect(reserved.body.error.code).toBe('VALIDATION_ERROR');

    // Name "Admin" with no explicit slug derives admin-store, not admin.
    const derived = await agent.post('/api/v1/stores').send({ name: 'Admin' });
    expect(derived.status).toBe(201);
    expect(derived.body.store.slug).toBe('admin-store');

    const patch = await agent.patch('/api/v1/stores/me').send({ slug: 'api' });
    expect(patch.status).toBe(400);
    const okPatch = await agent.patch('/api/v1/stores/me').send({ slug: 'real-shop' });
    expect(okPatch.status).toBe(200);
    expect(okPatch.body.store.slug).toBe('real-shop');
  });
});
