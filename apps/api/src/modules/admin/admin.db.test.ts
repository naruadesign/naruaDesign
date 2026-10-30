import sharp from 'sharp';
import request from 'supertest';
import { eq } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createDbTestDeps } from '../../../test/db';
import { tokenFromMail } from '../../../test/fakes';
import { createApp } from '../../app';
import { createActionLog } from '../../lib/actionLog';
import { currentTotp } from '../../lib/totp';
import { freeTrials, subscriptions, tasks as tasksTable, users } from '../../db/schema';

/** Everything written to the activity log during a test. */
const logLines: string[] = [];
const t = createDbTestDeps({
  actionLog: createActionLog({ sink: { write: (line) => logLines.push(line) }, mode: 'actions' }),
});
// A fresh app per test, so rate limits (e.g. 5 sign-ups per hour) never carry over.
let app = createApp(t.deps);
const password = 'A-very-long-passphrase1';
let phoneSeq = 0;

afterAll(() => t.pool.end());
beforeEach(async () => {
  await t.reset();
  t.sentMail.length = 0;
  t.scannerState.down = false;
  logLines.length = 0;
  app = createApp(t.deps);
});

/** Registers + activates + signs in a user. Admins also get 2FA enabled and verified. */
async function signedIn(email: string, role: 'client' | 'admin' | 'owner' = 'client') {
  const agent = request.agent(app);
  phoneSeq += 1;
  await agent
    .post('/api/auth/register')
    .send({
      email,
      phoneCountry: 'US',
      phone: `415 555 ${String(2000 + phoneSeq).padStart(4, '0')}`,
      password,
      acceptTerms: true,
    })
    .expect(201);
  await agent.post('/api/auth/verify-email').send({ token: tokenFromMail(t.sentMail, 'Activate') });
  const user = (await t.deps.repositories.users.findByEmail(email))!;
  if (role !== 'client') await t.deps.repositories.admin.setRole(user.id, role);
  await agent.post('/api/auth/login').send({ email, password }).expect(200);

  if (role !== 'client') {
    const setup = await agent.post('/api/account/2fa/setup').expect(200);
    await agent
      .post('/api/account/2fa/enable')
      .send({ code: currentTotp(setup.body.secret) })
      .expect(200);
  }
  return { agent, user };
}

/** Gives a client an active paid plan, so they can see their projects. */
async function grantPlan(userId: string) {
  await t.db.insert(subscriptions).values({
    userId,
    stripeSubscriptionId: `sub_${userId}`,
    stripeCustomerId: `cus_${userId}`,
    plan: 'pro',
    interval: 'month',
    status: 'active',
    currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000),
    firstPaidAt: new Date(),
  });
}

const origin = 'http://localhost:5173';

/**
 * A task as a client would have written it. Admins cannot create tasks, so tests that need one
 * put it straight into the database.
 */
async function makeTask(userId: string, over: Partial<typeof tasksTable.$inferInsert> = {}) {
  const [row] = await t.db
    .insert(tasksTable)
    .values({ userId, title: 'Logo', description: 'A round logo', ...over })
    .returning({ id: tasksTable.id });
  return row!.id;
}

const image = (color: string) =>
  sharp({ create: { width: 800, height: 600, channels: 3, background: color } })
    .jpeg()
    .toBuffer();

describe('admin: users and stats', () => {
  it('lists, searches and filters users, with plan and open tasks', async () => {
    const { agent } = await signedIn('owner@naruadesign.com', 'owner');
    const { user: ada } = await signedIn('ada@example.com');
    await signedIn('bob@example.com');
    await t.db.insert(subscriptions).values({
      userId: ada.id,
      stripeSubscriptionId: 'sub_1',
      stripeCustomerId: 'cus_1',
      plan: 'pro',
      interval: 'month',
      status: 'active',
      currentPeriodEnd: new Date(Date.now() + 86_400_000),
    });
    await makeTask(ada.id);

    const all = (await agent.get('/api/admin/users').expect(200)).body;
    expect(all.total).toBe(3);

    const subs = (await agent.get('/api/admin/users?filter=subscribers').expect(200)).body;
    expect(subs.items).toEqual([
      expect.objectContaining({ email: 'ada@example.com', plan: 'pro', openTasks: 1 }),
    ]);

    const search = (await agent.get('/api/admin/users?q=bob').expect(200)).body;
    expect(search.items.map((u: { email: string }) => u.email)).toEqual(['bob@example.com']);

    const stats = (await agent.get('/api/admin/stats').expect(200)).body;
    expect(stats).toMatchObject({ clients: 2, activeSubscriptions: 1, openTasks: 1 });
  });

  it('disabling a client signs them out and blocks sign-in', async () => {
    const { agent } = await signedIn('owner@naruadesign.com', 'owner');
    const { agent: client, user } = await signedIn('ada@example.com');

    await agent.post(`/api/admin/users/${user.id}/disable`).expect(200);
    await client.get('/api/account').expect(401);
    await client.post('/api/auth/login').send({ email: 'ada@example.com', password }).expect(403);
  });
});

