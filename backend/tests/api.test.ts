import { execSync } from 'child_process';
import fs from 'fs';
import http from 'http';
import net from 'net';
import path from 'path';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import type { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import dotenv from 'dotenv';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import type { NotificationHub } from '../src/ws/notificationHub';

interface WsNotificationFrame {
  event: string;
  data: {
    id: string;
    type: 'CREATE' | 'UPDATE' | 'EXPORT_PDF' | 'DELETE';
    resumeId: string | null;
    message: string;
    isRead: boolean;
    createdAt: string;
  };
}

const BACKEND_ROOT = path.resolve(__dirname, '..');

function resolveCandidateDatabaseUrl(): string {
  if (process.env.DATABASE_URL && process.env.DATABASE_URL.trim().length > 0) {
    return process.env.DATABASE_URL.trim();
  }

  const candidateEnvPaths = [
    path.resolve(BACKEND_ROOT, '.env'),
    path.resolve(BACKEND_ROOT, '../.env'),
  ];

  for (const envPath of candidateEnvPaths) {
    if (fs.existsSync(envPath)) {
      const parsed = dotenv.parse(fs.readFileSync(envPath, 'utf8'));
      if (parsed.DATABASE_URL && parsed.DATABASE_URL.trim().length > 0) {
        return parsed.DATABASE_URL.trim();
      }
    }
  }

  return 'postgresql://postgres:postgres@127.0.0.1:5432/resume_builder?schema=public';
}

function checkTcpReachable(host: string, port: number, timeoutMs = 600): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port });
    let settled = false;

    const finish = (reachable: boolean) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(reachable);
    };

    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
  });
}

function getEphemeralPort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      if (!addr || typeof addr === 'string') {
        srv.close(() => reject(new Error('Failed to allocate ephemeral TCP port')));
        return;
      }
      const { port } = addr;
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

function openWebSocket(url: string): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const onError = (err: Error) => {
      ws.off('open', onOpen);
      reject(err);
    };
    const onOpen = () => {
      ws.off('error', onError);
      resolve(ws);
    };
    ws.once('error', onError);
    ws.once('open', onOpen);
  });
}

function waitForNextWsMessage(ws: WebSocket, timeoutMs = 5000): Promise<WsNotificationFrame> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      ws.off('message', onMessage);
      reject(new Error(`Timed out waiting for WebSocket notification after ${timeoutMs}ms`));
    }, timeoutMs);

    const onMessage = (raw: WebSocket.RawData) => {
      clearTimeout(timer);
      try {
        resolve(JSON.parse(raw.toString()) as WsNotificationFrame);
      } catch (err) {
        reject(err);
      }
    };

    ws.once('message', onMessage);
  });
}

