# Технический отчёт по серверной части (Backend)

**Проект:** Веб-приложение для создания и редактирования резюме (Resume Builder)  
**Стек серверной части:** Node.js 20, TypeScript 5.7, Express 4, PostgreSQL 16, Prisma ORM 5, WebSocket (`ws` 8), Zod 3, `bcryptjs`, `jsonwebtoken`, PDFKit 0.15, Vitest + Supertest + PGlite, Docker  
**Единый контракт API и БД:** `docs/API_CONTRACT.md`

---

## 1. Назначение и архитектура серверной части

Серверная часть (`backend/`) обеспечивает хранение и управление данными пользователей, резюме и уведомлений в PostgreSQL, аутентификацию на основе JWT, строгую валидацию входных данных, генерацию PDF-документов с поддержкой кириллицы, интеграцию с внешним REST API GitHub и рассылку уведомлений в реальном времени по протоколу WebSocket.

### 1.1 Многослойная архитектура модулей

Код серверной части организован по слоям с чётким разделением ответственности (`backend/src/`):

| Слой / каталог | Файлы | Назначение |
|---|---|---|
| **Конфигурация** | `src/config/env.ts` | Поиск и загрузка `.env` из нескольких кандидатных путей (`backend/.env`, `../.env` и др.), экспорт типизированного объекта `env` (порт, `DATABASE_URL`, `JWT_SECRET`, `JWT_EXPIRES_IN`, `CORS_ORIGIN`, `GITHUB_TOKEN`). |
| **Слой БД** | `src/db/prisma.ts` | Инициализация синглтона `PrismaClient` с кешированием в `globalThis.__prisma` вне продакшн-среды для предотвращения утечки соединений при hot-reload. |
| **Типы и контракты** | `src/types/dto.ts`, `src/types/express.d.ts` | Строгие TypeScript-интерфейсы DTO (`UserDTO`, `ResumeDTO`, `NotificationDTO`, `GitHubImportResponse`, `ApiErrorResponse`, `JwtPayload`) и расширение `Express.Request` свойством `user?: UserDTO`. |
| **Утилиты** | `src/utils/AppError.ts`, `src/utils/mappers.ts` | Класс операционных ошибок `AppError(statusCode, code, message, details?)` и функции-мапперы моделей Prisma в безопасные DTO (`toUserDTO`, `toResumeDTO`, `toNotificationDTO`). |
| **Middleware** | `src/middleware/auth.ts`, `src/middleware/errorHandler.ts` | Проверка Bearer JWT (`requireAuth`, `optionalAuth`), обработка 404 (`notFoundHandler`) и централизованный обработчик ошибок (`errorHandler`). |
| **Валидация (Zod)** | `src/validators/common.ts`, `auth.validator.ts`, `resume.validator.ts`, `integration.validator.ts`, `notification.validator.ts` | Декларативные схемы валидации тела запросов, query-параметров и параметров маршрута (UUID v4, GitHub username). |
| **Бизнес-логика (Services)** | `src/services/authService.ts`, `resumeService.ts`, `pdfService.ts`, `githubService.ts`, `notificationService.ts` | Изолированная от HTTP-транспорта логика работы с БД, хешированием, внешним API GitHub, PDFKit и уведомлениями. |
| **Маршрутизация (Routes)** | `src/routes/health.ts`, `auth.ts`, `resumes.ts`, `publicResumes.ts`, `integrations.ts`, `notifications.ts` | Тонкие Express-роутеры: разбор и Zod-валидация входных данных, вызов сервисов, формирование HTTP-ответа или передача ошибки в `next(err)`. |
| **WebSocket-хаб** | `src/ws/notificationHub.ts` | Управление WebSocket-подключениями (`NotificationHub`), JWT-аутентификация при HTTP Upgrade, heartbeat `ping`/`pong` и адресная рассылка событий. |
| **Точки сборки и запуска** | `src/app.ts`, `src/server.ts` | Разделение конфигурации Express-приложения (`createApp()`) и управления жизненным циклом HTTP/WS-сервера (`startServer()`). |

### 1.2 Разделение `app.ts` и `server.ts` (тестируемость и жизненный цикл)

Ключевое архитектурное решение — вынесение сборки Express-приложения в фабрику `createApp()` (`backend/src/app.ts`) отдельно от создания `http.Server`, подключения WebSocket и прослушивания порта в `startServer()` (`backend/src/server.ts`).

- `createApp()` настраивает security-заголовки (`helmet()`), динамическую проверку CORS-источников из `env.corsOrigins`, парсер JSON с ограничением размера тела `1mb`, регистрирует 6 групп маршрутов `/api/*`, а в конце подключает `notFoundHandler` и `errorHandler`.
- `startServer()` создаёт `http.Server` поверх `app`, вызывает `notificationHub.attach(server)` для перехвата `upgrade`-запросов, открывает порт и регистрирует graceful shutdown на `SIGINT`/`SIGTERM` (закрытие WS-соединений -> остановка HTTP-сервера -> `prisma.$disconnect()`).
- Условие `if (require.main === module)` гарантирует, что при импорте модулей в тестах (Vitest) сервер не запускается автоматически на фиксированном порту `4000`, а тесты сами поднимают `http.createServer(createApp())` на эфемерном порту (`listen(0, '127.0.0.1')`).

```typescript
// backend/src/app.ts
export function createApp() {
  const app = express();

  app.use(helmet());
  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) {
          callback(null, true);
          return;
        }
        if (
          env.corsOrigins.includes('*') ||
          env.corsOrigins.includes(origin)
        ) {
          callback(null, true);
          return;
        }
        callback(null, false);
      },
      credentials: true,
    })
  );
  app.use(express.json({ limit: '1mb' }));

  app.use('/api/health', healthRoutes);
  app.use('/api/auth', authRoutes);
  app.use('/api/resumes', resumeRoutes);
  app.use('/api/public/resumes', publicResumeRoutes);
  app.use('/api/integrations', integrationRoutes);
  app.use('/api/notifications', notificationRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
```

