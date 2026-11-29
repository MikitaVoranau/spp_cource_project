import http from 'http';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import jwt from 'jsonwebtoken';
import WebSocket from 'ws';
import { env } from '../src/config/env';
import { fetchGitHubProfileAndRepos } from '../src/services/githubService';
import { generateResumePdfBuffer } from '../src/services/pdfService';
import { ResumeDTO } from '../src/types/dto';
import { registerSchema } from '../src/validators/auth.validator';
import {
  createResumeSchema,
  updateResumeSchema,
} from '../src/validators/resume.validator';
import { NotificationHub } from '../src/ws/notificationHub';

describe('Backend Unit & Guardrail Verification', () => {
  it('Guardrail #1: updateResumeSchema does not inject .default() on omitted keys', () => {
    const partial = updateResumeSchema.parse({ title: 'Updated Title' });
    expect(partial).toEqual({ title: 'Updated Title' });
    expect('summary' in partial).toBe(false);
    expect('skills' in partial).toBe(false);
    expect('contacts' in partial).toBe(false);
    expect('isPublic' in partial).toBe(false);

    const created = createResumeSchema.parse({
      title: 'Backend Engineer',
      fullName: 'Иван Иванов',
      position: 'Node.js Developer',
    });
    expect(created.summary).toBe('');
    expect(created.skills).toEqual([]);
    expect(created.contacts).toEqual({});
    expect(created.isPublic).toBe(false);
  });

  it('Guardrail #2: normalizes empty strings in optional fields to undefined/null', () => {
    const reg = registerSchema.parse({
      email: '  Test@Example.COM ',
      password: 'Password123',
      name: '',
    });
    expect(reg.email).toBe('test@example.com');
    expect(reg.name).toBeUndefined();

    const resume = createResumeSchema.parse({
      title: 'Fullstack Dev',
      fullName: 'Мария Петрова',
      position: 'TypeScript Engineer',
      contacts: {
        email: '',
        phone: '  ',
        github: '',
        telegram: '@maria_dev',
      },
      experience: [
        {
          company: 'BSUIR Lab',
          position: 'Developer',
          startDate: '2024-01',
          endDate: '',
          current: true,
          description: '',
        },
      ],
      projects: [
        {
          name: 'resume-app',
          description: '',
          url: '',
          technologies: ['TypeScript', '  ', 'React'],
        },
      ],
    });

    expect(resume.contacts.email).toBeUndefined();
    expect(resume.contacts.phone).toBeUndefined();
    expect(resume.contacts.github).toBeUndefined();
    expect(resume.contacts.telegram).toBe('@maria_dev');
    expect(resume.experience[0].endDate).toBeNull();
    expect(resume.experience[0].description).toBeUndefined();
    expect(resume.projects[0].url).toBeUndefined();
    expect(resume.projects[0].technologies).toEqual(['TypeScript', 'React']);
  });

  it('Guardrail #3 & #4: GitHub service normalizes null descriptions and maps 404/429/502 cleanly', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    fetchSpy
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            login: 'octocat',
            name: 'The Octocat',
            bio: null,
            avatar_url: 'https://avatars.githubusercontent.com/u/583231?v=4',
            location: 'Minsk',
            blog: '',
            html_url: 'https://github.com/octocat',
          }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify([
            {
              name: 'repo-one',
              description: null,
              html_url: 'https://github.com/octocat/repo-one',
              language: 'TypeScript',
              topics: ['express', ''],
              stargazers_count: 10,
              fork: false,
            },
          ]),
          { status: 200 }
        )
      );

    const data = await fetchGitHubProfileAndRepos('octocat');
    expect(data.profile.blog).toBeNull();
    expect(data.skills).toEqual(['TypeScript', 'express']);
    expect(data.projects[0].description).toBeUndefined();
    expect(data.projects[0].technologies).toEqual(['TypeScript', 'express']);

    // 404 -> code: NOT_FOUND
    fetchSpy
      .mockResolvedValueOnce(new Response('{}', { status: 404 }))
      .mockResolvedValueOnce(new Response('{}', { status: 404 }));
    await expect(fetchGitHubProfileAndRepos('unknown-user-xyz')).rejects.toMatchObject({
      statusCode: 404,
      code: 'NOT_FOUND',
    });

    // 403/429 -> code: GITHUB_RATE_LIMIT
    fetchSpy
      .mockResolvedValueOnce(new Response('{}', { status: 403 }))
      .mockResolvedValueOnce(new Response('{}', { status: 403 }));
    await expect(fetchGitHubProfileAndRepos('octocat')).rejects.toMatchObject({
      statusCode: 429,
      code: 'GITHUB_RATE_LIMIT',
    });

    fetchSpy.mockRestore();
  });

  it('Guardrail #5: generates valid Cyrillic PDF buffer using bundled fonts', async () => {
    const sampleResume: ResumeDTO = {
      id: '550e8400-e29b-41d4-a716-446655440000',
      userId: '550e8400-e29b-41d4-a716-446655440001',
      title: 'Backend разработчик',
      fullName: 'Иван Петрович Сидоров',
      position: 'Senior TypeScript / Node.js Engineer',
      summary: 'Разработка высоконагруженных REST API и WebSocket сервисов на PostgreSQL.',
      contacts: {
        email: 'ivan@example.com',
        phone: '+375291234567',
        location: 'Минск',
        github: 'https://github.com/ivan-dev',
      },
      skills: ['TypeScript', 'Node.js', 'PostgreSQL', 'Prisma', 'Docker'],
      experience: [
        {
          company: 'ТехКорп',
          position: 'Ведущий разработчик',
          startDate: '2022-03',
          endDate: null,
          current: true,
          description: 'Проектирование архитектуры и интеграция внешних API.',
        },
      ],
      education: [
        {
          institution: 'БГУИР',
          degree: 'Инженер-программист',
          fieldOfStudy: 'ПОИТ',
          startDate: '2018-09',
          endDate: '2022-06',
        },
      ],
      projects: [
        {
          name: 'resume-builder',
          description: 'Конструктор резюме с экспортом PDF',
          url: 'https://github.com/ivan-dev/resume-builder',
          technologies: ['TypeScript', 'Express'],
          stars: 42,
        },
      ],
      isPublic: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const pdf = await generateResumePdfBuffer(sampleResume);
    expect(Buffer.isBuffer(pdf)).toBe(true);
    expect(pdf.subarray(0, 5).toString('ascii')).toBe('%PDF-');
    expect(pdf.length).toBeGreaterThan(2000);
  });

  it('Guardrail #6: omits PDF /URI link annotations for non-http(s) project URLs', async () => {
    const resumeWithUnsafeUrls: ResumeDTO = {
      id: '550e8400-e29b-41d4-a716-446655440002',
      userId: '550e8400-e29b-41d4-a716-446655440003',
      title: 'Security Test Resume',
      fullName: 'Тест Безопасности',
      position: 'Security Engineer',
      summary: '',
      contacts: {},
      skills: [],
      experience: [],
      education: [],
      projects: [
        {
          name: 'Unsafe',
          url: 'javascript:alert(1)',
        },
        {
          name: 'UnsafeData',
          url: '  data:text/html,<script>alert(1)</script> ',
        },
        {
          name: 'SafeRepo',
          url: '  https://github.com/ivan-dev/safe-repo  ',
        },
      ],
      isPublic: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const pdf = await generateResumePdfBuffer(resumeWithUnsafeUrls);
    expect(Buffer.isBuffer(pdf)).toBe(true);
    expect(pdf.subarray(0, 5).toString('ascii')).toBe('%PDF-');

    const pdfContent = pdf.toString('latin1');
    expect(pdfContent).not.toContain('/URI (javascript:');
    expect(pdfContent).not.toMatch(/\/URI\s*\(\s*(?:javascript|data):/i);
    expect(pdfContent).toContain('/URI (https://github.com/ivan-dev/safe-repo)');
  });

  describe('NotificationHub WebSocket paths, auth, and broadcast', () => {
    let server: http.Server;
    let hub: NotificationHub;
    let baseWsUrl: string;

    beforeAll(async () => {
      hub = new NotificationHub();
      server = http.createServer();
      hub.attach(server);
      await new Promise<void>((resolve) => {
        server.listen(0, '127.0.0.1', () => resolve());
      });
      const address = server.address();
      if (!address || typeof address === 'string') {
        throw new Error('Failed to bind test HTTP server');
      }
      baseWsUrl = `ws://127.0.0.1:${address.port}`;
    });

    afterAll(async () => {
      await hub.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    });

    it('closes with 4001 Unauthorized on invalid JWT', async () => {
      const result = await new Promise<{ code: number; reason: string }>((resolve) => {
        const ws = new WebSocket(`${baseWsUrl}/ws/notifications/invalid.token.here`);
        ws.on('close', (code, reason) => {
          resolve({ code, reason: reason.toString() });
        });
      });

      expect(result.code).toBe(4001);
      expect(result.reason).toBe('Unauthorized');
    });

    it('supports both canonical /ws/notifications/:token and /ws?token= alias', async () => {
      const userId = '550e8400-e29b-41d4-a716-446655440099';
      const token = jwt.sign({ userId, email: 'ws@example.com' }, env.jwtSecret);

      const ws1 = new WebSocket(`${baseWsUrl}/ws/notifications/${token}`);
      const ws2 = new WebSocket(`${baseWsUrl}/ws?token=${token}`);

      await Promise.all([
        new Promise<void>((resolve, reject) => {
          ws1.once('open', () => resolve());
          ws1.once('error', reject);
        }),
        new Promise<void>((resolve, reject) => {
          ws2.once('open', () => resolve());
          ws2.once('error', reject);
        }),
      ]);

      const msg1Promise = new Promise<string>((resolve) => {
        ws1.once('message', (data) => resolve(data.toString()));
      });
      const msg2Promise = new Promise<string>((resolve) => {
        ws2.once('message', (data) => resolve(data.toString()));
      });

      hub.sendNotification(userId, {
        id: '11111111-1111-4111-8111-111111111111',
        type: 'CREATE',
        resumeId: '22222222-2222-4222-8222-222222222222',
        message: 'Создано резюме «Test»',
        isRead: false,
        createdAt: new Date().toISOString(),
      });

      const [m1, m2] = await Promise.all([msg1Promise, msg2Promise]);
      expect(JSON.parse(m1)).toMatchObject({
        event: 'notification',
        data: { type: 'CREATE', message: 'Создано резюме «Test»' },
      });
      expect(JSON.parse(m2)).toMatchObject({
        event: 'notification',
        data: { type: 'CREATE', message: 'Создано резюме «Test»' },
      });

      ws1.close();
      ws2.close();
    });
  });
});