describe('admin: providing updates on a client task', () => {
  const pdf = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n');
  const zip = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(30)]);
  const eicar = Buffer.from(
    'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*',
  );

  async function setup() {
    const { agent: owner } = await signedIn('owner@naruadesign.com', 'owner');
    const { agent: ada, user } = await signedIn('ada@example.com');
    await grantPlan(user.id);
    const id = await makeTask(user.id, { title: 'Brand refresh', description: 'New logo' });
    t.sentMail.length = 0;
    return { owner, ada, user, id };
  }
  const post = (agent: ReturnType<typeof request.agent>, id: string) =>
    agent.post(`/api/admin/tasks/${id}/updates`).set('Origin', origin);

  it('admins cannot create tasks or edit what the client wrote', async () => {
    const { owner, user, id } = await setup();
    await owner
      .post('/api/admin/tasks')
      .set('Origin', origin)
      .send({ userId: user.id, title: 'Mine' })
      .expect(404);
    await owner
      .put(`/api/admin/tasks/${id}`)
      .set('Origin', origin)
      .send({ title: 'Changed', description: 'x', contentHtml: '<p>x</p>' })
      .expect(404);
    await owner
      .post(`/api/admin/tasks/${id}/images`)
      .set('Origin', origin)
      .attach('images', await image('#000000'), 'a.jpg')
      .expect(404);

    // The client's text is untouched, even when status fields come with extra ones.
    await owner
      .patch(`/api/admin/tasks/${id}/status`)
      .set('Origin', origin)
      .send({ status: 'in_progress', progress: 40, dueDate: '', title: 'Hacked', contentHtml: 'x' })
      .expect(200);
    const task = (await owner.get(`/api/admin/tasks/${id}`).expect(200)).body.task;
    expect(task).toMatchObject({
      title: 'Brand refresh',
      description: 'New logo',
      status: 'in_progress',
      progress: 40,
    });
  });

  it('status, progress and due date: validated, admins only, Done emails the client', async () => {
    const { owner, ada, id } = await setup();
    const patch = (agent: ReturnType<typeof request.agent>, body: object) =>
      agent.patch(`/api/admin/tasks/${id}/status`).set('Origin', origin).send(body);
    await patch(owner, { status: 'sleeping', progress: 10 }).expect(400);
    await patch(owner, { status: 'in_progress', progress: 101 }).expect(400);
    await patch(ada, { status: 'done', progress: 100 }).expect(403); // a client cannot

    await patch(owner, { status: 'in_progress', progress: 30, dueDate: '2026-12-01' }).expect(200);
    expect(t.sentMail).toHaveLength(0);
    await patch(owner, { status: 'done', progress: 100, dueDate: '2026-12-01' }).expect(200);
    expect(t.sentMail.map((m) => [m.to, m.subject])).toEqual([
      ['ada@example.com', 'Done: "Brand refresh"'],
    ]);
    const mine = (await ada.get(`/api/projects/${id}`).expect(200)).body.project;
    expect(mine).toMatchObject({ status: 'done', progress: 100, dueDate: '2026-12-01' });
  });

  it('updates are emailed to the client immediately, internal notes never', async () => {
    const { owner, ada, id } = await setup();
    await post(owner, id)
      .send({
        body: 'Sketches attached',
        links: [{ label: 'Figma', url: 'https://figma.com/x' }],
      })
      .expect(201);
    await post(owner, id).send({ body: 'Client prefers warm tones', internal: true }).expect(201);
    await post(owner, id).send({ body: '' }).expect(400);

    expect(t.sentMail.map((m) => [m.to, m.subject])).toEqual([
      ['ada@example.com', 'Update on "Brand refresh"'],
    ]);
    const mine = (await ada.get(`/api/projects/${id}`).expect(200)).body.project;
    expect(mine.updates.map((u: { body: string }) => u.body)).toEqual(['Sketches attached']);
    expect(mine.updates[0]).toMatchObject({ authorName: 'Narua team', internal: false });
    const admin = (await owner.get(`/api/admin/tasks/${id}`).expect(200)).body.task;
    expect(admin.updates).toHaveLength(2);
  });

  it('an update can carry images and files, which the client sees with that update', async () => {
    const { owner, ada, id } = await setup();
    const res = await post(owner, id)
      .field('body', 'Concepts and a brief')
      .field('links', JSON.stringify([{ label: 'Figma', url: 'https://figma.com/x' }]))
      .field('internal', 'false')
      .attach('attachments', await image('#8C6C66'), 'concept.jpg')
      .attach('attachments', pdf, 'brief.pdf')
      .attach('attachments', zip, 'source.zip')
      .expect(201);
    expect(res.body.update.images).toHaveLength(1);
    expect(res.body.update.files.map((f: { originalName: string }) => f.originalName)).toEqual([
      'brief.pdf',
      'source.zip',
    ]);
    expect(t.sentMail[0]!.text).toContain('3 files are attached to this update.');

    // The client sees them on the update, not among their own attachments, and can open them.
    const mine = (await ada.get(`/api/projects/${id}`).expect(200)).body.project;
    expect(mine.images).toHaveLength(0);
    expect(mine.files).toHaveLength(0);
    const update = mine.updates[0];
    expect(update.images).toHaveLength(1);
    expect(update.files).toHaveLength(2);
    expect(update.links).toEqual([{ label: 'Figma', url: 'https://figma.com/x' }]);
    await ada.get(update.images[0].thumbUrl).expect(200);
    const download = await ada.get(update.files[0].downloadUrl).expect(200);
    expect(download.headers['content-disposition']).toMatch(/^attachment; filename="brief.pdf"/);
    expect(download.body.toString()).toContain('%PDF-');
  });

  it('attachments on an internal note are for the team only', async () => {
    const { owner, ada, id } = await setup();
    const res = await post(owner, id)
      .field('body', 'Reference from the competitor')
      .field('internal', 'true')
      .attach('attachments', await image('#123456'), 'ref.jpg')
      .attach('attachments', pdf, 'ref.pdf')
      .expect(201);
    expect(t.sentMail).toHaveLength(0); // internal: no email

    const { images, files } = res.body.update;
    await owner.get(images[0].fullUrl).expect(200);
    await owner.get(files[0].downloadUrl).expect(200);
    await ada.get(images[0].fullUrl).expect(404);
    await ada.get(files[0].downloadUrl).expect(404);
    expect((await ada.get(`/api/projects/${id}`).expect(200)).body.project.updates).toHaveLength(0);
  });

  it('refuses the whole update if a file is wrong, infected or locked, or the scanner is down', async () => {
    const { owner, ada, id } = await setup();
    const countUpdates = async () =>
      (await owner.get(`/api/admin/tasks/${id}`).expect(200)).body.task.updates.length;

    const fake = await post(owner, id)
      .field('body', 'x')
      .attach('attachments', Buffer.from('MZ not a pdf'), 'fake.pdf')
      .expect(400);
    expect(fake.body.error).toContain('fake.pdf');
    const virus = await post(owner, id)
      .field('body', 'x')
      .attach('attachments', pdf, 'ok.pdf')
      .attach('attachments', Buffer.concat([zip, eicar]), 'source.zip')
      .expect(400);
    expect(virus.body.error).toContain('source.zip: a virus was detected');
    await post(owner, id)
      .field('body', 'x')
      .attach('attachments', Buffer.concat([zip, Buffer.from('ENCRYPTED-TEST-MARKER')]), 'l.zip')
      .expect(400);
    await post(owner, id)
      .field('body', 'x')
      .attach('attachments', Buffer.from('MZ'), 'setup.exe')
      .expect(400);
    expect(await countUpdates()).toBe(0);
    expect(t.sentMail).toHaveLength(0);

    t.scannerState.down = true;
    await post(owner, id).field('body', 'x').attach('attachments', pdf, 'ok.pdf').expect(503);
    t.scannerState.down = false;
    expect(await countUpdates()).toBe(0);

    // Nothing was stored for any of the refused updates.
    const mine = (await ada.get(`/api/projects/${id}`).expect(200)).body.project;
    expect(mine.updates).toEqual([]);
  });

  it('accepts at most 10 files per update and refuses uploads from other sites', async () => {
    const { owner, id } = await setup();
    let many = post(owner, id).field('body', 'x');
    for (let i = 0; i < 11; i++) many = many.attach('attachments', pdf, `f${i}.pdf`);
    await many.expect(400);

    await owner
      .post(`/api/admin/tasks/${id}/updates`) // no Origin header
      .field('body', 'x')
      .attach('attachments', pdf, 'a.pdf')
      .expect(415);
  });

  it("clients cannot see other clients' tasks", async () => {
    const { id } = await setup();
    const { agent: bob, user: bobUser } = await signedIn('bob@example.com');
    await grantPlan(bobUser.id); // even a paying client can't open someone else's task
    await bob.get(`/api/projects/${id}`).expect(404);
  });

  it('shows the team how many client chat messages are new, until they open the chat', async () => {
    const { owner, ada, id } = await setup();
    const unread = async () =>
      (await owner.get(`/api/admin/tasks/${id}/messages/unread`).expect(200)).body.count;
    expect(await unread()).toBe(0);

    await ada
      .post(`/api/projects/${id}/messages`)
      .set('Origin', origin)
      .send({ body: 'Hi' })
      .expect(201);
    await ada
      .post(`/api/projects/${id}/messages`)
      .set('Origin', origin)
      .send({ body: 'Hello?' })
      .expect(201);
    expect(await unread()).toBe(2);
    expect((await owner.get(`/api/admin/tasks/${id}`).expect(200)).body.task.chatUnread).toBe(2);

    // The team's own messages never count; opening the chat marks the client's as seen.
    await owner
      .post(`/api/admin/tasks/${id}/messages`)
      .set('Origin', origin)
      .send({ body: 'On it' })
      .expect(201);
    expect(await unread()).toBe(2);
    await owner.post(`/api/admin/tasks/${id}/messages/seen`).set('Origin', origin).expect(204);
    expect(await unread()).toBe(0);

    await ada
      .post(`/api/projects/${id}/messages`)
      .set('Origin', origin)
      .send({ body: 'Thanks' })
      .expect(201);
    expect(await unread()).toBe(1);
    await ada.get(`/api/admin/tasks/${id}/messages/unread`).expect(403); // clients cannot ask
  });
});