```typescript
// backend/src/server.ts
export function startServer(port = env.port) {
  const app = createApp();
  const server = http.createServer(app);
  notificationHub.attach(server);

  server.listen(port, () => {
    console.log(`Backend server listening on http://localhost:${port}`);
  });

  const shutdown = async () => {
    await notificationHub.close();
    server.close(async () => {
      await prisma.$disconnect();
      process.exit(0);
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  return server;
}

if (require.main === module) {
  startServer();
}
```

---

## 2. База данных PostgreSQL и Prisma ORM

В качестве основной СУБД используется **PostgreSQL 16** (`provider = "postgresql"`). Выбор PostgreSQL обусловлен необходимостью строгой реляционной целостности и поддержкой нативных типов `UUID`, `TIMESTAMPTZ`, строковых массивов `TEXT[]` и бинарного JSON (`JSONB`) для хранения полуструктурированных секций резюме.

### 2.1 Модель данных и соглашение именования (`camelCase` ↔ `snake_case`)

В коде TypeScript и JSON-ответах REST API последовательно используется стиль `camelCase` (`fullName`, `isPublic`, `createdAt`, `updatedAt`), тогда как в PostgreSQL таблицы и столбцы приведены к стандартному для SQL стилю `snake_case` (`full_name`, `is_public`, `created_at`, `updated_at`, `contacts_json`). Согласование выполняется декларативно на уровне Prisma-схемы с помощью атрибутов `@map("...")` для столбцов и `@@map("...")` для таблиц.

1. **Таблица `users` (модель `User`):**
   - `id`: `UUID`, первичный ключ (`@id @default(uuid()) @db.Uuid`).
   - `email`: `VARCHAR(255)`, уникальный индекс (`@unique`).
   - `password_hash`: `VARCHAR(255)`, хранит исключительно хеш `bcryptjs` (никогда не попадает в `UserDTO`).
   - `name`: `VARCHAR(120)`, опциональное имя пользователя.
   - `created_at`: `TIMESTAMPTZ`, время регистрации в UTC.
2. **Таблица `resumes` (модель `Resume`):**
   - `user_id`: `UUID`, внешний ключ на `users(id)` с каскадным удалением (`ON DELETE CASCADE`).
   - `title`, `full_name`, `position`: обязательные `VARCHAR(200)`.
   - `summary`: `TEXT`, по умолчанию `""`.
   - `contacts_json`: `JSONB`, по умолчанию `'{}'` (объект с `email`, `phone`, `location`, `website`, `github`, `linkedin`, `telegram`).
   - `skills`: нативный массив PostgreSQL `TEXT[]` (`String[] @default([])`).
   - `experience_json`, `education_json`, `projects_json`: `JSONB`, по умолчанию `'[]'` (массивы структурированных записей).
   - `is_public`: `BOOLEAN`, по умолчанию `false` (управляет публичным доступом без авторизации).
   - Индексы: `idx_resumes_user_id` на `(user_id)`, `idx_resumes_updated_at` на `(updated_at DESC)`, `idx_resumes_is_public` на `(is_public)`.
3. **Таблица `notifications` (модель `Notification`):**
   - `user_id`: `UUID`, внешний ключ на `users(id)` с `ON DELETE CASCADE`.
   - `resume_id`: `UUID`, **nullable** внешний ключ на `resumes(id)` с **`ON DELETE SET NULL`**.
   - `type`: `VARCHAR(32)` (`CREATE`, `UPDATE`, `EXPORT_PDF`, `DELETE`).
   - `message`: `TEXT`, человекочитаемое сообщение на русском языке.
   - `is_read`: `BOOLEAN`, по умолчанию `false`.
   - Составные индексы: `idx_notifications_user_created` на `(user_id, created_at DESC)` (ускоряет выборку последних уведомлений в колокольчике) и `idx_notifications_user_unread` на `(user_id, is_read)` (ускоряет подсчёт `unreadCount`).

### 2.2 Почему для `Notification.resume` выбрано `ON DELETE SET NULL` (защита от `P2003`)

Если бы внешний ключ `notifications.resume_id -> resumes.id` имел `ON DELETE CASCADE`, то при удалении резюме вся история уведомлений по нему (включая аудит создания/обновлений/экспортов) исчезала бы. А при `ON DELETE RESTRICT` удаление резюме падало бы с ошибкой нарушения внешнего ключа Prisma `P2003`.

Связка `resumeId String?` + `onDelete: SetNull` решает две задачи одновременно:
- При удалении строки в `resumes` PostgreSQL автоматически выставляет `resume_id = NULL` во всех связанных строках `notifications`, сохраняя историю действий пользователя.
- В сервисе `deleteResume` (`backend/src/services/resumeService.ts`) после `prisma.resume.delete(...)` новое уведомление типа `DELETE` создаётся с явным `resumeId: null`, что гарантирует отсутствие ошибки внешнего ключа `P2003` при вставке записи об удалённом объекте.

### 2.3 Полный код `backend/prisma/schema.prisma`

```prisma
generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}

model User {
  id            String         @id @default(uuid()) @db.Uuid
  email         String         @unique @db.VarChar(255)
  passwordHash  String         @map("password_hash") @db.VarChar(255)
  name          String?        @db.VarChar(120)
  createdAt     DateTime       @default(now()) @map("created_at") @db.Timestamptz
  resumes       Resume[]
  notifications Notification[]

  @@map("users")
}

model Resume {
  id            String         @id @default(uuid()) @db.Uuid
  userId        String         @map("user_id") @db.Uuid
  title         String         @db.VarChar(200)
  fullName      String         @map("full_name") @db.VarChar(200)
  position      String         @db.VarChar(200)
  summary       String         @default("") @db.Text
  contacts      Json           @default("{}") @map("contacts_json") @db.JsonB
  skills        String[]       @default([])
  experience    Json           @default("[]") @map("experience_json") @db.JsonB
  education     Json           @default("[]") @map("education_json") @db.JsonB
  projects      Json           @default("[]") @map("projects_json") @db.JsonB
  isPublic      Boolean        @default(false) @map("is_public")
  createdAt     DateTime       @default(now()) @map("created_at") @db.Timestamptz
  updatedAt     DateTime       @updatedAt @map("updated_at") @db.Timestamptz

  user          User           @relation(fields: [userId], references: [id], onDelete: Cascade)
  notifications Notification[]

  @@index([userId], map: "idx_resumes_user_id")
  @@index([updatedAt(sort: Desc)], map: "idx_resumes_updated_at")
  @@index([isPublic], map: "idx_resumes_is_public")
  @@map("resumes")
}

model Notification {
  id        String   @id @default(uuid()) @db.Uuid
  userId    String   @map("user_id") @db.Uuid
  resumeId  String?  @map("resume_id") @db.Uuid
  type      String   @db.VarChar(32)
  message   String   @db.Text
  isRead    Boolean  @default(false) @map("is_read")
  createdAt DateTime @default(now()) @map("created_at") @db.Timestamptz

  user      User     @relation(fields: [userId], references: [id], onDelete: Cascade)
  resume    Resume?  @relation(fields: [resumeId], references: [id], onDelete: SetNull)

  @@index([userId, createdAt(sort: Desc)], map: "idx_notifications_user_created")
  @@index([userId, isRead], map: "idx_notifications_user_unread")
  @@map("notifications")
}
```

---

## 3. Аутентификация, безопасность и валидация (Zod)

### 3.1 Хеширование паролей (`bcryptjs`) и выдача JWT (`authService.ts`)

При регистрации (`registerUser`) email предварительно нормализуется на уровне Zod (`trim().toLowerCase()`), проверяется отсутствие дубликата (`409 CONFLICT`), после чего пароль хешируется с помощью `bcryptjs` с фактором стоимости `SALT_ROUNDS = 10` (`$2a$10$...` или `$2b$10$...`). При входе (`loginUser`) выполняется сравнение в постоянном времени через `bcrypt.compare`. При любом несовпадении возвращается унифицированное сообщение `'Invalid email or password'` (`401 UNAUTHORIZED`), чтобы не раскрывать злоумышленнику факт существования email в системе.

Токен подписывается алгоритмом HS256 с секретом `env.jwtSecret` и сроком жизни `env.jwtExpiresIn` (по умолчанию `7d`), полезная нагрузка содержит только `{ userId, email }`. Для возврата клиенту всегда используется маппер `toUserDTO(user)`, исключающий `passwordHash`.

```typescript
// backend/src/services/authService.ts
const SALT_ROUNDS = 10;

function signAuthToken(user: { id: string; email: string }): string {
  const payload: JwtPayload = {
    userId: user.id,
    email: user.email,
  };
  return jwt.sign(payload, env.jwtSecret, {
    expiresIn: env.jwtExpiresIn as jwt.SignOptions['expiresIn'],
  });
}

export async function registerUser(input: {
  email: string;
  password: string;
  name?: string;
}): Promise<{ token: string; user: UserDTO }> {
  const existing = await prisma.user.findUnique({
    where: { email: input.email },
  });

  if (existing) {
    throw new AppError(409, 'CONFLICT', 'User with this email already exists');
  }

  const passwordHash = await bcrypt.hash(input.password, SALT_ROUNDS);

  const user = await prisma.user.create({
    data: {
      email: input.email,
      passwordHash,
      name: input.name ?? null,
    },
  });

  const token = signAuthToken(user);
  return {
    token,
    user: toUserDTO(user),
  };
}

export async function loginUser(input: {
  email: string;
  password: string;
}): Promise<{ token: string; user: UserDTO }> {
  const user = await prisma.user.findUnique({
    where: { email: input.email },
  });

  if (!user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Invalid email or password');
  }

  const valid = await bcrypt.compare(input.password, user.passwordHash);
  if (!valid) {
    throw new AppError(401, 'UNAUTHORIZED', 'Invalid email or password');
  }

  const token = signAuthToken(user);
  return {
    token,
    user: toUserDTO(user),
  };
}
```

### 3.2 Middleware авторизации: `requireAuth` и `optionalAuth` (`middleware/auth.ts`)

Функция `authenticateFromHeader` извлекает заголовок `Authorization: Bearer <token>`, верифицирует подпись и срок действия токена, а затем **дополнительно проверяет существование пользователя в PostgreSQL** (`prisma.user.findUnique`). Благодаря этому удалённый аккаунт не сможет продолжать работу по ещё не истёкшему JWT.

- `requireAuth`: обязательная аутентификация (при отсутствии или невалидности токена передаёт в `next` ошибку `401 UNAUTHORIZED`).
- `optionalAuth`: используется на маршрутах `GET /api/resumes/:id` и `GET /api/resumes/:id/export-pdf`, где публичное резюме (`isPublic === true`) должно открываться анонимно, а приватное требует проверки `req.user?.id === resume.userId`.

```typescript
// backend/src/middleware/auth.ts
async function authenticateFromHeader(
  authHeader: string | undefined
): Promise<UserDTO | null> {
  if (!authHeader) {
    return null;
  }

  const parts = authHeader.split(' ');
  if (parts.length !== 2 || parts[0] !== 'Bearer' || !parts[1].trim()) {
    return null;
  }

  const token = parts[1].trim();
  const decoded = jwt.verify(token, env.jwtSecret) as JwtPayload;

  if (!decoded || typeof decoded !== 'object' || typeof decoded.userId !== 'string') {
    return null;
  }

  const user = await prisma.user.findUnique({
    where: { id: decoded.userId },
  });

  if (!user) {
    return null;
  }

  return toUserDTO(user);
}

export async function requireAuth(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const user = await authenticateFromHeader(req.headers.authorization);
    if (!user) {
      return next(new AppError(401, 'UNAUTHORIZED', 'Unauthorized'));
    }
    req.user = user;
    next();
  } catch {
    next(new AppError(401, 'UNAUTHORIZED', 'Unauthorized'));
  }
}

