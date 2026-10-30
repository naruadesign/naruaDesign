import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createTestDeps } from '../../../test/fakes';
import { createApp } from '../../app';

const valid = {
  name: 'Ada Lovelace',
  email: 'ada@example.com',
  phoneCountry: 'US',
  phone: '949-232-9897',
  country: 'IN',
  timeZone: 'Asia/Kolkata',
  preferredAt: new Date(Date.now() + 3 * 86_400_000).toISOString(),
  message: 'I would like a new logo for my company.',
  turnstileToken: 'test-token',
};

function setup(options?: Parameters<typeof createTestDeps>[0]) {
  const t = createTestDeps(options);
  return { ...t, app: createApp(t.deps) };
}

describe('POST /api/contact', () => {
  it('stores the message and emails the inbox with Reply-To set to the visitor', async () => {
    const { app, sentMail, contactRows } = setup();
    const res = await request(app).post('/api/contact').send(valid);

    expect(res.status).toBe(201);
    expect(contactRows).toHaveLength(1);
    expect(contactRows[0]).toMatchObject({ email: 'ada@example.com', emailSent: true });
    expect(contactRows[0]?.ipHash).toMatch(/^[a-f0-9]{64}$/);
    expect(sentMail).toHaveLength(1);
    expect(sentMail[0]).toMatchObject({
      to: 'info@naruadesign.com',
      replyTo: '"Ada Lovelace" <ada@example.com>',
      subject: 'New call request from Ada Lovelace',
    });
    // The request tells the team where and when to call, in the visitor's own time zone and in UTC.
    expect(sentMail[0]?.text).toContain('Country: India');
    expect(sentMail[0]?.text).toMatch(/Preferred time: .* \(Asia\/Kolkata\)/);
    expect(sentMail[0]?.text).toMatch(/In UTC: .* UTC/);
    expect(sentMail[0]?.text).not.toContain('Subject');
    expect(contactRows[0]).toMatchObject({ country: 'IN', timeZone: 'Asia/Kolkata' });
    expect(contactRows[0]?.preferredAt).toBeInstanceOf(Date);
  });

  it('returns field errors for invalid input and stores nothing', async () => {
    const { app, contactRows } = setup();
    const res = await request(app)
      .post('/api/contact')
      .send({ ...valid, email: 'not-an-email', message: 'hi' });

    expect(res.status).toBe(400);
    expect(res.body.fields).toHaveProperty('email');
    expect(res.body.fields).toHaveProperty('message');
    expect(contactRows).toHaveLength(0);
  });

  it('needs a country, a real time zone and a future date and time', async () => {
    const { app, contactRows } = setup();
    for (const bad of [
      { country: '' },
      { timeZone: 'Mars/Olympus' },
      { preferredAt: '' },
      { preferredAt: new Date(Date.now() - 86_400_000).toISOString() },
      { preferredAt: new Date(Date.now() + 500 * 86_400_000).toISOString() },
    ]) {
      const res = await request(app)
        .post('/api/contact')
        .send({ ...valid, ...bad });
      expect(res.status).toBe(400);
      expect(res.body.fields).toHaveProperty(Object.keys(bad)[0]!);
    }
    expect(contactRows).toHaveLength(0);
  });

  it('rejects a failed bot check', async () => {
    const { app, contactRows } = setup({ captchaPasses: false });
    const res = await request(app).post('/api/contact').send(valid);

    expect(res.status).toBe(400);
    expect(contactRows).toHaveLength(0);
  });

  it('silently drops honeypot submissions', async () => {
    const { app, sentMail, contactRows } = setup();
    const res = await request(app)
      .post('/api/contact')
      .send({ ...valid, website: 'http://spam.example' });

    expect(res.status).toBe(201);
    expect(contactRows).toHaveLength(0);
    expect(sentMail).toHaveLength(0);
  });

  it('keeps the message and still succeeds when email delivery fails', async () => {
    const { app, contactRows } = setup({ mailFails: true });
    const res = await request(app).post('/api/contact').send(valid);

    expect(res.status).toBe(201);
    expect(contactRows[0]?.emailSent).toBe(false);
  });

  it('escapes HTML in the notification email', async () => {
    const { app, sentMail } = setup();
    await request(app)
      .post('/api/contact')
      .send({ ...valid, message: '<script>alert(1)</script> please help' });

    expect(sentMail[0]?.html).toContain('&lt;script&gt;');
    expect(sentMail[0]?.html).not.toContain('<script>');
  });

  it('rate limits repeated submissions from one IP', async () => {
    const { app } = setup();
    for (let i = 0; i < 5; i++) {
      await request(app).post('/api/contact').send(valid);
    }
    const res = await request(app).post('/api/contact').send(valid);
    expect(res.status).toBe(429);
  });
});