describe('plan required for project details', () => {
  it('clients without a plan or trial see nothing but are told to choose a plan', async () => {
    const { agent: client, user } = await signedIn('ada@example.com');
    const id = await makeTask(user.id);

    const list = await client.get('/api/projects').expect(403);
    expect(list.body.code).toBe('SUBSCRIPTION_REQUIRED');
    await client.get(`/api/projects/${id}`).expect(403);

    await grantPlan(user.id);
    await client.get(`/api/projects/${id}`).expect(200);
  });
});

describe('admin: contact inbox and audit log', () => {
  it('lists messages and marks them read / archived', async () => {
    const { agent } = await signedIn('owner@naruadesign.com', 'owner');
    await request(app)
      .post('/api/contact')
      .send({
        name: 'Visitor',
        email: 'v@example.com',
        phoneCountry: 'US',
        phone: '949-232-9897',
        country: 'IN',
        timeZone: 'Asia/Kolkata',
        preferredAt: new Date(Date.now() + 2 * 86_400_000).toISOString(),
        message: 'Please call me back.',
        turnstileToken: 't',
      })
      .expect(201);

    const inbox = (await agent.get('/api/admin/messages').expect(200)).body;
    expect(inbox.items).toEqual([
      expect.objectContaining({
        name: 'Visitor',
        read: false,
        country: 'IN',
        timeZone: 'Asia/Kolkata',
        preferredAt: expect.any(String),
      }),
    ]);
    expect((await agent.get('/api/admin/stats')).body.unreadMessages).toBe(1);

    const id = inbox.items[0].id;
    await agent.patch(`/api/admin/messages/${id}`).send({ read: true, archived: true }).expect(200);
    expect((await agent.get('/api/admin/messages')).body.items).toHaveLength(0);
    expect((await agent.get('/api/admin/messages?archived=true')).body.items[0].read).toBe(true);
  });

  it('records admin actions in the audit log', async () => {
    const { agent } = await signedIn('owner@naruadesign.com', 'owner');
    const { user } = await signedIn('ada@example.com');
    const id = await makeTask(user.id);
    await agent
      .post(`/api/admin/tasks/${id}/updates`)
      .set('Origin', origin)
      .send({ body: 'Sketches ready' })
      .expect(201);
    await agent.post(`/api/admin/users/${user.id}/disable`);

    const audit = (await agent.get('/api/admin/audit').expect(200)).body.items;
    expect(audit.map((a: { action: string }) => a.action)).toEqual([
      'user.disable',
      'task.update_posted',
    ]);
    expect(audit[0].actorEmail).toBe('owner@naruadesign.com');
  });
});

