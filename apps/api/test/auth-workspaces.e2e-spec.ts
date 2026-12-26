import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomBytes, randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import request from 'supertest';
import type { App } from 'supertest/types';
import { METRIC_PROVIDER, type AnalyticsProvider } from '../src/analytics/analytics.provider';
import { AppModule } from '../src/app.module';
import { challengeFor, digest, workspaceHost } from '../src/auth/auth-config';
import { requestValidation } from '../src/auth/input-validation';
import {
  MailService,
  type InviteMail,
  type MailResult,
} from '../src/mail/mail.service';
import { WorkRemindersService } from '../src/notifications/work-reminders.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { assertDisposableDatabase } from './disposable-database';

jest.setTimeout(30_000);

const nonce = randomBytes(5).toString('hex');
const secret = randomBytes(32).toString('hex');
const pass = 'Stage6-E2E-credential';
const mailbox = new Map<string, string>();
const slug = (name: string) => name + '-' + nonce;
const email = (name: string) => slug(name) + '@example.test';
const randomToken = () => randomBytes(32).toString('base64url');
let smtpWorks = true;
const deliverReport = jest.fn();
const deliverBrief = jest.fn();
const deliverInvite = jest.fn(
  (to: string, data: InviteMail): Promise<MailResult> => {
    if (!smtpWorks)
      return Promise.resolve({ accepted: false, failureCode: 'SMTP_450' });
    mailbox.set(
      to,
      new URLSearchParams(new URL(data.inviteUrl).hash.slice(1)).get('token')!,
    );
    return Promise.resolve({ accepted: true });
  },
);

type Tenant = { email: string; slug: string; id: string; userId: string; global: string; workspace: string; host: string };