export async function optionalAuth(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const user = await authenticateFromHeader(req.headers.authorization);
    if (user) {
      req.user = user;
    }
  } catch {
    // Ignore invalid/expired token in optionalAuth; route handler enforces visibility rules.
  }
  next();
}
```

### 3.3 Валидация Zod: частичное обновление `PUT` без `.default()` и нормализация пустых строк

При проектировании Zod-схем (`validators/common.ts`, `validators/resume.validator.ts`) были решены две критические проблемы, часто возникающие в связке React-форм и REST API:

1. **Защита частичного `PUT /api/resumes/:id` (Guardrail #1):**  
   Если задать `.default(...)` на базовых полях и затем вызвать `.partial()` для `PUT`-схемы, Zod автоматически подставит значения по умолчанию для *непереданных* ключей (например, затрёт `summary: ""`, `skills: []`, `isPublic: false`). Чтобы этого избежать, базовый словарь `resumeBaseFields` определён **строго без `.default()`**. Значения по умолчанию навешиваются только в `createResumeSchema`, а `updateResumeSchema` оборачивает поля базового словаря в `.optional()`.
2. **Приведение пустых строк `""` в `undefined` / `null` (Guardrail #2):**  
   Веб-формы часто передают пустые строки `""` для необязательных полей (`contacts.email`, `experience[].endDate`, `projects[].url`, `name` при регистрации). Вспомогательная функция `emptyToUndefined` в `validators/common.ts` обрезает пробелы и преобразует `""` в `undefined` *до* запуска правил вроде `.email()`, а `optionalNullableDateString` преобразует `""` в `null`.
3. **Защита от Mass Assignment и загрязнения прототипа:**  
   В сервисы попадают только явно описанные в Zod-объектах свойства (`z.object({...}).parse(req.body)` по умолчанию отбрасывает посторонние ключи, включая нежелательные служебные поля вроде `userId`, `id` или `__proto__`).

```typescript
// backend/src/validators/common.ts
export const uuidParamSchema = z.object({
  id: z.string().uuid('Invalid UUID parameter'),
});

export function emptyToUndefined<T extends z.ZodTypeAny>(schema: T) {
  return z.preprocess((val) => {
    if (val === undefined || val === null) {
      return undefined;
    }
    if (typeof val === 'string') {
      const trimmed = val.trim();
      return trimmed === '' ? undefined : trimmed;
    }
    return val;
  }, schema.optional());
}