describe('admin team (owner only)', () => {
  it('owner adds an existing activated account as admin, who must then set up 2FA', async () => {
    const { agent } = await signedIn('owner@naruadesign.com', 'owner');
    const { agent: staff } = await signedIn('staff@naruadesign.com');

    await agent.post('/api/admin/admins').send({ email: 'nobody@example.com' }).expect(400);
    await agent.post('/api/admin/admins').send({ email: 'staff@naruadesign.com' }).expect(201);
    expect(t.sentMail.at(-1)?.subject).toBe('You are now a Narua admin');

    // Promotion signs them out; after signing in they must set up 2FA first.
    await staff.get('/api/account').expect(401);
    await staff.post('/api/auth/login').send({ email: 'staff@naruadesign.com', password });
    expect((await staff.get('/api/admin/stats').expect(403)).body.code).toBe(
      'TWO_FACTOR_SETUP_REQUIRED',
    );

    const admins = (await agent.get('/api/admin/admins').expect(200)).body.admins;
    expect(admins.map((a: { email: string; role: string }) => [a.email, a.role])).toEqual([
      ['owner@naruadesign.com', 'owner'],
      ['staff@naruadesign.com', 'admin'],
    ]);
  });

  it('admins cannot manage the admin team or other admins', async () => {
    await signedIn('owner@naruadesign.com', 'owner');
    const { agent: admin1 } = await signedIn('one@naruadesign.com', 'admin');
    const { user: admin2 } = await signedIn('two@naruadesign.com', 'admin');

    await admin1.get('/api/admin/admins').expect(403);
    await admin1.post(`/api/admin/users/${admin2.id}/disable`).expect(403);
  });

  it('enforces the maximum number of admins', async () => {
    const { agent } = await signedIn('owner@naruadesign.com', 'owner');
    await signedIn('one@naruadesign.com');
    await signedIn('two@naruadesign.com');

    const original = t.deps.env.MAX_ADMINS;
    t.deps.env.MAX_ADMINS = 1; // services read the limit at call time
    try {
      await agent.post('/api/admin/admins').send({ email: 'one@naruadesign.com' }).expect(201);
      const res = await agent
        .post('/api/admin/admins')
        .send({ email: 'two@naruadesign.com' })
        .expect(409);
      expect(res.body.error).toMatch(/at most 1 admins/);
    } finally {
      t.deps.env.MAX_ADMINS = original;
    }
  });
});

