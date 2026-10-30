import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createTestDeps, signedStripeEvent, tokenFromMail } from '../../../test/fakes';
import { createApp } from '../../app';
import { createActionLog } from '../../lib/actionLog';

const password = 'A-very-long-passphrase1';
const DAY = 86_400_000;

async function signedIn(options?: Parameters<typeof createTestDeps>[0]) {
  const t = createTestDeps(options);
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
  const user = t.users[0]!;

  /** Sends a signed webhook like Stripe would. */
  const webhook = (type: string, object: object, id?: string) => {
    const { payload, signature } = signedStripeEvent(type, object, id);
    return request(app)
      .post('/api/billing/webhook')
      .set('Content-Type', 'application/json')
      .set('Stripe-Signature', signature)
      .send(payload);
  };

  /** Simulates a completed Payment Link checkout for Pro monthly. */
  async function subscribe(lookupKey = 'pro_monthly') {
    t.stripeSubscriptions.set('sub_1', {
      id: 'sub_1',
      customerId: 'cus_1',
      status: 'active',
      cancelAtPeriodEnd: false,
      currentPeriodEnd: new Date(Date.now() + 30 * DAY),
      lookupKey,
      trialEnd: null,
      amountCents: 190000,
      currency: 'usd',
    });
    await webhook('checkout.session.completed', {
      id: 'cs_1',
      object: 'checkout.session',
      mode: 'subscription',
      client_reference_id: user.id,
      customer: 'cus_1',
      subscription: 'sub_1',
      customer_details: { email: 'ada@example.com' },
      payment_status: 'paid',
      amount_total: 190000,
    }).expect(200);
  }

  const summary = async () => (await agent.get('/api/billing/summary')).body.billing;

  return { ...t, app, agent, user, webhook, subscribe, summary };
}

describe('checkout', () => {
  it('returns the Payment Link tagged with the user id and email', async () => {
    const { agent, user } = await signedIn();
    const res = await agent.post('/api/billing/checkout').send({ plan: 'pro', interval: 'year' });

    const url = new URL(res.body.url);
    expect(url.origin + url.pathname).toBe('https://buy.stripe.com/test_pro_yearly');
    expect(url.searchParams.get('client_reference_id')).toBe(user.id);
    expect(url.searchParams.get('prefilled_email')).toBe('ada@example.com');
  });

  it('requires sign-in and a valid plan', async () => {
    const { app, agent } = await signedIn();
    await request(app)
      .post('/api/billing/checkout')
      .send({ plan: 'pro', interval: 'month' })
      .expect(401);
    await agent.post('/api/billing/checkout').send({ plan: 'gold', interval: 'month' }).expect(400);
  });

  it('refuses a second subscription', async () => {
    const { agent, subscribe } = await signedIn();
    await subscribe();
    await agent
      .post('/api/billing/checkout')
      .send({ plan: 'enterprise', interval: 'month' })
      .expect(409);
  });

  it('reports billing as unavailable when Stripe is not configured', async () => {
    const { agent, summary } = await signedIn({ billing: false });
    await agent.post('/api/billing/checkout').send({ plan: 'pro', interval: 'month' }).expect(503);
    expect((await summary()).billingEnabled).toBe(false);
  });
});

