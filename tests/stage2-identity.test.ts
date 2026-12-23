import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import {
  api, app, clearMail, lastMailTo, migratorQuery, registerMerchant, resetDb, tokenFromMail,
} from './helpers.js';

beforeEach(async () => {
  await resetDb();
  clearMail();
});

describe('email verification', () => {
  it('register sends verification mail; user starts unverified; token verifies once', async () => {
    const { agent, payload, body } = await registerMerchant();
    expect((body as { user: { emailVerified: boolean } }).user.emailVerified).toBe(false);
    expect(lastMailTo(payload.email as string)?.subject).toMatch(/verify/i);

    const token = tokenFromMail(payload.email as string);
    const res = await api().post('/api/v1/auth/verify-email').send({ token });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true, emailVerified: true });

    const me = await agent.get('/api/v1/auth/me');
    expect(me.body.user.emailVerified).toBe(true);

    // Single-use: replaying the same token fails.
    const replay = await api().post('/api/v1/auth/verify-email').send({ token });
    expect(replay.status).toBe(400);
    expect(replay.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('rejects garbage and expired tokens with the same generic 400', async () => {
    const { payload } = await registerMerchant();
    const garbage = await api().post('/api/v1/auth/verify-email').send({ token: 'not-a-token' });
    expect(garbage.status).toBe(400);

    const token = tokenFromMail(payload.email as string);
    await migratorQuery(
      "UPDATE auth_tokens SET expires_at = now() - interval '1 hour' WHERE purpose = 'EMAIL_VERIFICATION'",
    );
    const expired = await api().post('/api/v1/auth/verify-email').send({ token });
    expect(expired.status).toBe(400);
    expect(expired.body.error.message).toBe(garbage.body.error.message);
  });

  it('resend is generic, supersedes the old token, and no-ops when verified/unknown', async () => {
    const { payload } = await registerMerchant();
    const email = payload.email as string;
    const oldToken = tokenFromMail(email);

    const resend = await api().post('/api/v1/auth/resend-verification').send({ email });
    expect(resend.status).toBe(200);
    expect(resend.body.ok).toBe(true);
    const newToken = tokenFromMail(email);
    expect(newToken).not.toBe(oldToken);

    // Old link dead, new link works.
    expect((await api().post('/api/v1/auth/verify-email').send({ token: oldToken })).status).toBe(400);
    expect((await api().post('/api/v1/auth/verify-email').send({ token: newToken })).status).toBe(200);

    // Already verified: same generic response, no new mail.
    clearMail();
    const again = await api().post('/api/v1/auth/resend-verification').send({ email });
    expect(again.status).toBe(200);
    expect(again.body).toEqual(resend.body);
    expect(lastMailTo(email)).toBeUndefined();

    // Unknown email: identical response (no enumeration), no mail.
    const unknown = await api()
      .post('/api/v1/auth/resend-verification')
      .send({ email: 'nobody@example.com' });
    expect(unknown.status).toBe(200);
    expect(unknown.body).toEqual(resend.body);
    expect(lastMailTo('nobody@example.com')).toBeUndefined();
  });

  it('stores only token hashes in auth_tokens', async () => {
    const { payload } = await registerMerchant();
    const token = tokenFromMail(payload.email as string);
    const rows = await migratorQuery<{ token_hash: string }>('SELECT token_hash FROM auth_tokens');
    expect(rows.length).toBe(1);
    expect(rows[0]?.token_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(rows[0]?.token_hash).not.toBe(token);
  });
});

describe('password reset', () => {
  it('forgot is generic; reset changes password, revokes all sessions, token single-use', async () => {
    const { agent, payload } = await registerMerchant();
    const email = payload.email as string;
    // Second live session for the same user.
    const agent2 = request.agent(app);
    expect(
      (await agent2.post('/api/v1/auth/login').send({ email, password: payload.password })).status,
    ).toBe(200);
    clearMail();

    const forgot = await api().post('/api/v1/auth/forgot-password').send({ email });
    expect(forgot.status).toBe(200);
    expect(forgot.body.ok).toBe(true);
    const token = tokenFromMail(email);

    const reset = await api()
      .post('/api/v1/auth/reset-password')
      .send({ token, password: 'brand-new-password-1' });
    expect(reset.status).toBe(200);
    expect(reset.body).toEqual({ ok: true });

    // Both pre-reset sessions revoked.
    expect((await agent.get('/api/v1/auth/me')).status).toBe(401);
    expect((await agent2.get('/api/v1/auth/me')).status).toBe(401);

    // Old password dead, new password works, email now verified.
    expect(
      (await api().post('/api/v1/auth/login').send({ email, password: payload.password })).status,
    ).toBe(401);
    const login = await api()
      .post('/api/v1/auth/login')
      .send({ email, password: 'brand-new-password-1' });
    expect(login.status).toBe(200);
    expect(login.body.user.emailVerified).toBe(true);

    // Token replay fails.
    const replay = await api()
      .post('/api/v1/auth/reset-password')
      .send({ token, password: 'another-password-12' });
    expect(replay.status).toBe(400);
  });

  it('forgot-password does not enumerate accounts', async () => {
    const { payload } = await registerMerchant();
    clearMail();
    const known = await api().post('/api/v1/auth/forgot-password').send({ email: payload.email });
    const unknown = await api()
      .post('/api/v1/auth/forgot-password')
      .send({ email: 'ghost@example.com' });
    expect(unknown.status).toBe(known.status);
    expect(unknown.body).toEqual(known.body);
    expect(lastMailTo('ghost@example.com')).toBeUndefined();
  });

  it('expired reset token and weak new password are rejected', async () => {
    const { payload } = await registerMerchant();
    const email = payload.email as string;
    clearMail();
    await api().post('/api/v1/auth/forgot-password').send({ email });
    const token = tokenFromMail(email);

    const weak = await api()
      .post('/api/v1/auth/reset-password')
      .send({ token, password: 'short' });
    expect(weak.status).toBe(400);

    await migratorQuery(
      "UPDATE auth_tokens SET expires_at = now() - interval '1 minute' WHERE purpose = 'PASSWORD_RESET'",
    );
    const expired = await api()
      .post('/api/v1/auth/reset-password')
      .send({ token, password: 'long-enough-password' });
    expect(expired.status).toBe(400);
    // Password unchanged.
    expect(
      (await api().post('/api/v1/auth/login').send({ email, password: payload.password })).status,
    ).toBe(200);
  });
});