describe('clients create their own tasks', () => {
  const origin = 'http://localhost:5173';
  const task = {
    title: 'New logo',
    taskType: 'digital_design',
    priority: 'high',
    description: 'Round and friendly',
    contentHtml: '<h3>Provide detailed description</h3><p>Hello</p><script>alert(1)</script>',
  };

  it('a paying client creates a request that admins see and the owner is told about', async () => {
    const { agent: owner } = await signedIn('owner@naruadesign.com', 'owner');
    const { agent: ada, user } = await signedIn('ada@example.com');
    await grantPlan(user.id);
    t.sentMail.length = 0;

    const res = await ada
      .post('/api/projects')
      .set('Origin', origin)
      .send({ ...task, status: 'done', progress: 100 }) // clients cannot choose these
      .expect(201);

    const mine = (await ada.get(`/api/projects/${res.body.project.id}`).expect(200)).body.project;
    expect(mine).toMatchObject({
      title: 'New logo',
      description: 'Round and friendly',
      taskType: 'digital_design',
      priority: 'high',
      status: 'requested',
      progress: 0,
      files: [],
    });
    expect(mine.contentHtml).toContain('<h3>Provide detailed description</h3>');
    expect(mine.contentHtml).not.toContain('<script');

    const adminView = (await owner.get(`/api/admin/tasks/${res.body.project.id}`).expect(200)).body
      .task;
    expect(adminView.clientEmail).toBe('ada@example.com');
    expect(t.sentMail.map((m) => m.subject)).toEqual(['New task from ada@example.com: "New logo"']);
    expect(t.sentMail[0]!.text).toContain('Digital Design · High priority');
    const audit = (await owner.get('/api/admin/audit').expect(200)).body.items;
    expect(audit.map((a: { action: string }) => a.action)).toContain('task.client_create');
  });

  it('needs a plan, a signed-in client, and every required field', async () => {
    const { agent: ada, user } = await signedIn('ada@example.com');
    await ada.post('/api/projects').set('Origin', origin).send(task).expect(403);

    await grantPlan(user.id);
    await request(app).post('/api/projects').set('Origin', origin).send(task).expect(401);
    for (const missing of ['title', 'taskType', 'priority', 'description']) {
      const body: Record<string, unknown> = { ...task };
      delete body[missing];
      const res = await ada.post('/api/projects').set('Origin', origin).send(body).expect(400);
      expect(res.body.fields[missing]).toBeTruthy();
    }
    await ada
      .post('/api/projects')
      .set('Origin', origin)
      .send({ ...task, title: '  ' })
      .expect(400);
    await ada
      .post('/api/projects')
      .set('Origin', origin)
      .send({ ...task, priority: 'urgent' })
      .expect(400);
  });

  async function clientWithTask() {
    const { agent: ada, user } = await signedIn('ada@example.com');
    await grantPlan(user.id);
    const id = (await ada.post('/api/projects').set('Origin', origin).send(task).expect(201)).body
      .project.id as string;
    return { ada, id };
  }
  const pdf = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n');
  const zip = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(30)]);

  it('accepts images, PDF, text and ZIP; refuses fakes and other types', async () => {
    const { ada, id } = await clientWithTask();
    const up = await ada
      .post(`/api/projects/${id}/attachments`)
      .set('Origin', origin)
      .attach('attachments', await image('#8C6C66'), 'sketch.jpg')
      .attach('attachments', pdf, 'brief.pdf')
      .attach('attachments', Buffer.from('a,b\n1,2\n'), 'data.csv')
      .attach('attachments', zip, 'source.zip')
      .attach('attachments', Buffer.from('MZ not a pdf'), 'fake.pdf')
      .attach('attachments', Buffer.from('#!/bin/sh'), 'run.sh')
      .attach('attachments', Buffer.from('MZ'), 'setup.exe')
      .expect(201);

    expect(up.body.images).toHaveLength(1);
    expect(up.body.files.map((f: { originalName: string }) => f.originalName)).toEqual([
      'brief.pdf',
      'data.csv',
      'source.zip',
    ]);
    expect(up.body.rejected.sort()).toEqual(['fake.pdf', 'run.sh', 'setup.exe']);

    const project = (await ada.get(`/api/projects/${id}`).expect(200)).body.project;
    expect(project.files).toHaveLength(3);
    expect(project.images).toHaveLength(1);
  });

  it('refuses any file over 2 MB (client attachments and update attachments)', async () => {
    const { agent: owner } = await signedIn('owner@naruadesign.com', 'owner');
    const { ada, id } = await clientWithTask();
    const big = Buffer.concat([pdf, Buffer.alloc(2 * 1024 * 1024)]); // just over 2 MB
    const ok = Buffer.concat([pdf, Buffer.alloc(1024 * 1024)]); // 1 MB

    const tooBig = await ada
      .post(`/api/projects/${id}/attachments`)
      .set('Origin', origin)
      .attach('attachments', big, 'big.pdf')
      .expect(400);
    expect(tooBig.body.error).toBe('Each file must be under 2 MB.');
    await ada
      .post(`/api/projects/${id}/attachments`)
      .set('Origin', origin)
      .attach('attachments', ok, 'ok.pdf')
      .expect(201);
    expect((await ada.get(`/api/projects/${id}`).expect(200)).body.project.files).toHaveLength(1);

    await owner
      .post(`/api/admin/tasks/${id}/updates`)
      .set('Origin', origin)
      .field('body', 'Here are the files')
      .attach('attachments', big, 'huge.pdf')
      .expect(400);
  });

  it('blocks files the virus scanner flags, and refuses all files if it is down', async () => {
    const { ada, id } = await clientWithTask();
    const eicar = Buffer.from(
      'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*',
    );
    const zipWithVirus = Buffer.concat([zip, eicar]);

    const up = await ada
      .post(`/api/projects/${id}/attachments`)
      .set('Origin', origin)
      .attach('attachments', pdf, 'brief.pdf')
      .attach('attachments', zipWithVirus, 'source.zip')
      .expect(201);
    // Each scan, and the virus found, is in the activity log.
    expect(
      logLines.some((l) =>
        /WARN {2}\[virusScan\] scan infected .*virus=Eicar-Test-Signature/.test(l),
      ),
    ).toBe(true);
    expect(logLines.some((l) => /INFO {2}\[virusScan\] scan clean/.test(l))).toBe(true);
    expect(logLines.some((l) => l.includes('[tasks.service.ts] addAttachmentsForClient'))).toBe(
      true,
    );
    expect(up.body.infected).toEqual(['source.zip']);
    expect(up.body.encrypted).toEqual([]);
    expect(up.body.files.map((f: { originalName: string }) => f.originalName)).toEqual([
      'brief.pdf',
    ]);
    const project = (await ada.get(`/api/projects/${id}`).expect(200)).body.project;
    expect(project.files).toHaveLength(1); // the infected file was never stored

    // A password-protected archive cannot be scanned: refused with its own reason.
    const locked = await ada
      .post(`/api/projects/${id}/attachments`)
      .set('Origin', origin)
      .attach(
        'attachments',
        Buffer.concat([zip, Buffer.from('ENCRYPTED-TEST-MARKER')]),
        'locked.zip',
      )
      .expect(201);
    expect(locked.body.encrypted).toEqual(['locked.zip']);
    expect(locked.body.infected).toEqual([]);
    expect(locked.body.files).toEqual([]);

    // Scanner down: nothing is stored (fail closed), with a clear message.
    t.scannerState.down = true;
    const down = await ada
      .post(`/api/projects/${id}/attachments`)
      .set('Origin', origin)
      .attach('attachments', pdf, 'another.pdf')
      .expect(503);
    expect(down.body.error).toMatch(/temporarily unavailable/);
    expect((await ada.get(`/api/projects/${id}`).expect(200)).body.project.files).toHaveLength(1);
  });

  it('serves attachments as downloads, only to the task owner and admins', async () => {
    const { agent: owner } = await signedIn('owner@naruadesign.com', 'owner');
    const { ada, id } = await clientWithTask();
    const { agent: bob, user: bobUser } = await signedIn('bob@example.com');
    await grantPlan(bobUser.id);
    const up = await ada
      .post(`/api/projects/${id}/attachments`)
      .set('Origin', origin)
      .attach('attachments', pdf, 'brief.pdf')
      .expect(201);
    const url = up.body.files[0].downloadUrl;

    const own = await ada.get(url).expect(200);
    expect(own.headers['content-disposition']).toMatch(/^attachment; filename="brief.pdf"/);
    expect(own.headers['content-type']).toContain('application/pdf');
    expect(own.headers['x-content-type-options']).toBe('nosniff');
    expect(own.body.toString()).toContain('%PDF-');
    await owner.get(url).expect(200);
    await bob.get(url).expect(404);
    await request(app).get(url).expect(401);
    await ada.get('/api/files/task-files/not-an-id').expect(404);
  });

  it('uploads only to your own task, and no more than 10 files at once', async () => {
    const { ada, id } = await clientWithTask();
    const { agent: bob, user: bobUser } = await signedIn('bob@example.com');
    await grantPlan(bobUser.id);
    await bob
      .post(`/api/projects/${id}/attachments`)
      .set('Origin', origin)
      .attach('attachments', pdf, 'x.pdf')
      .expect(404);

    let upload = ada.post(`/api/projects/${id}/attachments`).set('Origin', origin);
    for (let i = 0; i < 11; i++) upload = upload.attach('attachments', pdf, `f${i}.pdf`);
    await upload.expect(400);
  });

  it('admins can filter by priority and type, most urgent first', async () => {
    const { agent: owner } = await signedIn('owner@naruadesign.com', 'owner');
    const { ada } = await clientWithTask(); // high, digital design
    const [adaRow] = await t.db.select().from(users).where(eq(users.email, 'ada@example.com'));
    // A client may only have one open task via the app, so the others are added straight to the database.
    for (const [title, priority, taskType] of [
      ['Low one', 'low', 'others'],
      ['Blocker one', 'blocker', 'web_development'],
    ] as const) {
      await t.db.insert(tasksTable).values({ userId: adaRow!.id, title, priority, taskType });
    }
    void ada;

    const all = (await owner.get('/api/admin/tasks').expect(200)).body.items;
    expect(all.map((x: { title: string }) => x.title)).toEqual([
      'Blocker one',
      'New logo',
      'Low one',
    ]);
    const blockers = (await owner.get('/api/admin/tasks?priority=blocker').expect(200)).body.items;
    expect(blockers.map((x: { title: string }) => x.title)).toEqual(['Blocker one']);
    const web = (await owner.get('/api/admin/tasks?taskType=web_development').expect(200)).body
      .items;
    expect(web.map((x: { title: string }) => x.title)).toEqual(['Blocker one']);
  });

  it('allows only one open task at a time', async () => {
    const { ada, id } = await clientWithTask();
    const second = await ada.post('/api/projects').set('Origin', origin).send(task).expect(409);
    expect(second.body.error).toMatch(/already have an open task/);

    // Every not-done status blocks; Done frees the client to add another.
    for (const status of ['in_progress', 'in_review', 'on_hold'] as const) {
      await t.db.update(tasksTable).set({ status }).where(eq(tasksTable.id, id));
      await ada.post('/api/projects').set('Origin', origin).send(task).expect(409);
    }
    await t.db.update(tasksTable).set({ status: 'done' }).where(eq(tasksTable.id, id));
    await ada.post('/api/projects').set('Origin', origin).send(task).expect(201);
  });
});