export const optionalNullableDateString = z.preprocess((val) => {
  if (val === undefined || val === null) {
    return val;
  }
  if (typeof val === 'string') {
    const trimmed = val.trim();
    return trimmed === '' ? null : trimmed;
  }
  return val;
}, z.string().max(60).nullable().optional());
```

```typescript
// backend/src/validators/resume.validator.ts (фрагмент)
// Base field schemas WITHOUT .default() so PUT partial updates never overwrite omitted keys.
const resumeBaseFields = {
  title: z.string().trim().min(1, 'Title is required').max(200),
  fullName: z.string().trim().min(1, 'Full name is required').max(200),
  position: z.string().trim().min(1, 'Position is required').max(200),
  summary: z.string().max(5000),
  contacts: contactsSchema,
  skills: z.array(z.string().trim().min(1).max(60)).max(50),
  experience: z.array(experienceItemSchema).max(50),
  education: z.array(educationItemSchema).max(50),
  projects: z.array(projectItemSchema).max(50),
  isPublic: z.boolean(),
};

export const createResumeSchema = z.object({
  title: resumeBaseFields.title,
  fullName: resumeBaseFields.fullName,
  position: resumeBaseFields.position,
  summary: resumeBaseFields.summary.optional().default(''),
  contacts: resumeBaseFields.contacts.optional().default({}),
  skills: resumeBaseFields.skills.optional().default([]),
  experience: resumeBaseFields.experience.optional().default([]),
  education: resumeBaseFields.education.optional().default([]),
  projects: resumeBaseFields.projects.optional().default([]),
  isPublic: resumeBaseFields.isPublic.optional().default(false),
});

export const updateResumeSchema = z.object({
  title: resumeBaseFields.title.optional(),
  fullName: resumeBaseFields.fullName.optional(),
  position: resumeBaseFields.position.optional(),
  summary: resumeBaseFields.summary.optional(),
  contacts: resumeBaseFields.contacts.optional(),
  skills: resumeBaseFields.skills.optional(),
  experience: resumeBaseFields.experience.optional(),
  education: resumeBaseFields.education.optional(),
  projects: resumeBaseFields.projects.optional(),
  isPublic: resumeBaseFields.isPublic.optional(),
});
```

### 3.4 Централизованный обработчик ошибок (`errorHandler.ts`)

Все маршруты передают исключения в `next(err)`, где `errorHandler` унифицирует ответ к контракту `ApiErrorResponse` (`{ error, code, details? }`):
- `AppError` → статус и код ошибки бизнес-логики (`401`, `403`, `404`, `409`, `429`, `502`).
- `ZodError` → `400 VALIDATION_ERROR` с массивом `{ field, message }`.
- `SyntaxError` (`status === 400`) → `400 VALIDATION_ERROR` при невалидном JSON в теле запроса.
- `PrismaClientKnownRequestError`: `P2002` (unique constraint) → `409 CONFLICT`; `P2025` (record not found) → `404 NOT_FOUND`.
- Любые непредвиденные ошибки → `500 INTERNAL_SERVER_ERROR` без раскрытия внутренних деталей или стектрейса.

```typescript
// backend/src/middleware/errorHandler.ts
export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (err instanceof AppError) {
    const body: ApiErrorResponse = {
      error: err.message,
      code: err.code,
      ...(err.details ? { details: err.details } : {}),
    };
    res.status(err.statusCode).json(body);
    return;
  }

  if (err instanceof ZodError) {
    const body: ApiErrorResponse = {
      error: 'Validation failed',
      code: 'VALIDATION_ERROR',
      details: err.issues.map((issue) => ({
        field: issue.path.length > 0 ? issue.path.join('.') : 'body',
        message: issue.message,
      })),
    };
    res.status(400).json(body);
    return;
  }

  if (
    err instanceof SyntaxError &&
    'status' in err &&
    (err as { status?: number }).status === 400
  ) {
    const body: ApiErrorResponse = {
      error: 'Validation failed',
      code: 'VALIDATION_ERROR',
      details: [{ field: 'body', message: 'Malformed JSON request body' }],
    };
    res.status(400).json(body);
    return;
  }

  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2002') {
      const body: ApiErrorResponse = {
        error: 'User with this email already exists',
        code: 'CONFLICT',
      };
      res.status(409).json(body);
      return;
    }
    if (err.code === 'P2025') {
      const body: ApiErrorResponse = {
        error: 'Resource not found',
        code: 'NOT_FOUND',
      };
      res.status(404).json(body);
      return;
    }
  }

  if (process.env.NODE_ENV !== 'test') {
    console.error('[Unhandled Error]', err);
  }

  const body: ApiErrorResponse = {
    error: 'Internal server error',
    code: 'INTERNAL_SERVER_ERROR',
  };
  res.status(500).json(body);
}
```

---

## 4. Бизнес-логика резюме, поиск, сортировка и экспорт PDF

### 4.1 Владение ресурсами, публичный доступ, поиск и сортировка (`resumeService.ts`)

Сервис `resumeService.ts` реализует полный CRUD и модель прав доступа:

- **Изоляция данных владельца (`listResumes`):** выборка всегда фильтруется по `where: { userId }`. Сортировка выполняется на уровне PostgreSQL (`orderBy: { [options.sortBy]: options.order }`) исключительно по белому списку полей из `listResumesQuerySchema` (`updatedAt`, `createdAt`, `title`, `fullName`, направление `asc`/`desc`).
- **Поиск по ключевым словам и навыкам:** если передан `search`, выполняется регистронезависимая фильтрация по полям `title`, `fullName`, `position`, `summary`, а также подстрочный поиск внутри массива `skills` (`resume.skills.some((skill) => skill.toLowerCase().includes(q))`). Это позволяет находить как по части слова в кириллице (`"волков"` → `"Борис Волков"`), так и по подстроке навыка (`"kubernetes"` → `"Kubernetes"`).
- **Разделение правил видимости:**
  - `getResumeById(resumeId, viewerUserId?)` используется на `GET /api/resumes/:id` и `GET /api/resumes/:id/export-pdf`. Если `resume.isPublic === true`, резюме доступно любому пользователю (в том числе анонимному). Если `isPublic === false`, без токена возвращается `401 UNAUTHORIZED`, а при несовпадении `resume.userId !== viewerUserId` — `403 FORBIDDEN`.
  - `getPublicResumeById(resumeId)` используется на публичном эндпоинте `GET /api/public/resumes/:id`: при отсутствии резюме или при `isPublic === false` всегда возвращает `404 NOT_FOUND`, чтобы не раскрывать сам факт существования приватного UUID.
- **Уведомления на мутациях:** `createResume` (`CREATE`), `updateResume` (`UPDATE`), `deleteResume` (`DELETE`) и маршрут `/export-pdf` (`EXPORT_PDF`) вызывают `createAndBroadcastNotification(...)`, сохраняя запись в БД и рассылая её по WebSocket владельцу.

```typescript
// backend/src/services/resumeService.ts (ключевые функции)
export async function listResumes(
  userId: string,
  options: ListResumesOptions
): Promise<{ resumes: ResumeDTO[]; total: number }> {
  const rows = await prisma.resume.findMany({
    where: { userId },
    orderBy: {
      [options.sortBy]: options.order,
    },
  });

  let dtos = rows.map(toResumeDTO);

  if (options.search) {
    const q = options.search.toLowerCase();
    dtos = dtos.filter(
      (resume) =>
        resume.title.toLowerCase().includes(q) ||
        resume.fullName.toLowerCase().includes(q) ||
        resume.position.toLowerCase().includes(q) ||
        resume.summary.toLowerCase().includes(q) ||
        resume.skills.some((skill) => skill.toLowerCase().includes(q))
    );
  }

  return {
    resumes: dtos,
    total: dtos.length,
  };
}

