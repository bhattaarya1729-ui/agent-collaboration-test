import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { api, app, migratorQuery, registerMerchant, resetDb } from './helpers.js';

beforeEach(resetDb);

describe('registration', () => {
  it('creates user + tenant + OWNER membership and sets an HttpOnly cookie', async () => {
    const res = await api().post('/api/v1/auth/register').send({
      name: 'Asha', email: 'Asha@Example.com', password: 'long-enough-password', tenantName: 'Asha Traders',
    });
    expect(res.status).toBe(201);
    expect(res.body.user.email).toBe('asha@example.com');
    expect(res.body.role).toBe('OWNER');
    expect(res.body.tenant.name).toBe('Asha Traders');
    const cookie = res.headers['set-cookie']?.[0] ?? '';
    expect(cookie).toContain('session=');
    expect(cookie.toLowerCase()).toContain('httponly');
    expect(cookie.toLowerCase()).toContain('samesite=lax');

    const memberships = await migratorQuery('SELECT role FROM tenant_memberships');
    expect(memberships).toEqual([{ role: 'OWNER' }]);
    // Password and session token are never stored in plaintext.
    const users = await migratorQuery<{ password_hash: string }>('SELECT password_hash FROM users');
    expect(users[0]!.password_hash).toMatch(/^\$argon2id\$/);
    const sessions = await migratorQuery<{ token_hash: string }>('SELECT token_hash FROM sessions');
    expect(sessions[0]!.token_hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('rejects invalid input with a 400 envelope', async () => {
    const res = await api().post('/api/v1/auth/register').send({
      name: '', email: 'not-an-email', password: 'short', tenantName: 'X',
    });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.requestId).toBeTruthy();
  });

  it('rejects unknown fields (e.g. a client-supplied tenantId)', async () => {
    const res = await api().post('/api/v1/auth/register').send({
      name: 'A', email: 'a@example.com', password: 'long-enough-password',
      tenantName: 'T', tenantId: '00000000-0000-0000-0000-000000000000',
    });
    expect(res.status).toBe(400);
  });

  it('duplicate email returns a generic 409', async () => {
    await registerMerchant({ email: 'dup@example.com' });
    const res = await api().post('/api/v1/auth/register').send({
      name: 'B', email: 'dup@example.com', password: 'long-enough-password', tenantName: 'Other',
    });
    expect(res.status).toBe(409);
    expect(res.body.error.message).not.toContain('email');
  });
});

describe('login / logout / session validation', () => {
  it('logs in, rotates the session, and /me reflects the tenant', async () => {
    const { agent, payload } = await registerMerchant();
    const before = await migratorQuery<{ id: string; revoked_at: Date | null }>(
      'SELECT id, revoked_at FROM sessions ORDER BY created_at',
    );
    const login = await agent.post('/api/v1/auth/login').send({
      email: payload.email, password: payload.password,
    });
    expect(login.status).toBe(200);
    const after = await migratorQuery<{ id: string; revoked_at: Date | null; rotated_from_id: string | null }>(
      'SELECT id, revoked_at, rotated_from_id FROM sessions ORDER BY created_at',
    );
    expect(after).toHaveLength(2);
    expect(after[0]!.revoked_at).not.toBeNull(); // old session revoked on rotation
    expect(after[1]!.rotated_from_id).toBe(before[0]!.id);

    const me = await agent.get('/api/v1/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe(payload.email);
    expect(me.body.role).toBe('OWNER');
  });

  it('unknown email and wrong password return the identical generic 401', async () => {
    await registerMerchant({ email: 'real@example.com' });
    const wrong = await api().post('/api/v1/auth/login').send({
      email: 'real@example.com', password: 'wrong-password-here',
    });
    const unknown = await api().post('/api/v1/auth/login').send({
      email: 'ghost@example.com', password: 'wrong-password-here',
    });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(unknown.body.error).toEqual(wrong.body.error);
  });

  it('logout revokes the session; reuse is rejected', async () => {
    const { agent } = await registerMerchant();
    expect((await agent.get('/api/v1/auth/me')).status).toBe(200);
    expect((await agent.post('/api/v1/auth/logout')).status).toBe(200);
    expect((await agent.get('/api/v1/auth/me')).status).toBe(401);
  });

  it('expired and revoked sessions are rejected; no cookie is 401', async () => {
    const { agent } = await registerMerchant();
    await migratorQuery("UPDATE sessions SET expires_at = now() - interval '1 day'");
    expect((await agent.get('/api/v1/auth/me')).status).toBe(401);
    expect((await api().get('/api/v1/auth/me')).status).toBe(401);
    expect((await request(app).get('/api/v1/auth/me').set('Cookie', 'session=garbage')).status).toBe(401);
  });
});