describe('client closes their own task', () => {
  const origin = 'http://localhost:5173';
  const task = {
    title: 'Logo',
    taskType: 'digital_design',
    priority: 'medium',
    description: 'A logo',
    contentHtml: '',
  };

  it('marks it Done, locks the chat, frees Add Task, and tells the team', async () => {
    const { agent: owner } = await signedIn('owner@naruadesign.com', 'owner');
    const { agent: ada, user } = await signedIn('ada@example.com');
    await grantPlan(user.id);
    const id = (await ada.post('/api/projects').set('Origin', origin).send(task).expect(201)).body
      .project.id as string;
    await ada.post('/api/projects').set('Origin', origin).send(task).expect(409); // still open
    t.sentMail.length = 0;

    const closed = await ada.post(`/api/projects/${id}/close`).set('Origin', origin).expect(200);
    expect(closed.body.project).toMatchObject({ id, status: 'done', progress: 100 });
    const detail = (await ada.get(`/api/projects/${id}`).expect(200)).body.project;
    expect(detail.status).toBe('done');
    expect(detail.completedAt).not.toBeNull();

    // The owner was emailed; the chat is read-only; a new task is allowed.
    expect(t.sentMail.map((m) => [m.to, m.subject])).toEqual([
      ['owner@naruadesign.com', 'ada@example.com closed "Logo"'],
    ]);
    await ada
      .post(`/api/projects/${id}/messages`)
      .set('Origin', origin)
      .send({ body: 'hi' })
      .expect(409);
    await ada.post('/api/projects').set('Origin', origin).send(task).expect(201);
    const audit = (await owner.get('/api/admin/audit').expect(200)).body.items;
    expect(audit.map((a: { action: string }) => a.action)).toContain('task.client_close');

    // Closing twice, or someone else's task, or signed out, is refused.
    await ada.post(`/api/projects/${id}/close`).set('Origin', origin).expect(409);
    const { agent: bob, user: bobUser } = await signedIn('bob@example.com');
    await grantPlan(bobUser.id);
    await bob.post(`/api/projects/${id}/close`).set('Origin', origin).expect(404);
    await request(app).post(`/api/projects/${id}/close`).set('Origin', origin).expect(401);
    await ada.post('/api/projects/not-an-id/close').set('Origin', origin).expect(404);
  });
});