export async function getResumeById(
  resumeId: string,
  viewerUserId?: string
): Promise<ResumeDTO> {
  const resume = await prisma.resume.findUnique({
    where: { id: resumeId },
  });

  if (!resume) {
    throw new AppError(404, 'NOT_FOUND', 'Resume not found');
  }

  if (resume.isPublic) {
    return toResumeDTO(resume);
  }

  if (!viewerUserId) {
    throw new AppError(401, 'UNAUTHORIZED', 'Unauthorized');
  }

  if (resume.userId !== viewerUserId) {
    throw new AppError(403, 'FORBIDDEN', 'Access denied');
  }

  return toResumeDTO(resume);
}

export async function getPublicResumeById(resumeId: string): Promise<ResumeDTO> {
  const resume = await prisma.resume.findUnique({
    where: { id: resumeId },
  });

  if (!resume || !resume.isPublic) {
    throw new AppError(404, 'NOT_FOUND', 'Resume not found');
  }

  return toResumeDTO(resume);
}

export async function deleteResume(
  resumeId: string,
  userId: string
): Promise<{ id: string }> {
  const existing = await prisma.resume.findUnique({
    where: { id: resumeId },
  });

  if (!existing) {
    throw new AppError(404, 'NOT_FOUND', 'Resume not found');
  }

  if (existing.userId !== userId) {
    throw new AppError(403, 'FORBIDDEN', 'Access denied');
  }

  const deletedTitle = existing.title;

  await prisma.resume.delete({
    where: { id: resumeId },
  });

  await createAndBroadcastNotification({
    userId,
    resumeId: null,
    type: 'DELETE',
    message: `Резюме «${deletedTitle}» удалено`,
  });

  return { id: resumeId };
}
```

### 4.2 Кириллический экспорт PDF и защита `/URI`-ссылок (`pdfService.ts`)

Стандартные встроенные шрифты PDFKit (`Helvetica`, `Times-Roman`) поддерживают только кодировку WinAnsi/Latin-1 и превращают кириллицу в нечитаемые символы. Для корректной работы с русским и английским текстом в репозитории в каталоге `backend/assets/fonts/` хранятся два TrueType-шрифта с полной поддержкой Unicode и кириллицы:
- `backend/assets/fonts/Arial.ttf` (1 045 956 байт)
- `backend/assets/fonts/Arial-Bold.ttf` (990 008 байт)

Функция `resolveFontPath` проверяет несколько путей (относительно `dist/services`, корня `backend/` и монорепозитория), регистрирует оба шрифта как `'Regular'` и `'Bold'` и рендерит документ формата A4 (`margin: 48`). Для длинных резюме функция `ensureSpace(minHeight)` контролирует остаток высоты страницы и добавляет новую страницу через `doc.addPage()`, не допуская разрыва заголовков секций и блоков опыта.

**Безопасность ссылок в PDF (`safeHttpUrl`):** перед добавлением кликабельной ссылки (`{ link: safeLink }`, которая формирует PDF-аннотацию `/URI (...)`) URL проверяется регулярным выражением `/^https?:\/\//i`. Если пользователь указал схему `javascript:` или `data:`, ссылка **не** регистрируется как `/URI`-аннотация, а выводится обычным неактивным текстом. В маршруте `GET /api/resumes/:id/export-pdf` заголовок `Content-Disposition` использует безопасное ASCII-имя `filename="resume-${resume.id}.pdf"` с RFC 5987-параметром `filename*=UTF-8''${encodedName}.pdf`, что предотвращает ошибки кодировки HTTP-заголовков в Node.js при кириллическом названии резюме.

```typescript
// backend/src/services/pdfService.ts (ключевые фрагменты)
function resolveFontPath(filename: string): string {
  const candidates = [
    path.resolve(__dirname, '../../assets/fonts', filename),
    path.resolve(process.cwd(), 'assets/fonts', filename),
    path.resolve(process.cwd(), 'backend/assets/fonts', filename),
  ];

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }

  throw new AppError(
    500,
    'INTERNAL_SERVER_ERROR',
    `Bundled font file not found: ${filename}`
  );
}

function safeHttpUrl(rawUrl?: string | null): string | undefined {
  if (!rawUrl) {
    return undefined;
  }
  const trimmed = rawUrl.trim();
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  return undefined;
}

export async function generateResumePdfBuffer(
  resume: ResumeDTO
): Promise<Buffer> {
  const regularFont = resolveFontPath('Arial.ttf');
  const boldFont = resolveFontPath('Arial-Bold.ttf');

  return new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: 48,
      info: {
        Title: resume.title,
        Author: resume.fullName,
        Subject: resume.position,
      },
    });

    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', (err: Error) => reject(err));

    doc.registerFont('Regular', regularFont);
    doc.registerFont('Bold', boldFont);
    doc.font('Regular');
    // ... рендеринг секций (Header, Contacts, Summary, Skills, Experience, Education, Projects)
```

```typescript
// Безопасный рендеринг ссылки проекта (backend/src/services/pdfService.ts, строки 236-247)
if (proj.url && proj.url.trim().length > 0) {
  const trimmedUrl = proj.url.trim();
  const safeLink = safeHttpUrl(trimmedUrl);
  doc
    .font('Regular')
    .fontSize(9.5)
    .fillColor(safeLink ? '#2563eb' : '#475569')
    .text(
      trimmedUrl,
      safeLink ? { width: pageWidth, link: safeLink } : { width: pageWidth }
    );
}
```

---

## 5. Интеграция с GitHub REST API и WebSocket-уведомления в реальном времени

### 5.1 Интеграция с GitHub REST API (`githubService.ts`)

Эндпоинт `GET /api/integrations/github/:username` защищён `requireAuth`, а параметр `username` валидируется регулярным выражением официальных правил GitHub (`githubUsernameParamSchema`: `^[a-zA-Z0-9](?:[a-zA-Z0-9]|-(?=[a-zA-Z0-9])){0,38}$`).

Сервис `fetchGitHubProfileAndRepos`:
1. Выполняет два параллельных запроса через встроенный `fetch` (`Promise.all`) к `/users/{username}` и `/users/{username}/repos?sort=updated&per_page=10&type=owner` с таймаутом `8000` мс (`AbortSignal.timeout(8000)`).
2. Добавляет обязательный для GitHub API заголовок `User-Agent: resume-builder-app`, `Accept: application/vnd.github+json` и опциональный `Authorization: Bearer ${env.githubToken}`, если переменная окружения `GITHUB_TOKEN` задана.
3. Преобразует ошибки внешнего API в предсказуемые коды нашего контракта:
   - `404` → `404 NOT_FOUND` (`GitHub user not found`);
   - `403` / `429` → `429 GITHUB_RATE_LIMIT`;
   - сетевой сбой, таймаут, 5xx или невалидный JSON → `502 GITHUB_UPSTREAM_ERROR`.
