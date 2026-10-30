import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createTestDeps, tokenFromMail } from '../../../test/fakes';
import { createApp } from '../../app';

const password = 'A-very-long-passphrase1';
const DAY = 86_400_000;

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
  const summary = async () => (await agent.get('/api/billing/summary').expect(200)).body.billing;
  return { ...t, app, agent, summary };
}

describe('in-app free trial', () => {
  it('is offered once, gives Pro access for 7 days, and needs sign-in', async () => {
    const { app, agent, summary, sentMail } = await signedIn();
    await request(app).post('/api/trial/start').expect(401);
    expect(await summary()).toMatchObject({
      trialEligible: true,
      trialUsed: false,
      hasAccess: false,
      freeTrial: null,
    });

    sentMail.length = 0;
    const started = Date.now();
    const res = await agent.post('/api/trial/start').expect(201);
    expect(res.body.billing).toMatchObject({
      plan: 'pro',
      status: 'free_trial',
      hasAccess: true,
      trialEligible: false,
      trialUsed: true,
      deactivateAt: null,
    });
    const ends = new Date(res.body.billing.freeTrial.endsAt).getTime();
    expect(ends - started).toBeGreaterThan(7 * DAY - 5_000);
    expect(ends - started).toBeLessThan(7 * DAY + 5_000);
    expect(sentMail.map((m) => m.subject)).toEqual(['Your 7-day Narua free trial has started']);

    await agent.post('/api/trial/start').expect(409); // one trial per account
  });

  it('"No" ends it at once and starts the 3-month deactivation countdown', async () => {
    const { agent, summary, sentMail } = await signedIn();
    await agent.post('/api/trial/cancel').expect(400); // nothing to cancel yet
    await agent.post('/api/trial/start').expect(201);

    sentMail.length = 0;
    await agent.post('/api/trial/cancel').expect(200);
    const after = await summary();
    expect(after).toMatchObject({
      hasAccess: false,
      freeTrial: null,
      trialUsed: true,
      trialEligible: false,
    });
    // About 3 months from now (never less than 89 days).
    const days = (new Date(after.deactivateAt).getTime() - Date.now()) / DAY;
    expect(days).toBeGreaterThan(89);
    expect(days).toBeLessThan(93);
    expect(sentMail.map((m) => m.subject)).toEqual(['Your Narua free trial has ended']);

    await agent.post('/api/trial/cancel').expect(400);
    await agent.post('/api/trial/start').expect(409); // the trial cannot be restarted
  });

  it('ends by itself when the 7 days pass', async () => {
    const { agent, summary, freeTrials } = await signedIn();
    await agent.post('/api/trial/start').expect(201);
    freeTrials[0]!.endsAt = new Date(Date.now() - 1000);
    expect(await summary()).toMatchObject({ hasAccess: false, freeTrial: null, trialUsed: true });
    expect((await summary()).deactivateAt).not.toBeNull();
  });

  it('is not offered again to someone who has subscribed', async () => {
    const { agent, summary, subscriptions, users } = await signedIn();
    subscriptions.push({
      id: 'x',
      userId: users[0]!.id,
      stripeSubscriptionId: 'sub_x',
      stripeCustomerId: 'cus_x',
      plan: 'pro',
      interval: 'month',
      amountCents: null,
      currency: null,
      status: 'canceled',
      cancelAtPeriodEnd: false,
      currentPeriodEnd: new Date(Date.now() - DAY),
      trialEnd: null,
      firstPaidAt: new Date(Date.now() - 40 * DAY),
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    expect((await summary()).trialEligible).toBe(false);
    await agent.post('/api/trial/start').expect(409);
  });
});