describe('Stripe webhooks', () => {
  it('writes every webhook, and every repeat of one, to the activity log', async () => {
    const lines: string[] = [];
    const actionLog = createActionLog({
      sink: { write: (line) => lines.push(line) },
      mode: 'actions',
    });
    const { webhook } = await signedIn({ actionLog });
    const invoice = {
      id: 'in_1',
      amount_paid: 0,
      parent: { subscription_details: { subscription: 'sub_x' } },
    };

    await webhook('invoice.paid', invoice, 'evt_log').expect(200);
    await webhook('invoice.paid', invoice, 'evt_log').expect(200);

    const stripe = lines.filter((l) => l.includes('[stripe]'));
    expect(stripe).toHaveLength(2);
    expect(stripe[0]).toContain('webhook handled  type=invoice.paid id=evt_log');
    expect(stripe[1]).toContain(
      'webhook duplicate (already handled)  type=invoice.paid id=evt_log',
    );
    // The signature header never reaches the log.
    expect(lines.join('\n')).not.toMatch(/v1=|whsec_/);
  });

  it('rejects forged events', async () => {
    const { app } = await signedIn();
    await request(app)
      .post('/api/billing/webhook')
      .set('Content-Type', 'application/json')
      .set('Stripe-Signature', 't=1,v1=forged')
      .send('{"id":"evt_x","type":"checkout.session.completed","data":{"object":{}}}')
      .expect(400);
  });

  it('activates the plan, links the Stripe customer, and notifies user and owner', async () => {
    const { subscribe, summary, users, sentMail } = await signedIn();
    await subscribe();

    expect(await summary()).toMatchObject({
      plan: 'pro',
      interval: 'month',
      status: 'active',
      hasAccess: true,
      paymentFailed: false,
    });
    expect(users[0]?.stripeCustomerId).toBe('cus_1');
    expect(sentMail.map((m) => [m.to, m.subject])).toEqual(
      expect.arrayContaining([
        ['ada@example.com', 'Your Narua Pro plan is active'],
        ['owner@naruadesign.com', 'New subscriber: ada@example.com (Pro (monthly))'],
      ]),
    );
  });

  it('handles each event only once', async () => {
    const { webhook, sentMail, stripeSubscriptions, users } = await signedIn();
    stripeSubscriptions.set('sub_1', {
      id: 'sub_1',
      customerId: 'cus_1',
      status: 'active',
      cancelAtPeriodEnd: false,
      currentPeriodEnd: new Date(Date.now() + 30 * DAY),
      lookupKey: 'pro_monthly',
      trialEnd: null,
      amountCents: 190000,
      currency: 'usd',
    });
    const event = {
      id: 'cs_1',
      object: 'checkout.session',
      mode: 'subscription',
      client_reference_id: users[0]!.id,
      customer: 'cus_1',
      subscription: 'sub_1',
    };
    await webhook('checkout.session.completed', event, 'evt_same').expect(200);
    const count = sentMail.length;
    await webhook('checkout.session.completed', event, 'evt_same').expect(200);
    expect(sentMail).toHaveLength(count);
  });

  it('keeps access until the period ends after cancelling', async () => {
    const { subscribe, webhook, summary, stripeSubscriptions, sentMail } = await signedIn();
    await subscribe();

    stripeSubscriptions.get('sub_1')!.cancelAtPeriodEnd = true;
    await webhook('customer.subscription.updated', { id: 'sub_1', customer: 'cus_1' }).expect(200);
    expect(await summary()).toMatchObject({ hasAccess: true, cancelAtPeriodEnd: true });
    expect(sentMail.some((m) => m.subject === 'Your Narua subscription will end')).toBe(true);

    // Stripe ends it at the period end
    stripeSubscriptions.get('sub_1')!.status = 'canceled';
    await webhook('customer.subscription.deleted', { id: 'sub_1', customer: 'cus_1' }).expect(200);
    expect(await summary()).toMatchObject({ plan: 'starter', hasAccess: false });
    expect(sentMail.some((m) => m.subject === 'Your Narua subscription has ended')).toBe(true);
  });

  it('shows what the plan costs and cancels at the end of the period', async () => {
    const { agent, app, subscribe, webhook, summary, stripeSubscriptions, sentMail } =
      await signedIn();
    await request(app).post('/api/billing/cancel').expect(401);
    await agent.post('/api/billing/cancel').expect(400); // nothing to cancel yet

    await subscribe();
    expect(await summary()).toMatchObject({
      plan: 'pro',
      amountCents: 190000,
      currency: 'usd',
      paidSoFar: true,
      cancelAtPeriodEnd: false,
    });

    sentMail.length = 0;
    await agent.post('/api/billing/cancel').expect(200);
    expect(stripeSubscriptions.get('sub_1')!.cancelAtPeriodEnd).toBe(true);
    expect(await summary()).toMatchObject({ hasAccess: true, cancelAtPeriodEnd: true });
    const cancelMails = () =>
      sentMail.filter((m) => m.subject === 'Your Narua subscription will end').length;
    expect(cancelMails()).toBe(1);

    // Stripe's own webhook for the same change must not send a second email.
    await webhook('customer.subscription.updated', { id: 'sub_1', customer: 'cus_1' }).expect(200);
    expect(cancelMails()).toBe(1);
    await agent.post('/api/billing/cancel').expect(409);
  });

  it('a second checkout cancels the older subscription, leaving only one', async () => {
    const { subscribe, webhook, summary, stripeSubscriptions, subscriptions, user } =
      await signedIn();
    await subscribe('pro_monthly'); // sub_1

    // The customer pays again (e.g. an orphaned or duplicate checkout) and gets sub_2.
    stripeSubscriptions.set('sub_2', {
      ...stripeSubscriptions.get('sub_1')!,
      id: 'sub_2',
      customerId: 'cus_2',
      lookupKey: 'enterprise_monthly',
    });
    await webhook('checkout.session.completed', {
      id: 'cs_2',
      object: 'checkout.session',
      mode: 'subscription',
      client_reference_id: user.id,
      customer: 'cus_2',
      subscription: 'sub_2',
      customer_details: { email: 'ada@example.com' },
      payment_status: 'paid',
      amount_total: 490000,
    }).expect(200);

    expect(stripeSubscriptions.get('sub_1')!.status).toBe('canceled');
    expect(stripeSubscriptions.get('sub_2')!.status).toBe('active');
    expect(await summary()).toMatchObject({ plan: 'enterprise', hasAccess: true });
    const open = subscriptions.filter((s) => s.status === 'active' || s.status === 'trialing');
    expect(open.map((s) => s.stripeSubscriptionId)).toEqual(['sub_2']);
  });

  it('on a failed payment: emails + texts user and owner, and keeps access', async () => {
    const { subscribe, webhook, summary, stripeSubscriptions, sentMail, sentTexts } =
      await signedIn();
    await subscribe();

    stripeSubscriptions.get('sub_1')!.status = 'past_due';
    await webhook('invoice.payment_failed', {
      id: 'in_1',
      object: 'invoice',
      amount_due: 190000,
      currency: 'usd',
      next_payment_attempt: Math.floor(Date.now() / 1000) + 3 * 86400,
      parent: { subscription_details: { subscription: 'sub_1' } },
    }).expect(200);

    expect(await summary()).toMatchObject({ hasAccess: true, paymentFailed: true });
    expect(sentMail.map((m) => m.subject)).toEqual(
      expect.arrayContaining([
        'Action needed: your Narua payment failed',
        'Payment failed: ada@example.com (Pro, $1,900.00)',
      ]),
    );
    expect(sentTexts.map((t) => t.to)).toEqual(['+14155552671', '+19492829597']);
  });

  it('warns the owner about prices without a known lookup key', async () => {
    const { subscribe, summary, sentMail } = await signedIn();
    await subscribe('gold_plan');

    expect((await summary()).plan).toBe('starter');
    expect(sentMail.some((m) => m.subject === 'Stripe price is missing its lookup key')).toBe(true);
  });

  it('matches a checkout by email when the link had no user id', async () => {
    const { webhook, stripeSubscriptions, summary } = await signedIn();
    stripeSubscriptions.set('sub_2', {
      id: 'sub_2',
      customerId: 'cus_2',
      status: 'active',
      cancelAtPeriodEnd: false,
      currentPeriodEnd: new Date(Date.now() + 365 * DAY),
      lookupKey: 'enterprise_yearly',
      trialEnd: null,
      amountCents: 190000,
      currency: 'usd',
    });
    await webhook('checkout.session.completed', {
      id: 'cs_2',
      mode: 'subscription',
      client_reference_id: null,
      customer: 'cus_2',
      subscription: 'sub_2',
      customer_details: { email: 'ADA@example.com' },
    }).expect(200);
    expect(await summary()).toMatchObject({ plan: 'enterprise', interval: 'year' });
  });
});