4. Нормализует данные: отдаёт приоритет собственным репозиториям (`!repo.fork`), извлекает языки и `topics`, сортирует навыки по частоте встречаемости (до `MAX_SKILLS = 20`), а пустые или `null` значения `repo.description` и `userData.blog` аккуратно нормализует (`undefined` для опционального `description` проекта, `null` для `profile.blog`).

```typescript
// backend/src/services/githubService.ts (ключевые фрагменты)
const GITHUB_TIMEOUT_MS = 8000;
const MAX_SKILLS = 20;

function buildGitHubHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'resume-builder-app',
  };
  if (env.githubToken) {
    headers.Authorization = `Bearer ${env.githubToken}`;
  }
  return headers;
}

async function fetchGitHubJson<T>(url: string, headers: Record<string, string>): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      headers,
      signal: AbortSignal.timeout(GITHUB_TIMEOUT_MS),
    });
  } catch {
    throw new AppError(
      502,
      'GITHUB_UPSTREAM_ERROR',
      'Failed to fetch data from GitHub API'
    );
  }

  if (response.status === 404) {
    throw new AppError(404, 'NOT_FOUND', 'GitHub user not found');
  }

  if (response.status === 403 || response.status === 429) {
    throw new AppError(
      429,
      'GITHUB_RATE_LIMIT',
      'GitHub API rate limit exceeded. Try again later or configure GITHUB_TOKEN.'
    );
  }

  if (!response.ok) {
    throw new AppError(
      502,
      'GITHUB_UPSTREAM_ERROR',
      'Failed to fetch data from GitHub API'
    );
  }

  try {
    return (await response.json()) as T;
  } catch {
    throw new AppError(
      502,
      'GITHUB_UPSTREAM_ERROR',
      'Failed to fetch data from GitHub API'
    );
  }
}
```

### 5.2 WebSocket-хаб (`notificationHub.ts`) и сервис уведомлений (`notificationService.ts`)

`NotificationHub` построен на `WebSocketServer({ noServer: true })` из библиотеки `ws` и подключается к `http.Server` через событие `'upgrade'`:

1. **Два поддерживаемых маршрута (`parsePathAndToken`):**
   - Канонический путь: `WS /ws/notifications/:token`;
   - Алиас обратной совместимости: `WS /ws?token=<jwt>`.
   - Любой другой путь получает `HTTP/1.1 404 Not Found` с немедленным `socket.destroy()`.
2. **Аутентификация при рукопожатии:** токен проверяется через `jwt.verify(token, env.jwtSecret)`. При отсутствии, истечении или подделке токена соединение закрывается кодом **`4001`** и причиной **`"Unauthorized"`** — клиент на фронтенде распознаёт `4001` и не пытается переподключаться бесконечно.
3. **Поддержка нескольких вкладок и изоляция:** сокеты индексируются в структуре `Map<string, Set<AliveWebSocket>>` (`userId` -> множество открытых сокетов). Рассылка `sendNotification(userId, dto)` отправляет JSON-фрейм `{ event: 'notification', data: dto }` всем открытым вкладкам конкретного пользователя и никогда не попадает другим пользователям. При подключении не отправляется никаких лишних приветственных текстовых фреймов.
4. **Heartbeat (`ping`/`pong`):** раз в `30_000` мс таймер (`.unref()`, чтобы не блокировать завершение Node.js) проверяет флаг `isAlive`: если клиент не ответил `pong` на предыдущий `ping`, соединение принудительно разрывается (`socket.terminate()`).
5. **Связка с БД (`notificationService.ts`):** функция `createAndBroadcastNotification` сначала сохраняет уведомление в таблице `notifications` (обеспечивая персистентность при оффлайн-статусе пользователя), а затем пушит его через `notificationHub.sendNotification`. REST-эндпоинты `GET /api/notifications`, `PATCH /api/notifications/:id/read` и `PATCH /api/notifications/read-all` позволяют синхронизировать историю и статусы прочтения.

```typescript
// backend/src/ws/notificationHub.ts (ключевые фрагменты)
const HEARTBEAT_INTERVAL_MS = 30_000;

export class NotificationHub {
  private wss: WebSocketServer;
  private clients = new Map<string, Set<AliveWebSocket>>();
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private attachedServer: HttpServer | null = null;

  constructor() {
    this.wss = new WebSocketServer({ noServer: true });
    this.wss.on('connection', (ws: WebSocket, _req: IncomingMessage) => {
      const socket = ws as AliveWebSocket;
      socket.isAlive = true;

      socket.on('pong', () => {
        socket.isAlive = true;
      });

      socket.on('close', () => {
        this.removeSocket(socket);
      });

      socket.on('error', () => {
        this.removeSocket(socket);
      });
    });

    this.heartbeatTimer = setInterval(() => {
      this.wss.clients.forEach((ws) => {
        const socket = ws as AliveWebSocket;
        if (!socket.isAlive) {
          this.removeSocket(socket);
          socket.terminate();
          return;
        }
        socket.isAlive = false;
        if (socket.readyState === WebSocket.OPEN) {
          socket.ping();
        }
      });
    }, HEARTBEAT_INTERVAL_MS);

    this.heartbeatTimer.unref();
  }

  private handleUpgrade = (
    req: IncomingMessage,
    socket: Duplex,
    head: Buffer
  ): void => {
    const extracted = this.parsePathAndToken(req.url || '');
    if (!extracted.matched) {
      socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
      socket.destroy();
      return;
    }

    this.wss.handleUpgrade(req, socket, head, (ws) => {
      const aliveWs = ws as AliveWebSocket;
      const userId = this.verifyToken(extracted.token);
      if (!userId) {
        aliveWs.close(4001, 'Unauthorized');
        return;
      }

      aliveWs.userId = userId;
      this.addSocket(userId, aliveWs);
      this.wss.emit('connection', aliveWs, req);
    });
  };

  public sendNotification(userId: string, notification: NotificationDTO): void {
    const userSockets = this.clients.get(userId);
    if (!userSockets || userSockets.size === 0) {
      return;
    }

    const payload = JSON.stringify({
      event: 'notification',
      data: notification,
    });

    for (const ws of userSockets) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(payload);
      }
    }
  }
}
```

```typescript
// backend/src/services/notificationService.ts (фрагмент)
export async function createAndBroadcastNotification(
  input: CreateNotificationInput
): Promise<NotificationDTO> {
  const created = await prisma.notification.create({
    data: {
      userId: input.userId,
      resumeId: input.resumeId,
      type: input.type,
      message: input.message,
    },
  });

  const dto = toNotificationDTO(created);
  notificationHub.sendNotification(input.userId, dto);
  return dto;
}
```