describe('task chat', () => {
  const origin = 'http://localhost:5173';
  const task = {
    title: 'Logo',
    taskType: 'digital_design',
    priority: 'medium',
    description: 'A logo',
    contentHtml: '',
  };

  async function setup() {
    const { agent: owner } = await signedIn('owner@naruadesign.com', 'owner');
    const { agent: ada, user } = await signedIn('ada@example.com');
    await grantPlan(user.id);
    const id = (await ada.post('/api/projects').set('Origin', origin).send(task).expect(201)).body
      .project.id as string;
    t.sentMail.length = 0;
    return { owner, ada, id };
  }
  const say = (agent: ReturnType<typeof request.agent>, path: string, body: string) =>
    agent.post(path).set('Origin', origin).send({ body });

  it('client and team talk in the same conversation, each seeing the right names', async () => {
    const { owner, ada, id } = await setup();
    await say(ada, `/api/projects/${id}/messages`, 'Hello team').expect(201);
    await say(owner, `/api/admin/tasks/${id}/messages`, 'Hi Ada, on it').expect(201);

    const asClient = (await ada.get(`/api/projects/${id}/messages`).expect(200)).body.messages;
    expect(
      asClient.map((m: { author: string; authorName: string; body: string }) => [
        m.author,
        m.authorName,
        m.body,
      ]),
    ).toEqual([
      ['client', 'You', 'Hello team'],
      ['team', 'Narua team', 'Hi Ada, on it'],
    ]);
    const asAdmin = (await owner.get(`/api/admin/tasks/${id}/messages`).expect(200)).body.messages;
    expect(asAdmin.map((m: { authorName: string }) => m.authorName)).toEqual([
      'ada@example.com',
      'owner@naruadesign.com',
    ]);

    // Polling: only messages from a given moment on.
    const after = encodeURIComponent(asClient[1].createdAt);
    const newer = (await ada.get(`/api/projects/${id}/messages?after=${after}`).expect(200)).body
      .messages;
    expect(newer.map((m: { body: string }) => m.body)).toEqual(['Hi Ada, on it']);
  });

  it('validates messages and keeps other clients out', async () => {
    const { ada, id } = await setup();
    const { agent: bob, user: bobUser } = await signedIn('bob@example.com');
    await grantPlan(bobUser.id);
    await say(ada, `/api/projects/${id}/messages`, '   ').expect(400);
    await say(ada, `/api/projects/${id}/messages`, 'x'.repeat(2001)).expect(400);
    await say(bob, `/api/projects/${id}/messages`, 'hi').expect(404);
    await bob.get(`/api/projects/${id}/messages`).expect(404);
    await request(app).get(`/api/projects/${id}/messages`).expect(401);
    await ada.get('/api/projects/not-an-id/messages').expect(404);
  });

  it('emails the other side, at most once per 15 minutes per task', async () => {
    const { owner, ada, id } = await setup();
    await say(ada, `/api/projects/${id}/messages`, 'First').expect(201);
    await say(ada, `/api/projects/${id}/messages`, 'Second').expect(201);
    expect(t.sentMail.map((m) => [m.to, m.subject])).toEqual([
      ['owner@naruadesign.com', 'New message from ada@example.com on "Logo"'],
    ]);

    t.sentMail.length = 0;
    await say(owner, `/api/admin/tasks/${id}/messages`, 'Answer one').expect(201);
    await say(owner, `/api/admin/tasks/${id}/messages`, 'Answer two').expect(201);
    expect(t.sentMail.map((m) => [m.to, m.subject])).toEqual([
      ['ada@example.com', 'New message on "Logo"'],
    ]);

    // After 15 quiet minutes the next message emails again.
    await t.db
      .update(tasksTable)
      .set({ chatNotifiedTeamAt: new Date(Date.now() - 16 * 60_000) })
      .where(eq(tasksTable.id, id));
    t.sentMail.length = 0;
    await say(ada, `/api/projects/${id}/messages`, 'Third').expect(201);
    expect(t.sentMail).toHaveLength(1);
  });

  it('is read-only once the task is done', async () => {
    const { owner, ada, id } = await setup();
    await say(ada, `/api/projects/${id}/messages`, 'Before done').expect(201);
    await t.db.update(tasksTable).set({ status: 'done' }).where(eq(tasksTable.id, id));

    await say(ada, `/api/projects/${id}/messages`, 'After').expect(409);
    await say(owner, `/api/admin/tasks/${id}/messages`, 'After').expect(409);
    const kept = (await ada.get(`/api/projects/${id}/messages`).expect(200)).body.messages;
    expect(kept.map((m: { body: string }) => m.body)).toEqual(['Before done']);
  });
});