describe('billing portal and account deletion', () => {
  it('opens the Stripe portal for subscribers only', async () => {
    const { agent, subscribe } = await signedIn();
    await agent.post('/api/billing/portal').expect(400);
    await subscribe();
    const res = await agent.post('/api/billing/portal').expect(200);
    expect(res.body.url).toContain('billing.stripe.com');
  });

  it('blocks deleting an account that is still being charged', async () => {
    const { agent, subscribe, stripeSubscriptions, webhook } = await signedIn();
    await subscribe();
    const blocked = await agent.delete('/api/account').send({ password });
    expect(blocked.status).toBe(409);
    expect(blocked.body.error).toMatch(/cancel your subscription first/);

    stripeSubscriptions.get('sub_1')!.cancelAtPeriodEnd = true;
    await webhook('customer.subscription.updated', { id: 'sub_1', customer: 'cus_1' });
    await agent.delete('/api/account').send({ password }).expect(204);
  });
});

describe('SMS budget', () => {
  it('stops texting at the monthly cap and tells the owner once', async () => {
    // $0.20 budget at $0.10 per text = 2 texts per month
    const { subscribe, webhook, stripeSubscriptions, sentTexts, smsLog, sentMail } = await signedIn(
      { smsBudgetUsd: 0.2 },
    );
    await subscribe();
    stripeSubscriptions.get('sub_1')!.status = 'past_due';
    const failed = (id: string) =>
      webhook('invoice.payment_failed', {
        id,
        amount_due: 190000,
        currency: 'usd',
        next_payment_attempt: null,
        parent: { subscription_details: { subscription: 'sub_1' } },
      });

    await failed('in_1'); // 2 texts: user + owner
    await failed('in_2'); // over budget: both skipped
    expect(sentTexts).toHaveLength(2);
    expect(smsLog.filter((e) => e.status === 'skipped_budget')).toHaveLength(2);
    expect(sentMail.filter((m) => m.subject === 'Monthly SMS budget reached')).toHaveLength(1);
  });
});

