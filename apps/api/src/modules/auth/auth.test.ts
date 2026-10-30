import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createTestDeps, tokenFromMail } from '../../../test/fakes';
import { createApp } from '../../app';

const signup = {
  email: 'Ada@Example.com',
  phoneCountry: 'US',
  phone: '415 555 2671',
  password: 'A-very-long-passphrase1',
  acceptTerms: true,
};

function setup(options?: Parameters<typeof createTestDeps>[0]) {
  const t = createTestDeps(options);
  const app = createApp(t.deps);
  return { ...t, app, agent: request.agent(app) };
}

/** Registers and activates an account, returning the test context. */
async function activatedUser(options?: Parameters<typeof createTestDeps>[0]) {
  const t = setup(options);
  await t.agent.post('/api/auth/register').send(signup).expect(201);
  const token = tokenFromMail(t.sentMail, 'Activate');
  await t.agent.post('/api/auth/verify-email').send({ token }).expect(200);
  return t;
}

const login = (agent: ReturnType<typeof request.agent>, extra: object = {}) =>
  agent
    .post('/api/auth/login')
    .send({ email: 'ada@example.com', password: signup.password, ...extra });

describe('registration', () => {
  it('creates an unverified user with normalised email/phone and emails an activation link', async () => {
    const { agent, users, sentMail } = setup();
    const res = await agent.post('/api/auth/register').send(signup);

    expect(res.status).toBe(201);
    expect(users[0]).toMatchObject({
      email: 'ada@example.com',
      phoneE164: '+14155552671',
      emailVerifiedAt: null,
    });
    expect(users[0]?.passwordHash).not.toBe(signup.password); // only the hash is stored
    expect(sentMail[0]?.subject).toBe('Activate your Narua account');
    expect(sentMail[0]?.text).toContain('http://localhost:5173/verify-email?token=');
  });

  it('does not reveal that an email is already registered', async () => {
    const { agent, sentMail } = await activatedUser();
    const res = await agent.post('/api/auth/register').send({ ...signup, phone: '415 555 2672' });

    expect(res.status).toBe(201);
    expect(sentMail.at(-1)?.subject).toBe('You already have a Narua account');
  });

  it('rejects a phone number that is already in use', async () => {
    const { agent } = setup();
    await agent.post('/api/auth/register').send(signup).expect(201);
    const res = await agent
      .post('/api/auth/register')
      .send({ ...signup, email: 'other@example.com' });

    expect(res.status).toBe(409);
    expect(res.body.fields.phone).toMatch(/already linked/);
  });

  it('requires a capital letter and a number in the password', async () => {
    const { agent, users } = setup();
    const res = await agent
      .post('/api/auth/register')
      .send({ ...signup, password: 'alllowercase' });

    expect(res.status).toBe(400);
    expect(res.body.fields.password).toMatch(/capital letter, one number/);
    expect(users).toHaveLength(0);
  });

  it('requires accepting the terms', async () => {
    const { agent } = setup();
    const res = await agent.post('/api/auth/register').send({ ...signup, acceptTerms: false });
    expect(res.status).toBe(400);
    expect(res.body.fields).toHaveProperty('acceptTerms');
  });
});

describe('email activation', () => {
  it('activates once; the same link cannot be reused', async () => {
    const { agent, sentMail, users } = setup();
    await agent.post('/api/auth/register').send(signup);
    const token = tokenFromMail(sentMail, 'Activate');

    await agent.post('/api/auth/verify-email').send({ token }).expect(200);
    expect(users[0]?.emailVerifiedAt).toBeInstanceOf(Date);
    expect(sentMail.at(-1)?.subject).toBe('Welcome to Narua');

    const reused = await agent.post('/api/auth/verify-email').send({ token });
    expect(reused.status).toBe(400);
  });

  it('rejects expired links', async () => {
    const { agent, sentMail, tokens } = setup();
    await agent.post('/api/auth/register').send(signup);
    const token = tokenFromMail(sentMail, 'Activate');
    tokens[0]!.expiresAt = new Date(Date.now() - 1000);

    const res = await agent.post('/api/auth/verify-email').send({ token });
    expect(res.status).toBe(400);
  });

  it('a resent link replaces the old one', async () => {
    const { agent, sentMail } = setup();
    await agent.post('/api/auth/register').send(signup);
    const oldToken = tokenFromMail(sentMail, 'Activate');
    await agent.post('/api/auth/resend-verification').send({ email: signup.email }).expect(200);
    const newToken = tokenFromMail(sentMail, 'Activate');

    expect(newToken).not.toBe(oldToken);
    await agent.post('/api/auth/verify-email').send({ token: oldToken }).expect(400);
    await agent.post('/api/auth/verify-email').send({ token: newToken }).expect(200);
  });
});