describe('Resume Builder Fullstack API & WebSocket Integration Tests', () => {
  let httpServer: http.Server;
  let baseWsUrl: string;
  let prismaClient: PrismaClient;
  let hub: NotificationHub;

  let pgliteDb: PGlite | null = null;
  let pgliteServer: PGLiteSocketServer | null = null;
  const createdUserEmails: string[] = [];

  const testRunTag = `qa-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const userAEmail = `${testRunTag}-alice@example.com`;
  const userBEmail = `${testRunTag}-bob@example.com`;
  const userAPassword = 'StrongPassword123!';
  const userBPassword = 'AnotherPassword456!';

  let userAId = '';
  let userAToken = '';
  let userBId = '';
  let userBToken = '';

  let primaryResumeId = '';
  let secondResumeId = '';
  let publicResumeId = '';

  beforeAll(async () => {
    if (!process.env.JWT_SECRET) {
      process.env.JWT_SECRET = 'integration-test-jwt-secret-key-min-32-chars';
    }

    const candidateUrl = resolveCandidateDatabaseUrl();
    let isLivePostgresReachable = false;
    try {
      const parsed = new URL(candidateUrl);
      const host = parsed.hostname || '127.0.0.1';
      const port = Number(parsed.port || 5432);
      isLivePostgresReachable = await checkTcpReachable(host, port);
    } catch {
      isLivePostgresReachable = false;
    }

    if (isLivePostgresReachable) {
      process.env.DATABASE_URL = candidateUrl;
      execSync('npx prisma db push --skip-generate', {
        cwd: BACKEND_ROOT,
        stdio: 'pipe',
        env: process.env,
      });
    } else {
      pgliteDb = new PGlite();
      await pgliteDb.waitReady;

      const schemaSql = execSync(
        'npx prisma migrate diff --from-empty --to-schema-datamodel prisma/schema.prisma --script',
        {
          cwd: BACKEND_ROOT,
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'pipe'],
        }
      );
      await pgliteDb.exec(schemaSql);

      const pgPort = await getEphemeralPort();
      pgliteServer = new PGLiteSocketServer({
        db: pgliteDb,
        host: '127.0.0.1',
        port: pgPort,
        maxConnections: 10,
      });
      await pgliteServer.start();

      process.env.DATABASE_URL = `postgresql://postgres:postgres@127.0.0.1:${pgPort}/postgres?sslmode=disable&connection_limit=5`;
    }

    const [{ createApp }, { prisma }, { notificationHub }] = await Promise.all([
      import('../src/app'),
      import('../src/db/prisma'),
      import('../src/ws/notificationHub'),
    ]);

    prismaClient = prisma;
    hub = notificationHub;
    await prismaClient.$connect();

    const app = createApp();
    httpServer = http.createServer(app);
    hub.attach(httpServer);

    await new Promise<void>((resolve) => {
      httpServer.listen(0, '127.0.0.1', () => resolve());
    });

    const address = httpServer.address();
    if (!address || typeof address === 'string') {
      throw new Error('Failed to resolve test HTTP server address');
    }
    baseWsUrl = `ws://127.0.0.1:${address.port}`;
  }, 30_000);

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    try {
      if (prismaClient && createdUserEmails.length > 0) {
        await prismaClient.user.deleteMany({
          where: { email: { in: createdUserEmails } },
        });
      }
    } finally {
      if (hub) {
        await hub.close();
      }
      if (httpServer) {
        await new Promise<void>((resolve) => httpServer.close(() => resolve()));
      }
      if (prismaClient) {
        await prismaClient.$disconnect();
      }
      if (pgliteServer) {
        await pgliteServer.stop();
      }
      if (pgliteDb) {
        await pgliteDb.close();
      }
    }
  }, 15_000);

  describe('1. Healthcheck', () => {
    it('GET /api/health returns 200 and database: "connected"', async () => {
      const res = await request(httpServer).get('/api/health');
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        status: 'ok',
        database: 'connected',
      });
      expect(typeof res.body.timestamp).toBe('string');
      expect(Number.isNaN(Date.parse(res.body.timestamp))).toBe(false);
    });
  });

  describe('2. Authentication & Password Hashing', () => {
    it('POST /api/auth/register creates user with bcryptjs hash in DB, returns 201 + JWT + UserDTO without passwordHash', async () => {
      createdUserEmails.push(userAEmail, userBEmail);

      const resA = await request(httpServer)
        .post('/api/auth/register')
        .send({
          email: `  ${userAEmail.toUpperCase()} `,
          password: userAPassword,
          name: 'Алиса Смирнова',
        });

      expect(resA.status).toBe(201);
      expect(typeof resA.body.token).toBe('string');
      expect(resA.body.token.length).toBeGreaterThan(20);
      expect(resA.body.user).toMatchObject({
        email: userAEmail,
        name: 'Алиса Смирнова',
      });
      expect(resA.body.user.passwordHash).toBeUndefined();
      expect(resA.body.user.password).toBeUndefined();

      userAId = resA.body.user.id;
      userAToken = resA.body.token;

      // Verify genuine PostgreSQL row has bcryptjs hash ($2a$/$2b$), NOT plaintext
      const dbUser = await prismaClient.user.findUnique({
        where: { id: userAId },
      });
      expect(dbUser).not.toBeNull();
      expect(dbUser!.email).toBe(userAEmail);
      expect(dbUser!.passwordHash).not.toBe(userAPassword);
      expect(dbUser!.passwordHash).toMatch(/^\$2[aby]\$\d{2}\$/);
      expect(await bcrypt.compare(userAPassword, dbUser!.passwordHash)).toBe(true);

      // Register second user B for ownership & isolation tests
      const resB = await request(httpServer)
        .post('/api/auth/register')
        .send({
          email: userBEmail,
          password: userBPassword,
          name: 'Боб Кузнецов',
        });

      expect(resB.status).toBe(201);
      userBId = resB.body.user.id;
      userBToken = resB.body.token;
    });

    it('POST /api/auth/register returns 409 CONFLICT on duplicate email', async () => {
      const res = await request(httpServer)
        .post('/api/auth/register')
        .send({
          email: userAEmail,
          password: userAPassword,
          name: 'Duplicate',
        });

      expect(res.status).toBe(409);
      expect(res.body).toMatchObject({
        code: 'CONFLICT',
      });
    });

    it('POST /api/auth/login returns 200 with JWT for valid credentials and 401 for wrong password', async () => {
      const okRes = await request(httpServer)
        .post('/api/auth/login')
        .send({
          email: userAEmail,
          password: userAPassword,
        });

      expect(okRes.status).toBe(200);
      expect(typeof okRes.body.token).toBe('string');
      expect(okRes.body.user).toMatchObject({
        id: userAId,
        email: userAEmail,
      });
      expect(okRes.body.user.passwordHash).toBeUndefined();

      const badRes = await request(httpServer)
        .post('/api/auth/login')
        .send({
          email: userAEmail,
          password: 'WrongPassword999!',
        });

      expect(badRes.status).toBe(401);
      expect(badRes.body).toMatchObject({
        code: 'UNAUTHORIZED',
      });
    });

    it('GET /api/auth/me returns 200 with valid Bearer token and 401 without/invalid token', async () => {
      const validRes = await request(httpServer)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${userAToken}`);

      expect(validRes.status).toBe(200);
      expect(validRes.body.user).toMatchObject({
        id: userAId,
        email: userAEmail,
        name: 'Алиса Смирнова',
      });
      expect(validRes.body.user.passwordHash).toBeUndefined();

      const noAuthRes = await request(httpServer).get('/api/auth/me');
      expect(noAuthRes.status).toBe(401);
      expect(noAuthRes.body).toMatchObject({ code: 'UNAUTHORIZED' });

      const badAuthRes = await request(httpServer)
        .get('/api/auth/me')
        .set('Authorization', 'Bearer invalid.jwt.token');
      expect(badAuthRes.status).toBe(401);
      expect(badAuthRes.body).toMatchObject({ code: 'UNAUTHORIZED' });
    });
  });

  describe('3. Zod Request Validation (400 Bad Request)', () => {
    it('rejects invalid email and short password on POST /api/auth/register with VALIDATION_ERROR and details', async () => {
      const res = await request(httpServer)
        .post('/api/auth/register')
        .send({
          email: 'not-an-email',
          password: '123',
        });

      expect(res.status).toBe(400);
      expect(res.body.code).toBe('VALIDATION_ERROR');
      expect(Array.isArray(res.body.details)).toBe(true);
      expect(res.body.details.length).toBeGreaterThanOrEqual(2);
      const fields = res.body.details.map((d: { field: string }) => d.field);
      expect(fields).toContain('email');
      expect(fields).toContain('password');
    });

    it('rejects missing required fields on POST /api/resumes with VALIDATION_ERROR and details', async () => {
      const res = await request(httpServer)
        .post('/api/resumes')
        .set('Authorization', `Bearer ${userAToken}`)
        .send({
          summary: 'Only summary provided without required fields',
        });

      expect(res.status).toBe(400);
      expect(res.body.code).toBe('VALIDATION_ERROR');
      expect(Array.isArray(res.body.details)).toBe(true);
      const fields = res.body.details.map((d: { field: string }) => d.field);
      expect(fields).toEqual(expect.arrayContaining(['title', 'fullName', 'position']));
    });

    it('rejects invalid UUID params and invalid query parameters with 400 VALIDATION_ERROR', async () => {
      const badUuidRes = await request(httpServer)
        .get('/api/resumes/not-a-valid-uuid')
        .set('Authorization', `Bearer ${userAToken}`);
      expect(badUuidRes.status).toBe(400);
      expect(badUuidRes.body.code).toBe('VALIDATION_ERROR');

      const badSortRes = await request(httpServer)
        .get('/api/resumes?sortBy=invalidColumn&order=sideways')
        .set('Authorization', `Bearer ${userAToken}`);
      expect(badSortRes.status).toBe(400);
      expect(badSortRes.body.code).toBe('VALIDATION_ERROR');
    });
  });

  describe('4. Resume CRUD, Partial Update, Ownership, Public View, Search & Sorting', () => {
    it('POST /api/resumes persists JSONB and TEXT[] fields in PostgreSQL and returns 201 ResumeDTO', async () => {
      const payload = {
        title: 'Backend TypeScript Developer',
        fullName: 'Алиса Смирнова',
        position: 'Senior Node.js Engineer',
        summary: 'Проектирование распределённых REST и WebSocket сервисов.',
        contacts: {
          email: 'alice@dev.by',
          phone: '+375291112233',
          location: 'Минск',
          github: 'https://github.com/alice-dev',
          telegram: '@alice_dev',
        },
        skills: ['TypeScript', 'Node.js', 'PostgreSQL', 'Prisma', 'Docker'],
        experience: [
          {
            id: 'exp-1',
            company: 'TechBel',
            position: 'Backend Engineer',
            startDate: '2022-03',
            endDate: null,
            current: true,
            description: 'Разработка высоконагруженного API на Express и PostgreSQL.',
          },
        ],
        education: [
          {
            id: 'edu-1',
            institution: 'БГУИР',
            degree: 'Бакалавр',
            fieldOfStudy: 'ПОИТ',
            startDate: '2019-09',
            endDate: '2023-06',
          },
        ],
        projects: [
          {
            id: 'proj-1',
            name: 'resume-builder',
            description: 'Конструктор резюме с PDF и WebSocket',
            url: 'https://github.com/alice-dev/resume-builder',
            technologies: ['TypeScript', 'React', 'PostgreSQL'],
            stars: 24,
          },
        ],
        isPublic: false,
      };

      const res = await request(httpServer)
        .post('/api/resumes')
        .set('Authorization', `Bearer ${userAToken}`)
        .send(payload);

      expect(res.status).toBe(201);
      expect(res.body.resume).toMatchObject({
        userId: userAId,
        title: payload.title,
        fullName: payload.fullName,
        position: payload.position,
        summary: payload.summary,
        contacts: payload.contacts,
        skills: payload.skills,
        experience: payload.experience,
        education: payload.education,
        projects: payload.projects,
        isPublic: false,
      });

      primaryResumeId = res.body.resume.id;

      // Verify persistence directly in PostgreSQL
      const dbResume = await prismaClient.resume.findUnique({
        where: { id: primaryResumeId },
      });
      expect(dbResume).not.toBeNull();
      expect(dbResume!.skills).toEqual(payload.skills);
      expect(dbResume!.contacts).toEqual(payload.contacts);
    });

    it('PUT /api/resumes/:id partial update preserves untouched fields (Guardrail #1)', async () => {
      const res = await request(httpServer)
        .put(`/api/resumes/${primaryResumeId}`)
        .set('Authorization', `Bearer ${userAToken}`)
        .send({
          title: 'Lead Node.js & PostgreSQL Architect',
        });

      expect(res.status).toBe(200);
      expect(res.body.resume.title).toBe('Lead Node.js & PostgreSQL Architect');
      // Untouched fields MUST remain intact
      expect(res.body.resume.fullName).toBe('Алиса Смирнова');
      expect(res.body.resume.position).toBe('Senior Node.js Engineer');
      expect(res.body.resume.summary).toBe(
        'Проектирование распределённых REST и WebSocket сервисов.'
      );
      expect(res.body.resume.skills).toEqual([
        'TypeScript',
        'Node.js',
        'PostgreSQL',
        'Prisma',
        'Docker',
      ]);
      expect(res.body.resume.experience).toHaveLength(1);
      expect(res.body.resume.education).toHaveLength(1);
      expect(res.body.resume.projects).toHaveLength(1);
      expect(res.body.resume.isPublic).toBe(false);
    });

    it('enforces ownership (403 for other user) and public visibility (404 when private, 200 when isPublic: true)', async () => {
      // User B cannot GET, PUT, or DELETE User A's private resume
      const getOther = await request(httpServer)
        .get(`/api/resumes/${primaryResumeId}`)
        .set('Authorization', `Bearer ${userBToken}`);
      expect(getOther.status).toBe(403);
      expect(getOther.body.code).toBe('FORBIDDEN');

      const putOther = await request(httpServer)
        .put(`/api/resumes/${primaryResumeId}`)
        .set('Authorization', `Bearer ${userBToken}`)
        .send({ title: 'Hacked Title' });
      expect(putOther.status).toBe(403);
      expect(putOther.body.code).toBe('FORBIDDEN');

      const delOther = await request(httpServer)
        .delete(`/api/resumes/${primaryResumeId}`)
        .set('Authorization', `Bearer ${userBToken}`);
      expect(delOther.status).toBe(403);
      expect(delOther.body.code).toBe('FORBIDDEN');

      // Anonymous GET on private resume -> 401 on /api/resumes/:id and 404 on /api/public/resumes/:id
      const anonPrivate = await request(httpServer).get(`/api/resumes/${primaryResumeId}`);
      expect(anonPrivate.status).toBe(401);

      const publicPrivate = await request(httpServer).get(
        `/api/public/resumes/${primaryResumeId}`
      );
      expect(publicPrivate.status).toBe(404);
      expect(publicPrivate.body.code).toBe('NOT_FOUND');

      // Create a public resume and verify public access works while write access stays forbidden for B
      const pubCreate = await request(httpServer)
        .post('/api/resumes')
        .set('Authorization', `Bearer ${userAToken}`)
        .send({
          title: 'Alpha Frontend Engineer',
          fullName: 'Борис Волков',
          position: 'React Developer',
          skills: ['React', 'Vite', 'Tailwind'],
          isPublic: true,
        });
      expect(pubCreate.status).toBe(201);
      publicResumeId = pubCreate.body.resume.id;

      const publicEndpointRes = await request(httpServer).get(
        `/api/public/resumes/${publicResumeId}`
      );
      expect(publicEndpointRes.status).toBe(200);
      expect(publicEndpointRes.body.resume.id).toBe(publicResumeId);

      const anonGetPublic = await request(httpServer).get(
        `/api/resumes/${publicResumeId}`
      );
      expect(anonGetPublic.status).toBe(200);
      expect(anonGetPublic.body.resume.isPublic).toBe(true);

      const putPublicByB = await request(httpServer)
        .put(`/api/resumes/${publicResumeId}`)
        .set('Authorization', `Bearer ${userBToken}`)
        .send({ title: 'Unauthorized Edit' });
      expect(putPublicByB.status).toBe(403);
    });

    it('GET /api/resumes supports keyword search and sortBy/order (asc & desc)', async () => {
      const thirdCreate = await request(httpServer)
        .post('/api/resumes')
        .set('Authorization', `Bearer ${userAToken}`)
        .send({
          title: 'Zeta DevOps Specialist',
          fullName: 'Виктор Морозов',
          position: 'SRE / Kubernetes Engineer',
          summary: 'Автоматизация CI/CD и мониторинга.',
          skills: ['Kubernetes', 'Terraform', 'Go'],
          isPublic: false,
        });
      expect(thirdCreate.status).toBe(201);
      secondResumeId = thirdCreate.body.resume.id;

      // Search by skill ("kubernetes", case-insensitive)
      const searchSkill = await request(httpServer)
        .get('/api/resumes?search=kubernetes')
        .set('Authorization', `Bearer ${userAToken}`);
      expect(searchSkill.status).toBe(200);
      expect(searchSkill.body.total).toBe(1);
      expect(searchSkill.body.resumes[0].id).toBe(secondResumeId);

      // Search by Cyrillic summary/fullName ("волков")
      const searchCyrillic = await request(httpServer)
        .get('/api/resumes')
        .query({ search: 'волков' })
        .set('Authorization', `Bearer ${userAToken}`);
      expect(searchCyrillic.status).toBe(200);
      expect(searchCyrillic.body.total).toBe(1);
      expect(searchCyrillic.body.resumes[0].id).toBe(publicResumeId);

      // Sort by title ASC -> Alpha..., Lead..., Zeta...
      const sortAsc = await request(httpServer)
        .get('/api/resumes?sortBy=title&order=asc')
        .set('Authorization', `Bearer ${userAToken}`);
      expect(sortAsc.status).toBe(200);
      const titlesAsc = sortAsc.body.resumes.map((r: { title: string }) => r.title);
      expect(titlesAsc).toEqual([
        'Alpha Frontend Engineer',
        'Lead Node.js & PostgreSQL Architect',
        'Zeta DevOps Specialist',
      ]);

      // Sort by title DESC -> Zeta..., Lead..., Alpha...
      const sortDesc = await request(httpServer)
        .get('/api/resumes?sortBy=title&order=desc')
        .set('Authorization', `Bearer ${userAToken}`);
      expect(sortDesc.status).toBe(200);
      const titlesDesc = sortDesc.body.resumes.map((r: { title: string }) => r.title);
      expect(titlesDesc).toEqual([
        'Zeta DevOps Specialist',
        'Lead Node.js & PostgreSQL Architect',
        'Alpha Frontend Engineer',
      ]);

      // User B sees 0 resumes of User A
      const userBList = await request(httpServer)
        .get('/api/resumes')
        .set('Authorization', `Bearer ${userBToken}`);
      expect(userBList.status).toBe(200);
      expect(userBList.body.total).toBe(0);
      expect(userBList.body.resumes).toEqual([]);
    });

    it('DELETE /api/resumes/:id removes resume and sets resumeId to null on existing notifications (ON DELETE SET NULL)', async () => {
      // Ensure there is at least one notification referencing secondResumeId before deletion
      const beforeNotifications = await prismaClient.notification.findMany({
        where: { userId: userAId, resumeId: secondResumeId },
      });
      expect(beforeNotifications.length).toBeGreaterThanOrEqual(1);
      const existingNotifId = beforeNotifications[0].id;

      const delRes = await request(httpServer)
        .delete(`/api/resumes/${secondResumeId}`)
        .set('Authorization', `Bearer ${userAToken}`);

      expect(delRes.status).toBe(200);
      expect(delRes.body).toMatchObject({
        message: 'Resume deleted successfully',
        id: secondResumeId,
      });

      const afterGet = await request(httpServer)
        .get(`/api/resumes/${secondResumeId}`)
        .set('Authorization', `Bearer ${userAToken}`);
      expect(afterGet.status).toBe(404);

      // Existing notification MUST remain with resumeId = null (ON DELETE SET NULL)
      const preservedNotif = await prismaClient.notification.findUnique({
        where: { id: existingNotifId },
      });
      expect(preservedNotif).not.toBeNull();
      expect(preservedNotif!.resumeId).toBeNull();
    });
  });

  describe('5. PDF Export', () => {
    it('GET /api/resumes/:id/export-pdf returns 200 application/pdf with valid %PDF-1. binary buffer for Cyrillic + Latin resume', async () => {
      const res = await request(httpServer)
        .get(`/api/resumes/${primaryResumeId}/export-pdf`)
        .set('Authorization', `Bearer ${userAToken}`)
        .buffer(true)
        .parse((response, callback) => {
          const chunks: Buffer[] = [];
          response.on('data', (chunk: Buffer) => chunks.push(chunk));
          response.on('end', () => callback(null, Buffer.concat(chunks)));
        });

      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toContain('application/pdf');
      expect(res.headers['content-disposition']).toContain(
        `attachment; filename="resume-${primaryResumeId}.pdf"`
      );

      const pdfBuffer = res.body as Buffer;
      expect(Buffer.isBuffer(pdfBuffer)).toBe(true);
      expect(pdfBuffer.length).toBeGreaterThan(2000);
      expect(pdfBuffer.subarray(0, 7).toString('ascii')).toMatch(/^%PDF-1\./);
    });

    it('enforces PDF access control (401 anonymous private, 200 anonymous public)', async () => {
      const privRes = await request(httpServer).get(
        `/api/resumes/${primaryResumeId}/export-pdf`
      );
      expect(privRes.status).toBe(401);

      const pubRes = await request(httpServer).get(
        `/api/resumes/${publicResumeId}/export-pdf`
      );
      expect(pubRes.status).toBe(200);
      expect(pubRes.headers['content-type']).toContain('application/pdf');
    });
  });

  describe('6. GitHub Integration (GET /api/integrations/github/:username)', () => {
    it('returns 200 with extracted profile, skills, and projects when GitHub API responds', async () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch');
      fetchSpy
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              login: 'octocat',
              name: 'The Octocat',
              bio: 'Open source contributor',
              avatar_url: 'https://avatars.githubusercontent.com/u/583231?v=4',
              location: 'Minsk, Belarus',
              blog: 'https://github.blog',
              html_url: 'https://github.com/octocat',
            }),
            { status: 200 }
          )
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify([
              {
                name: 'resume-builder',
                description: 'Fullstack TypeScript Resume Builder',
                html_url: 'https://github.com/octocat/resume-builder',
                language: 'TypeScript',
                topics: ['react', 'postgresql', 'express'],
                stargazers_count: 120,
                fork: false,
              },
              {
                name: 'api-gateway',
                description: null,
                html_url: 'https://github.com/octocat/api-gateway',
                language: 'TypeScript',
                topics: ['docker'],
                stargazers_count: 15,
                fork: false,
              },
            ]),
            { status: 200 }
          )
        );

      const res = await request(httpServer)
        .get('/api/integrations/github/octocat')
        .set('Authorization', `Bearer ${userAToken}`);

      expect(res.status).toBe(200);
      expect(res.body.profile).toEqual({
        username: 'octocat',
        fullName: 'The Octocat',
        bio: 'Open source contributor',
        avatarUrl: 'https://avatars.githubusercontent.com/u/583231?v=4',
        location: 'Minsk, Belarus',
        blog: 'https://github.blog',
        profileUrl: 'https://github.com/octocat',
      });
      expect(res.body.skills[0]).toBe('TypeScript');
      expect(res.body.skills).toEqual(
        expect.arrayContaining(['TypeScript', 'react', 'postgresql', 'express', 'docker'])
      );
      expect(res.body.projects).toHaveLength(2);
      expect(res.body.projects[0]).toMatchObject({
        name: 'resume-builder',
        stars: 120,
      });
      expect(res.body.projects[1].description).toBeUndefined();
    });

    it('returns 404 NOT_FOUND when GitHub user does not exist', async () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch');
      fetchSpy
        .mockResolvedValueOnce(new Response(JSON.stringify({ message: 'Not Found' }), { status: 404 }))
        .mockResolvedValueOnce(new Response(JSON.stringify({ message: 'Not Found' }), { status: 404 }));

      const res = await request(httpServer)
        .get('/api/integrations/github/nonexistent-user-404')
        .set('Authorization', `Bearer ${userAToken}`);

      expect(res.status).toBe(404);
      expect(res.body).toMatchObject({
        code: 'NOT_FOUND',
      });
    });

    it('returns 400 VALIDATION_ERROR for invalid GitHub username format and 401 without auth', async () => {
      const noAuth = await request(httpServer).get('/api/integrations/github/octocat');
      expect(noAuth.status).toBe(401);

      const badUsername = await request(httpServer)
        .get('/api/integrations/github/-invalid--username-')
        .set('Authorization', `Bearer ${userAToken}`);

      expect(badUsername.status).toBe(400);
      expect(badUsername.body).toMatchObject({
        code: 'VALIDATION_ERROR',
      });
    });
  });

  describe('7. Real-Time WebSocket Notification Delivery & Notifications API', () => {
    it('closes WebSocket connection with 4001 Unauthorized on invalid JWT', async () => {
      const closed = await new Promise<{ code: number; reason: string }>((resolve) => {
        const ws = new WebSocket(`${baseWsUrl}/ws/notifications/bad.invalid.jwt`);
        ws.on('close', (code, reason) => {
          resolve({ code, reason: reason.toString() });
        });
      });

      expect(closed.code).toBe(4001);
      expect(closed.reason).toBe('Unauthorized');
    });

    it('delivers real-time JSON notifications over WS /ws/notifications/:token on CREATE, UPDATE, EXPORT_PDF, DELETE and isolates per user', async () => {
      const wsA = await openWebSocket(`${baseWsUrl}/ws/notifications/${userAToken}`);
      const wsB = await openWebSocket(`${baseWsUrl}/ws?token=${userBToken}`);

      let userBReceivedCount = 0;
      wsB.on('message', () => {
        userBReceivedCount += 1;
      });

      try {
        // 1) CREATE via HTTP POST /api/resumes
        const createMsgPromise = waitForNextWsMessage(wsA);
        const createRes = await request(httpServer)
          .post('/api/resumes')
          .set('Authorization', `Bearer ${userAToken}`)
          .send({
            title: 'WS Realtime Resume',
            fullName: 'Алиса Смирнова',
            position: 'WebSocket Engineer',
            skills: ['TypeScript', 'WebSocket'],
          });
        expect(createRes.status).toBe(201);
        const wsResumeId = createRes.body.resume.id as string;

        const createFrame = await createMsgPromise;
        expect(createFrame.event).toBe('notification');
        expect(createFrame.data).toMatchObject({
          type: 'CREATE',
          resumeId: wsResumeId,
          isRead: false,
        });
        expect(createFrame.data.message).toContain('WS Realtime Resume');
        expect(typeof createFrame.data.id).toBe('string');
        expect(typeof createFrame.data.createdAt).toBe('string');

        // 2) UPDATE via HTTP PUT /api/resumes/:id
        const updateMsgPromise = waitForNextWsMessage(wsA);
        const updateRes = await request(httpServer)
          .put(`/api/resumes/${wsResumeId}`)
          .set('Authorization', `Bearer ${userAToken}`)
          .send({ title: 'WS Realtime Resume v2' });
        expect(updateRes.status).toBe(200);

        const updateFrame = await updateMsgPromise;
        expect(updateFrame.event).toBe('notification');
        expect(updateFrame.data).toMatchObject({
          type: 'UPDATE',
          resumeId: wsResumeId,
          isRead: false,
        });
        expect(updateFrame.data.message).toContain('WS Realtime Resume v2');

        // 3) EXPORT_PDF via HTTP GET /api/resumes/:id/export-pdf
        const pdfMsgPromise = waitForNextWsMessage(wsA);
        const pdfRes = await request(httpServer)
          .get(`/api/resumes/${wsResumeId}/export-pdf`)
          .set('Authorization', `Bearer ${userAToken}`);
        expect(pdfRes.status).toBe(200);

        const pdfFrame = await pdfMsgPromise;
        expect(pdfFrame.event).toBe('notification');
        expect(pdfFrame.data).toMatchObject({
          type: 'EXPORT_PDF',
          resumeId: wsResumeId,
          isRead: false,
        });

        // 4) DELETE via HTTP DELETE /api/resumes/:id
        const deleteMsgPromise = waitForNextWsMessage(wsA);
        const deleteRes = await request(httpServer)
          .delete(`/api/resumes/${wsResumeId}`)
          .set('Authorization', `Bearer ${userAToken}`);
        expect(deleteRes.status).toBe(200);

        const deleteFrame = await deleteMsgPromise;
        expect(deleteFrame.event).toBe('notification');
        expect(deleteFrame.data).toMatchObject({
          type: 'DELETE',
          resumeId: null,
          isRead: false,
        });

        // Ensure User B never received User A's notifications
        await new Promise((r) => setTimeout(r, 50));
        expect(userBReceivedCount).toBe(0);
      } finally {
        wsA.close();
        wsB.close();
      }
    });

    it('GET /api/notifications and PATCH /api/notifications/:id/read persist and mark read in DB', async () => {
      const listRes = await request(httpServer)
        .get('/api/notifications?limit=20&unreadOnly=true')
        .set('Authorization', `Bearer ${userAToken}`);

      expect(listRes.status).toBe(200);
      expect(Array.isArray(listRes.body.notifications)).toBe(true);
      expect(listRes.body.notifications.length).toBeGreaterThanOrEqual(4);
      expect(listRes.body.unreadCount).toBe(listRes.body.notifications.length);

      const targetId = listRes.body.notifications[0].id as string;
      const initialUnread = listRes.body.unreadCount as number;

      // User B cannot mark User A's notification read
      const forbiddenRead = await request(httpServer)
        .patch(`/api/notifications/${targetId}/read`)
        .set('Authorization', `Bearer ${userBToken}`);
      expect(forbiddenRead.status).toBe(403);
      expect(forbiddenRead.body.code).toBe('FORBIDDEN');

      // User A marks one notification read
      const markOne = await request(httpServer)
        .patch(`/api/notifications/${targetId}/read`)
        .set('Authorization', `Bearer ${userAToken}`);
      expect(markOne.status).toBe(200);
      expect(markOne.body.notification).toMatchObject({
        id: targetId,
        isRead: true,
      });

      const dbNotif = await prismaClient.notification.findUnique({
        where: { id: targetId },
      });
      expect(dbNotif).not.toBeNull();
      expect(dbNotif!.isRead).toBe(true);

      // Verify unreadCount decremented by 1
      const afterOneList = await request(httpServer)
        .get('/api/notifications?unreadOnly=true')
        .set('Authorization', `Bearer ${userAToken}`);
      expect(afterOneList.status).toBe(200);
      expect(afterOneList.body.unreadCount).toBe(initialUnread - 1);

      // Mark remaining notifications read via read-all
      const markAll = await request(httpServer)
        .patch('/api/notifications/read-all')
        .set('Authorization', `Bearer ${userAToken}`);
      expect(markAll.status).toBe(200);
      expect(markAll.body.updatedCount).toBe(initialUnread - 1);

      const finalUnread = await request(httpServer)
        .get('/api/notifications?unreadOnly=true')
        .set('Authorization', `Bearer ${userAToken}`);
      expect(finalUnread.status).toBe(200);
      expect(finalUnread.body.unreadCount).toBe(0);
      expect(finalUnread.body.notifications).toEqual([]);
    });
  });
});