---

## 6. Контейнеризация (Docker) и тестирование (`Vitest + Supertest + ws + PGlite`)

### 6.1 Docker-конфигурация (`backend/Dockerfile` и `docker-compose.yml`)

`backend/Dockerfile` использует двухэтапную сборку на базе `node:20-alpine`:
1. На этапе `builder` устанавливается пакет `openssl` (требуется движку запросов Prisma на Alpine Linux), устанавливаются все зависимости (`npm ci`), генерируется Prisma Client (`npx prisma generate`) и компилируется TypeScript в `dist/` (`npm run build`).
2. На этапе `runner` устанавливаются только production-зависимости (`npm ci --omit=dev`), заново генерируется Prisma Client, копируются скомпилированный `dist/` и директория **`assets/`** (чтобы шрифты `Arial.ttf` и `Arial-Bold.ttf` попали в образ). При старте контейнера выполняется синхронизация схемы БД `npx prisma db push && node dist/server.js`.

В корневом `docker-compose.yml` оркестрируются 3 контейнера: `postgres:16-alpine` (с томом `pgdata` и проверкой `pg_isready`), `backend` (ожидает `service_healthy` от PostgreSQL и экспортирует свой healthcheck по `/api/health`) и `frontend` (`3000:80`, ожидает `service_healthy` от `backend`).

```dockerfile
# backend/Dockerfile
FROM node:20-alpine AS builder
WORKDIR /app

RUN apk add --no-cache openssl

COPY package*.json ./
RUN npm ci

COPY prisma ./prisma
RUN npx prisma generate

COPY tsconfig.json ./
COPY src ./src
RUN npm run build

FROM node:20-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production

RUN apk add --no-cache openssl

COPY package*.json ./
RUN npm ci --omit=dev

COPY prisma ./prisma
RUN npx prisma generate

COPY --from=builder /app/dist ./dist
COPY assets ./assets

EXPOSE 4000

CMD ["sh", "-c", "npx prisma db push && node dist/server.js"]
```

```yaml
# docker-compose.yml (фрагмент postgres + backend)
services:
  postgres:
    image: postgres:16-alpine
    container_name: resume-builder-postgres
    restart: unless-stopped
    environment:
      POSTGRES_USER: ${POSTGRES_USER:-postgres}
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD:-postgres}
      POSTGRES_DB: ${POSTGRES_DB:-resume_builder}
    ports:
      - "5432:5432"
    volumes:
      - pgdata:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U ${POSTGRES_USER:-postgres} -d ${POSTGRES_DB:-resume_builder}"]
      interval: 5s
      timeout: 5s
      retries: 10
      start_period: 5s

  backend:
    build:
      context: ./backend
      dockerfile: Dockerfile
    container_name: resume-builder-backend
    restart: unless-stopped
    environment:
      PORT: 4000
      NODE_ENV: production
      DATABASE_URL: postgresql://${POSTGRES_USER:-postgres}:${POSTGRES_PASSWORD:-postgres}@postgres:5432/${POSTGRES_DB:-resume_builder}?schema=public
      JWT_SECRET: ${JWT_SECRET:-replace-with-secure-random-secret-min-32-chars}
      JWT_EXPIRES_IN: ${JWT_EXPIRES_IN:-7d}
      CORS_ORIGIN: ${CORS_ORIGIN:-http://localhost:5173,http://localhost:3000}
      GITHUB_TOKEN: ${GITHUB_TOKEN:-}
    ports:
      - "4000:4000"
    depends_on:
      postgres:
        condition: service_healthy
    healthcheck:
      test: ["CMD", "node", "-e", "fetch('http://localhost:4000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
      interval: 10s
      timeout: 5s
      retries: 10
      start_period: 15s
```

### 6.2 Автоматизированное тестирование (28 тестов: `unit.test.ts` и `api.test.ts`)

Тестовый набор состоит из **28** тестов (`npm test` → `vitest run`):
- `backend/tests/unit.test.ts` (**7 тестов**): проверяет все критические защитные механизмы без поднятия БД (отсутствие `.default()` в `updateResumeSchema`, нормализация пустых строк в `undefined`/`null`, нормализация `null`-полей и маппинг `404`/`429` в `githubService`, генерация валидного PDF с кириллицей, фильтрация небезопасных `javascript:`/`data:` `/URI` в PDF, закрытие WS с кодом `4001` и поддержка обоих WS-маршрутов).
- `backend/tests/api.test.ts` (**21 тест** в 7 группах): полноценное интеграционное тестирование HTTP API (`supertest`), PostgreSQL (`PrismaClient`) и реальных WebSocket-клиентов (`ws`):
  1. `GET /api/health` (`SELECT 1`).
  2. Регистрация, дубликат `409 CONFLICT`, проверка хеша `bcryptjs` (`$2a$/$2b$`) напрямую в таблице `users`, вход `200`/`401`, `GET /api/auth/me`.
  3. Zod-валидация `400 VALIDATION_ERROR` (невалидный email/пароль, отсутствие обязательных полей резюме, невалидный UUID и параметры сортировки).
  4. CRUD резюме, сохранение `JSONB` и `TEXT[]`, частичное обновление `PUT`, изоляция владельца (`403`), публичный доступ (`isPublic`), поиск (включая кириллицу и навыки), сортировка `asc`/`desc`, удаление с проверкой сохранения уведомлений (`ON DELETE SET NULL`).
  5. Экспорт PDF (`%PDF-1.`, `application/pdf`, `Content-Disposition`) и контроль доступа.
  6. Интеграция с GitHub (мокирование `globalThis.fetch` через `vi.spyOn` для детерминированности в CI/офлайне: `200`, `404`, `400`, `401`).
  7. Доставка реальных WebSocket-событий (`CREATE`, `UPDATE`, `EXPORT_PDF`, `DELETE`), изоляция между пользователями A и B, а также `GET /api/notifications` и `PATCH .../read` / `read-all`.

Особое достоинство `api.test.ts` — гибридная инициализация PostgreSQL в `beforeAll`: если TCP-порт живого PostgreSQL из `DATABASE_URL` доступен (`checkTcpReachable`), тесты накатывают схему (`npx prisma db push`) и работают с ним; если внешний PostgreSQL не запущен, тест автоматически поднимает **настоящий** движок PostgreSQL в WebAssembly (`PGlite` + `PGLiteSocketServer`) на свободном локальном порту, генерирует SQL-схему из `prisma/schema.prisma` через `prisma migrate diff` и подключает `PrismaClient` по настоящему wire-протоколу PostgreSQL (никаких моков Prisma!).

```typescript
// backend/tests/api.test.ts (фрагмент инициализации PostgreSQL / PGlite)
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
```

---

## 7. Вопросы преподавателя на защите и готовые ответы