describe('login', () => {
  it('blocks unverified accounts with a code the web app can act on', async () => {
    const { agent } = setup();
    await agent.post('/api/auth/register').send(signup);
    const res = await login(agent);

    expect(res.status).toBe(403);
    expect(res.body.code).toBe('EMAIL_NOT_VERIFIED');
  });

  it('signs in with an httpOnly session cookie and /me returns the user', async () => {
    const { agent } = await activatedUser();
    const res = await login(agent);

    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ email: 'ada@example.com', emailVerified: true });
    expect(res.body.user).not.toHaveProperty('passwordHash');
    const cookie = res.headers['set-cookie']?.[0] ?? '';
    expect(cookie).toMatch(/narua_session=/);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Lax/);
    expect(cookie).not.toMatch(/Expires=/); // no "remember me" → browser-session cookie

    const me = await agent.get('/api/auth/me');
    expect(me.body.user.email).toBe('ada@example.com');
  });

  it('"remember me" sets a long-lived cookie (about 400 days)', async () => {
    const { agent } = await activatedUser();
    const res = await login(agent, { remember: true });

    const expires = res.headers['set-cookie']?.[0]?.match(/Expires=([^;]+)/)?.[1];
    const days = (new Date(expires ?? 0).getTime() - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(399);
  });

  it('uses the same message for unknown email and wrong password', async () => {
    const { agent } = await activatedUser();
    const wrong = await login(agent, { password: 'wrong password!!' });
    const unknown = await login(agent, { email: 'nobody@example.com' });

    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body.error).toBe(unknown.body.error);
  });

  it('locks an account after 5 failed attempts', async () => {
    const { agent } = await activatedUser();
    for (let i = 0; i < 5; i++) await login(agent, { password: 'wrong password!!' });

    const res = await login(agent); // even the right password is blocked for now
    expect(res.status).toBe(429);
  });

  it('logout ends the session', async () => {
    const { agent, sessions } = await activatedUser();
    await login(agent);
    await agent.post('/api/auth/logout').expect(204);

    expect(sessions).toHaveLength(0);
    expect((await agent.get('/api/auth/me')).body.user).toBeNull();
  });

  it('rejects cross-site requests (CSRF)', async () => {
    const { agent } = await activatedUser();
    const res = await login(agent).set('Origin', 'https://evil.example');
    expect(res.status).toBe(403);
  });
});

describe('password reset', () => {
  it('always answers the same way, and only emails real accounts', async () => {
    const { agent, sentMail } = await activatedUser();
    const before = sentMail.length;

    const unknown = await agent.post('/api/auth/forgot-password').send({ email: 'x@example.com' });
    expect(unknown.status).toBe(200);
    expect(sentMail).toHaveLength(before);

    const known = await agent.post('/api/auth/forgot-password').send({ email: signup.email });
    expect(known.status).toBe(200);
    expect(sentMail.at(-1)?.subject).toBe('Reset your Narua password');
  });

  it('sets the new password, signs out everywhere, and the link is single-use', async () => {
    const { agent, sentMail, sessions } = await activatedUser();
    await login(agent);
    await agent.post('/api/auth/forgot-password').send({ email: signup.email });
    const token = tokenFromMail(sentMail, 'Reset');

    const newPassword = 'Another-long-passphrase2';
    await agent.post('/api/auth/reset-password').send({ token, password: newPassword }).expect(200);
    expect(sessions).toHaveLength(0);
    expect(sentMail.at(-1)?.subject).toBe('Your Narua password was changed');

    await login(agent).expect(401);
    await login(agent, { password: newPassword }).expect(200);
    await agent
      .post('/api/auth/reset-password')
      .send({ token, password: 'Yet-another-passphrase3' })
      .expect(400);
  });
});

describe('sessions', () => {
  it('ignores expired sessions', async () => {
    const { agent, sessions } = await activatedUser();
    await login(agent);
    sessions[0]!.expiresAt = new Date(Date.now() - 1000);

    expect((await agent.get('/api/auth/me')).body.user).toBeNull();
  });

  it('ignores sessions of disabled users', async () => {
    const { agent, users } = await activatedUser();
    await login(agent);
    users[0]!.disabledAt = new Date();

    expect((await agent.get('/api/auth/me')).body.user).toBeNull();
  });
});
