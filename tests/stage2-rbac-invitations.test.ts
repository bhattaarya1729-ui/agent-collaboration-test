import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import {
  api, app, clearMail, createProduct, createStore, lastMailTo, migratorQuery,
  registerMerchant, resetDb, tokenFromMail,
} from './helpers.js';

beforeEach(async () => {
  await resetDb();
  clearMail();
});

type Agent = ReturnType<typeof request.agent>;

/** Invites `email` with `role` as owner, accepts as a brand-new user. */
async function inviteAndAccept(owner: Agent, email: string, role: 'ADMIN' | 'STAFF') {
  const created = await owner.post('/api/v1/invitations').send({ email, role });
  expect(created.status).toBe(201);
  const token = tokenFromMail(email);
  const agent = request.agent(app);
  const accepted = await agent
    .post('/api/v1/invitations/accept')
    .send({ token, name: 'Invited User', password: 'invited-password-1' });
  expect(accepted.status).toBe(201);
  expect(accepted.body.role).toBe(role);
  expect(accepted.body.user.emailVerified).toBe(true);
  return { agent, accepted };
}

describe('staff invitations', () => {
  it('full lifecycle: create → mail → accept (new user) → membership + session', async () => {
    const { agent: owner, body } = await registerMerchant();
    const { agent: staff, accepted } = await inviteAndAccept(owner, 'staff@example.com', 'STAFF');
    expect(accepted.body.tenant.id).toBe(body.tenant.id);

    const me = await staff.get('/api/v1/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.role).toBe('STAFF');
    expect(me.body.tenant.id).toBe(body.tenant.id);

    // Invitation no longer pending.
    const list = await owner.get('/api/v1/invitations');
    expect(list.status).toBe(200);
    expect(list.body.invitations).toEqual([]);
  });

  it('existing user accepts without name/password and keeps their credentials', async () => {
    const { agent: owner } = await registerMerchant();
    const existing = await registerMerchant(); // own tenant, OWNER there
    const email = existing.payload.email as string;

    const created = await owner.post('/api/v1/invitations').send({ email, role: 'ADMIN' });
    expect(created.status).toBe(201);
    const token = tokenFromMail(email);

    const agent = request.agent(app);
    const accepted = await agent.post('/api/v1/invitations/accept').send({ token });
    expect(accepted.status).toBe(201);
    expect(accepted.body.role).toBe('ADMIN');
    expect(accepted.body.user.id).toBe(existing.body.user.id);

    // Original password still works.
    expect(
      (await api().post('/api/v1/auth/login').send({ email, password: existing.payload.password }))
        .status,
    ).toBe(200);
  });

  it('new user without name/password gets 400; token stays usable', async () => {
    const { agent: owner } = await registerMerchant();
    await owner.post('/api/v1/invitations').send({ email: 'new@example.com', role: 'STAFF' });
    const token = tokenFromMail('new@example.com');
    const bad = await api().post('/api/v1/invitations/accept').send({ token });
    expect(bad.status).toBe(400);
    const good = await request
      .agent(app)
      .post('/api/v1/invitations/accept')
      .send({ token, name: 'New User', password: 'new-user-password' });
    expect(good.status).toBe(201);
  });

  it('duplicate pending → 409; already-member → 409; OWNER role → 400; expired re-invite works', async () => {
    const { agent: owner, payload } = await registerMerchant();
    const first = await owner
      .post('/api/v1/invitations')
      .send({ email: 'dup@example.com', role: 'STAFF' });
    expect(first.status).toBe(201);
    const dup = await owner
      .post('/api/v1/invitations')
      .send({ email: 'dup@example.com', role: 'ADMIN' });
    expect(dup.status).toBe(409);

    const member = await owner
      .post('/api/v1/invitations')
      .send({ email: payload.email, role: 'STAFF' });
    expect(member.status).toBe(409);

    const ownerRole = await owner
      .post('/api/v1/invitations')
      .send({ email: 'boss@example.com', role: 'OWNER' });
    expect(ownerRole.status).toBe(400);

    // Expire the pending invitation, then re-invite: old revoked, new issued.
    await migratorQuery("UPDATE invitations SET expires_at = now() - interval '1 day'");
    const oldToken = tokenFromMail('dup@example.com');
    const reinvite = await owner
      .post('/api/v1/invitations')
      .send({ email: 'dup@example.com', role: 'STAFF' });
    expect(reinvite.status).toBe(201);
    const stale = await api().post('/api/v1/invitations/accept').send({
      token: oldToken, name: 'Dup', password: 'dup-password-123',
    });
    expect(stale.status).toBe(400);
  });

  it('revoked and garbage tokens cannot be accepted', async () => {
    const { agent: owner } = await registerMerchant();
    const created = await owner
      .post('/api/v1/invitations')
      .send({ email: 'rev@example.com', role: 'STAFF' });
    const token = tokenFromMail('rev@example.com');
    const revoked = await owner.delete(`/api/v1/invitations/${created.body.invitation.id}`);
    expect(revoked.status).toBe(200);
    const accept = await api().post('/api/v1/invitations/accept').send({
      token, name: 'Rev', password: 'rev-password-123',
    });
    expect(accept.status).toBe(400);
    const garbage = await api().post('/api/v1/invitations/accept').send({
      token: 'garbage', name: 'G', password: 'garbage-password',
    });
    expect(garbage.status).toBe(400);
    expect(garbage.body.error.message).toBe(accept.body.error.message);
  });

  it('cross-tenant: B cannot list or revoke A invitations (404/empty), accept joins only A', async () => {
    const a = await registerMerchant();
    const b = await registerMerchant();
    const created = await a.agent
      .post('/api/v1/invitations')
      .send({ email: 'joiner@example.com', role: 'STAFF' });
    expect(created.status).toBe(201);

    const bList = await b.agent.get('/api/v1/invitations');
    expect(bList.status).toBe(200);
    expect(bList.body.invitations).toEqual([]);

    const bRevoke = await b.agent.delete(`/api/v1/invitations/${created.body.invitation.id}`);
    expect(bRevoke.status).toBe(404);

    const { agent: joiner } = await inviteAndAcceptAlreadyCreated('joiner@example.com');
    const me = await joiner.get('/api/v1/auth/me');
    expect(me.body.tenant.id).toBe(a.body.tenant.id);
    expect(me.body.tenant.id).not.toBe(b.body.tenant.id);
  });

  async function inviteAndAcceptAlreadyCreated(email: string) {
    const token = tokenFromMail(email);
    const agent = request.agent(app);
    const accepted = await agent
      .post('/api/v1/invitations/accept')
      .send({ token, name: 'Joiner', password: 'joiner-password-1' });
    expect(accepted.status).toBe(201);
    return { agent, accepted };
  }
});

describe('RBAC enforcement', () => {
  it('STAFF: reads + product create/update allowed; delete, store update, invitations 403', async () => {
    const { agent: owner } = await registerMerchant();
    await createStore(owner);
    const product = await createProduct(owner);
    const { agent: staff } = await inviteAndAccept(owner, 'staff2@example.com', 'STAFF');

    expect((await staff.get('/api/v1/stores/me')).status).toBe(200);
    expect((await staff.get('/api/v1/products')).status).toBe(200);
    expect((await staff.get(`/api/v1/products/${product.id}`)).status).toBe(200);
    const created = await staff
      .post('/api/v1/products')
      .send({ name: 'Staff Product', sku: 'STAFF-1', pricePaise: 500 });
    expect(created.status).toBe(201);
    const updated = await staff
      .patch(`/api/v1/products/${product.id}`)
      .send({ pricePaise: 12345 });
    expect(updated.status).toBe(200);

    const del = await staff.delete(`/api/v1/products/${product.id}`);
    expect(del.status).toBe(403);
    expect(del.body.error.code).toBe('FORBIDDEN');
    expect((await staff.patch('/api/v1/stores/me').send({ name: 'Hacked' })).status).toBe(403);
    expect((await staff.post('/api/v1/stores').send({ name: 'Second' })).status).toBe(403);
    expect((await staff.get('/api/v1/invitations')).status).toBe(403);
    expect(
      (await staff.post('/api/v1/invitations').send({ email: 'x@example.com', role: 'STAFF' }))
        .status,
    ).toBe(403);
    expect(lastMailTo('x@example.com')).toBeUndefined();
  });

  it('ADMIN: store update + product delete + list invitations allowed; invite/revoke 403', async () => {
    const { agent: owner } = await registerMerchant();
    await createStore(owner);
    const product = await createProduct(owner);
    const { agent: admin } = await inviteAndAccept(owner, 'admin@example.com', 'ADMIN');

    expect((await admin.patch('/api/v1/stores/me').send({ name: 'Renamed' })).status).toBe(200);
    expect((await admin.delete(`/api/v1/products/${product.id}`)).status).toBe(200);
    expect((await admin.get('/api/v1/invitations')).status).toBe(200);
    expect(
      (await admin.post('/api/v1/invitations').send({ email: 'y@example.com', role: 'STAFF' }))
        .status,
    ).toBe(403);

    const pending = await owner
      .post('/api/v1/invitations')
      .send({ email: 'pending@example.com', role: 'STAFF' });
    expect((await admin.delete(`/api/v1/invitations/${pending.body.invitation.id}`)).status).toBe(403);
    // Owner can still revoke it.
    expect((await owner.delete(`/api/v1/invitations/${pending.body.invitation.id}`)).status).toBe(200);
  });

  it('unauthenticated invitation endpoints → 401 (except accept)', async () => {
    expect((await api().get('/api/v1/invitations')).status).toBe(401);
    expect(
      (await api().post('/api/v1/invitations').send({ email: 'z@example.com', role: 'STAFF' }))
        .status,
    ).toBe(401);
  });
});