1. **Почему вы выбрали PostgreSQL с полями `JSONB` и `TEXT[]`, а не SQLite или полностью нормализованные таблицы для опыта/образования/проектов?**  
   **Ответ:** Во-первых, PostgreSQL — продакшн-ориентированная клиент-серверная СУБД с поддержкой конкурентной записи, строгих типов `UUID`, `TIMESTAMPTZ`, `TEXT[]` и `JSONB`. Во-вторых, опыт работы, образование, проекты и контакты всегда принадлежат ровно одному резюме и читаются/редактируются единым документом в редакторе. Хранение их в `JSONB` избавляет от лишних `JOIN` и каскадных синхронизаций списков при каждом сохранении формы, сохраняя при этом строгую схему на уровне Zod-валидации до записи в БД. Навыки вынесены в нативный массив `TEXT[]`, что удобно маппится на `string[]` в TypeScript.

2. **Что происходит с таблицей `notifications`, когда пользователь удаляет резюме? Почему здесь не `CASCADE` и как предотвращается ошибка внешнего ключа?**  
   **Ответ:** В `schema.prisma` связь `Notification.resume` настроена с `onDelete: SetNull` и необязательным полем `resumeId String?`. При удалении резюме PostgreSQL автоматически обнуляет `resume_id` в старых уведомлениях, сохраняя историю действий пользователя. В `deleteResume` (`resumeService.ts`) мы сначала сохраняем `existing.title`, затем удаляем резюме, и только после этого создаём уведомление типа `DELETE` с `resumeId: null`. Если бы мы передали туда уже удалённый `resumeId`, PostgreSQL выбросил бы ошибку нарушения внешнего ключа (`P2003`).

3. **Как устроено частичное обновление резюме (`PUT /api/resumes/:id`) и какая типичная ошибка Zod здесь предотвращена?**  
   **Ответ:** В Zod метод `.partial()` поверх схемы, содержащей `.default(...)`, приводит к тому, что при передаче только `{ title: "Новое название" }` Zod подставит значения по умолчанию (`summary: ""`, `skills: []`, `isPublic: false`) и перезапишет существующие данные в БД. Поэтому в `resume.validator.ts` базовый набор полей `resumeBaseFields` объявлен без `.default()`. `createResumeSchema` добавляет `.default(...)`, а `updateResumeSchema` использует только `.optional()`. В `resumeService.updateResume` в объект `Prisma.ResumeUpdateInput` попадают только поля со значением `!== undefined`.

4. **Зачем при проверке JWT в `middleware/auth.ts` делать запрос `prisma.user.findUnique`, если токен уже проверен криптографически?**  
   **Ответ:** Криптографическая проверка `jwt.verify` подтверждает лишь подлинность подписи и срок действия на момент выпуска токена, но не знает, существует ли ещё пользователь в базе данных. Запрос по первичному ключу `id` (`UUID`) гарантирует, что после удаления пользователя его старые токены немедленно перестают работать, а `req.user` всегда содержит актуальный `UserDTO` без `passwordHash`.

5. **Как реализована защита от утечки конфиденциальных данных и инъекций в PDF и REST API?**  
   **Ответ:** Пароль хранится в `bcryptjs`-хеше (`SALT_ROUNDS = 10`), а преобразование в `UserDTO` (`toUserDTO`) гарантирует, что `passwordHash` никогда не покидает сервер. На публичном эндпоинте `GET /api/public/resumes/:id` при `isPublic === false` возвращается `404`, чтобы нельзя было просканировать чужие приватные UUID. В `pdfService.ts` функция `safeHttpUrl` отфильтровывает любые схемы кроме `http://` и `https://` — это не позволяет злоумышленнику внедрить в PDF вредоносную `/URI (javascript:...)` аннотацию. Кроме того, в `app.ts` подключён `helmet()`, CORS по белому списку и лимит тела JSON `1mb`.

6. **Почему для генерации PDF потребовались шрифты в `backend/assets/fonts/` и как решается проблема кириллицы в HTTP-заголовках?**  
   **Ответ:** Стандартные встроенные шрифты PDFKit поддерживают только однобайтовую кодировку Latin-1 и искажают кириллические символы. Поэтому в `backend/assets/fonts/` добавлены `Arial.ttf` и `Arial-Bold.ttf` с полной поддержкой Unicode, которые копируются в Docker-образ и регистрируются в `PDFDocument`. В заголовке `Content-Disposition` используется ASCII-имя `filename="resume-${id}.pdf"` и RFC 5987-суффикс `filename*=UTF-8''${encodeURIComponent(title)}.pdf`, чтобы Node.js не падал с ошибкой недопустимых символов в HTTP-заголовке при кириллических названиях резюме.

7. **Как работает аутентификация WebSocket и почему используется `noServer: true` вместо автоматического запуска сервера `ws`?**  
   **Ответ:** Режим `noServer: true` позволяет перехватывать событие `'upgrade'` общего `http.Server` и вручную маршрутизировать подключения: поддерживаются как канонический `/ws/notifications/:token`, так и совместимый `/ws?token=<jwt>`, а посторонние пути отсекаются ещё до апгрейда. После апгрейда токен проверяется через `jwt.verify`; при невалидном токене сервер закрывает сокет с пользовательским кодом `4001 Unauthorized`. Подключения хранятся в `Map<userId, Set<WebSocket>>`, что позволяет доставлять уведомления во все открытые вкладки одного пользователя и проверять «живость» сокетов каждые 30 секунд с помощью `ping`/`pong` heartbeat.

8. **Как сервер обрабатывает сбои и ограничения внешнего GitHub REST API?**  
   **Ответ:** Оба запроса (профиль и репозитории) выполняются параллельно с жёстким таймаутом `8000` мс через `AbortSignal.timeout(8000)`, что защищает воркеры Express от зависания. При наличии переменной `GITHUB_TOKEN` добавляется Bearer-авторизация для увеличения квоты запросов. Ответ `404` от GitHub транслируется в `404 NOT_FOUND`, `403`/`429` — в `429 GITHUB_RATE_LIMIT`, а сетевые ошибки, таймауты и `5xx` — в `502 GITHUB_UPSTREAM_ERROR`, чтобы фронтенд мог показать пользователю точную причину.

9. **Почему в `backend/tests/api.test.ts` используется `PGlite` и можно ли считать такие тесты полноценными интеграционными?**  
   **Ответ:** `api.test.ts` проверяет доступность живого PostgreSQL через TCP: если он запущен (например, в Docker или локально), тесты работают прямо с ним. Если же PostgreSQL не запущен, `PGlite` запускает настоящий движок PostgreSQL, скомпилированный в WebAssembly, с TCP-сокетом `PGLiteSocketServer`, куда `PrismaClient` подключается по стандартному wire-протоколу PostgreSQL. При этом схема накатывается из того же `prisma/schema.prisma`, работают `JSONB`, `TEXT[]`, индексы и `ON DELETE SET NULL`, а `Prisma` не мокируется.