describe('Stage 6 authorization against disposable PostgreSQL', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let a: Tenant;
  let b: Tenant;
  let sharedInB: string;
  const readProvider = jest.fn<ReturnType<AnalyticsProvider['read']>, Parameters<AnalyticsProvider['read']>>();
  const savedEnv = { ...process.env };

  beforeAll(async () => {
    await assertDisposableDatabase();
    Object.assign(process.env, {
      CRM_BFF_SECRET: secret, CRM_CENTRAL_ORIGIN: 'https://crm.test:3443', CRM_WORKSPACE_ZONE: 'crm.test',
      CRM_DEPLOYMENT: 'isolated-test', CRM_REGISTRATION_PLAN: 'trial', CRM_TRIAL_VERSION: '1',
    });
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(METRIC_PROVIDER).useValue({ read: readProvider })
      .overrideProvider(MailService).useValue({
        sendAccountLink: (to: string, url: string) => capture(to, url),
        deliverInvite,
        deliverReport,
        deliverBrief,
      }).compile();
    app = module.createNestApplication({ logger: false });
    app.useGlobalPipes(requestValidation());
    await app.init();
    prisma = app.get(PrismaService);
    a = await register('alpha');
    b = await register('beta');
  }, 30_000);

  afterAll(async () => {
    await app?.close();
    process.env = savedEnv;
  });

  function capture(to: string, url: string) {
    if (smtpWorks) mailbox.set(to, new URLSearchParams(new URL(url).hash.slice(1)).get('token')!);
    return Promise.resolve(smtpWorks);
  }

  function call(method: 'get' | 'post' | 'patch' | 'put' | 'delete', path: string, token = '', host = 'crm.test:3443') {
    return request(app.getHttpServer())[method](path)
      .set('x-crm-bff', secret).set('x-crm-host', host)
      .set('x-crm-session', token).set('x-crm-rate-source', nonce);
  }

  function begin(address: string, space: string, token = '') {
    return call('post', '/api/auth/register-company', token)
      .send({ email: address, slug: space, companyName: 'CRM ' + space, firstName: 'Анна', lastName: 'Тест' });
  }

  function finish(token: string) {
    return call('post', '/api/auth/register-confirm').send({ token, password: pass });
  }

  async function issue(global: string, host: string, returnPath = '/') {
    const verifier = randomToken();
    const state = randomToken();
    const result = await call('post', '/api/auth/workspace-authorize', global)
      .send({ target: host, state, challenge: challengeFor(verifier), returnPath }).expect(201);
    const url = new URL(result.body.redirect);
    return { code: url.searchParams.get('code')!, verifier, state, callback: url.origin + url.pathname };
  }

  function exchange(host: string, body: Awaited<ReturnType<typeof issue>>) {
    return call('post', '/api/auth/workspace-exchange', '', host).send(body);
  }

  async function enter(global: string, host: string) {
    return (await exchange(host, await issue(global, host)).expect(201)).body.sessionToken as string;
  }

  async function register(name: string) {
    const address = email(name);
    const space = slug(name);
    await begin(address, space).expect(201);
    const confirmation = mailbox.get(address)!;
    const result = await finish(confirmation).expect(201);
    const global = result.body.sessionToken as string;
    const host = workspaceHost(space);
    const workspace = await enter(global, host);
    const { body } = await call('get', '/api/auth/me', workspace, host).expect(200);
    return { email: address, slug: space, id: body.companyId, userId: body.id, global, workspace, host };
  }

  function invite(tenant: Tenant, address: string, role: string, clientId?: string) {
    return call('post', '/api/invites', tenant.workspace, tenant.host).send({ email: address, role, clientId });
  }

  async function waitForDelivery(id: string, status: 'ACCEPTED' | 'FAILED') {
    for (let index = 0; index < 150; index++) {
      const attempt = await prisma.invitationDeliveryAttempt.findFirst({
        where: { invitationId: id },
        orderBy: [{ queuedAt: 'desc' }, { id: 'desc' }],
      });
      if (attempt?.status === status) return attempt;
      await delay(30);
    }
    throw new Error(`Invitation delivery did not reach ${status}`);
  }

  async function inviteAndDeliver(
    tenant: Tenant,
    address: string,
    role: string,
    clientId?: string,
  ) {
    const issued = await invite(tenant, address, role, clientId).expect(201);
    const data = issued.body as { id: string; delivery: string };
    await waitForDelivery(data.id, 'ACCEPTED');
    return { body: data };
  }

  function accept(token: string, global?: string) {
    return call('post', '/api/auth/register-by-invite', global).send(global
      ? { token } : { token, password: pass, firstName: 'Новый', lastName: 'Участник' });
  }

  it('uses normalized verified account, one owner and a versioned maximum Trial', async () => {
    const user = await prisma.user.findUniqueOrThrow({ where: { id: a.userId } });
    expect(user).toMatchObject({ email: a.email, registrationOrigin: 'SELF_SERVICE' });
    expect(user.companyCreatedAt && user.emailVerifiedAt).toBeTruthy();
    const bill = (await call('get', '/api/billing/current', a.workspace, a.host).expect(200)).body;
    expect(bill).toMatchObject({ planCode: 'trial', planVersion: 1, entitlements: ['ai', 'integrations'],
      maxProjects: 100, maxMembers: 100, daysLeft: 14, autoRenew: false });
    expect(await prisma.subscriptionPeriod.count({ where: { subscription: { companyId: a.id } } })).toBe(1);
    expect((await call('get', '/api/auth/workspaces', a.global)).body).toHaveLength(1);
    await call('post', '/api/auth/slug-suggestions').send({ companyName: 'Ромашка SEO' }).expect(201)
      .expect(({ body }) => expect(body.suggestions).toContain('romashka-seo'));
    await call('post', '/api/auth/slug-suggestions').send({ companyName: 'Admin' }).expect(201)
      .expect(({ body }) => expect(body.suggestions[0]).toBe('admin-2'));
    await begin(email('reserved'), 'admin').expect(400);
    await begin(email('collision'), a.slug).expect(409);
    await begin(a.email.toUpperCase(), slug('second'), a.global).expect(201);
    expect(mailbox.has(a.email.toUpperCase())).toBe(false);
    expect(await prisma.workspaceSlug.count({ where: { slug: slug('second') } })).toBe(0);
    await call('post', '/api/auth/register-company').send({
      email: email('tamper'), companyName: 'Ввод', firstName: 'А', lastName: 'Б', slug: slug('tamper'),
      plan: 'internal-test',
    }).expect(400);
  });

  it('rolls competing registrations back and consumes confirmation once', async () => {
    const address = email('race');
    const space = slug('race-company');
    await begin(address, space).expect(201);
    const raw = mailbox.get(address)!;
    const results = await Promise.all([finish(raw), finish(raw)]);
    expect(results.map(r => r.status).sort()).toEqual([201, 400]);
    expect(await prisma.user.count({ where: { email: address } })).toBe(1);
    expect(await prisma.subscription.count({ where: { company: { workspaceSlug: { slug: space } } } })).toBe(1);

    const contested = slug('contested');
    const contenders = [email('contender-one'), email('contender-two')];
    for (const address of contenders) await begin(address, contested).expect(201);
    const outcomes = await Promise.all(contenders.map(address => finish(mailbox.get(address)!)));
    expect(outcomes.map(r => r.status).sort()).toEqual([201, 409]);
    expect(await prisma.user.count({ where: { email: { in: contenders } } })).toBe(1);
    expect(await prisma.subscription.count({ where: { company: { workspaceSlug: { slug: contested } } } })).toBe(1);

    const failed = email('rollback');
    await begin(failed, slug('rollback')).expect(201);
    process.env.CRM_TRIAL_VERSION = '4000';
    try {
      await finish(mailbox.get(failed)!).expect(500);
      expect(await prisma.user.count({ where: { email: failed } })).toBe(0);
      expect(await prisma.workspaceSlug.count({ where: { slug: slug('rollback') } })).toBe(0);
      expect((await prisma.accountEmailToken.findFirstOrThrow({ where: { email: failed } })).usedAt).toBeNull();
    } finally {
      process.env.CRM_TRIAL_VERSION = '1';
    }
  });

  it('keeps independent roles for an owner invited to another company', async () => {
    const original = await prisma.user.findUniqueOrThrow({ where: { id: a.userId } });
    const created = await inviteAndDeliver(b, a.email.toUpperCase(), 'pm');
    expect(created.body).toMatchObject({
      role: 'account_manager',
      delivery: 'queued',
      email: a.email,
    });
    expect(created.body).not.toHaveProperty('tokenDigest');
    const raw = mailbox.get(a.email)!;
    const validate = (session = '') =>
      call('post', '/api/auth/invitation', session).send({ token: raw });
    await validate()
      .expect(201)
      .expect(({ body }) => expect(body).toMatchObject({ mode: 'login' }));
    await validate(b.global)
      .expect(201)
      .expect(({ body }) => expect(body).toMatchObject({ mode: 'switch' }));
    await accept(raw, b.global).expect(403);
    await call('get', '/api/auth/me', b.global).expect(200);
    await validate(a.global)
      .expect(201)
      .expect(({ body }) => expect(body).toMatchObject({ mode: 'accept' }));
    await accept(raw, a.global).expect(201);
    await validate(a.global)
      .expect(201)
      .expect(({ body }) => expect(body).toMatchObject({ mode: 'continue' }));
    await validate(b.global).expect(404);
    await accept(raw, a.global)
      .expect(201)
      .expect(({ body }) => {
        expect(body).toEqual({ href: 'https://' + b.host + '/session/start' });
      });
    sharedInB = await enter(a.global, b.host);
    expect((await call('get', '/api/auth/me', a.workspace, a.host)).body).toMatchObject({ role: 'owner', companyId: a.id });
    expect((await call('get', '/api/auth/me', sharedInB, b.host)).body).toMatchObject({ role: 'account_manager', companyId: b.id });
    expect((await call('get', '/api/auth/workspaces', a.global)).body.map((row: { slug: string }) => row.slug).sort())
      .toEqual([a.slug, b.slug].sort());
    expect(await prisma.user.findUniqueOrThrow({ where: { id: a.userId } })).toEqual(original);
    await call('get', '/api/auth/me', sharedInB, a.host).expect(401);
    await call('get', '/api/auth/me', a.workspace, b.host).expect(401);
  });

  it('queues one invitation on concurrent retry and recovers from an SMTP rejection', async () => {
    const address = email('retry-invite');
    const requestId = randomUUID();
    let rejectDelivery!: (result: MailResult) => void;
    const smtp = new Promise<MailResult>((resolve) => {
      rejectDelivery = resolve;
    });
    deliverInvite.mockImplementationOnce(() => smtp);
    const create = () =>
      call('post', '/api/invites', a.workspace, a.host)
        .send({ email: address, role: 'contractor', requestId })
        .expect(201);
    let id: string;
    try {
      const [first, duplicate] = await Promise.all([create(), create()]);
      id = (first.body as { id: string }).id;
      expect(first.body).toMatchObject({ delivery: 'queued' });
      expect(duplicate.body).toMatchObject({ id });
      expect(
        await prisma.invitationDeliveryAttempt.count({
          where: { invitationId: id },
        }),
      ).toBe(1);
      await call('post', '/api/invites', a.workspace, a.host)
        .send({ email: email('other-invite'), role: 'contractor', requestId })
        .expect(409);
    } finally {
      rejectDelivery({ accepted: false, failureCode: 'SMTP_450' });
    }
    expect((await waitForDelivery(id, 'FAILED')).failureCode).toBe('SMTP_450');
    await call('post', '/api/invites/' + id + '/retry', b.workspace, b.host)
      .send({ requestId: randomUUID() })
      .expect(404);
    const retryId = randomUUID();
    const retry = () =>
      call('post', '/api/invites/' + id + '/retry', a.workspace, a.host)
        .send({ requestId: retryId })
        .expect(201);
    await Promise.all([retry(), retry()]);
    await waitForDelivery(id, 'ACCEPTED');
    await retry();
    expect(
      await prisma.invitationDeliveryAttempt.count({
        where: { invitationId: id },
      }),
    ).toBe(2);
    const raw = mailbox.get(address)!;
    await call('post', '/api/auth/invitation')
      .send({ token: raw })
      .expect(201)
      .expect(({ body }) => expect(body).toMatchObject({ mode: 'create' }));
    await call('get', '/api/invites', a.workspace, a.host)
      .expect(200)
      .expect(({ body }) =>
        expect(body).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ id, deliveryStatus: 'ACCEPTED' }),
          ]),
        ),
      );
  });

  it('isolates workspace exchange by verifier, state, callback, host, time and single use', async () => {
    await call('post', '/api/auth/workspace-authorize', b.global).send({
      target: a.host, challenge: randomToken(), state: randomToken(), returnPath: '/',
    }).expect(404);
    await call('get', '/api/auth/workspace-host', '', workspaceHost(slug('unknown'))).expect(404);
    const flow = await issue(a.global, a.host);
    await exchange(a.host, { ...flow, state: randomToken() }).expect(401);
    await exchange(a.host, { ...flow, verifier: randomToken() }).expect(401);
    await exchange(a.host, { ...flow, callback: 'https://' + b.host + '/session/callback' }).expect(401);
    await exchange(b.host, flow).expect(401);
    const uses = await Promise.all([exchange(a.host, flow), exchange(a.host, flow)]);
    expect(uses.map(row => row.status).sort()).toEqual([201, 401]);
    const expired = await issue(a.global, a.host);
    await prisma.workspaceCode.update({ where: { digest: digest(expired.code) }, data: { expiresAt: new Date(0) } });
    await exchange(a.host, expired).expect(401);
    await request(app.getHttpServer()).get('/api/projects').set('x-crm-host', a.host)
      .set('x-forwarded-host', a.host).set('Cookie', 'auth_token=old').expect(404);
    await call('get', '/api/projects', 'old', a.host).set('Authorization', 'Bearer old').expect(401);
    await call('post', '/api/auth/dev-switch-role').send({ role: 'owner' }).expect(404);
  });

  it('applies changes immediately and never restores an old workspace credential', async () => {
    const lookup = jest.spyOn(prisma.workspaceSession, 'findUnique')
      .mockRejectedValueOnce(new Error('Membership persistence unavailable'));
    try {
      await call('get', '/api/projects', sharedInB, b.host).expect(500)
        .expect(({ body }) => expect(body).not.toHaveProperty('companyId'));
    } finally { lookup.mockRestore(); }
    await call('patch', '/api/members/' + a.userId, b.workspace, b.host).send({ role: 'employee' }).expect(200);
    expect((await call('get', '/api/auth/me', sharedInB, b.host)).body.role).toBe('seo_specialist');
    const pending = await issue(a.global, b.host);
    await call('patch', '/api/members/' + a.userId, b.workspace, b.host).send({ accessState: 'blocked' }).expect(200);
    await call('get', '/api/auth/me', sharedInB, b.host).expect(401);
    await call('get', '/api/auth/me', a.workspace, a.host).expect(200);
    await inviteAndDeliver(b, a.email, 'contractor');
    await accept(mailbox.get(a.email)!, a.global).expect(403);
    await call('patch', '/api/members/' + a.userId, b.workspace, b.host).send({ accessState: 'active' }).expect(200);
    await exchange(b.host, pending).expect(401);
    await call('get', '/api/auth/me', sharedInB, b.host).expect(401);
    sharedInB = await enter(a.global, b.host);
    expect((await call('get', '/api/auth/me', sharedInB, b.host)).body.role).toBe('seo_specialist');
  });

  it('revokes old, expired and replaced invites and races a single acceptance', async () => {
    const address = email('contractor');
    await inviteAndDeliver(a, address, 'contractor');
    const replaced = mailbox.get(address)!;
    const next = await inviteAndDeliver(a, address, 'contractor');
    const revoked = mailbox.get(address)!;
    await accept(replaced).expect(404);
    await call('delete', '/api/invites/' + next.body.id, a.workspace, a.host).expect(200);
    await accept(revoked).expect(404);
    const expiring = await inviteAndDeliver(a, address, 'contractor');
    await prisma.invitation.update({ where: { id: expiring.body.id }, data: { expiresAt: new Date(0) } });
    await accept(mailbox.get(address)!).expect(404);
    await inviteAndDeliver(a, address, 'contractor');
    const raw = mailbox.get(address)!;
    const responses = await Promise.all([accept(raw), accept(raw)]);
    expect(responses.map(row => row.status).sort()).toEqual([201, 404]);
    const session = responses.find(row => row.status === 201)!.body.sessionToken;
    const tenant = await enter(session, a.host);
    await call('get', '/api/tasks/assigned', tenant, a.host).expect(200);
    await call('get', '/api/projects', tenant, a.host).expect(403);
    await call('get', '/api/tasks', tenant, a.host).expect(403);
    const invited = await prisma.user.findUniqueOrThrow({ where: { email: address } });
    expect(invited.registrationOrigin).toBe('INVITATION');
    expect(invited.companyCreatedAt).toBeNull();
    await begin(address, slug('forbidden-company'), session).expect(201);
    expect(await prisma.workspaceSlug.count({ where: { slug: slug('forbidden-company') } })).toBe(0);
  });

  it('links independent client cards without leaking access to tenant APIs', async () => {
    const cards = await Promise.all([a, b].map(tenant =>
      prisma.client.create({ data: { companyId: tenant.id, name: 'Client ' + tenant.slug } })));
    const address = email('client');
    await invite(a, address, 'client', cards[1].id).expect(404);
    await invite(a, address, 'client').expect(400);
    await inviteAndDeliver(a, address, 'client', cards[0].id);
    const response = await accept(mailbox.get(address)!).expect(201);
    const userGlobal = response.body.sessionToken;
    await inviteAndDeliver(b, address, 'client', cards[1].id);
    await accept(mailbox.get(address)!, userGlobal).expect(201);
    const user = await prisma.user.findUniqueOrThrow({ where: { email: address } });
    await call('get', '/api/members?includeInactive=1', a.workspace, a.host)
      .expect(200)
      .expect(({ body }) =>
        expect(body).not.toEqual(
          expect.arrayContaining([expect.objectContaining({ id: user.id })]),
        ),
      );
    await call('patch', '/api/members/' + user.id, a.workspace, a.host)
      .send({ department: 'SEO' })
      .expect(403);
    const links = await prisma.client.findMany({ where: { portalUserId: user.id }, select: { id: true } });
    expect(links.map(({ id }) => id).sort()).toEqual(cards.map(({ id }) => id).sort());
    const aClient = await enter(userGlobal, a.host);
    const bClient = await enter(userGlobal, b.host);
    const visibleProjects = await Promise.all([a, b].map((tenant, index) =>
      prisma.project.create({
        data: { companyId: tenant.id, clientId: cards[index].id, name: 'Проект ' + tenant.slug, monthlyBudget: 2000 },
      })));
    await call(
      'post',
      '/api/projects/' + visibleProjects[0].id + '/members',
      a.workspace,
      a.host,
    )
      .send({ userId: user.id, projectRole: 'EXECUTOR' })
      .expect(404);
    await call('post', '/api/tasks', a.workspace, a.host)
      .send({
        projectId: visibleProjects[0].id,
        title: 'Назначение клиенту',
        assigneeId: user.id,
      })
      .expect(404);
    await prisma.project.create({ data: { companyId: a.id, name: 'Внутренний проект' } });
    const { id: firstBriefId } = await prisma.clientBrief.create({
      data: { clientId: cards[0].id, publicToken: randomToken(), status: 'SENT' },
    });
    await prisma.clientBrief.create({ data: { clientId: cards[0].id, publicToken: randomToken(), status: 'DRAFT' } });
    for (const [tenant, client, index] of [[a, aClient, 0], [b, bClient, 1]] as const) {
      expect((await call('get', '/api/auth/me', client, tenant.host)).body.role).toBe('client');
      await call('get', '/api/clients', client, tenant.host).expect(403);
      await call('get', '/api/reports', client, tenant.host).expect(403);
      await call('get', '/api/billing/current', client, tenant.host).expect(403);
      const { body: portal } = await call('get', '/api/portal', client, tenant.host).expect(200);
      expect(portal.clientName).toBe(cards[index].name);
      expect(portal.projects).toEqual([{
        id: visibleProjects[index].id,
        name: visibleProjects[index].name,
        domain: null, status: 'ACTIVE', startDate: null, managerName: null,
      }]);
      expect(portal.briefs.map(({ id }: { id: string }) => id)).toEqual(index === 0 ? [firstBriefId] : []);
    }
    await call('patch', '/api/members/' + user.id, a.workspace, a.host)
      .send({ role: 'seo_specialist' }).expect(200);
    expect((await prisma.client.findUniqueOrThrow({ where: { id: cards[0].id } })).portalUserId).toBeNull();
    expect((await prisma.client.findUniqueOrThrow({ where: { id: cards[1].id } })).portalUserId).toBe(user.id);
    await call('patch', '/api/members/' + user.id, a.workspace, a.host)
      .send({ role: 'client', clientId: cards[1].id }).expect(404);
    expect((await call('get', '/api/auth/me', aClient, a.host)).body.role).toBe('seo_specialist');
    await call('get', '/api/portal', aClient, a.host).expect(403);
    await call('patch', '/api/members/' + user.id, a.workspace, a.host)
      .send({ role: 'client', clientId: cards[0].id }).expect(200);
    expect((await call('get', '/api/auth/me', aClient, a.host)).body.role).toBe('client');
    expect(await prisma.subscription.count({ where: { companyId: { in: [a.id, b.id] } } })).toBe(2);
  });

  it('checks both leadership boundaries, all seven roles and owner transfer', async () => {
    for (const role of ['seo_head', 'mgr_head'] as const) {
      const address = email(role.replace('_', '-'));
      await inviteAndDeliver(b, address, role);
      const { body } = await accept(mailbox.get(address)!).expect(201);
      const tenant = await enter(body.sessionToken, b.host);
      const profile = (await call('get', '/api/auth/me', tenant, b.host).expect(200)).body;
      expect(profile.role).toBe(role);
      const otherRole = role === 'seo_head' ? 'account_manager' : 'seo_specialist';
      const allowedRole = role === 'seo_head' ? 'seo_specialist' : 'account_manager';
      await invite({ ...b, workspace: tenant }, email('out-of-scope'), otherRole).expect(403);
      await inviteAndDeliver(
        { ...b, workspace: tenant },
        email('lead-' + allowedRole.replace('_', '-')),
        allowedRole,
      );
      await call('patch', '/api/members/' + b.userId, tenant, b.host).send({ accessState: 'inactive' }).expect(403);
      await call('patch', '/api/members/' + profile.id, tenant, b.host).send({ role: 'owner' }).expect(403);
    }
    await invite(b, email('unknown-role'), 'toString').expect(400);
    const blockOwner = () => call('patch', '/api/members/' + b.userId, b.workspace, b.host).send({ isActive: false });
    const denied = await Promise.all([blockOwner(), blockOwner()]);
    expect(denied.map(row => row.status)).toEqual([403, 403]);
    await call('patch', '/api/members/' + b.userId, a.workspace, a.host).send({ role: 'seo_head' }).expect(404);
    await call('post', '/api/members/transfer-ownership', b.workspace, b.host)
      .send({ userId: a.userId, previousOwnerRole: 'mgr_head', currentPassword: 'wrong' }).expect(403);
    const transfer = () => call('post', '/api/members/transfer-ownership', b.workspace, b.host)
      .send({ userId: a.userId, previousOwnerRole: 'mgr_head', currentPassword: pass });
    const transfers = await Promise.all([transfer(), transfer()]);
    expect(transfers.map(row => row.status).sort()).toEqual([201, 403]);
    expect(await prisma.companyMember.count({ where: { companyId: b.id, role: 'owner', isActive: true } })).toBe(1);
    expect((await call('get', '/api/auth/me', sharedInB, b.host)).body.role).toBe('owner');
  });

  it('scopes projects, report lists, analytics and assigned work before returning data', async () => {
    const address = email('object-scope');
    await inviteAndDeliver(a, address, 'seo_specialist');
    const { body: joined } = await accept(mailbox.get(address)!).expect(201);
    const scoped = await enter(joined.sessionToken, a.host);
    const { body: member } = await call('get', '/api/auth/me', scoped, a.host).expect(200);
    const [visible, other, foreign] = await Promise.all([
      prisma.project.create({ data: { companyId: a.id, name: 'Рабочий проект', monthlyBudget: 12345, hourlyRate: 123 } }),
      prisma.project.create({ data: { companyId: a.id, name: 'Другой проект' } }),
      prisma.project.create({
        data: { companyId: b.id, name: 'Проект другой компании' },
      }),
    ]);
    await prisma.projectMember.create({
      data: { companyId: a.id, projectId: visible.id, userId: member.id, projectRole: 'EXECUTOR' },
    });

    const { body: projects } = await call('get', '/api/projects', scoped, a.host).expect(200);
    expect(projects.map((project: { id: string }) => project.id)).toEqual([visible.id]);
    await call('get', '/api/projects?scope=my', scoped, a.host)
      .expect(200)
      .expect(({ body }) =>
        expect(body).toEqual([expect.objectContaining({ id: visible.id })]),
      );
    await call('get', '/api/projects?scope=all', scoped, a.host)
      .expect(200)
      .expect(({ body }) => {
        expect(body).not.toEqual(
          expect.arrayContaining([expect.objectContaining({ id: foreign.id })]),
        );
        expect(body).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              id: visible.id,
              canOpen: true,
              monthlyBudget: null,
            }),
            expect.objectContaining({
              id: other.id,
              canOpen: false,
              monthlyBudget: null,
              metrics: null,
              taskCount: null,
              clientName: '',
            }),
          ]),
        );
      });
    const [linked, unlinked, crossTenant] = await Promise.all([
      prisma.client.create({ data: { companyId: a.id, name: 'Клиент доступного проекта', hourlyRate: 4200 } }),
      prisma.client.create({ data: { companyId: a.id, name: 'Клиент другого проекта' } }),
      prisma.client.create({ data: { companyId: b.id, name: 'Чужой клиент' } }),
    ]);
    await prisma.project.update({ where: { id: visible.id }, data: { clientId: linked.id } });
    await prisma.project.update({ where: { id: other.id }, data: { clientId: unlinked.id } });
    await call('get', '/api/clients', scoped, a.host).expect(200).expect(({ body }) => {
      expect(body).toEqual([expect.objectContaining({ id: linked.id, ratePerHour: null })]);
      const [client] = body as { projects: { id: string; monthlyBudget: string | null }[] }[];
      expect(client.projects).toEqual([expect.objectContaining({ id: visible.id, monthlyBudget: null })]);
    });
    await call('get', '/api/clients/' + linked.id, scoped, a.host).expect(200);
    for (const id of [unlinked.id, crossTenant.id]) await call('get', '/api/clients/' + id, scoped, a.host).expect(404);
    await call('put', '/api/clients/' + linked.id, scoped, a.host).send({ name: 'Подмена', contactPerson: 'Контакт', email: 'scope@example.test' }).expect(403);
    const { body: detail } = await call('get', '/api/projects/' + visible.id, scoped, a.host).expect(200);
    expect(detail).toMatchObject({ id: visible.id, monthlyBudget: null, ratePerHour: null, finances: null, canEditSettings: false });
    await call('put', '/api/projects/' + visible.id, scoped, a.host).send({ name: 'Недоступные настройки' }).expect(403);
    await call('get', '/api/projects/' + other.id, scoped, a.host).expect(404);
    await call('get', '/api/projects/' + visible.id + '/analytics/dashboard', scoped, a.host).expect(200);
    await call('get', '/api/projects/' + other.id + '/analytics/dashboard', scoped, a.host).expect(404);
    await call('post', '/api/tasks', scoped, a.host)
      .send({ projectId: visible.id, title: 'Задача специалиста', assigneeId: member.id }).expect(201);

    const results = await Promise.all([visible, other].map((project) =>
      call('post', '/api/reports/generate', a.workspace, a.host)
        .send({ projectId: project.id, month: '2026-12' }).expect(201),
    ));
    const [ownReport, otherReport] = results.map(({ body }) => body);
    const { body: reports } = await call('get', '/api/reports', scoped, a.host).expect(200);
    expect(reports.map((report: { id: string }) => report.id)).toEqual([ownReport.id]);
    await call('get', '/api/reports/' + ownReport.id, scoped, a.host).expect(200);
    await call('get', '/api/reports/' + otherReport.id, scoped, a.host).expect(404);
    await call('get', '/api/reports/2026-12', scoped, a.host).expect(404);
    await call('get', '/api/public/reports/' + ownReport.publicToken, '', a.host).expect(404);
    await call('get', '/api/superadmin', a.workspace, a.host).expect(404);
  });

  it('keeps a task attachment tied to its project and rechecks access on download', async () => {
    const address = email('file-scope');
    await inviteAndDeliver(a, address, 'seo_specialist');
    const { body: joined } = await accept(mailbox.get(address)!).expect(201);
    const scoped = await enter(joined.sessionToken, a.host);
    const { body: member } = await call('get', '/api/auth/me', scoped, a.host).expect(200);
    const project = await prisma.project.create({ data: { companyId: a.id, name: 'Проект с материалами' } });
    const membership = await prisma.projectMember.create({
      data: { companyId: a.id, projectId: project.id, userId: member.id, projectRole: 'EXECUTOR' },
    });
    const { body: task } = await call('post', '/api/tasks', a.workspace, a.host)
      .send({ projectId: project.id, title: 'Рабочий материал' }).expect(201);
    const { body: uploaded } = await call('post', '/api/files/upload', scoped, a.host)
      .attach('file', Buffer.from('Working material'), 'material.txt').expect(201);
    const path = '/api/files/' + uploaded.id;
    await call('get', path, scoped, a.host).expect(200);
    await call('get', path, a.workspace, a.host).expect(404);

    const { body: comment } = await call('post', '/api/tasks/' + task.id + '/comments', scoped, a.host)
      .send({ attachments: [{ name: uploaded.originalName, url: uploaded.url }] }).expect(201);
    expect(comment.attachments).toEqual([{
      name: 'material.txt', url: uploaded.url, size: 16, mimeType: 'application/octet-stream',
    }]);
    await call('get', path, a.workspace, a.host)
      .expect(200).expect('Content-Type', 'application/octet-stream').expect('X-Content-Type-Options', 'nosniff');
    await prisma.projectMember.delete({ where: { id: membership.id } });
    await call('get', path, scoped, a.host).expect(404);
    await call('get', path, a.workspace, a.host).expect(200);
  });

  it('serializes creation and reactivation against the same project quota', async () => {
    const tenant = await register('project-quota');
    await prisma.subscription.update({ where: { companyId: tenant.id }, data: { maxProjects: 1 } });
    const create = (name: string, status = 'ACTIVE') =>
      call('post', '/api/projects', tenant.workspace, tenant.host).send({ name, status });

    const competing = await Promise.all([create('Проект A'), create('Проект B')]);
    expect(competing.map((response) => response.status).sort()).toEqual([201, 403]);
    const active = competing.find((response) => response.status === 201)!.body;
    const { body: paused } = await create('Пауза', 'ON_HOLD').expect(201);
    const reactivate = () => call('put', '/api/projects/' + paused.id, tenant.workspace, tenant.host)
      .send({ name: 'Пауза', status: 'ACTIVE' });
    await reactivate().expect(403);
    await call('delete', '/api/projects/' + active.id, tenant.workspace, tenant.host).expect(200);
    await reactivate().expect(200);
    const { body: billing } = await call('get', '/api/billing/current', tenant.workspace, tenant.host).expect(200);
    expect(billing).toMatchObject({ maxProjects: 1, projectsUsed: 1 });
  });

  it('accounts for active staff and pending reservations when roles or access change', async () => {
    const tenant = await register('staff-quota');
    await prisma.subscription.update({ where: { companyId: tenant.id }, data: { maxMembers: 2 } });
    const recipients = [email('staff-quota-a'), email('staff-quota-b')];
    const responses = await Promise.all(recipients.map((address) => invite(tenant, address, 'seo_specialist')));
    expect(responses.map((response) => response.status).sort()).toEqual([201, 403]);
    const recipient = recipients[responses.findIndex((response) => response.status === 201)];
    await inviteAndDeliver(tenant, recipient, 'seo_specialist');
    const bill = async () => (await call('get', '/api/billing/current', tenant.workspace, tenant.host).expect(200)).body;
    expect(await bill()).toMatchObject({ membersUsed: 1, membersReserved: 1, membersAvailable: 0 });

    const { body: joined } = await accept(mailbox.get(recipient)!).expect(201);
    expect(await bill()).toMatchObject({ membersUsed: 2, membersReserved: 0, membersAvailable: 0 });
    const session = await enter(joined.sessionToken, tenant.host);
    const { body: staff } = await call('get', '/api/auth/me', session, tenant.host).expect(200);
    const change = (id: string, body: { isActive?: boolean; role?: string }) =>
      call('patch', '/api/members/' + id, tenant.workspace, tenant.host).send(body);
    await change(staff.id, { isActive: false }).expect(200);

    const { body: reserved } = await inviteAndDeliver(
      tenant,
      email('staff-quota-next'),
      'account_manager',
    );
    await change(staff.id, { isActive: true }).expect(403);
    const contractorEmail = email('staff-quota-external');
    await inviteAndDeliver(tenant, contractorEmail, 'contractor');
    const { body: external } = await accept(mailbox.get(contractorEmail)!).expect(201);
    const externalSession = await enter(external.sessionToken, tenant.host);
    const { body: contractor } = await call('get', '/api/auth/me', externalSession, tenant.host).expect(200);
    await change(contractor.id, { role: 'seo_specialist' }).expect(403);
    await call('delete', '/api/invites/' + reserved.id, tenant.workspace, tenant.host).expect(200);
    await change(contractor.id, { role: 'seo_specialist' }).expect(200);
    expect(await bill()).toMatchObject({ membersUsed: 2, membersReserved: 0, membersAvailable: 0 });
  });

  it('keeps one primary contact and reads its email after concurrent contact changes', async () => {
    const { body: client } = await call('post', '/api/clients', a.workspace, a.host)
      .send({ name: 'Клиент с контактами', contactPerson: 'Первый контакт', email: email('primary-original') }).expect(201);
    const results = await Promise.all(['sales', 'office'].map((label) =>
      call('post', '/api/clients/' + client.id + '/contacts', a.workspace, a.host)
        .send({ name: label, email: email('primary-' + label), isPrimary: true }).expect(201),
    ));
    const initial = await prisma.clientContact.findMany({ where: { clientId: client.id } });
    expect(initial).toHaveLength(3);
    expect(initial.filter((contact) => contact.isPrimary)).toHaveLength(1);
    const changed = results.find(({ body }) => !initial.find((contact) => contact.id === body.id)?.isPrimary)!.body;
    await call('patch', '/api/clients/' + client.id + '/contacts/' + changed.id, a.workspace, a.host)
      .send({ name: changed.name, email: changed.email, isPrimary: true }).expect(200);
    expect(await prisma.client.findUniqueOrThrow({ where: { id: client.id } })).toMatchObject({ contactEmail: changed.email });
    const project = await prisma.project.create({ data: { companyId: a.id, clientId: client.id, name: 'Отчётный проект' } });
    const { body: report } = await call('post', '/api/reports/generate', a.workspace, a.host)
      .send({ projectId: project.id, month: '2026-12' }).expect(201);
    expect(report.clientEmail).toBe(changed.email);
  });

  it('preserves independent project roles and changes the primary without dropping teammates', async () => {
    const tenant = await register('project-team');
    const { body: project } = await call('post', '/api/projects', tenant.workspace, tenant.host)
      .send({ name: 'Команда', pmId: tenant.userId, seoId: tenant.userId }).expect(201);
    const load = async () =>
      (await call('get', '/api/projects/' + project.id, tenant.workspace, tenant.host).expect(200)).body;
    const initial = await load();
    expect(initial).toMatchObject({ pmId: tenant.userId, seoId: tenant.userId });
    expect(initial.members.map(({ projectRole }: { projectRole: string }) => projectRole).sort()).toEqual(['PM', 'SEO_LEAD']);

    const address = email('project-team-manager');
    await inviteAndDeliver(tenant, address, 'account_manager');
    const { body: joined } = await accept(mailbox.get(address)!).expect(201);
    const session = await enter(joined.sessionToken, tenant.host);
    const { body: manager } = await call('get', '/api/auth/me', session, tenant.host).expect(200);
    const membersPath = '/api/projects/' + project.id + '/members';
    await call('post', membersPath, tenant.workspace, tenant.host)
      .send({ userId: manager.id, projectRole: 'SEO_LEAD' }).expect(403);
    await call('post', membersPath, tenant.workspace, tenant.host)
      .send({ userId: manager.id, projectRole: 'PM' }).expect(201);
    expect((await load()).pmId).toBe(tenant.userId);

    await call('put', '/api/projects/' + project.id, tenant.workspace, tenant.host)
      .send({ name: 'Команда', pmId: manager.id, seoId: tenant.userId }).expect(200);
    const updated = await load();
    expect(updated).toMatchObject({ pmId: manager.id, seoId: tenant.userId });
    expect(updated.members).toHaveLength(3);
    const oldManager = updated.members.find((member: { userId: string; projectRole: string }) =>
      member.userId === tenant.userId && member.projectRole === 'PM');
    await call('delete', membersPath + '/' + oldManager.id, tenant.workspace, tenant.host).expect(200);
    expect(await load()).toMatchObject({ pmId: manager.id, seoId: tenant.userId });
    await call('get', membersPath + '/history', session, tenant.host).expect(200).expect(({ body }) => {
      expect(body.items.map((entry: { action: string }) => entry.action))
        .toEqual(expect.arrayContaining(['project.team.primary', 'project.team.added', 'project.team.removed']));
      expect(body.items[0]).toMatchObject({ action: 'project.team.removed', role: 'PM' });
    });
    await call('get', membersPath + '/history', b.workspace, b.host).expect(404);
    expect(await prisma.activityLog.count({
      where: { projectId: project.id, entityId: oldManager.id, action: 'project.team.removed' },
    })).toBe(1);
  });

  it('notifies staff of new project assignments once and rechecks access after removal', async () => {
    const tenant = await register('project-notices');
    const address = email('project-notices-specialist');
    await inviteAndDeliver(tenant, address, 'seo_specialist');
    const accepted = await accept(mailbox.get(address)!).expect(201);
    const { sessionToken } = accepted.body as { sessionToken: string };
    const session = await enter(sessionToken, tenant.host);
    const specialist = await prisma.user.findUniqueOrThrow({
      where: { email: address },
    });
    const owner = await prisma.user.findUniqueOrThrow({
      where: { email: tenant.email },
    });
    const staff = (method: Parameters<typeof call>[0], path: string) =>
      call(method, path, tenant.workspace, tenant.host);
    const create = async (name: string, seoId?: string) => {
      const result = await staff('post', '/api/projects')
        .send({ name, seoId })
        .expect(201);
      return result.body as { id: string; slug: string };
    };
    const initial = await create('Первое назначение', specialist.id);
    await staff('put', '/api/projects/' + initial.id)
      .send({ name: 'Первое назначение', seoId: specialist.id })
      .expect(200);
    const later = await create('Добавление в команду');
    const membersPath = '/api/projects/' + later.id + '/members';
    const add = () =>
      staff('post', membersPath)
        .send({ userId: specialist.id, projectRole: 'EXECUTOR' })
        .expect(201);
    const [assignment] = await Promise.all([add(), add()]);
    const notices = await call(
      'get',
      '/api/notifications',
      session,
      tenant.host,
    ).expect(200);
    expect(notices.body).toMatchObject({
      unreadCount: 2,
      items: [
        {
          type: 'PROJECT_ASSIGNED',
          title: 'Назначение на проект',
          message: `«Добавление в команду» · SEO-специалист · Инициатор — ${owner.firstName} ${owner.lastName}`,
          link: '/projects/' + later.slug,
        },
        {
          type: 'PROJECT_ASSIGNED',
          title: 'Назначение на проект',
          message: `«Первое назначение» · Руководитель SEO · Инициатор — ${owner.firstName} ${owner.lastName}`,
          link: '/projects/' + initial.slug,
        },
      ],
    });
    const notice = (notices.body as { items: { id: string }[] }).items[0];
    const markRead = '/api/notifications/' + notice.id + '/read';
    await call('put', markRead, b.workspace, b.host).expect(404);
    const { id: assignmentId } = assignment.body as { id: string };
    await staff('delete', membersPath + '/' + assignmentId).expect(200);
    await call('get', '/api/notifications', session, tenant.host)
      .expect(200)
      .expect(({ body }) =>
        expect(body).toMatchObject({
          unreadCount: 1,
          items: [{ link: '/projects/' + initial.slug }],
        }),
      );
    await call('put', markRead, session, tenant.host).expect(404);
  });

  it('gives a contractor only their assigned task details and their own time entries', async () => {
    const tenant = await register('contractor-details');
    const address = email('assigned-reader');
    await inviteAndDeliver(tenant, address, 'contractor');
    const { body: joined } = await accept(mailbox.get(address)!).expect(201);
    const session = await enter(joined.sessionToken, tenant.host);
    const { body: contractor } = await call('get', '/api/auth/me', session, tenant.host).expect(200);
    const { body: project } = await call('post', '/api/projects', tenant.workspace, tenant.host)
      .send({ name: 'Проект с подрядчиком' }).expect(201);
    const { body: task } = await call('post', '/api/tasks', tenant.workspace, tenant.host)
      .send({ projectId: project.id, assigneeId: contractor.id, title: 'Проверить материал' }).expect(201);
    const myHours = await prisma.taskTimeLog.create({
      data: { taskId: task.id, userId: contractor.id, hours: 1.5, comment: 'Проверка', loggedAt: new Date() },
    });
    await prisma.taskTimeLog.create({
      data: { taskId: task.id, userId: tenant.userId, hours: 4, comment: 'Внутреннее обсуждение', loggedAt: new Date() },
    });
    const path = '/api/tasks/assigned/' + task.id;
    const { body: hidden } = await call('post', '/api/tasks', tenant.workspace, tenant.host)
      .send({ projectId: project.id, title: 'Другая внутренняя задача' }).expect(201);
    await call('get', '/api/dashboard?scope=all', session, tenant.host).expect(200).expect(({ body }) => {
      expect(body.widgets.find((widget: { key: string }) => widget.key === 'myTasks').items[0].id).toBe(task.id);
      expect(JSON.stringify(body)).not.toContain(hidden.id);
      expect(body.catalog.map((item: { key: string }) => item.key)).not.toContain('budget');
    });
    const { body: detail } = await call('get', path, session, tenant.host).expect(200);
    expect(detail).toEqual({
      id: task.id,
      title: 'Проверить материал',
      description: null,
      descriptionFiles: [],
      lifecycleStatus: 'PLANNED',
      deadline: null,
      reviewComment: null,
      canChangeStatus: true,
      actions: { start: true, resume: false, submit: false },
      comments: [],
      timeLogs: [{ id: myHours.id, hours: 1.5, comment: 'Проверка', loggedAt: myHours.loggedAt.toISOString(),
        createdAt: myHours.createdAt.toISOString(), requestId: null, commentId: null }],
    });
    const uploadTo = async (id: string, name: string) => {
      const { body: file } = await call('post', '/api/files/upload', tenant.workspace, tenant.host)
        .attach('file', Buffer.from(name), name + '.txt').expect(201);
      await call('patch', '/api/tasks/' + id, tenant.workspace, tenant.host)
        .send({ descriptionFiles: [file.url] }).expect(200);
      return file;
    };
    const sharedFile = await uploadTo(task.id, 'Материал задачи');
    const privateFile = await uploadTo(hidden.id, 'Другая задача');
    await call('get', '/api/files/' + sharedFile.id, session, tenant.host).expect(200);
    await call('get', '/api/files/' + privateFile.id, session, tenant.host).expect(404);
    await call('get', '/api/clients', session, tenant.host).expect(403);
    await call('patch', `/api/tasks/${task.id}/status`, session, tenant.host).send({ status: 'REWORK' }).expect(200);
    await call('patch', `/api/tasks/${task.id}/status`, session, tenant.host).send({ status: 'DONE' }).expect(403);
    await call('patch', `/api/tasks/${task.id}/status`, session, tenant.host).send({ status: 'PLANNED' }).expect(200);
    await call('get', '/api/tasks/' + task.id, session, tenant.host).expect(403);
    await call('put', '/api/tasks/' + task.id, tenant.workspace, tenant.host).send({ assigneeId: null }).expect(200);
    await call('get', path, session, tenant.host).expect(404);
    await call('get', '/api/dashboard', session, tenant.host).expect(200)
      .expect(({ body }) => expect(JSON.stringify(body)).not.toContain(task.id));
    expect(await prisma.taskTimeLog.count({ where: { taskId: task.id } })).toBe(2);
  });

  it('records internal transitions once and keeps task creation and time retries idempotent', async () => {
    const tenant = await register('task-life');
    const { body: project } = await call('post', '/api/projects', tenant.workspace, tenant.host)
      .send({ name: 'Проверка рабочего цикла' }).expect(201);
    const requestId = randomUUID();
    const create = () => call('post', '/api/tasks', tenant.workspace, tenant.host)
      .send({ projectId: project.id, title: 'Задача с проверкой', assigneeId: tenant.userId, requestId });
    const { body: task } = await create().expect(201);
    expect((await create().expect(201)).body.id).toBe(task.id);

    const command = (action: string, comment?: string) =>
      call('post', '/api/tasks/' + task.id + '/transition', tenant.workspace, tenant.host).send({ action, comment });
    await command('start').expect(201);
    const submissions = await Promise.all([command('submit'), command('submit')]);
    expect(submissions.map((response) => response.status).sort()).toEqual([201, 409]);
    const reworkId = randomUUID();
    const rework = () => call('post', '/api/tasks/' + task.id + '/rework', tenant.workspace, tenant.host)
      .send({ text: 'Дополните выводы', requestId: reworkId }).expect(201);
    await Promise.all([rework(), rework()]);
    const remarks = await prisma.taskComment.findMany({ where: { taskId: task.id, requestId: reworkId }, include: { rework: true } });
    expect(remarks).toHaveLength(1);
    expect(remarks[0]).toMatchObject({ text: 'Дополните выводы', authorId: tenant.userId, isReportNote: false,
      rework: { taskId: task.id, newStatus: 'IN_PROGRESS' } });
    await command('resume').expect(201);
    await command('submit').expect(201);
    await command('accept').expect(201);

    const timePath = '/api/tasks/' + task.id + '/time';
    const timeRequestId = randomUUID();
    const log = () => call('post', timePath, tenant.workspace, tenant.host).send({ hours: 2.5, requestId: timeRequestId });
    const { body: entry } = await log().expect(201);
    expect((await log().expect(201)).body.id).toBe(entry.id);
    await call('patch', timePath + '/' + entry.id, tenant.workspace, tenant.host)
      .send({ hours: 0, reason: 'Исправление ошибочных трудозатрат' }).expect(200);
    const { body: taskDetails } = await call('get', '/api/tasks/' + task.id, tenant.workspace, tenant.host).expect(200);
    expect(taskDetails.actualHours).toBe(0);
    expect(taskDetails.lifecycleStatus).toBe('DONE');
    expect(taskDetails.statusHistory).toHaveLength(7);
    expect(await prisma.taskTimeLog.count({ where: { taskId: task.id, userId: tenant.userId, enteredById: tenant.userId } })).toBe(1);
  });

  it('changes global statuses independently, keeps the history and lists more than 500 tasks', async () => {
    const tenant = await register('task-states');
    const project = await prisma.project.create({ data: { companyId: tenant.id, name: 'Проверка статусов' } });
    const created = await call('post', '/api/tasks', tenant.workspace, tenant.host).send({ projectId: project.id, title: 'Свободная задача' }).expect(201);
    const { id: taskId } = created.body as { id: string };
    const path = `/api/tasks/${taskId}/status`;
    const status = (value: string) => call('patch', path, tenant.workspace, tenant.host).send({ status: value }).expect(200);
    await status('DONE');
    await Promise.all([status('REWORK'), status('REWORK')]);
    await status('ON_REVIEW');
    await status('IN_PROGRESS');
    await status('PLANNED');
    await call('patch', path, b.workspace, b.host).send({ status: 'DONE' }).expect(404);
    const history = await prisma.taskStatusHistory.findMany({ where: { taskId }, orderBy: { createdAt: 'asc' } });
    expect(history.map(row => row.newStatus)).toEqual(['PLANNED', 'DONE', 'REWORK', 'ON_REVIEW', 'IN_PROGRESS', 'PLANNED']);
    expect(history.every(row => row.changedById === tenant.userId)).toBe(true);
    await prisma.task.createMany({ data: Array.from({ length: 501 }, (_, index) => ({
      projectId: project.id, companyId: tenant.id, reporterId: tenant.userId, creatorId: tenant.userId, title: `Задача ${index}`,
    })) });
    await call('get', '/api/tasks', tenant.workspace, tenant.host).expect(200).expect(({ body }) => {
      expect(body).toHaveLength(502);
      expect((body as { id: string }[]).some(row => row.id === taskId)).toBe(true);
    });
  });

  it('commits a comment and all of its ledger entries once and rolls them back together', async () => {
    const tenant = await register('comment-ledger');
    const project = await prisma.project.create({ data: { companyId: tenant.id, name: 'Журнал обсуждения' } });
    const task = (await call('post', '/api/tasks', tenant.workspace, tenant.host)
      .send({ projectId: project.id, title: 'Учёт работы', assigneeId: tenant.userId }).expect(201)).body as { id: string };
    const post = () => call('post', `/api/tasks/${task.id}/comments`, tenant.workspace, tenant.host);
    const expense = { incurredOn: '2026-12-23', category: 'DEVELOPMENT', source: 'PROJECT_BUDGET', amount: '200', description: 'Материалы' };
    const request = { requestId: randomUUID(), text: 'Записи выполненной работы', timeEntries: [{ hours: 1.5 }, { hours: 2 }],
      expenses: [expense, { ...expense, amount: '300' }] };
    await post().send({ ...request, expenses: [expense, { ...expense, incurredOn: '2026-02-30' }] }).expect(400);
    expect(await prisma.taskComment.count({ where: { taskId: task.id } })).toBe(0);
    expect(await prisma.taskTimeLog.count({ where: { taskId: task.id } })).toBe(0);
    expect(await prisma.projectExpense.count({ where: { taskId: task.id } })).toBe(0);
    await Promise.all([post().send(request).expect(201), post().send(request).expect(201)]);
    const comment = await prisma.taskComment.findFirstOrThrow({ where: { taskId: task.id }, include: { timeEntries: true, expenses: true } });
    expect(comment.timeEntries).toHaveLength(2);
    expect(comment.expenses.map(row => Number(row.amount)).sort()).toEqual([200, 300]);
    expect(await prisma.taskComment.count({ where: { taskId: task.id } })).toBe(1);
    expect(Number((await prisma.task.findUniqueOrThrow({ where: { id: task.id } })).actualHours)).toBe(3.5);
    await call('post', `/api/tasks/${task.id}/comments`, b.workspace, b.host).send(request).expect(404);
  });

  it('notifies every eligible participant once per status change and keeps historical remarks immutable', async () => {
    const tenant = await register('status-participants');
    const project = await prisma.project.create({ data: { name: 'Статусы участников', companyId: tenant.id } });
    const people = [];
    for (const suffix of ['reporter', 'worker', 'watcher', 'denied', 'disabled']) {
      const address = email('status-' + suffix);
      await inviteAndDeliver(tenant, address, 'seo_specialist');
      const account = (await accept(mailbox.get(address)!).expect(201)).body as { sessionToken: string };
      const token = await enter(account.sessionToken, tenant.host);
      const profile = (await call('get', '/api/auth/me', token, tenant.host).expect(200)).body as { id: string };
      if (suffix !== 'denied') await prisma.projectMember.create({
        data: { companyId: tenant.id, projectId: project.id, userId: profile.id, projectRole: 'EXECUTOR' },
      });
      people.push({ id: profile.id, token });
    }
    const [reporter, assignee, watcher, denied, disabled] = people;
    const { id } = (await call('post', '/api/tasks', tenant.workspace, tenant.host)
      .send({ projectId: project.id, title: 'Работа команды', reporterId: reporter.id, assigneeId: assignee.id,
        collaboratorIds: [watcher.id, denied.id, disabled.id], watcherIds: [assignee.id, watcher.id] })
      .expect(201)).body as { id: string };
    await prisma.companyMember.update({ where: { companyId_userId: { companyId: tenant.id, userId: disabled.id } }, data: { isActive: false } });
    const status = () => call('patch', `/api/tasks/${id}/status`, tenant.workspace, tenant.host).send({ status: 'ON_REVIEW' }).expect(200);
    await Promise.all([status(), status()]);
    const events = await prisma.notification.findMany({ where: { companyId: tenant.id, objectId: id, type: 'TASK_STATUS_CHANGED' } });
    expect(events.map(row => row.userId).sort()).toEqual([reporter.id, assignee.id, watcher.id].sort());
    expect(events.every(row => row.title === 'Работа команды' && row.message.includes('Запланирована → На проверке') &&
      row.actorId === tenant.userId && row.link === '/tasks/' + id)).toBe(true);
    const remark = (await call('post', `/api/tasks/${id}/rework`, reporter.token, tenant.host)
      .send({ text: 'Неизменяемое замечание', requestId: randomUUID() }).expect(201)).body as { id: string };
    expect(remark.id).toBe(id);
    const note = await prisma.taskComment.findFirstOrThrow({ where: { taskId: id, rework: { isNot: null } } });
    const notePath = `/api/tasks/${id}/comments/${note.id}`;
    await call('patch', notePath, reporter.token, tenant.host).send({ text: 'Заменить', attachments: [] }).expect(409);
    await call('delete', notePath, reporter.token, tenant.host).expect(409);
    expect(await prisma.notification.count({ where: { companyId: tenant.id, link: `/tasks/${id}#comment-${note.id}` } })).toBe(2);
    const detail = (await call('get', `/api/tasks/${id}`, assignee.token, tenant.host).expect(200)).body as { comments: unknown[] };
    expect(detail.comments).toContainEqual(expect.objectContaining({ id: note.id, text: 'Неизменяемое замечание', canEdit: false }));
  });

  it('uses the same monthly ledger for project and task expenses and retains the period conditions', async () => {
    const tenant = await register('project-budget');
    const now = new Date();
    const day = now.toISOString().slice(0, 10);
    const month = day.slice(0, 7);
    const nextMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toISOString().slice(0, 7);
    const { body: project } = await call('post', '/api/projects', tenant.workspace, tenant.host)
      .send({ name: 'Бюджетный проект', budgetMonthly: 60000, ratePerHour: 1500 }).expect(201);
    const { body: task } = await call('post', '/api/tasks', tenant.workspace, tenant.host)
      .send({ title: 'Расходы задачи', projectId: project.id }).expect(201);
    const path = '/api/projects/' + project.id + '/budget';
    await call('post', '/api/tasks/' + task.id + '/time', tenant.workspace, tenant.host)
      .send({ hours: 18, loggedAt: day }).expect(201);

    const taskPath = '/api/tasks/' + task.id;
    const note = await call('post', taskPath + '/comments', tenant.workspace, tenant.host).send({ text: 'Работа выполнена' }).expect(201);
    const { id: commentId } = note.body as { id: string };
    const another = await call('post', '/api/tasks', tenant.workspace, tenant.host)
      .send({ projectId: project.id, title: 'Отдельная задача' }).expect(201);
    const { id: anotherId } = another.body as { id: string };
    await call('post', '/api/tasks/' + anotherId + '/time', tenant.workspace, tenant.host)
      .send({ hours: 1, commentId }).expect(404);
    await call('post', taskPath + '/time', tenant.workspace, tenant.host).send({ hours: 0, commentId }).expect(201);
    const base = { description: 'Работы по проекту', category: 'DEVELOPMENT', incurredOn: day };
    const requestId = randomUUID();
    const add = () => call('post', path + '/expenses', tenant.workspace, tenant.host)
      .send({ ...base, amount: '15000', source: 'PROJECT_BUDGET', taskId: task.id, commentId, requestId });
    const results = await Promise.all([add().expect(201), add().expect(201)]);
    expect(results[0].body.id).toBe(results[1].body.id);
    await call('post', path + '/expenses', tenant.workspace, tenant.host)
      .send({ ...base, amount: '25000', source: 'CLIENT_SEPARATE' }).expect(403);
    const { body: separate } = await call('post', path + '/expenses', tenant.workspace, tenant.host)
      .send({ ...base, amount: '25000', source: 'CLIENT_SEPARATE', taskId: task.id }).expect(201);
    const summary = async () => (await call('get', path + '?month=' + month, tenant.workspace, tenant.host).expect(200)).body;
    expect(await summary()).toMatchObject({
      originalHours: '40.00', availableHours: '30.00', remainingHours: '12.00', spentHours: '18.00',
      remainingBudget: '18000.00', separateExpenses: '25000.00', budgetExpenses: '15000.00',
    });
    const { body: taskView } = await call('get', path + '?month=' + month + '&taskId=' + task.id, tenant.workspace, tenant.host).expect(200);
    expect(taskView.expenses.map(({ id }: { id: string }) => id)).toEqual(expect.arrayContaining([results[0].body.id, separate.id]));
    expect(taskView.taskEntries).toHaveLength(2);
    const { id: expenseId } = results[0].body as { id: string };
    expect((taskView as { taskEntries: unknown[] }).taskEntries).toEqual(expect.arrayContaining([expect.objectContaining({ id: expenseId, commentId })]));
    await call('get', '/api/projects?kpiMonth=' + month, tenant.workspace, tenant.host).expect(200)
      .expect(({ body }) => expect(body[0].metrics.hours).toEqual({ spent: 18, limit: 30 }));
    await call('get', '/api/projects/' + project.id + '/kpi?month=' + month, tenant.workspace, tenant.host).expect(200)
      .expect(({ body }) => expect(body.hours).toEqual({ spent: 18, limit: 30, pct: 60 }));
    await call('put', '/api/dashboard/settings', tenant.workspace, tenant.host)
      .send({ widgets: ['budget'], month, projectId: project.id }).expect(200);
    await call('get', '/api/dashboard', tenant.workspace, tenant.host).expect(200)
      .expect(({ body }) => expect(body.widgets[0].items[0].detail).toContain('Доступно 30.00 ч · Остаток 12.00 ч'));

    await call('put', '/api/projects/' + project.id, tenant.workspace, tenant.host)
      .send({ name: 'Бюджетный проект', budgetMonthly: 80000, ratePerHour: 2000 }).expect(200);
    expect(await summary()).toMatchObject({ budget: '60000.00', hourlyRate: '1500.00' });
    const { body: future } = await call('get', path + '?month=' + nextMonth, tenant.workspace, tenant.host).expect(200);
    expect(future).toMatchObject({ budget: '80000.00', hourlyRate: '2000.00', spentHours: '0.00' });

    await call('patch', path + '/expenses/' + results[0].body.id, tenant.workspace, tenant.host)
      .send({ amount: '40000', reason: 'Уточнена стоимость работы' }).expect(403);
    await call('patch', path + '/expenses/' + results[0].body.id, tenant.workspace, tenant.host)
      .send({ taskId: task.id, amount: '40000', reason: 'Уточнена стоимость работы' }).expect(200);
    await call('patch', path + '/expenses/' + separate.id, tenant.workspace, tenant.host)
      .send({ taskId: task.id, voided: true, reason: 'Запись отменена' }).expect(200);
    const corrected = await summary();
    expect(corrected).toMatchObject({ budgetOverrun: true, remainingBudget: '-7000.00', separateExpenses: '0.00' });
    expect(corrected.history).toHaveLength(2);
  });

  it('retains the original plan while accounting for dated work and publishing separate monthly snapshots', async () => {
    const tenant = await register('task-periods');
    const staff = (method: Parameters<typeof call>[0], path: string) => call(method, path, tenant.workspace, tenant.host);
    const { body: project } = await staff('post', '/api/projects').send({ name: 'Переходящие задачи' }).expect(201);
    const projectPath = '/api/projects/' + project.id;
    const january = '2026-01';
    const february = '2026-02';
    const march = '2026-03';
    const plan = await prisma.projectMonthlyPlan.create({ data: {
      projectId: project.id, periodMonth: new Date(january + '-01'), monthIndex: 1, name: 'Январь',
    } });
    const assignedOn = new Date(january + '-15T10:00:00Z');
    const fixture = (title: string) => prisma.task.create({ data: {
      projectId: project.id, creatorId: tenant.userId, reporterId: tenant.userId, assigneeId: tenant.userId,
      title, createdAt: assignedOn, deadline: new Date(january + '-31'), monthlyPlanId: plan.id, planMonth: january,
      isInReport: true, plannedHours: 6,
    } });
    const task = await fixture('Проверить переходящий результат');
    const single = await fixture('Выполнить за январь');
    const taskPath = '/api/tasks/' + task.id;
    const command = (id: string, action: string) => staff('post', '/api/tasks/' + id + '/transition').send({ action });
    await command(task.id, 'start').expect(201);
    await command(single.id, 'start').expect(201);
    await command(single.id, 'complete').expect(201);
    await prisma.taskStatusHistory.updateMany({
      where: { taskId: single.id, newStatus: 'DONE' }, data: { createdAt: new Date(january + '-28T12:00:00Z') },
    });
    const note = async (month: string, text: string) => {
      const { body } = await staff('post', taskPath + '/comments').send({ text, isInReport: true, audience: 'participants' }).expect(201);
      await staff('patch', `${taskPath}/comments/${body.id}/report`).send({ isInReport: true, clientVisible: true }).expect(200);
      await prisma.taskComment.update({ where: { id: body.id }, data: { createdAt: new Date(month + '-20T14:00:00Z') } });
    };
    const time = (month: string, hours: number) => staff('post', taskPath + '/time')
      .send({ hours, loggedAt: month + '-25T12:00:00Z' }).expect(201);
    await time(january, 2.25);
    await note(january, 'Январский результат');
    const { body: file } = await staff('post', '/api/files/upload').attach('file', Buffer.from('Артефакт задачи'), 'result.txt').expect(201);
    await staff('post', taskPath + '/comments').send({ text: 'Файл для команды',
      attachments: [{ name: file.originalName, url: file.url }] }).expect(201);
    const expense = (month: string, amount: string, source: string) => staff('post', projectPath + '/budget/expenses')
      .send({ taskId: task.id, amount, source, category: 'DEVELOPMENT', description: 'Затраты', incurredOn: month + '-20' }).expect(201);
    await expense(january, '1200', 'PROJECT_BUDGET');
    const generate = async (month: string) => (await staff('post', '/api/reports/generate')
      .send({ projectId: project.id, month }).expect(201)).body;
    const { body: secret } = await staff('post', taskPath + '/comments').send({ text: 'Закрытая заметка', isInReport: true }).expect(201);
    await prisma.taskComment.update({ where: { id: secret.id }, data: { createdAt: new Date(january + '-20T15:00:00Z') } });
    await staff('patch', `${taskPath}/comments/${secret.id}/report`).send({ isInReport: true, clientVisible: true }).expect(400);
    const januaryReport = await generate(january);
    expect(januaryReport.snapshot.tasks).toHaveLength(2);
    expect(januaryReport.snapshot.tasks).toEqual(expect.arrayContaining([
      { id: task.id, title: task.title, reportNote: 'Январский результат', spentHours: 2.25, completedAt: null },
      { id: single.id, title: single.title, reportNote: null, spentHours: 0, completedAt: '2026-01-28T12:00:00.000Z' },
    ]));
    const reportPath = '/api/reports/' + januaryReport.id;
    await prisma.report.update({ where: { id: januaryReport.id }, data: { snapshot: { ...januaryReport.snapshot,
      tasks: januaryReport.snapshot.tasks.map((item: { id: string }) => ({ ...item, reportNote: 'Старая закрытая заметка в снимке' })),
    } } });
    await staff('put', reportPath + '/status').send({ status: 'ON_REVIEW' }).expect(200);
    const { body: version } = await staff('post', reportPath + '/publications').expect(201);
    const { body: link } = await staff('post', reportPath + '/publications/' + version.id + '/links').expect(201);
    const publicPath = '/api' + new URL(link.url).pathname;
    const original = (await call('get', publicPath).expect(200)).body.snapshot;
    const pdf = (await call('get', publicPath + '/pdf').expect(200)).body;
    expect(JSON.stringify(original)).not.toContain('закрытая заметка');
    expect(JSON.stringify(original)).toContain('Январский результат');

    for (const deadline of [february + '-10', march + '-10', february + '-27']) {
      await staff('patch', taskPath).send({ deadline }).expect(200);
    }
    await staff('patch', taskPath).send({ planMonth: february }).expect(409);
    await staff('patch', taskPath).send({ planMonth: null }).expect(409);
    await note(february, 'Февральский результат');
    await time(february, 3.5);
    await expense(february, '400', 'CLIENT_SEPARATE');
    await command(task.id, 'complete').expect(201);
    await prisma.taskStatusHistory.updateMany({
      where: { taskId: task.id, newStatus: 'DONE' }, data: { createdAt: new Date(february + '-27T12:00:00Z') },
    });
    const { body: details } = await staff('get', taskPath).expect(200);
    expect(details).toMatchObject({ id: task.id, planMonth: january, monthlyPlanId: plan.id,
      createdAt: assignedOn.toISOString(), deadline: '2026-02-27T00:00:00.000Z', actualHours: 5.75,
      reporterId: tenant.userId, assigneeId: tenant.userId, lifecycleStatus: 'DONE' });
    expect(details.comments.map((comment: { text: string }) => comment.text)).toEqual(['Январский результат', 'Закрытая заметка', 'Февральский результат', 'Файл для команды']);
    await staff('get', '/api/files/' + file.id).expect(200);
    await call('get', '/api/files/' + file.id, b.workspace, b.host).expect(404);
    const monthRows = async (period: string) => (await staff('get', projectPath + '/tasks?planMonth=' + period).expect(200)).body;
    expect(await monthRows(january)).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: task.id, plannedInPeriod: true, isCarryover: false, periodActualHours: 2.25, completedInPeriod: false }),
      expect.objectContaining({ id: single.id, plannedInPeriod: true, completedInPeriod: true }),
    ]));
    expect(await monthRows(february)).toEqual([
      expect.objectContaining({ id: task.id, originMonth: january, isCarryover: true, plannedInPeriod: false,
        completedInPeriod: true, periodActualHours: 3.5 }),
    ]);
    expect(await monthRows(march)).toEqual([]);
    await staff('get', '/api/tasks?planMonth=' + february + '&projectId=' + project.id).expect(200)
      .expect(({ body }) => expect(body.map((row: { id: string }) => row.id)).toEqual([task.id]));
    for (const [month, planned, count, hours] of [[january, 2, 2, 2.25], [february, 0, 1, 3.5]]) {
      await staff('get', projectPath + '/kpi?month=' + month).expect(200).expect(({ body }) => {
        expect(body.tasks).toMatchObject({ planned, total: count, done: 1 });
        expect(body.hours.spent).toBe(hours);
      });
      await staff('get', projectPath + '/budget?month=' + month + '&taskId=' + task.id).expect(200).expect(({ body }) => {
        expect(body.taskExpenses).toMatchObject({
          month: month === january ? { PROJECT_BUDGET: '1200.00', CLIENT_SEPARATE: '0.00' }
            : { PROJECT_BUDGET: '0.00', CLIENT_SEPARATE: '400.00' },
          total: { PROJECT_BUDGET: '1200.00', CLIENT_SEPARATE: '400.00' },
        });
        expect(body.expenses).toHaveLength(1);
      });
    }
    await staff('get', projectPath + '/monthly-plans/' + february + '/hours').expect(200)
      .expect(({ body }) => expect(body).toMatchObject({ plannedHours: '0.00', spentHours: '3.50' }));
    const februaryReport = await generate(february);
    const onlyFebruary = [{ id: task.id, title: task.title, reportNote: 'Февральский результат', spentHours: 3.5,
      completedAt: '2026-02-27T12:00:00.000Z' }];
    expect(februaryReport.snapshot.tasks).toEqual(onlyFebruary);
    await staff('put', '/api/reports/' + februaryReport.id).send({ taskIds: [single.id] }).expect(400);
    await staff('put', '/api/reports/' + februaryReport.id).send({ taskIds: [task.id, task.id] }).expect(200)
      .expect(({ body }) => expect(body.snapshot.tasks).toEqual(onlyFebruary));
    expect((await generate(march)).snapshot.tasks).toEqual([]);
    await time(january, 1);
    expect((await call('get', publicPath).expect(200)).body.snapshot).toEqual(original);
    expect((await call('get', publicPath + '/pdf').expect(200)).body).toEqual(pdf);

    const { body: free } = await staff('post', '/api/tasks')
      .send({ projectId: project.id, title: 'Свободная задача', assigneeId: tenant.userId, deadline: march + '-22', isInReport: true }).expect(201);
    await staff('get', '/api/tasks/' + free.id).expect(200)
      .expect(({ body }) => expect(body).toMatchObject({ planMonth: null, monthlyPlanId: null }));
    expect(await monthRows(march)).toEqual([expect.objectContaining({ id: free.id, plannedInPeriod: false, periodActualHours: 0 })]);
    expect((await generate(march)).snapshot.tasks).toEqual([]);
    await staff('post', '/api/tasks/' + free.id + '/time').send({ hours: 1, loggedAt: march + '-24' }).expect(201);
    expect((await generate(march)).snapshot.tasks).toEqual([expect.objectContaining({ id: free.id, spentHours: 1 })]);
    const { body: unmarked } = await staff('post', '/api/tasks/' + free.id + '/comments').send({ text: 'Проверка отметки', audience: 'participants' }).expect(201);
    await prisma.taskComment.update({ where: { id: unmarked.id }, data: { createdAt: new Date(march + '-25') } });
    await staff('patch', taskPath + '/comments/' + unmarked.id + '/report').send({ isInReport: true }).expect(404);
    await staff('patch', '/api/tasks/' + free.id).send({ isInReport: false }).expect(200);
    const markPath = '/api/tasks/' + free.id + '/comments/' + unmarked.id + '/report';
    await staff('patch', markPath).send({ isInReport: true }).expect(200);
    expect((await generate(march)).snapshot.tasks).toEqual([]);
    await staff('patch', markPath).send({ isInReport: true, clientVisible: true }).expect(200);
    expect((await generate(march)).snapshot.tasks).toEqual([expect.objectContaining({ id: free.id, reportNote: 'Проверка отметки' })]);
    await staff('patch', markPath).send({ isInReport: false }).expect(200);
    expect((await generate(march)).snapshot.tasks).toEqual([]);
  });

  it('only completes directly for the current reporter who is also the primary assignee', async () => {
    const tenant = await register('direct-completion');
    const member = async (label: string) => {
      const address = email(label);
      await inviteAndDeliver(tenant, address, 'seo_specialist');
      const { body } = await accept(mailbox.get(address)!).expect(201);
      const token = await enter(body.sessionToken, tenant.host);
      const { body: user } = await call('get', '/api/auth/me', token, tenant.host).expect(200);
      return { userId: user.id, token };
    };
    const worker = await member('direct-worker');
    const collaborator = await member('direct-collaborator');
    const watcher = await member('direct-watcher');
    const staff = (method: Parameters<typeof call>[0], path: string, token = tenant.workspace) => call(method, path, token, tenant.host);
    const { body: project } = await staff('post', '/api/projects').send({ name: 'Объектные права завершения' }).expect(201);
    await prisma.projectMember.createMany({ data: [worker, collaborator, watcher].map(person => ({
      projectId: project.id, companyId: tenant.id, userId: person.userId, projectRole: 'EXECUTOR',
    })) });
    const { body: task } = await staff('post', '/api/tasks').send({
      title: 'Проверка состава', projectId: project.id, assigneeId: tenant.userId,
      collaboratorIds: [collaborator.userId], watcherIds: [watcher.userId],
    }).expect(201);
    const path = '/api/tasks/' + task.id;
    const action = (name: string, token?: string) => staff('post', path + '/transition', token).send({ action: name });
    const capability = (expected: boolean, token?: string) => staff('get', path, token).expect(200)
      .expect(({ body }) => expect(body.capabilities.complete).toBe(expected));
    await action('complete').expect(409);
    await action('start').expect(201);
    await capability(true);
    for (const person of [collaborator, watcher]) {
      await capability(false, person.token);
      await action('complete', person.token).expect(403);
    }
    await staff('patch', path + '/participants').send({ assigneeId: worker.userId }).expect(200);
    await capability(false);
    await action('complete').expect(403);
    await action('complete', worker.token).expect(403);
    await staff('patch', path + '/participants').send({ reporterId: worker.userId }).expect(200);
    await capability(true, worker.token);
    await action('complete').expect(403);
    const finishes = await Promise.all([action('complete', worker.token), action('complete', worker.token)]);
    expect(finishes.map(result => result.status).sort()).toEqual([201, 409]);
    expect(await prisma.taskStatusHistory.findMany({ where: { taskId: task.id, newStatus: 'DONE' } }))
      .toEqual([expect.objectContaining({ oldStatus: 'IN_PROGRESS', changedById: worker.userId })]);

    const { body: delegated } = await staff('post', '/api/tasks').send({
      title: 'Порученная задача', projectId: project.id, assigneeId: worker.userId,
    }).expect(201);
    const delegatedPath = '/api/tasks/' + delegated.id + '/transition';
    await staff('post', delegatedPath, worker.token).send({ action: 'start' }).expect(201);
    await staff('post', delegatedPath).send({ action: 'accept' }).expect(409);
    await staff('post', delegatedPath, worker.token).send({ action: 'submit' }).expect(201);
    await staff('post', delegatedPath, worker.token).send({ action: 'accept' }).expect(403);
    await staff('post', delegatedPath).send({ action: 'accept' }).expect(201);
  });

  it('keeps working maps independent and planned work unique while preserving history', async () => {
    const tenant = await register('working-plan');
    const period = '2027-01';
    const type = await prisma.projectType.create({ data: { companyId: tenant.id, name: 'Рабочий тип' } });
    const template = await prisma.roadmapTemplate.create({
      data: { projectTypeId: type.id, name: 'Шаблон карты', stages: { create: {
        monthIndex: 1, title: 'Старт', tasks: { create: { title: 'Аудит сайта', defaultHours: 4, assigneeRole: 'seo' } },
      } } },
      include: { stages: { include: { tasks: true } } },
    });
    const { body: project } = await call('post', '/api/projects', tenant.workspace, tenant.host)
      .send({ name: 'Рабочий проект', projectTypeId: type.id, startMonth: period }).expect(201);
    const path = '/api/projects/' + project.id;
    const { body: workingMap } = await call('post', path + '/roadmap', tenant.workspace, tenant.host)
      .send({ templateId: template.id }).expect(201);
    const get = async () => (await call('get', path, tenant.workspace, tenant.host).expect(200)).body;
    const initial = await get();
    const stage = initial.roadmapStages[0];
    expect(stage.items[0].title).toBe('Аудит сайта');
    const process = await prisma.workflowCategory.create({ data: {
      companyId: tenant.id, name: 'Процесс карты', color: 'violet',
      statuses: { create: { name: 'Первый этап', isInitial: true } },
    }, include: { statuses: true } });
    await call('patch', path + '/roadmap/' + workingMap.id + '/workflow', tenant.workspace, tenant.host)
      .send({ workflowId: process.id }).expect(200);
    await prisma.roadmapTaskTemplate.update({
      where: { id: template.stages[0].tasks[0].id }, data: { title: 'Изменение шаблона' },
    });
    expect((await get()).roadmapStages[0].items[0].title).toBe('Аудит сайта');
    const load = () => call('post', path + '/load-plan-template', tenant.workspace, tenant.host)
      .send({ templateStageId: stage.id, planMonth: period }).expect(201);
    const loads = await Promise.all([load(), load()]);
    expect(loads.map(({ body }) => body.createdCount).sort()).toEqual([0, 1]);
    const loadedTask = loads.find(({ body }) => body.createdCount === 1)!.body.createdTaskIds[0];
    expect(await prisma.task.findUniqueOrThrow({ where: { id: loadedTask } })).toMatchObject({
      categoryId: process.id, workflowStatusId: process.statuses[0].id,
    });
    await call('patch', path + '/roadmap-items/' + stage.items[0].id, tenant.workspace, tenant.host)
      .send({ title: 'Рабочий аудит', hours: 3, sortOrder: 2 }).expect(200);
    expect((await get()).roadmapStages[0].items[0]).toMatchObject({ title: 'Рабочий аудит', hours: 3, sortOrder: 2 });
    await call('get', path + '/monthly-plans/' + period + '/hours', tenant.workspace, tenant.host).expect(200)
      .expect(({ body }) => expect(body).toMatchObject({ plannedHours: '4.00', availableHours: null, spentHours: '0.00' }));

    await call('post', path + '/roadmap', tenant.workspace, tenant.host).send({ replace: true }).expect(201);
    expect((await get()).roadmapStages).toHaveLength(0);
    expect((await get()).tasks.map(({ id }: { id: string }) => id)).toContain(loadedTask);
    expect((await prisma.projectRoadmap.findUniqueOrThrow({ where: { id: workingMap.id } })).trashedAt).toBeInstanceOf(Date);
    const { body: newTask } = await call('post', '/api/tasks/' + loadedTask + '/duplicate', tenant.workspace, tenant.host)
      .send({ requestId: randomUUID() }).expect(201);
    await call('post', path + '/monthly-plans/' + period + '/tasks', tenant.workspace, tenant.host)
      .send({ taskId: newTask.id }).expect(201);
    expect(await prisma.task.findUniqueOrThrow({ where: { id: newTask.id } })).toMatchObject({
      planMonth: period, deadline: null, reportNote: null, assigneeId: null, lifecycleStatus: 'PLANNED',
    });
    expect(await prisma.projectMonthlyPlan.count({
      where: { projectId: project.id, archivedAt: null, trashedAt: null },
    })).toBe(1);

    const question = { question: 'Цель проекта', fieldType: 'TEXT' };
    const { body: sourceBrief } = await call('post', '/api/templates/briefs', tenant.workspace, tenant.host)
      .send({ title: 'Вводный бриф', questions: [question] }).expect(201);
    const { body: newBrief } = await call('post', '/api/templates/briefs/' + sourceBrief.id + '/duplicate', tenant.workspace, tenant.host)
      .expect(201);
    expect(newBrief.questions[0].id).not.toBe(sourceBrief.questions[0].id);
    await call('put', '/api/templates/briefs/' + newBrief.id, tenant.workspace, tenant.host)
      .send({ questions: [{ ...question, question: 'Новый вопрос' }] }).expect(200);
    await call('get', '/api/templates/briefs/' + sourceBrief.id, tenant.workspace, tenant.host).expect(200)
      .expect(({ body }) => expect(body.questions[0].question).toBe('Цель проекта'));
    await call('delete', '/api/templates/briefs/' + sourceBrief.id, tenant.workspace, tenant.host).expect(200);
    await call('get', '/api/templates/briefs/' + sourceBrief.id, tenant.workspace, tenant.host).expect(404);
  });

  it('preserves semantic history and applies mock provider data only to matching project resources and non-manual fields', async () => {
    const tenant = await register('metrics');
    const foreign = await register('metrics-other');
    const [project, other] = await Promise.all([tenant, foreign].map((company) => prisma.project.create({
      data: { name: 'Метрики', companyId: company.id },
    })));
    const path = '/api/projects/' + project.id;
    const month = '2028-02';
    const imported = (rawText: string) => call('post', path + '/queries/import', tenant.workspace, tenant.host).send({ rawText });
    await imported('  Тест  фразы; /catalog; 21\nтест фразы; /other; 24\nВторая фраза').expect(201)
      .expect(({ body }) => expect(body).toMatchObject({ imported: 2, duplicates: 1 }));
    const query = await prisma.searchQuery.findFirstOrThrow({ where: { projectId: project.id, normalizedKey: 'тест фразы' } });
    await prisma.searchQueryPosition.createMany({ data: [
      { queryId: query.id, engine: 'YANDEX', position: 5, checkedAt: new Date('2028-02-29T23:59:59.999Z') },
      { queryId: query.id, engine: 'GOOGLE', position: 80, checkedAt: new Date('2028-02-29T23:59:59.999Z') },
      { queryId: query.id, engine: 'YANDEX', position: 100, checkedAt: new Date('2028-03-01T00:00:00.000Z') },
    ] });
    await imported('Вторая фраза').expect(201).expect(({ body }) => expect(body.archived).toBe(1));
    await imported('тест фразы; /new; 40\nВторая фраза').expect(201);
    await imported('фраза; 2147483648').expect(400);
    expect(await prisma.searchQuery.findUniqueOrThrow({ where: { id: query.id } })).toMatchObject({
      archivedAt: null, targetUrl: '/new', frequency: 40,
    });
    expect(await prisma.searchQueryPosition.count({ where: { queryId: query.id } })).toBe(3);

    await call('put', path + '/metrics/plans', tenant.workspace, tenant.host)
      .send({ items: [{ month: '2027-12', plannedTraffic: 100 }, { month, plannedTraffic: 30, plannedTop10: 10.25 }] }).expect(200);
    await call('put', path + '/metrics/facts', tenant.workspace, tenant.host)
      .send({ items: [{ month, actualTraffic: 0 }] }).expect(200);
    const resources = await Promise.all([[tenant, project], [foreign, other]].map(async ([company, candidate]) => {
      const connection = await prisma.integrationConnection.create({ data: {
        companyId: company.id, provider: 'YANDEX_METRIKA', accountKey: 'mock-only', status: 'CONNECTED',
      } });
      return prisma.projectIntegrationResource.create({ data: {
        companyId: company.id, projectId: candidate.id, connectionId: connection.id, resourceKey: '877211',
      } });
    }));
    const run = (resourceId: string, requestId: string) => call('post', path + '/analytics/resources/' + resourceId + '/measurements', tenant.workspace, tenant.host)
      .send({ month, requestId });
    await run(resources[1].id, randomUUID()).expect(404);
    expect(readProvider).not.toHaveBeenCalled();
    readProvider.mockResolvedValueOnce({ traffic: 300, leads: 0 });
    const attempt = randomUUID();
    await run(resources[0].id, attempt).expect(201).expect(({ body }) => expect(body).toMatchObject({
      month, status: 'SUCCEEDED', observation: { traffic: 300, leads: 0 },
    }));
    await run(resources[0].id, attempt).expect(201);
    expect(readProvider).toHaveBeenCalledTimes(1);
    expect(readProvider).toHaveBeenCalledWith(expect.objectContaining({ companyId: tenant.id, projectId: project.id, connectionId: resources[0].connectionId }));
    readProvider.mockRejectedValueOnce(new Error('private mock failure'));
    await run(resources[0].id, randomUUID()).expect(201).expect(({ body }) => expect(body).toEqual({
      month, status: 'FAILED', failureCode: 'PROVIDER_ERROR', observation: null,
    }));

    await call('get', path + '/analytics/dashboard?month=' + month, tenant.workspace, tenant.host).expect(200)
      .expect(({ body }) => expect(body).toMatchObject({
        month, visibilityTop10: 100, monthKeys: ['2027-12', month],
        kpi: { traffic: { fact: 0, plan: 30, source: 'manual', pct: 0 }, leads: { fact: 0, plan: null, source: 'automatic' },
          top10: { fact: null, plan: 10.25, source: 'missing', pct: null } },
      }));
    await call('get', path + '/kpi?month=' + month, tenant.workspace, tenant.host).expect(200)
      .expect(({ body }) => expect(body).toMatchObject({ traffic: { actual: 0, planned: 30 }, top10: { actual: null, planned: 10.25 } }));
    await call('get', '/api/projects?kpiMonth=2028-01', tenant.workspace, tenant.host).expect(200)
      .expect(({ body }) => expect(body[0].targetTraffic).toBeNull());
    const { body: report } = await call('post', '/api/reports/generate', tenant.workspace, tenant.host)
      .send({ projectId: project.id, month }).expect(201);
    await call('get', '/api/reports/' + report.id, tenant.workspace, tenant.host).expect(200)
      .expect(({ body }) => expect(body.snapshot.metrics).toMatchObject({
        traffic: { fact: 0, plan: 30, pct: 0 }, top10: { fact: null, plan: 10.25, pct: null }, visibilityTop10: 100,
      }));

    await prisma.companyIntegration.create({ data: {
      companyId: tenant.id, serviceType: 'YANDEX_METRIKA', status: 'CONNECTED', config: { account: 'private-placeholder', accessToken: 'private-placeholder' },
    } });
    await call('get', '/api/integrations', tenant.workspace, tenant.host).expect(200).expect(({ body }) => {
      expect(body.find((row: { service: string }) => row.service === 'YANDEX_METRIKA')).toMatchObject({ availability: 'MANUAL_ONLY' });
      expect(JSON.stringify(body)).not.toContain('private-placeholder');
    });
    await call('put', '/api/integrations/YANDEX_METRIKA', tenant.workspace, tenant.host)
      .send({ status: 'CONNECTED', config: { token: 'test-only' } }).expect(400);
  });

  it('publishes immutable report editions with scoped PDFs, revocable links and a durable delivery record', async () => {
    const tenant = await register('publications');
    const foreign = await register('publications-other');
    const project = await prisma.project.create({ data: { name: 'Проект для приёмки', companyId: tenant.id } });
    const { body: report } = await call('post', '/api/reports/generate', tenant.workspace, tenant.host)
      .send({ projectId: project.id, month: '2027-03', summaryText: 'Первая версия. Кириллица читается.' }).expect(201);
    const path = '/api/reports/' + report.id;
    const publish = () => call('post', path + '/publications', tenant.workspace, tenant.host);
    const status = (value: string) => call('put', path + '/status', tenant.workspace, tenant.host).send({ status: value });
    await publish().expect(409);
    await status('ON_REVIEW').expect(200);
    const { body: first } = await publish().expect(201);
    expect(first.version).toBe(1);
    await publish().expect(201).expect(({ body }) => expect(body.id).toBe(first.id));
    const publication = (id: string) => path + '/publications/' + id;
    const { body: link } = await call('post', publication(first.id) + '/links', tenant.workspace, tenant.host).expect(201);
    const token = new URL(link.url).pathname.split('/').at(-1);
    const publicPath = '/api/public/reports/' + token;
    const publicReport = () => call('get', publicPath).expect(200);
    const publicPdf = await call('get', publicPath + '/pdf').expect(200).expect('Content-Type', 'application/pdf');
    expect(publicPdf.body.subarray(0, 5).toString()).toBe('%PDF-');
    await call('get', publication(first.id) + '/pdf', foreign.workspace, foreign.host).expect(404);
    expect((await publicReport()).body).toMatchObject({ version: 1, summaryText: 'Первая версия. Кириллица читается.' });
    await status('DRAFT').expect(200);
    await call('put', path, tenant.workspace, tenant.host).send({ summaryText: 'Вторая редакция' }).expect(200);
    await status('ON_REVIEW').expect(200);
    const { body: second } = await publish().expect(201);
    expect(second.version).toBe(2);
    expect((await publicReport()).body.summaryText).toBe('Первая версия. Кириллица читается.');
    expect((await call('get', publicPath + '/pdf').expect(200)).body).toEqual(publicPdf.body);

    deliverReport.mockResolvedValueOnce({ accepted: false, failureCode: 'SMTP_550' });
    const requestId = randomUUID();
    const send = (channel: string, id: string) => call('post', path + '/send', tenant.workspace, tenant.host)
      .send({ publicationId: first.id, email: 'recipient@example.test', channel, requestId: id });
    const { body: queued } = await send('PDF', requestId).expect(201);
    expect(queued.status).toBe('QUEUED');
    const waitForAttempt = async (id: string, terminal: string) => {
      for (let count = 0; count < 80; count += 1) {
        const attempt = await prisma.reportDeliveryAttempt.findUniqueOrThrow({ where: { id } });
        if (attempt.status === terminal) return attempt;
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      throw new Error('Delivery did not reach expected state ' + terminal);
    };
    expect((await waitForAttempt(queued.id, 'FAILED')).failureCode).toBe('SMTP_550');
    expect(deliverReport).toHaveBeenCalledWith('recipient@example.test', expect.objectContaining({ pdf: publicPdf.body }));
    await send('PDF', requestId).expect(201).expect(({ body }) => expect(body.id).toBe(queued.id));
    deliverReport.mockResolvedValueOnce({ accepted: true });
    const { body: queuedLink } = await send('LINK', randomUUID()).expect(201);
    expect((await waitForAttempt(queuedLink.id, 'ACCEPTED')).publicationId).toBe(first.id);
    await call('delete', publication(first.id) + '/links/' + link.id, tenant.workspace, tenant.host).expect(200);
    await call('get', publicPath).expect(404);
    await call('get', publicPath + '/pdf').expect(404);
    const { body: liveLink } = await call('post', publication(second.id) + '/links', tenant.workspace, tenant.host).expect(201);
    const archivedPath = '/api' + new URL(liveLink.url).pathname;
    await call('get', archivedPath).expect(200);
    await call('delete', '/api/projects/' + project.id, tenant.workspace, tenant.host).expect(200);
    await call('get', archivedPath).expect(404);
    await call('get', archivedPath + '/pdf').expect(404);
    expect(await prisma.reportPublication.count({ where: { reportId: report.id } })).toBe(2);
  });

  it('keeps addressed approvals, shared documents and separate brief revisions inside the client scope', async () => {
    const tenant = await register('client-documents');
    const newClient = (name: string) => call('post', '/api/clients', tenant.workspace, tenant.host)
      .send({ name, contactPerson: 'Контакт', email: email(name) }).expect(201);
    const { body: client } = await newClient('primary-client');
    const { body: other } = await newClient('other-client');
    async function clientSession(clientId: string, label: string) {
      const address = email(label);
      await inviteAndDeliver(tenant, address, 'client', clientId);
      const { body } = await accept(mailbox.get(address)!).expect(201);
      return enter(body.sessionToken, tenant.host);
    }
    const actual = await clientSession(client.id, 'primary-client-user');
    const outsider = await clientSession(other.id, 'other-client-user');
    const staff = (verb: 'get' | 'post' | 'patch' | 'put' | 'delete', path: string) => call(verb, path, tenant.workspace, tenant.host);
    const portal = (verb: 'get' | 'post', path: string, session = actual) => call(verb, path, session, tenant.host);
    const { body: project } = await staff('post', '/api/projects').send({ name: 'Проект клиента', clientId: client.id }).expect(201);
    const { body: report } = await staff('post', '/api/reports/generate').send({ projectId: project.id, month: '2026-12' }).expect(201);
    const reportPath = '/api/reports/' + report.id;
    await staff('put', reportPath + '/status').send({ status: 'ON_REVIEW' }).expect(200);
    const { body: publication } = await staff('post', reportPath + '/publications').expect(201);
    const reply = (session: string, status: string, comment?: string) =>
      portal('post', '/api/portal/publications/' + publication.id + '/respond', session).send({ status, comment });
    await reply(outsider, 'APPROVED').expect(404);
    await reply(actual, 'REJECTED').expect(400);
    await reply(actual, 'REJECTED', 'Уточните метрики').expect(201);
    await reply(actual, 'REJECTED', 'Уточните метрики').expect(201);
    await reply(actual, 'APPROVED').expect(409);
    await portal('get', '/api/portal/publications').expect(200)
      .expect(({ body }) => expect(body[0]).toMatchObject({ id: publication.id, projectId: project.id, clientResponse: 'REJECTED' }));
    expect(await prisma.notification.count({ where: { companyId: tenant.id, userId: tenant.userId, eventKey: 'report:client:' + publication.id } })).toBe(1);
    const { body: task } = await staff('post', '/api/tasks').send({ projectId: project.id, title: 'Результат', assigneeId: tenant.userId }).expect(201);
    const taskTransition = (action: string) => staff('post', '/api/tasks/' + task.id + '/transition').send({ action });
    await taskTransition('start').expect(201);
    const { body: upload } = await staff('post', '/api/files/upload').attach('file', Buffer.from('Клиентский материал'), 'material.txt').expect(201);
    const path = '/api/projects/' + project.id + '/approvals';
    const { body: approval } = await staff('post', path).send({ title: 'Согласуйте результат', taskId: task.id, attachments: [upload.url] }).expect(201);
    await staff('patch', '/api/tasks/' + task.id + '/status').send({ status: 'DONE' }).expect(409);
    await taskTransition('complete').expect(409);
    await staff('post', path + '/' + approval.id + '/ready').expect(409);
    const recipient = await prisma.client.findUniqueOrThrow({ where: { id: client.id }, select: { portalUserId: true } });
    const send = (id = approval.id, recipientUserId = recipient.portalUserId) => staff('post', path + '/' + id + '/send').send({ recipientUserId });
    await send().expect(403);
    await prisma.projectMember.create({ data: { companyId: tenant.id, userId: tenant.userId, projectId: project.id, projectRole: 'PM' } });
    await staff('post', path + '/' + approval.id + '/ready').expect(201);
    await send(approval.id, 'different-recipient').expect(400);
    await send().expect(201);
    await send().expect(201);
    expect((await prisma.task.findUniqueOrThrow({ where: { id: task.id } })).lifecycleStatus).toBe('IN_PROGRESS');
    const { body: managerReview } = await staff('post', path).send({ title: 'Независимый материал', taskId: task.id }).expect(201);
    await staff('post', path + '/' + managerReview.id + '/ready').expect(201);
    await staff('post', path + '/' + managerReview.id + '/decision').send({ status: 'REJECTED' }).expect(400);
    await staff('post', path + '/' + managerReview.id + '/decision').send({ status: 'REJECTED', comment: 'Уточните источник' }).expect(201);
    const { body: managerRevision } = await staff('post', path).send({ title: 'Редакция менеджеру', priorApprovalId: managerReview.id }).expect(201);
    await staff('post', path + '/' + managerRevision.id + '/ready').expect(201);
    await staff('post', path + '/' + managerRevision.id + '/decision').send({ status: 'APPROVED' }).expect(400);
    await staff('post', path + '/' + managerRevision.id + '/decision')
      .send({ status: 'APPROVED', comment: 'Проверено владельцем проекта' }).expect(201);
    const managerEmail = email('approval-manager');
    await inviteAndDeliver(tenant, managerEmail, 'account_manager');
    const managerAccount = (await accept(mailbox.get(managerEmail)!).expect(201)).body as { sessionToken: string };
    const managerSession = await enter(managerAccount.sessionToken, tenant.host);
    const managerProfile = (await call('get', '/api/auth/me', managerSession, tenant.host).expect(200)).body as { id: string };
    await prisma.projectMember.create({ data: {
      companyId: tenant.id, userId: managerProfile.id, projectId: project.id, projectRole: 'PM', isPrimary: true,
    } });
    const otherMaterial = (await staff('post', path).send({ title: 'Материал для отдельного менеджера', taskId: task.id }).expect(201)).body as { id: string };
    const decisionPath = path + '/' + otherMaterial.id + '/decision';
    await staff('post', path + '/' + otherMaterial.id + '/ready').expect(201);
    const decision = { status: 'APPROVED', comment: 'Проверено ответственным менеджером' };
    await staff('post', decisionPath).send(decision).expect(403);
    await call('post', decisionPath, managerSession, tenant.host).send(decision).expect(201);
    expect(await prisma.clientApproval.findUniqueOrThrow({ where: { id: otherMaterial.id } })).toMatchObject({
      respondedById: managerProfile.id, respondedAt: expect.any(Date), clientComment: decision.comment, status: 'APPROVED',
    });
    await taskTransition('submit').expect(201);
    await taskTransition('accept').expect(409);
    const approvals = '/api/portal/approvals';
    const respond = (session: string, status: string) => portal('post', approvals + '/' + approval.id + '/respond', session).send({ status, comment: 'Проверено' });
    await portal('get', approvals).expect(200).expect(({ body }) => expect(body.map((row: { id: string }) => row.id)).toEqual([approval.id]));
    await portal('get', approvals, outsider).expect(200).expect(({ body }) => expect(body).toEqual([]));
    await respond(outsider, 'APPROVED').expect(404);
    await portal('get', '/api/files/' + upload.id).expect(200);
    await portal('get', '/api/files/' + upload.id, outsider).expect(404);
    const replies = await Promise.all([respond(actual, 'APPROVED'), respond(actual, 'REJECTED')]);
    expect(replies.map(row => row.status).sort()).toEqual([201, 409]);
    expect((await prisma.task.findUniqueOrThrow({ where: { id: task.id } })).lifecycleStatus).toBe('ON_REVIEW');
    if (replies[1].status === 201) {
      await taskTransition('accept').expect(409);
      const { body: revision } = await staff('post', path).send({ title: 'Уточнённые материалы', priorApprovalId: approval.id }).expect(201);
      await staff('post', path + '/' + revision.id + '/ready').expect(201);
      await call('post', path + '/' + revision.id + '/send', managerSession, tenant.host)
        .send({ recipientUserId: recipient.portalUserId }).expect(201);
      await portal('post', approvals + '/' + revision.id + '/respond', actual).send({ status: 'APPROVED' }).expect(201);
    }
    await taskTransition('accept').expect(201);

    const { body: docFile } = await staff('post', '/api/files/upload').attach('file', Buffer.from('Публичный документ'), 'document.txt').expect(201);
    const { body: doc } = await staff('post', '/api/clients/' + client.id + '/documents').send({ url: docFile.url,
      originalName: docFile.originalName, size: docFile.size, mimeType: docFile.mimeType,
    }).expect(201);
    const visibility = '/api/clients/' + client.id + '/documents/' + doc.id + '/visibility';
    await portal('get', '/api/files/' + docFile.id).expect(404);
    await staff('patch', visibility).send({ portalVisible: true }).expect(200);
    await portal('get', '/api/files/' + docFile.id).expect(200);
    await staff('patch', visibility).send({ portalVisible: false }).expect(200);
    await portal('get', '/api/files/' + docFile.id).expect(404);

    const { body: template } = await staff('post', '/api/templates/briefs').send({ title: 'Вводные', questions: [
      { fieldType: 'TEXT', question: 'Цель проекта', isRequired: true },
    ] }).expect(201);
    const { body: draft } = await staff('post', '/api/briefs/client/' + client.id).send({ templateId: template.id }).expect(201);
    expect(draft).toMatchObject({ status: 'DRAFT', publicToken: null });
    await staff('put', '/api/templates/briefs/' + template.id).send({ title: 'Другой шаблон', questions: [] }).expect(200);
    const pathBrief = '/api/briefs/' + draft.id;
    const { body: issued } = await staff('post', pathBrief + '/send').expect(201);
    const originalLink = '/api/briefs/public/' + issued.publicToken;
    const { body: replacement } = await staff('post', pathBrief + '/link/replace').expect(201);
    await call('get', originalLink).expect(404);
    const link = '/api/briefs/public/' + replacement.publicToken;
    const { body: questionnaire } = await call('get', link).expect(200);
    expect(questionnaire).toMatchObject({ title: 'Вводные', revision: 1, questions: [{ question: 'Цель проекта' }] });
    deliverBrief.mockResolvedValueOnce({ accepted: true });
    const { body: queued } = await staff('post', pathBrief + '/send-email').send({ requestId: randomUUID() }).expect(201);
    expect(queued.delivery.recipient).toBe(email('primary-client'));
    for (let tries = 0; tries < 60; tries += 1) {
      if ((await prisma.briefDeliveryAttempt.findUniqueOrThrow({ where: { id: queued.delivery.id } })).status === 'ACCEPTED') break;
      await new Promise(resolve => setTimeout(resolve, 30));
    }
    expect((await prisma.briefDeliveryAttempt.findUniqueOrThrow({ where: { id: queued.delivery.id } })).status).toBe('ACCEPTED');
    await call('post', link + '/submit').send({ answers: [{ questionId: 'other-question', textAnswer: 'Чужой ответ' }] }).expect(400);
    await call('post', link + '/submit').send({ answers: [{ questionId: questionnaire.questions[0].id, textAnswer: 'Новая аудитория' }] }).expect(201);
    const { body: reopened } = await staff('post', pathBrief + '/reopen').expect(201);
    expect(reopened).toMatchObject({ revision: 2, status: 'DRAFT', priorBriefId: draft.id });
    await staff('get', pathBrief).expect(200).expect(({ body }) => expect(body.questions[0].textAnswer).toBe('Новая аудитория'));
    await staff('get', '/api/briefs/' + reopened.id).expect(200).expect(({ body }) => expect(body.questions[0].textAnswer).toBe(''));
  });

  it('archives only templates, filters trash for all kinds and preserves existing archived work', async () => {
    const tenant = await register('lifecycle-kind-filters');
    const api = (method: 'get' | 'post', path: string) => call(method, path, tenant.workspace, tenant.host);
    const client = await prisma.client.create({ data: { companyId: tenant.id, name: 'Клиент архива' } });
    const project = await prisma.project.create({ data: { companyId: tenant.id, name: 'Проект архива', clientId: client.id } });
    const path = '/api/projects/' + project.id;
    const roadmap = await api('post', path + '/roadmap').send({}).expect(201);
    const { id: roadmapId } = roadmap.body as { id: string };
    await api('post', path + '/roadmap-items').send({ title: 'Работа карты', newStageTitle: 'Этап карты', planMonth: '2027-02' }).expect(201);
    const task = await api('post', '/api/tasks').send({ projectId: project.id, title: 'Работа плана', planMonth: '2027-02' }).expect(201);
    const report = await api('post', '/api/reports/generate').send({ projectId: project.id, month: '2027-02' }).expect(201);
    const brief = await prisma.clientBrief.create({ data: { clientId: client.id, title: 'Бриф архива', publicToken: randomUUID() } });
    const stage = await prisma.projectRoadmapStage.findFirstOrThrow({ where: { roadmapId } });
    const work = await prisma.projectRoadmapItem.findFirstOrThrow({ where: { stageId: stage.id } });
    const plan = await prisma.projectMonthlyPlan.findFirstOrThrow({ where: { projectId: stage.projectId } });
    const records = { client: client.id, project: project.id, task: (task.body as { id: string }).id, roadmap: roadmapId,
      stage: stage.id, work: work.id, plan: plan.id, report: (report.body as { id: string }).id, brief: brief.id };
    const type = await prisma.projectType.create({ data: { companyId: tenant.id, name: 'Тип' } });
    const roadmapTemplate = await prisma.roadmapTemplate.create({ data: { projectTypeId: type.id, name: 'Карта' } });
    const planTemplate = await prisma.monthlyPlanTemplate.create({ data: { projectTypeId: type.id, name: 'План' } });
    const workflow = await prisma.workflowCategory.create({ data: { companyId: tenant.id, name: 'Процесс', color: 'blue' } });
    const briefTemplate = await prisma.briefTemplate.create({ data: { companyId: tenant.id, title: 'Шаблон брифа' } });
    const templates = { 'project-type': type.id, 'roadmap-template': roadmapTemplate.id, 'plan-template': planTemplate.id,
      'workflow-template': workflow.id, 'brief-template': briefTemplate.id };
    const registry = (kind: string, state: 'archive' | 'trash' | 'legacy') => api('get', `/api/lifecycle?kind=${kind}&state=${state}`).expect(200);
    const change = (kind: string, id: string, operation: string) => api('post', '/api/lifecycle/' + id).send({ kind, operation });
    for (const [kind, id] of Object.entries(templates)) {
      await change(kind, id, 'archive').expect(201);
      expect((await registry(kind, 'archive')).body).toEqual([expect.objectContaining({ id })]);
      await change(kind, id, 'restore').expect(201);
      await change(kind, id, 'trash').expect(201);
      expect((await registry(kind, 'trash')).body).toEqual([expect.objectContaining({ id })]);
      await change(kind, id, 'restore').expect(201);
      expect((await registry(kind, 'trash')).body).toEqual([]);
    }
    for (const [kind, id] of Object.entries(records)) {
      await change(kind, id, 'archive').expect(400);
      await change(kind, id, 'trash').expect(201);
      expect((await registry(kind, 'trash')).body).toEqual([expect.objectContaining({ id })]);
      expect((await registry(kind, 'archive')).body).toEqual([]);
      await change(kind, id, 'restore').expect(201);
      expect((await registry(kind, 'trash')).body).toEqual([]);
    }
    await prisma.clientBrief.update({ where: { id: brief.id }, data: { briefTemplateId: briefTemplate.id } });
    await change('brief-template', briefTemplate.id, 'trash').expect(201);
    await api('post', '/api/lifecycle/' + briefTemplate.id)
      .send({ kind: 'brief-template', operation: 'purge', confirmation: 'DELETE' }).expect(409);
    expect(await prisma.clientBrief.findUniqueOrThrow({ where: { id: brief.id } })).toMatchObject({
      title: 'Бриф архива', briefTemplateId: briefTemplate.id, archivedAt: null, trashedAt: null,
    });
    await change('brief-template', briefTemplate.id, 'restore').expect(201);
    await prisma.project.update({ where: { id: project.id }, data: {
      status: 'ARCHIVED', statusBeforeArchive: 'ACTIVE', archivedAt: new Date('2026-12-01'),
    } });
    expect((await registry('project', 'legacy')).body).toEqual([expect.objectContaining({ id: project.id })]);
    expect((await registry('project', 'trash')).body).toEqual([]);
    await change('project', project.id, 'restore').expect(201);
    expect(await prisma.project.findUniqueOrThrow({ where: { id: project.id } })).toMatchObject({
      status: 'ACTIVE', archivedAt: null, trashedAt: null,
    });
    await prisma.clientBrief.update({ where: { id: brief.id }, data: { archivedAt: new Date('2026-12-01') } });
    expect((await registry('brief', 'archive')).body).toEqual([]);
    expect((await registry('brief', 'legacy')).body).toEqual([expect.objectContaining({ id: brief.id })]);
    expect((await registry('brief', 'trash')).body).toEqual([]);
    await change('brief', brief.id, 'restore').expect(201);
    expect((await registry('brief', 'legacy')).body).toEqual([]);
    await change('roadmap-template', roadmapTemplate.id, 'archive').expect(201);
    await api('post', path + '/roadmap').send({ templateId: roadmapTemplate.id, replace: true }).expect(404);
    await change('workflow-template', workflow.id, 'trash').expect(201);
    await api('post', '/api/tasks').send({ projectId: project.id, title: 'Скрытый процесс', categoryId: workflow.id }).expect(404);
    expect(await prisma.projectRoadmapItem.count({ where: { id: work.id } })).toBe(1);
    expect(await prisma.activityLog.count({ where: { companyId: tenant.id, action: 'lifecycle.restore' } })).toBe(22);
  });

  it('restores records without duplicating them, enforces active quota and retains expired trash without changing its type', async () => {
    const tenant = await register('record-lifecycle');
    await prisma.subscription.update({ where: { companyId: tenant.id }, data: { maxProjects: 1 } });
    const api = (method: 'get' | 'post' | 'delete', path: string) => call(method, path, tenant.workspace, tenant.host);
    const create = (name: string) => api('post', '/api/projects').send({ name }).expect(201);
    const { body: project } = await create('История проекта');
    const { body: task } = await api('post', '/api/tasks').send({ projectId: project.id, title: 'Работа', assigneeId: tenant.userId }).expect(201);
    await api('post', '/api/tasks/' + task.id + '/time').send({ hours: 1, requestId: randomUUID() }).expect(201);
    const change = (kind: string, id: string, operation: string, confirmation?: string) => api('post', '/api/lifecycle/' + id)
      .send({ kind, operation, confirmation });
    await change('project', project.id, 'trash').expect(201);
    await api('get', '/api/projects').expect(200).expect(({ body }) => expect(body).toEqual([]));
    const { body: replacement } = await create('Другой проект');
    await change('project', project.id, 'restore').expect(403);
    await api('delete', '/api/projects/' + replacement.id).expect(200);
    await change('project', project.id, 'restore').expect(201);
    await api('get', '/api/tasks/' + task.id).expect(200).expect(({ body }) => expect(body.actualHours).toBe(1));
    await api('delete', '/api/tasks/' + task.id).expect(200);
    await change('task', task.id, 'purge', 'DELETE').expect(409);
    await prisma.task.update({ where: { id: task.id }, data: { trashedAt: new Date(Date.now() - 31 * 86_400_000) } });
    await api('get', '/api/lifecycle?kind=task&state=trash').expect(200)
      .expect(({ body }) => expect(body).toEqual([expect.objectContaining({ id: task.id })]));
    const retained = await prisma.task.findUniqueOrThrow({ where: { id: task.id } });
    expect(retained.archivedAt).toBeNull();
    expect(retained.trashedAt).toBeInstanceOf(Date);
    await change('task', task.id, 'restore').expect(409);
    expect(await prisma.taskTimeLog.count({ where: { taskId: task.id } })).toBe(1);

    const empty = await prisma.project.create({ data: { companyId: tenant.id, name: 'Пустой проект', status: 'ON_HOLD' } });
    await change('project', empty.id, 'trash').expect(201);
    await change('project', empty.id, 'purge').expect(400);
    await change('project', empty.id, 'purge', 'DELETE').expect(201);
    expect(await prisma.project.count({ where: { id: empty.id } })).toBe(0);

    const company = await prisma.company.findUniqueOrThrow({ where: { id: tenant.id } });
    await api('post', '/api/lifecycle/company/archive').send({ name: 'Другая компания' }).expect(400);
    await api('post', '/api/lifecycle/company/archive').send({ name: company.name }).expect(201);
    await api('get', '/api/auth/me').expect(401);
    expect((await prisma.workspaceSlug.findUniqueOrThrow({ where: { slug: tenant.slug } })).companyId).toBe(tenant.id);
    expect(await prisma.taskTimeLog.count({ where: { taskId: task.id } })).toBe(1);
  });

  it('keeps concurrent chats unique and removes message text, previews, notifications and attachment access', async () => {
    const tenant = await register('chat-operations');
    const address = email('chat-peer');
    await inviteAndDeliver(tenant, address, 'seo_specialist');
    const { body: joined } = await accept(mailbox.get(address)!).expect(201);
    const session = await enter(joined.sessionToken, tenant.host);
    const { body: peer } = await call('get', '/api/auth/me', session, tenant.host).expect(200);
    const open = (token: string, targetUserId: string) =>
      call('post', '/api/chat/rooms/direct', token, tenant.host).send({ targetUserId }).expect(201);
    const [left, right] = await Promise.all([open(tenant.workspace, peer.id), open(session, tenant.userId)]);
    expect(left.body.id).toBe(right.body.id);
    const path = '/api/chat/rooms/' + left.body.id + '/messages';
    const { body: file } = await call('post', '/api/files/upload', tenant.workspace, tenant.host)
      .attach('file', Buffer.from('private chat attachment'), 'chat-attachment.txt').expect(201);
    const requestId = randomUUID();
    const text = 'Внутреннее сообщение для удаления';
    const send = () => call('post', path, tenant.workspace, tenant.host).send({ text, requestId, attachments: [{ url: file.url, name: 'chat-attachment.txt' }] }).expect(201);
    const [first, retry] = await Promise.all([send(), send()]);
    expect(first.body.id).toBe(retry.body.id);
    const target = path + '/' + first.body.id;
    await call('get', '/api/chat/unread-count', session, tenant.host).expect(200).expect({ unreadCount: 1 });
    await call('get', '/api/files/' + file.id, session, tenant.host).expect(200);
    await call('delete', target, session, tenant.host).expect(403);
    await call('delete', target, b.workspace, b.host).expect(404);
    await call('delete', target, tenant.workspace, tenant.host).expect(200);
    await call('delete', target, tenant.workspace, tenant.host).expect(200);
    await call('get', '/api/chat/unread-count', session, tenant.host).expect(200).expect({ unreadCount: 0 });
    await call('get', path, session, tenant.host).expect(200).expect(({ body }) => {
      expect(body.messages).toHaveLength(1);
      expect(body.messages[0]).toMatchObject({ text: 'Сообщение удалено', attachments: [] });
      expect(body.room.lastMessage.preview).toBe('Сообщение удалено');
      expect(JSON.stringify(body)).not.toContain(text);
    });
    await call('get', '/api/files/' + file.id, session, tenant.host).expect(404);
    await call('get', '/api/notifications', session, tenant.host).expect(200).expect(({ body }) => expect(body.items).toEqual([]));
    expect(await prisma.chatMessage.findUnique({ where: { id: first.body.id } })).toMatchObject({ text, deletedById: tenant.userId });
  });

  it('projects scheduled work and due reports into calendar and invalidates obsolete reminders', async () => {
    const tenant = await register('work-calendar');
    const staff = (method: Parameters<typeof call>[0], path: string) => call(method, path, tenant.workspace, tenant.host);
    const now = new Date();
    const before = new Date(now.getTime() - 3600000).toISOString();
    const due = new Date(now.getTime() + 7200000).toISOString();
    const next = new Date(now.getTime() + 10800000).toISOString();
    const until = new Date(now.getTime() + 86400000).toISOString();
    const { body: project } = await staff('post', '/api/projects').send({ name: 'Календарь работ' }).expect(201);
    const { body: task } = await staff('post', '/api/tasks')
      .send({ projectId: project.id, title: 'Работа по сроку', assigneeId: tenant.userId, deadline: due }).expect(201);
    const { body: report } = await staff('post', '/api/reports/generate').send({ projectId: project.id, month: '2026-12' }).expect(201);
    await staff('put', '/api/reports/' + report.id).send({ dueAt: '2026-12-13T15:30:00' }).expect(400);
    await staff('put', '/api/reports/' + report.id).send({ dueAt: due }).expect(200);
    const eventData = { title: 'Обсуждение работы', description: 'Повестка', kind: 'MEETING', startsAt: due, durationMin: 25,
      remindAt: before, projectId: project.id };
    const { body: event } = await staff('post', '/api/calendar/events').send(eventData).expect(201);
    const query = '/api/calendar?from=' + encodeURIComponent(before) + '&to=' + encodeURIComponent(until);
    await staff('get', query).expect(200).expect(({ body }) => {
      expect(body.events).toEqual(expect.arrayContaining([
        expect.objectContaining({ id: task.id, startsAt: due, kind: 'TASK' }),
        expect.objectContaining({ id: report.id, startsAt: due, kind: 'REPORT' }),
        expect.objectContaining({ id: event.id, startsAt: due, kind: 'MEETING', editable: true }),
      ]));
    });
    await call('get', query + '&projectId=' + project.id, b.workspace, b.host).expect(404);
    await call('put', '/api/calendar/events/' + event.id, b.workspace, b.host).send(eventData).expect(404);
    const reminders = app.get(WorkRemindersService);
    await Promise.all([reminders.run(now), reminders.run(now)]);
    const oldEvent = `task:deadline:soon:${task.id}:${due}`;
    expect(await prisma.notification.count({ where: { companyId: tenant.id, eventKey: oldEvent } })).toBe(1);
    const old = await prisma.notification.findFirstOrThrow({ where: { companyId: tenant.id, eventKey: oldEvent } });
    await staff('put', '/api/tasks/' + task.id).send({ deadline: next }).expect(200);
    await staff('delete', '/api/calendar/events/' + event.id).expect(200);
    await staff('get', query).expect(200).expect(({ body }) => {
      expect(body.events.some((row: { id: string }) => row.id === event.id)).toBe(false);
      expect(body.events.find((row: { id: string }) => row.id === task.id).startsAt).toBe(next);
    });
    await staff('put', '/api/notifications/' + old.id + '/read').expect(404);
    await staff('put', '/api/notifications/settings').send({ disabled: ['deadlines'] }).expect(200);
    await reminders.run(now);
    expect(await prisma.notification.count({ where: { companyId: tenant.id, eventKey: `task:deadline:soon:${task.id}:${next}` } })).toBe(0);
    const settings = { widgets: ['events', 'activeProjects'], month: '2026-12', projectId: project.id, scope: 'all' };
    await staff('put', '/api/dashboard/settings').send(settings).expect(200);
    await staff('get', '/api/dashboard').expect(200).expect(({ body }) => {
      expect(body.widgets.map((widget: { key: string }) => widget.key)).toEqual(settings.widgets);
      expect(body.settings.projectId).toBe(project.id);
    });
    await call('get', '/api/dashboard', b.workspace, b.host).expect(200)
      .expect(({ body }) => expect(body.settings.projectId).toBe(''));
  });

  it('retains registry settings by user and workspace and validates columns, filters and reset', async () => {
    const tenant = await register('saved-views');
    const other = await register('saved-views-other');
    await inviteAndDeliver(other, tenant.email, 'seo_specialist');
    await accept(mailbox.get(tenant.email)!, tenant.global).expect(201);
    const secondSession = await enter(tenant.global, other.host);
    const endpoint = '/api/preferences/registry/';
    const settings = {
      columns: ['select', 'name', 'deadline', 'project'], widths: { name: 240, deadline: 140 },
      sort: { key: 'deadline', direction: 'asc' }, mode: 'list', pageSize: 20,
      filters: { focus: 'exec', flag: 'overdue' }, presets: [{ name: 'Срочные', filters: { flag: 'overdue' } }],
    };
    await call('put', endpoint + 'tasks', tenant.workspace, tenant.host).send(settings).expect(200);
    const newSession = await enter(tenant.global, tenant.host);
    await call('get', endpoint + 'tasks', newSession, tenant.host).expect(200)
      .expect(({ body }) => expect(body.settings).toEqual(settings));
    await call('get', endpoint + 'tasks', secondSession, other.host).expect(200)
      .expect(({ body }) => expect(body.settings).toEqual({}));
    const { body: otherProject } = await call('post', '/api/projects', other.workspace, other.host).send({ name: 'Другой контур' }).expect(201);
    await call('put', endpoint + 'tasks', newSession, tenant.host).send({ filters: { projectId: otherProject.id } }).expect(400);
    await call('put', endpoint + 'tasks', newSession, tenant.host).send({ filters: { token: 'example' } }).expect(400);
    await call('put', endpoint + 'tasks', newSession, tenant.host).send({ widths: { name: 2000 } }).expect(400);
    await call('put', endpoint + 'projects', secondSession, other.host).send({ columns: ['name', 'fee'] }).expect(400);
    await call('get', endpoint + 'projects', secondSession, other.host).expect(200).expect(({ body }) => expect(body.columns).not.toContain('fee'));
    await call('get', endpoint + 'dashboard', newSession, tenant.host).expect(404);
    await call('delete', endpoint + 'tasks', newSession, tenant.host).expect(200);
    await call('get', endpoint + 'tasks', newSession, tenant.host).expect(200).expect(({ body }) => expect(body.settings).toEqual({}));
  });

  it('enforces corporate and object scope across all seven roles', async () => {
    const tenant = await register('stage-seven-matrix');
    const foreign = await register('stage-seven-matrix-foreign');
    const owner = (method: Parameters<typeof call>[0], path: string) => call(method, path, tenant.workspace, tenant.host);
    const { body: client } = await owner('post', '/api/clients')
      .send({ name: 'Карточка приёмки', contactPerson: 'Контакт', email: email('matrix-card') }).expect(201);
    const { body: project } = await owner('post', '/api/projects')
      .send({ name: 'Объект матрицы', clientId: client.id }).expect(201);
    const { body: hidden } = await owner('post', '/api/projects').send({ name: 'Другой проект' }).expect(201);
    const { body: task } = await owner('post', '/api/tasks').send({ title: 'Задача матрицы', projectId: project.id }).expect(201);
    const path = '/api/projects/' + project.id;
    const outsiderProject = (await call('post', '/api/projects', foreign.workspace, foreign.host).send({ name: 'Чужая компания' }).expect(201)).body.id;
    const contexts: Record<string, { token: string; userId: string }> = { owner: { token: tenant.workspace, userId: tenant.userId } };
    for (const role of ['seo_head', 'mgr_head', 'seo_specialist', 'account_manager', 'contractor', 'client'] as const) {
      const address = email('matrix-' + role.replace('_', '-'));
      await inviteAndDeliver(
        tenant,
        address,
        role,
        role === 'client' ? (client as { id: string }).id : undefined,
      );
      const { body } = await accept(mailbox.get(address)!).expect(201);
      const token = await enter(body.sessionToken, tenant.host);
      const profile = (await call('get', '/api/auth/me', token, tenant.host).expect(200)).body;
      expect(profile.role).toBe(role);
      contexts[role] = { token, userId: profile.id };
    }
    await owner('post', path + '/members').send({ userId: contexts.seo_specialist.userId, projectRole: 'GUEST' }).expect(201);
    await owner('post', path + '/members').send({ userId: contexts.account_manager.userId, projectRole: 'PM' }).expect(201);
    await owner('put', '/api/tasks/' + task.id).send({ assigneeId: contexts.contractor.userId }).expect(200);
    for (const [role, { token }] of Object.entries(contexts)) {
      const get = (target: string) => call('get', target, token, tenant.host);
      const staff = !['contractor', 'client'].includes(role);
      const lead = ['owner', 'seo_head', 'mgr_head'].includes(role);
      await get(path).expect(staff ? 200 : 403);
      await get('/api/projects/' + hidden.id).expect(lead ? 200 : staff ? 404 : 403);
      await get('/api/projects/' + outsiderProject).expect(staff ? 404 : 403);
      await get('/api/dashboard').expect(role === 'client' ? 403 : 200);
      await get('/api/portal').expect(role === 'client' ? 200 : 403);
      await get('/api/tasks/' + task.id).expect(staff ? 200 : 403);
      await get('/api/chat/rooms').expect(staff ? 200 : 403);
    }
    const guest = contexts.seo_specialist.token;
    await call('put', path, guest, tenant.host).send({ name: 'Гостевое изменение' }).expect(404);
    await call('post', '/api/tasks', guest, tenant.host).send({ title: 'Гостевая задача', projectId: project.id }).expect(404);
    await call('post', '/api/tasks/' + task.id + '/comments', guest, tenant.host).send({ text: 'Гостевой комментарий' }).expect(403);
    await owner('put', '/api/dashboard/settings').send({ widgets: ['teamLoad'], team: 'seo' }).expect(200);
    await owner('get', '/api/dashboard').expect(200).expect(({ body }) => {
      const team = body.widgets[0].items.map((entry: { id: string }) => entry.id).sort();
      expect(team).toEqual([contexts.seo_head.userId, contexts.seo_specialist.userId].sort());
    });
    await owner('put', '/api/dashboard/settings').send({ widgets: ['activeProjects'], projectId: outsiderProject }).expect(404);
    await call('put', '/api/dashboard/settings', guest, tenant.host).send({ widgets: ['myTasks'], team: 'managers' }).expect(404);
    await call('get', '/api/tasks/assigned/' + task.id, contexts.contractor.token, tenant.host).expect(200);
    await owner('put', '/api/tasks/' + task.id).send({ assigneeId: null }).expect(200);
    await call('get', '/api/tasks/assigned/' + task.id, contexts.contractor.token, tenant.host).expect(404);
  });

  it('keeps the internal plan unlimited and session lifetimes independent', async () => {
    delete process.env.CRM_DEPLOYMENT;
    process.env.CRM_REGISTRATION_PLAN = 'internal-test';
    const address = email('misconfigured');
    await begin(address, slug('misconfigured')).expect(201);
    await finish(mailbox.get(address)!).expect(500);
    expect(await prisma.user.count({ where: { email: address } })).toBe(0);
    process.env.CRM_DEPLOYMENT = 'isolated-test';
    try {
      const internal = await register('internal');
      await call('get', '/api/billing/current', internal.workspace, internal.host).expect(200).expect(({ body }) =>
        expect(body).toMatchObject({ planCode: 'internal-test', maxProjects: null, maxMembers: null,
          expiresAt: null, daysLeft: null, entitlements: ['ai', 'integrations'] }));
      const globalRow = await prisma.globalSession.findUniqueOrThrow({ where: { digest: digest(internal.global) } });
      expect(globalRow.expiresAt.getTime() - globalRow.createdAt.getTime()).toBe(7 * 24 * 60 * 60 * 1000);
      await prisma.workspaceSession.update({ where: { digest: digest(internal.workspace) }, data: { seenAt: new Date(0) } });
      await call('get', '/api/auth/me', internal.workspace, internal.host).expect(401);
      await call('get', '/api/auth/me', internal.global).expect(200);
      await prisma.subscription.update({ where: { companyId: internal.id }, data: {
        startsAt: new Date('2025-01-01'), expiresAt: new Date('2025-01-02'), maxProjects: 0, maxMembers: 0,
        pricingPlanVersionId: null,
      } });
      const fresh = await enter(internal.global, internal.host);
      await call('get', '/api/billing/current', fresh, internal.host).expect(200).expect(({ body }) =>
        expect(body).toMatchObject({ status: 'EXPIRED', maxProjects: 0, maxMembers: 0 }));
      expect(await prisma.subscriptionPeriod.count({ where: { subscription: { companyId: internal.id } } })).toBe(2);
    } finally { process.env.CRM_REGISTRATION_PLAN = 'trial'; }
  });

  it('keeps new Internal Test companies empty after registration and re-entry', async () => {
    process.env.CRM_REGISTRATION_PLAN = 'internal-test';
    try {
      const first = await register('clean-first');
      const second = await register('clean-second');
      expect(first.id).not.toBe(second.id);
      expect(first.userId).not.toBe(second.userId);

      for (const tenant of [first, second]) {
        const device = (await call('post', '/api/auth/login')
          .send({ email: tenant.email, password: pass }).expect(201)).body.sessionToken;
        const reopened = await enter(device, tenant.host);
        expect((await call('get', '/api/auth/me', reopened, tenant.host).expect(200)).body)
          .toMatchObject({ id: tenant.userId, companyId: tenant.id, role: 'owner' });
        const other = tenant === first ? second : first;
        await call('get', '/api/auth/me', reopened, other.host).expect(401);

        const companyId = tenant.id;
        const company = await prisma.company.findUniqueOrThrow({
          where: { id: companyId },
          include: { workspaceSlug: true, members: true, subscription: true, _count: true },
        });
        expect(company.workspaceSlug?.slug).toBe(tenant.slug);
        expect(company.members).toMatchObject([{ userId: tenant.userId, role: 'owner' }]);
        expect(company.subscription).toMatchObject({ maxProjects: null, maxMembers: null, expiresAt: null });
        const { members, ...userObjects } = company._count;
        expect(members).toBe(1);
        for (const [model, count] of Object.entries(userObjects)) {
          expect({ model, count }).toEqual({ model, count: 0 });
        }
        expect(await prisma.task.count({ where: { companyId } })).toBe(0);
        expect(await prisma.projectExpense.count({ where: { companyId } })).toBe(0);
        expect(await prisma.roadmapTemplate.count({ where: { projectType: { companyId } } })).toBe(0);
        expect(await prisma.monthlyPlanTemplate.count({ where: { projectType: { companyId } } })).toBe(0);
      }
    } finally {
      process.env.CRM_REGISTRATION_PLAN = 'trial';
    }
  });

  it('keeps global identity independent of memberships and revokes only the current device on logout', async () => {
    const device = (await call('post', '/api/auth/login').send({ email: a.email, password: pass }).expect(201)).body.sessionToken;
    expect((await call('get', '/api/auth/sessions', device).expect(200)).body.length).toBeGreaterThanOrEqual(2);
    await call('post', '/api/auth/logout', a.workspace, a.host).expect(201);
    await call('get', '/api/auth/me', a.global).expect(401);
    await call('get', '/api/auth/me', sharedInB, b.host).expect(401);
    await call('get', '/api/auth/me', device).expect(200);
    const emptyAddress = email('without-membership');
    const existing = await prisma.user.findUniqueOrThrow({ where: { id: a.userId } });
    await prisma.user.create({ data: { email: emptyAddress, passwordHash: existing.passwordHash, firstName: 'No', lastName: 'Workspace' } });
    const emptyGlobal = (await call('post', '/api/auth/login').send({ email: emptyAddress, password: pass }).expect(201)).body.sessionToken;
    await call('get', '/api/auth/workspaces', emptyGlobal).expect(200).expect([]);
  });

  it('updates global profile, confirms an email change and resets password with neutral recovery responses', async () => {
    const device = (await call('post', '/api/auth/login').send({ email: b.email, password: pass }).expect(201)).body.sessionToken;
    await call('put', '/api/auth/profile', device).send({ firstName: 'Глобальное имя' }).expect(200);
    await call('put', '/api/auth/profile', device).send({ role: 'owner', plan: 'internal-test' }).expect(400);
    const replacement = email('updated-email');
    await call('post', '/api/auth/email-change', device).send({ email: replacement, currentPassword: pass }).expect(201);
    await call('post', '/api/auth/email-confirm', device).send({ token: mailbox.get(replacement) }).expect(201);
    await call('get', '/api/auth/me', device).expect(401);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: b.userId } })).companyCreatedAt).toBeTruthy();
    const account = (await call('post', '/api/auth/login').send({ email: replacement, password: pass }).expect(201)).body.sessionToken;

    const response = await call('post', '/api/auth/forgot-password').send({ email: replacement }).expect(201);
    const other = await call('post', '/api/auth/forgot-password').send({ email: email('nobody') }).expect(201);
    expect(response.body).toEqual(other.body);
    const stale = mailbox.get(replacement)!;
    smtpWorks = false;
    try {
      const failure = await call('post', '/api/auth/forgot-password').send({ email: replacement }).expect(201);
      expect(failure.body).toEqual(other.body);
      expect(mailbox.get(replacement)).toBe(stale);
    } finally { smtpWorks = true; }
    await call('post', '/api/auth/reset-password').send({ token: stale, password: pass }).expect(400);
    await call('post', '/api/auth/forgot-password').send({ email: replacement }).expect(201);
    const expiring = mailbox.get(replacement)!;
    await prisma.accountEmailToken.update({ where: { digest: digest(expiring) }, data: { expiresAt: new Date(0) } });
    await call('post', '/api/auth/reset-password').send({ token: expiring, password: pass }).expect(400);
    await call('post', '/api/auth/forgot-password').send({ email: replacement }).expect(201);
    const latest = mailbox.get(replacement)!;
    await call('post', '/api/auth/reset-password').send({ token: latest, password: pass + '-reset' }).expect(201);
    await call('post', '/api/auth/reset-password').send({ token: latest, password: pass }).expect(400);
    await call('get', '/api/auth/me', account).expect(401);
    await call('post', '/api/auth/login').send({ email: replacement, password: pass + '-reset' }).expect(201);
  });
});