describe('free trial: deactivation and reactivation', () => {
  const DAY = 86_400_000;
  const origin = 'http://localhost:5173';
  const runMaintenance = () => (app.locals.runTrialMaintenance as (now?: Date) => Promise<void>)();

  async function usedTrial(email: string) {
    const { agent, user } = await signedIn(email);
    await agent.post('/api/trial/start').set('Origin', origin).expect(201);
    await agent.post('/api/trial/cancel').set('Origin', origin).expect(200);
    return { agent, user };
  }
  const expireDeadline = (userId: string, ago = DAY) =>
    t.db
      .update(freeTrials)
      .set({ deactivateAt: new Date(Date.now() - ago) })
      .where(eq(freeTrials.userId, userId));

  it('deactivates (never deletes) an account that used the trial and did not subscribe', async () => {
    const { agent: owner } = await signedIn('owner@naruadesign.com', 'owner');
    const { user } = await usedTrial('ada@example.com');
    await expireDeadline(user.id);
    t.sentMail.length = 0;
    logLines.length = 0;

    await runMaintenance();

    // The background job leaves a trail too: what it did, to whom, and the email it sent.
    expect(
      logLines.some((l) =>
        /\[trial\.service\.ts\] maintenance: account deactivated {2}user="\S+ ada@example\.com" reason=trial_expired/.test(
          l,
        ),
      ),
    ).toBe(true);
    expect(
      logLines.some((l) =>
        /\[mailer\] email sent {2}to=ada@example\.com subject="Your Narua account has been deactivated"/.test(
          l,
        ),
      ),
    ).toBe(true);

    const row = (await t.db.select().from(users).where(eq(users.id, user.id)))[0]!;
    expect(row.disabledAt).not.toBeNull();
    expect(row.disabledReason).toBe('trial_expired');
    expect(t.sentMail.map((m) => m.subject)).toEqual(['Your Narua account has been deactivated']);

    // Signing in is refused with a clear message; the data is still there.
    const login = await request(app)
      .post('/api/auth/login')
      .set('Origin', origin)
      .send({ email: 'ada@example.com', password })
      .expect(403);
    expect(login.body.error).toMatch(/disabled/i);

    // Admins find them under "disabled", with the reason.
    const list = (await owner.get('/api/admin/users?filter=disabled').expect(200)).body.items;
    expect(list).toEqual([
      expect.objectContaining({ email: 'ada@example.com', disabledReason: 'trial_expired' }),
    ]);
  });

  it('an admin can reactivate them and they get a fresh 3 months', async () => {
    const { agent: owner } = await signedIn('owner@naruadesign.com', 'owner');
    const { user } = await usedTrial('ada@example.com');
    await expireDeadline(user.id);
    await runMaintenance();

    await owner.post(`/api/admin/users/${user.id}/enable`).set('Origin', origin).expect(200);
    const row = (await t.db.select().from(users).where(eq(users.id, user.id)))[0]!;
    expect(row.disabledAt).toBeNull();
    expect(row.disabledReason).toBeNull();
    const trial = (await t.db.select().from(freeTrials).where(eq(freeTrials.userId, user.id)))[0]!;
    expect((trial.deactivateAt.getTime() - Date.now()) / DAY).toBeGreaterThan(89);

    await runMaintenance(); // not deactivated again straight away
    expect(
      (await t.db.select().from(users).where(eq(users.id, user.id)))[0]!.disabledAt,
    ).toBeNull();
  });

  it('warns a week before, once, and never touches accounts that subscribed', async () => {
    const { user } = await usedTrial('ada@example.com');
    const { user: paid } = await usedTrial('bob@example.com');
    await grantPlan(paid.id);
    await t.db.update(freeTrials).set({ deactivateAt: new Date(Date.now() + 3 * DAY) });
    t.sentMail.length = 0;

    await runMaintenance();
    await runMaintenance();
    expect(t.sentMail.map((m) => [m.to, m.subject])).toEqual([
      ['ada@example.com', 'Your Narua account will be deactivated soon'],
    ]);

    await expireDeadline(user.id);
    await expireDeadline(paid.id);
    await runMaintenance();
    const disabled = await t.db
      .select({ email: users.email })
      .from(users)
      .where(eq(users.disabledReason, 'trial_expired'));
    expect(disabled).toEqual([{ email: 'ada@example.com' }]);
  });
});
