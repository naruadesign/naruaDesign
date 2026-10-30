import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createTestDeps, tokenFromMail } from '../../../test/fakes';
import { createApp } from '../../app';
import { currentTotp } from '../../lib/totp';

const password = 'A-very-long-passphrase1';

async function signedInAs(role: 'client' | 'admin' | 'owner') {
  const t = createTestDeps();
  const app = createApp(t.deps);
  const agent = request.agent(app);
  await agent.post('/api/auth/register').send({
    email: 'ada@example.com',
    phoneCountry: 'US',
    phone: '415 555 2671',
    password,
    acceptTerms: true,
  });
  await agent.post('/api/auth/verify-email').send({ token: tokenFromMail(t.sentMail, 'Activate') });
  t.users[0]!.role = role;
  await agent.post('/api/auth/login').send({ email: 'ada@example.com', password }).expect(200);
  return { ...t, app, agent };
}

/** Sets up and enables 2FA for the signed-in admin; returns the secret and recovery codes. */
async function enableTwoFactor(agent: ReturnType<typeof request.agent>) {
  const setup = await agent.post('/api/account/2fa/setup').expect(200);
  const secret = setup.body.secret as string;
  const enabled = await agent
    .post('/api/account/2fa/enable')
    .send({ code: currentTotp(secret) })
    .expect(200);
  return { secret, recoveryCodes: enabled.body.recoveryCodes as string[] };
}

const login = (agent: ReturnType<typeof request.agent>) =>
  agent.post('/api/auth/login').send({ email: 'ada@example.com', password });

describe('two-factor sign-in', () => {
  it('is only offered to admins', async () => {
    const { agent } = await signedInAs('client');
    await agent.post('/api/account/2fa/setup').expect(403);
  });

  it('setup returns a QR code, and the secret is stored encrypted', async () => {
    const { agent, users } = await signedInAs('admin');
    const res = await agent.post('/api/account/2fa/setup').expect(200);
    expect(res.body.qrDataUrl).toMatch(/^data:image\/png/);
    expect(users[0]?.totpSecretEncrypted).toMatch(/^v1\./);
    expect(users[0]?.totpSecretEncrypted).not.toContain(res.body.secret);
  });

  it('enabling needs a correct code and returns 10 recovery codes', async () => {
    const { agent } = await signedInAs('admin');
    await agent.post('/api/account/2fa/setup').expect(200);
    await agent.post('/api/account/2fa/enable').send({ code: '000000' }).expect(400);
    const { recoveryCodes } = await enableTwoFactor(agent);
    expect(recoveryCodes).toHaveLength(10);
    expect((await agent.get('/api/auth/me')).body.user.twoFactorEnabled).toBe(true);
  });

  it('after a password, the session is pending until a valid code is entered', async () => {
    const { app, agent } = await signedInAs('admin');
    const { secret } = await enableTwoFactor(agent);

    const fresh = request.agent(app);
    const res = await login(fresh);
    expect(res.body).toEqual({ user: null, twoFactorRequired: true });
    expect((await fresh.get('/api/auth/me')).body).toEqual({ user: null, twoFactorRequired: true });
    await fresh.get('/api/account').expect(401); // nothing works yet

    await fresh.post('/api/auth/2fa/verify').send({ code: '123456' }).expect(400);
    // The current code was spent enabling 2FA; the next 30-second code is still accepted.
    const next = currentTotp(secret, Date.now() + 30_000);
    const ok = await fresh.post('/api/auth/2fa/verify').send({ code: next }).expect(200);
    expect(ok.body.user.email).toBe('ada@example.com');
    await fresh.get('/api/account').expect(200);
  });

  it('a code cannot be used twice', async () => {
    const { app, agent } = await signedInAs('admin');
    const { secret } = await enableTwoFactor(agent);
    const code = currentTotp(secret);
    const a = request.agent(app);
    await login(a);
    // The code used to enable 2FA is already spent.
    await a.post('/api/auth/2fa/verify').send({ code }).expect(400);
  });

  it('recovery codes work once each', async () => {
    const { app, agent } = await signedInAs('admin');
    const { recoveryCodes } = await enableTwoFactor(agent);

    const a = request.agent(app);
    await login(a);
    await a.post('/api/auth/2fa/verify').send({ code: recoveryCodes[0] }).expect(200);

    const b = request.agent(app);
    await login(b);
    await b.post('/api/auth/2fa/verify').send({ code: recoveryCodes[0] }).expect(400);
    expect((await agent.get('/api/account/2fa')).body.recoveryCodesLeft).toBe(9);
  });

  it('limits guessing to 5 wrong codes', async () => {
    const { app, agent } = await signedInAs('admin');
    await enableTwoFactor(agent);
    const a = request.agent(app);
    await login(a);
    for (let i = 0; i < 5; i++) await a.post('/api/auth/2fa/verify').send({ code: '000000' });
    await a.post('/api/auth/2fa/verify').send({ code: '000000' }).expect(429);
  });
});

describe('admin panel access', () => {
  it('clients are refused', async () => {
    const { agent } = await signedInAs('client');
    await agent.get('/api/admin/stats').expect(403);
  });

  it('admins without 2FA are told to set it up', async () => {
    const { agent } = await signedInAs('admin');
    const res = await agent.get('/api/admin/stats').expect(403);
    expect(res.body.code).toBe('TWO_FACTOR_SETUP_REQUIRED');
  });
});