describe('free trial (Pro, card upfront)', () => {
  const trialEnd = () => new Date(Date.now() + 7 * DAY);

  /** Simulates a completed trial checkout: nothing charged yet. */
  async function startTrial(t: Awaited<ReturnType<typeof signedIn>>) {
    t.stripeSubscriptions.set('sub_t', {
      id: 'sub_t',
      customerId: 'cus_t',
      status: 'trialing',
      cancelAtPeriodEnd: false,
      currentPeriodEnd: trialEnd(),
      trialEnd: trialEnd(),
      amountCents: 190000,
      currency: 'usd',
      lookupKey: 'pro_monthly',
    });
    await t
      .webhook('checkout.session.completed', {
        id: 'cs_t',
        mode: 'subscription',
        client_reference_id: t.user.id,
        customer: 'cus_t',
        subscription: 'sub_t',
        payment_status: 'no_payment_required',
        amount_total: 0,
      })
      .expect(200);
  }

  const failedInvoice = (id: string) => ({
    id,
    amount_due: 190000,
    currency: 'usd',
    next_payment_attempt: Math.floor(Date.now() / 1000) + 3 * 86400,
    parent: { subscription_details: { subscription: 'sub_t' } },
  });

  it('gives full access during the trial and says when it ends', async () => {
    const t = await signedIn();
    await startTrial(t);

    const summary = await t.summary();
    expect(summary).toMatchObject({ plan: 'pro', status: 'trialing', hasAccess: true });
    expect(new Date(summary.trialEndsAt).getTime()).toBeGreaterThan(Date.now() + 6 * DAY);
    expect(t.sentMail.some((m) => m.subject === 'Your 7-day Narua Pro trial has started')).toBe(
      true,
    );
  });

  it('reminds the customer before the trial ends', async () => {
    const t = await signedIn();
    await startTrial(t);
    await t
      .webhook('customer.subscription.trial_will_end', {
        id: 'sub_t',
        trial_end: Math.floor(trialEnd().getTime() / 1000),
      })
      .expect(200);
    expect(t.sentMail.at(-1)?.subject).toMatch(/^Your Narua trial ends on /);
  });

  it('if the first charge after the trial fails, access stops immediately', async () => {
    const t = await signedIn();
    await startTrial(t);
    t.stripeSubscriptions.get('sub_t')!.status = 'past_due';
    await t.webhook('invoice.payment_failed', failedInvoice('in_t1')).expect(200);

    expect(await t.summary()).toMatchObject({ plan: 'starter', hasAccess: false });
    expect(t.sentMail.some((m) => m.subject === 'Your Narua trial has ended: payment failed')).toBe(
      true,
    );
    expect(t.sentTexts.map((x) => x.to)).toEqual(['+14155552671', '+19492829597']);
  });

  it('after a successful payment, a later failure keeps access while Stripe retries', async () => {
    const t = await signedIn();
    await startTrial(t);
    // Trial converts: first real payment
    t.stripeSubscriptions.get('sub_t')!.status = 'active';
    await t
      .webhook('invoice.paid', {
        id: 'in_paid',
        amount_paid: 190000,
        parent: { subscription_details: { subscription: 'sub_t' } },
      })
      .expect(200);
    // Next renewal fails
    t.stripeSubscriptions.get('sub_t')!.status = 'past_due';
    await t.webhook('invoice.payment_failed', failedInvoice('in_t2')).expect(200);

    expect(await t.summary()).toMatchObject({ hasAccess: true, paymentFailed: true });
    expect(t.sentMail.some((m) => m.subject === 'Action needed: your Narua payment failed')).toBe(
      true,
    );
  });
});
