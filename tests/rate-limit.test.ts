import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';

describe('auth rate limiting', () => {
  it('returns 429 after the configured number of attempts', async () => {
    vi.stubEnv('AUTH_RATE_LIMIT_MAX', '3');
    vi.resetModules();
    const { createApp } = await import('../src/app.js');
    const limitedApp = createApp();
    const attempt = () =>
      request(limitedApp).post('/api/v1/auth/login').send({ email: 'x@example.com', password: 'whatever-123' });
    expect((await attempt()).status).toBe(401);
    expect((await attempt()).status).toBe(401);
    expect((await attempt()).status).toBe(401);
    const blocked = await attempt();
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('RATE_LIMITED');
    vi.unstubAllEnvs();
  });
});
