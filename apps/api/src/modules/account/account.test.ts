import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createTestDeps, tokenFromMail } from '../../../test/fakes';
import { createApp } from '../../app';

const password = 'A-very-long-passphrase1';

/** A signed-in agent for ada@example.com. */
async function signedIn() {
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
  await agent.post('/api/auth/login').send({ email: 'ada@example.com', password }).expect(200);
  return { ...t, app, agent };
}

describe('account', () => {
  it('requires a signed-in user', async () => {
    const { app } = await signedIn();
    await request(app).get('/api/account').expect(401);
  });

  it('updates the phone number', async () => {
    const { agent } = await signedIn();
    const res = await agent
      .patch('/api/account/profile')
      .send({ phoneCountry: 'IN', phone: '98765 43210' });

    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ phoneCountry: 'IN', phoneE164: '+919876543210' });
  });

  it('changes the password only with the current one, keeping this session', async () => {
    const { app, agent, sessions } = await signedIn();
    const other = request.agent(app);
    await other.post('/api/auth/login').send({ email: 'ada@example.com', password });
    expect(sessions).toHaveLength(2);

    await agent
      .post('/api/account/change-password')
      .send({ currentPassword: 'wrong', newPassword: 'Brand-new-passphrase2' })
      .expect(400);

    await agent
      .post('/api/account/change-password')
      .send({ currentPassword: password, newPassword: 'Brand-new-passphrase2' })
      .expect(200);

    expect(sessions).toHaveLength(1);
    await agent.get('/api/account').expect(200);
    await other.get('/api/account').expect(401);
  });

  it('changes email after confirming the new address, and warns the old one', async () => {
    const { agent, sentMail } = await signedIn();
    await agent
      .post('/api/account/change-email')
      .send({ newEmail: 'ada@new.example', password })
      .expect(200);

    expect(sentMail.at(-2)).toMatchObject({
      to: 'ada@new.example',
      subject: 'Confirm your new email address',
    });
    expect(sentMail.at(-1)).toMatchObject({ to: 'ada@example.com' });

    const token = tokenFromMail(sentMail, 'Confirm your new email');
    await agent.post('/api/auth/confirm-email-change').send({ token }).expect(200);
    expect((await agent.get('/api/account')).body.user.email).toBe('ada@new.example');
  });

  it('lists sessions and can sign out other devices', async () => {
    const { app, agent } = await signedIn();
    const other = request.agent(app);
    await other.post('/api/auth/login').send({ email: 'ada@example.com', password });

    const list = await agent.get('/api/account/sessions');
    expect(list.body.sessions).toHaveLength(2);
    expect(list.body.sessions.filter((s: { current: boolean }) => s.current)).toHaveLength(1);

    await agent.post('/api/account/sessions/revoke-others').expect(200);
    await other.get('/api/account').expect(401);
  });

  it("cannot revoke another user's session", async () => {
    const { agent } = await signedIn();
    await agent.delete('/api/account/sessions/00000000-0000-4000-8000-000000000000').expect(404);
    await agent.delete('/api/account/sessions/not-a-uuid').expect(404);
  });

  it('exports account data without secrets', async () => {
    const { agent } = await signedIn();
    const res = await agent.get('/api/account/export');

    expect(res.headers['content-disposition']).toMatch(/attachment/);
    expect(res.body.account.email).toBe('ada@example.com');
    expect(JSON.stringify(res.body)).not.toMatch(/hashed:|passwordHash|tokenHash/);
  });

  it('deletes the account with the password and signs out', async () => {
    const { agent, users, sessions } = await signedIn();
    await agent.delete('/api/account').send({ password: 'wrong' }).expect(400);
    await agent.delete('/api/account').send({ password }).expect(204);

    expect(users).toHaveLength(0);
    expect(sessions).toHaveLength(0);
    await agent.get('/api/account').expect(401);
  });
});
