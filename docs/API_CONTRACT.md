# API & Architecture Contract — Resume Builder

**Status:** Approved Single Source of Truth (Milestone 1)  
**Project:** Веб-приложение для создания и редактирования резюме (Resume Builder)  
**Stack:** TypeScript, Node.js (Express), React (Vite + Tailwind CSS), PostgreSQL, Prisma ORM, `ws`, `pdfkit`, Zod, Docker

---

## 1. Conflict Reconciliation & Architectural Decisions

This contract resolves all discrepancies between `ORIGINAL_REQUEST.md`, `.agents/agents/architect.md`, `.agents/agents/backend-dev.md`, and `.agents/agents/frontend-dev.md`:

| Area | Decision (Authoritative) | Rationale |
|---|---|---|
| **Database Engine** | **PostgreSQL 16** (`provider = "postgresql"` in `backend/prisma/schema.prisma`, configured via `DATABASE_URL`). SQLite is **not** used. | Mandated by `ORIGINAL_REQUEST.md` (R2) and `architect.md`. Supports native `TEXT[]` (`String[]`) and `JSONB`. |
| **JSON & Query Naming** | **`camelCase`** in all REST JSON bodies, TypeScript DTOs, and query parameters (`search`, `sortBy`, `order`, `fullName`, `isPublic`, `createdAt`, `updatedAt`). Database columns use **`snake_case`** via Prisma `@map` / `@@map`. | Aligns TypeScript frontend/backend conventions (`backend-dev.md` `sortBy=updatedAt`) with PostgreSQL naming (`architect.md`). |
| **Resume Schema Fields** | Added `summary`, `contacts` (`contacts_json`), and `projects` (`projects_json`) alongside `title`, `fullName`, `position`, `skills`, `experience`, `education`, `isPublic`. | Required to store GitHub repository imports (R3) and realistic contact/about sections. |
| **WebSocket Endpoint** | **Canonical:** `WS /ws/notifications/:token`  
**Compatibility Alias:** `WS /ws?token=<jwt>` | Matches `architect.md` & `frontend-dev.md` while supporting `backend-dev.md`'s query format. Both use identical auth & payload logic. |
| **WebSocket Events** | Emitted on resume **`CREATE`**, **`UPDATE`**, **`EXPORT_PDF`**, **`DELETE`**, persisted in `notifications` table, pushed as `{ event: "notification", data: NotificationDTO }`. Also exposed via `GET /api/notifications` and `PATCH /api/notifications/:id/read`. | Ensures `notifications` table is actively used and avoids noisy notifications on simple reads/views. |
| **Public Resume Access** | `GET /api/resumes/:id` allows access to owner OR anyone if `isPublic === true`. Dedicated `GET /api/public/resumes/:id` exposes only `isPublic === true` resumes without leaking private ones. | Activates `isPublic` field cleanly for shareable resume links. |
| **PDF Cyrillic Support** | `pdfkit` **must** embed a Unicode TTF font with Cyrillic coverage (e.g., `DejaVuSans.ttf` / `Roboto-Regular.ttf` in `backend/assets/fonts/`). | Built-in PDFKit fonts (`Helvetica`) corrupt Cyrillic text. |
| **Ports & Proxying** | Backend `4000`, Vite dev `5173` (proxying `/api` & `/ws` -> `4000`), Docker Nginx `80` (host `3000:80`), PostgreSQL `5432`. | Eliminates CORS issues in dev & Docker production builds. |

---

## 2. Database Schema (PostgreSQL + Prisma)

### 2.1 Entity-Relationship Summary
- `users` `1 ──< N` `resumes` (Cascade delete: deleting a user removes their resumes)
- `users` `1 ──< N` `notifications` (Cascade delete: deleting a user removes their notifications)
- `resumes` `1 ──< N` `notifications` (Set Null on delete: deleting a resume preserves notification history with `resume_id = NULL`)

### 2.2 PostgreSQL Tables & Constraints

#### Table `users`
| Column | SQL Type | Constraints | Prisma Field |
|---|---|---|---|
| `id` | `UUID` | `PRIMARY KEY DEFAULT gen_random_uuid()` | `id String @id @default(uuid()) @db.Uuid` |
| `email` | `VARCHAR(255)` | `UNIQUE NOT NULL` | `email String @unique @db.VarChar(255)` |
| `password_hash` | `VARCHAR(255)` | `NOT NULL` | `passwordHash String @map("password_hash") @db.VarChar(255)` |
| `name` | `VARCHAR(120)` | `NULL` | `name String? @db.VarChar(120)` |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | `createdAt DateTime @default(now()) @map("created_at") @db.Timestamptz` |

#### Table `resumes`
| Column | SQL Type | Constraints | Prisma Field |
|---|---|---|---|
| `id` | `UUID` | `PRIMARY KEY DEFAULT gen_random_uuid()` | `id String @id @default(uuid()) @db.Uuid` |
| `user_id` | `UUID` | `NOT NULL REFERENCES users(id) ON DELETE CASCADE` | `userId String @map("user_id") @db.Uuid` |
| `title` | `VARCHAR(200)` | `NOT NULL` | `title String @db.VarChar(200)` |
| `full_name` | `VARCHAR(200)` | `NOT NULL` | `fullName String @map("full_name") @db.VarChar(200)` |
| `position` | `VARCHAR(200)` | `NOT NULL` | `position String @db.VarChar(200)` |
| `summary` | `TEXT` | `NOT NULL DEFAULT ''` | `summary String @default("") @db.Text` |
| `contacts_json` | `JSONB` | `NOT NULL DEFAULT '{}'` | `contacts Json @default("{}") @map("contacts_json") @db.JsonB` |
| `skills` | `TEXT[]` | `NOT NULL DEFAULT '{}'` | `skills String[] @default([])` |
| `experience_json` | `JSONB` | `NOT NULL DEFAULT '[]'` | `experience Json @default("[]") @map("experience_json") @db.JsonB` |
| `education_json` | `JSONB` | `NOT NULL DEFAULT '[]'` | `education Json @default("[]") @map("education_json") @db.JsonB` |
| `projects_json` | `JSONB` | `NOT NULL DEFAULT '[]'` | `projects Json @default("[]") @map("projects_json") @db.JsonB` |
| `is_public` | `BOOLEAN` | `NOT NULL DEFAULT false` | `isPublic Boolean @default(false) @map("is_public")` |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | `createdAt DateTime @default(now()) @map("created_at") @db.Timestamptz` |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | `updatedAt DateTime @updatedAt @map("updated_at") @db.Timestamptz` |

Indexes on `resumes`:
- `idx_resumes_user_id` on `(user_id)`
- `idx_resumes_updated_at` on `(updated_at DESC)`
- `idx_resumes_is_public` on `(is_public)`

#### Table `notifications`
| Column | SQL Type | Constraints | Prisma Field |
|---|---|---|---|
| `id` | `UUID` | `PRIMARY KEY DEFAULT gen_random_uuid()` | `id String @id @default(uuid()) @db.Uuid` |
| `user_id` | `UUID` | `NOT NULL REFERENCES users(id) ON DELETE CASCADE` | `userId String @map("user_id") @db.Uuid` |
| `resume_id` | `UUID` | `NULL REFERENCES resumes(id) ON DELETE SET NULL` | `resumeId String? @map("resume_id") @db.Uuid` |
| `type` | `VARCHAR(32)` | `NOT NULL` (`CREATE`, `UPDATE`, `EXPORT_PDF`, `DELETE`) | `type String @db.VarChar(32)` |
| `message` | `TEXT` | `NOT NULL` | `message String @db.Text` |
| `is_read` | `BOOLEAN` | `NOT NULL DEFAULT false` | `isRead Boolean @default(false) @map("is_read")` |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | `createdAt DateTime @default(now()) @map("created_at") @db.Timestamptz` |

Indexes on `notifications`:
- `idx_notifications_user_created` on `(user_id, created_at DESC)`
- `idx_notifications_user_unread` on `(user_id, is_read)`

### 2.3 Canonical `backend/prisma/schema.prisma`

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

## 3. Shared TypeScript DTOs & JSON Structures

```typescript
export interface UserDTO {
  id: string;
  email: string;
  name: string | null;
  createdAt: string; // ISO-8601 UTC timestamp
}

export interface ContactsData {
  email?: string;
  phone?: string;
  location?: string;
  website?: string;
  github?: string;
  linkedin?: string;
  telegram?: string;
}

export interface ExperienceItem {
  id?: string;
  company: string;
  position: string;
  startDate: string;          // e.g. "2022-03" or "Март 2022"
  endDate?: string | null;    // null or omitted when current === true
  current?: boolean;
  description?: string;
}

export interface EducationItem {
  id?: string;
  institution: string;
  degree: string;
  fieldOfStudy?: string;
  startDate: string;
  endDate?: string | null;
  description?: string;
}

export interface ProjectItem {
  id?: string;
  name: string;
  description?: string;
  url?: string;
  technologies?: string[];
  stars?: number;
}

export interface ResumeDTO {
  id: string;
  userId: string;
  title: string;
  fullName: string;
  position: string;
  summary: string;
  contacts: ContactsData;
  skills: string[];
  experience: ExperienceItem[];
  education: EducationItem[];
  projects: ProjectItem[];
  isPublic: boolean;
  createdAt: string;
  updatedAt: string;
}

export type NotificationType = 'CREATE' | 'UPDATE' | 'EXPORT_PDF' | 'DELETE';

export interface NotificationDTO {
  id: string;
  type: NotificationType;
  resumeId: string | null;
  message: string;
  isRead: boolean;
  createdAt: string;
}

export interface GitHubImportResponse {
  profile: {
    username: string;
    fullName: string | null;
    bio: string | null;
    avatarUrl: string;
    location: string | null;
    blog: string | null;
    profileUrl: string;
  };
  skills: string[];
  projects: ProjectItem[];
}

export interface ApiErrorDetail {
  field: string;
  message: string;
}

export interface ApiErrorResponse {
  error: string;
  code: string;
  details?: ApiErrorDetail[];
}
```

---

## 4. Standard Error Responses & Conventions

### 4.1 Conventions
- **Content-Type:** `application/json; charset=utf-8` (except `/export-pdf` which returns `application/pdf`).
- **Timestamps:** ISO-8601 strings in UTC (e.g., `"2026-11-28T22:00:00.000Z"`).
- **Security:** `passwordHash` MUST NEVER be returned in any API response.
- **UUID Validation:** Any `:id` path parameter (`resumes/:id`, `notifications/:id`) MUST be validated as UUID v4 (`z.string().uuid()`). Invalid UUID returns `400 Bad Request`.
- **Auth Header:** Protected endpoints require `Authorization: Bearer <jwt>`.

### 4.2 Standard Error Schema & Status Codes

| Status | `code` | When Returned | Example Body |
|---|---|---|---|
| `400` | `VALIDATION_ERROR` | Zod validation failure on body/query/params | `{"error":"Validation failed","code":"VALIDATION_ERROR","details":[{"field":"email","message":"Invalid email address"}]}` |
| `401` | `UNAUTHORIZED` | Missing/invalid/expired JWT or wrong login credentials | `{"error":"Unauthorized","code":"UNAUTHORIZED"}` |
| `403` | `FORBIDDEN` | Authenticated user does not own the requested resource | `{"error":"Access denied","code":"FORBIDDEN"}` |
| `404` | `NOT_FOUND` | Resume, notification, or GitHub user does not exist | `{"error":"Resume not found","code":"NOT_FOUND"}` |
| `409` | `CONFLICT` | Email already exists on registration | `{"error":"User with this email already exists","code":"CONFLICT"}` |
| `429` | `GITHUB_RATE_LIMIT` | GitHub API rate limit exceeded (`403`/`429` from GitHub) | `{"error":"GitHub API rate limit exceeded. Try again later or configure GITHUB_TOKEN.","code":"GITHUB_RATE_LIMIT"}` |
| `502` | `GITHUB_UPSTREAM_ERROR` | Network failure, timeout, or 5xx from GitHub API | `{"error":"Failed to fetch data from GitHub API","code":"GITHUB_UPSTREAM_ERROR"}` |
| `500` | `INTERNAL_SERVER_ERROR` | Unhandled server exception | `{"error":"Internal server error","code":"INTERNAL_SERVER_ERROR"}` |

---

## 5. REST API Endpoints

### 5.1 Healthcheck

#### `GET /api/health`
- **Auth:** None
- **Behavior:** Executes `SELECT 1` against PostgreSQL via Prisma (`$queryRaw`).
- **Response `200 OK`:**
```json
{
  "status": "ok",
  "database": "connected",
  "timestamp": "2026-11-28T22:10:00.000Z"
}
```
- **Response `503 Service Unavailable`** (if DB unreachable):
```json
{
  "status": "error",
  "database": "disconnected",
  "timestamp": "2026-11-28T22:10:00.000Z"
}
```

---

### 5.2 Authentication

#### `POST /api/auth/register`
- **Auth:** None
- **Request Body (Zod):**
  - `email`: `string` — valid email, trimmed, lowercased, max 255 chars (required)
  - `password`: `string` — min 6, max 100 chars (required)
  - `name`: `string` — trimmed, min 1, max 120 chars (optional)
```json
{
  "email": "ivan@example.com",
  "password": "StrongPassword123",
  "name": "Иван Иванов"
}
```
- **Behavior:** Hashes password with `bcryptjs` (salt rounds `>= 10`), stores user in `users`, signs JWT (`{ userId, email }`, expires per `JWT_EXPIRES_IN`).
- **Response `201 Created`:**
```json
{
  "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
  "user": {
    "id": "550e8400-e29b-41d4-a716-446655440000",
    "email": "ivan@example.com",
    "name": "Иван Иванов",
    "createdAt": "2026-11-28T22:00:00.000Z"
  }
}
```
- **Errors:** `400` (Zod validation), `409` (email already exists).

#### `POST /api/auth/login`
- **Auth:** None
- **Request Body (Zod):**
  - `email`: `string` — valid email, trimmed, lowercased (required)
  - `password`: `string` — min 1 char (required)
```json
{
  "email": "ivan@example.com",
  "password": "StrongPassword123"
}
```
- **Behavior:** Verifies `password` against `passwordHash` via `bcrypt.compare`, signs JWT.
- **Response `200 OK`:**
```json
{
  "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
  "user": {
    "id": "550e8400-e29b-41d4-a716-446655440000",
    "email": "ivan@example.com",
    "name": "Иван Иванов",
    "createdAt": "2026-11-28T22:00:00.000Z"
  }
}
```
- **Errors:** `400` (Zod validation), `401` (`Invalid email or password`).

#### `GET /api/auth/me`
- **Auth:** Required (`Authorization: Bearer <token>`)
- **Response `200 OK`:**
```json
{
  "user": {
    "id": "550e8400-e29b-41d4-a716-446655440000",
    "email": "ivan@example.com",
    "name": "Иван Иванов",
    "createdAt": "2026-11-28T22:00:00.000Z"
  }
}
```
- **Errors:** `401` (missing, expired, or invalid token, or user deleted).

---

### 5.3 Resumes

#### `GET /api/resumes`
- **Auth:** Required (`Authorization: Bearer <token>`)
- **Query Parameters (Zod validated):**
  - `search?: string` — optional trimmed search term. Filters owner's resumes where `title`, `fullName`, `position`, or `summary` contains `search` (case-insensitive), OR `skills` contains an element matching `search` (exact or case-insensitive substring match).
  - `sortBy?: 'updatedAt' | 'createdAt' | 'title' | 'fullName'` — default `'updatedAt'`.
  - `order?: 'asc' | 'desc'` — default `'desc'`.
- **Response `200 OK`:**
```json
{
  "resumes": [
    {
      "id": "a1b2c3d4-e5f6-4789-abcd-1234567890ef",
      "userId": "550e8400-e29b-41d4-a716-446655440000",
      "title": "Backend Node.js Developer",
      "fullName": "Иван Иванов",
      "position": "Senior TypeScript Engineer",
      "summary": "Разработка высоконагруженных REST и WebSocket сервисов.",
      "contacts": {
        "email": "ivan@example.com",
        "phone": "+375291234567",
        "location": "Минск",
        "github": "https://github.com/ivan-dev"
      },
      "skills": ["TypeScript", "Node.js", "PostgreSQL", "Docker"],
      "experience": [
        {
          "id": "exp-1",
          "company": "TechCorp",
          "position": "Backend Developer",
          "startDate": "2023-01",
          "endDate": null,
          "current": true,
          "description": "Проектирование микросервисов на Node.js и Prisma."
        }
      ],
      "education": [
        {
          "id": "edu-1",
          "institution": "БГУИР",
          "degree": "Бакалавр",
          "fieldOfStudy": "Программное обеспечение информационных технологий",
          "startDate": "2020-09",
          "endDate": "2024-06"
        }
      ],
      "projects": [
        {
          "id": "proj-1",
          "name": "resume-builder",
          "description": "Фуллстек конструктор резюме",
          "url": "https://github.com/ivan-dev/resume-builder",
          "technologies": ["TypeScript", "React", "PostgreSQL"],
          "stars": 15
        }
      ],
      "isPublic": false,
      "createdAt": "2026-11-28T22:00:00.000Z",
      "updatedAt": "2026-11-28T22:05:00.000Z"
    }
  ],
  "total": 1
}
```
- **Errors:** `400` (invalid `sortBy` or `order`), `401` (unauthorized).

#### `POST /api/resumes`
- **Auth:** Required
- **Request Body (Zod):**
  - `title`: `string` (trimmed, min 1, max 200, required)
  - `fullName`: `string` (trimmed, min 1, max 200, required)
  - `position`: `string` (trimmed, min 1, max 200, required)
  - `summary`: `string` (max 5000, optional, default `""`)
  - `contacts`: `ContactsData` (optional, default `{}`)
  - `skills`: `string[]` (each trimmed non-empty max 60 chars, max 50 items, optional, default `[]`)
  - `experience`: `ExperienceItem[]` (optional, default `[]`)
  - `education`: `EducationItem[]` (optional, default `[]`)
  - `projects`: `ProjectItem[]` (optional, default `[]`)
  - `isPublic`: `boolean` (optional, default `false`)
- **Side Effects:**
  1. Creates resume in `resumes`.
  2. Persists a `Notification` (`type: "CREATE"`, `resumeId: resume.id`, `message: "Создано резюме «${resume.title}»"`).
  3. Broadcasts WS notification event to `userId`.
- **Response `201 Created`:**
```json
{
  "resume": { "...ResumeDTO" }
}
```
- **Errors:** `400` (Zod validation), `401` (unauthorized).

#### `GET /api/resumes/:id`
- **Auth:** Optional (`Authorization: Bearer <token>`)
- **Access Rules:**
  - Validate `:id` as UUID (`400` if invalid).
  - Fetch resume (`404` if not found).
  - If `resume.isPublic === true`: return `200 OK` `{ resume }` for any caller (owner, other user, or anonymous).
  - If `resume.isPublic === false`:
    - Missing/invalid JWT -> `401 Unauthorized`.
    - Authenticated `req.user.id !== resume.userId` -> `403 Forbidden`.
    - Authenticated `req.user.id === resume.userId` -> `200 OK` `{ resume }`.
- **Response `200 OK`:**
```json
{
  "resume": { "...ResumeDTO" }
}
```

#### `GET /api/public/resumes/:id`
- **Auth:** None
- **Access Rules:**
  - Validate `:id` as UUID (`400` if invalid).
  - Returns `200 OK` `{ resume }` **only** if the resume exists and `isPublic === true`; otherwise returns `404 Not Found` (prevents probing private resume IDs).

#### `PUT /api/resumes/:id`
- **Auth:** Required (Owner only)
- **Request Body (Zod):** Same field schemas as `POST /api/resumes`, with all top-level fields `.optional()` (supports both full replacement from the editor and partial updates). Rejects unknown invalid types or empty `title`/`fullName`/`position` strings (`min(1)`) when provided.
- **Checks:** `400` (invalid UUID or Zod failure), `401`, `404` (not found), `403` (`resume.userId !== req.user.id`).
- **Side Effects:**
  1. Updates resume record and `updatedAt`.
  2. Persists a `Notification` (`type: "UPDATE"`, `resumeId: resume.id`, `message: "Резюме «${resume.title}» обновлено"`).
  3. Broadcasts WS notification event to `userId`.
- **Response `200 OK`:**
```json
{
  "resume": { "...ResumeDTO" }
}
```

#### `DELETE /api/resumes/:id`
- **Auth:** Required (Owner only)
- **Checks:** `400` (invalid UUID), `401`, `404`, `403` (`resume.userId !== req.user.id`).
- **Side Effects:**
  1. Deletes resume row from `resumes` (existing notifications for that resume automatically get `resume_id = NULL` via `ON DELETE SET NULL`).
  2. Persists a `Notification` (`type: "DELETE"`, `resumeId: null`, `message: "Резюме «${deletedTitle}» удалено"`).
  3. Broadcasts WS notification event to `userId`.
- **Response `200 OK`:**
```json
{
  "message": "Resume deleted successfully",
  "id": "a1b2c3d4-e5f6-4789-abcd-1234567890ef"
}
```

#### `GET /api/resumes/:id/export-pdf`
- **Auth:** Optional if `isPublic === true`, Required if `isPublic === false` (same visibility rule as `GET /api/resumes/:id`).
- **Behavior:**
  - Generates a multi-section A4 PDF using `pdfkit` (`fullName`, `position`, `contacts`, `summary`, `skills`, `experience`, `education`, `projects`).
  - **Mandatory Font Rule:** Registers and uses an embedded Unicode TrueType font with Cyrillic support (e.g., `backend/assets/fonts/DejaVuSans.ttf` and `DejaVuSans-Bold.ttf` or `Roboto-Regular.ttf` / `Roboto-Bold.ttf`). Built-in PDFKit fonts MUST NOT be used for text rendering.
- **Side Effects:**
  - Persists a `Notification` for `resume.userId` (`type: "EXPORT_PDF"`, `resumeId: resume.id`, `message: "Экспортирован PDF для резюме «${resume.title}»"`).
  - Broadcasts WS notification event to `resume.userId`.
- **Response `200 OK`:**
  - Header `Content-Type: application/pdf`
  - Header `Content-Disposition: attachment; filename="resume-${id}.pdf"` (strictly ASCII fallback in `filename="..."` to prevent header encoding errors on Cyrillic titles; optionally append `; filename*=UTF-8''${encodeURIComponent(title)}.pdf`).
  - Body: Binary PDF stream starting with `%PDF-1.`.
- **Errors:** `400` (invalid UUID), `401`, `403`, `404`.

---

### 5.4 Third-Party Integration (GitHub REST API)

#### `GET /api/integrations/github/:username`
- **Auth:** Required (`Authorization: Bearer <token>`)
- **Path Parameter Validation (Zod):**
  - `username`: matches GitHub username rules `^[a-zA-Z0-9](?:[a-zA-Z0-9]|-(?=[a-zA-Z0-9])){0,38}$` (`400` if invalid).
- **Upstream Requests:**
  1. `GET https://api.github.com/users/{username}`
  2. `GET https://api.github.com/users/{username}/repos?sort=updated&per_page=10&type=owner`
  - Headers: `Accept: application/vnd.github+json`, `User-Agent: resume-builder-app`, and `Authorization: Bearer ${process.env.GITHUB_TOKEN}` when `GITHUB_TOKEN` is non-empty.
  - Timeout: `8000` ms (`AbortSignal.timeout(8000)`).
- **Extraction Logic:**
  - `skills`: Deduplicated list of primary languages (`repo.language`) and repository topics (`repo.topics`) sorted by frequency/recency (capped at 20).
  - `projects`: Mapped from non-fork (or top public) repositories into `ProjectItem[]` (`name`, `description`, `url: html_url`, `technologies: [language, ...topics]`, `stars: stargazers_count`).
- **Response `200 OK`:**
```json
{
  "profile": {
    "username": "octocat",
    "fullName": "The Octocat",
    "bio": "GitHub mascot",
    "avatarUrl": "https://avatars.githubusercontent.com/u/583231?v=4",
    "location": "San Francisco",
    "blog": "https://github.blog",
    "profileUrl": "https://github.com/octocat"
  },
  "skills": ["TypeScript", "JavaScript", "Ruby"],
  "projects": [
    {
      "name": "Hello-World",
      "description": "My first repository on GitHub!",
      "url": "https://github.com/octocat/Hello-World",
      "technologies": ["TypeScript"],
      "stars": 2500
    }
  ]
}
```
- **Errors:** `400` (invalid username), `401` (unauthorized), `404` (`GITHUB_USER_NOT_FOUND`), `429` (`GITHUB_RATE_LIMIT`), `502` (`GITHUB_UPSTREAM_ERROR`).

---

### 5.5 Notifications

#### `GET /api/notifications`
- **Auth:** Required
- **Query Parameters (Zod):**
  - `limit?: number` (integer 1–100, default `20`)
  - `unreadOnly?: 'true' | 'false'` (boolean transform, default `false`)
- **Response `200 OK`:**
```json
{
  "notifications": [
    {
      "id": "c7f2a100-1111-4222-8333-444455556666",
      "type": "UPDATE",
      "resumeId": "a1b2c3d4-e5f6-4789-abcd-1234567890ef",
      "message": "Резюме «Backend Node.js Developer» обновлено",
      "isRead": false,
      "createdAt": "2026-11-28T22:15:00.000Z"
    }
  ],
  "unreadCount": 1
}
```

#### `PATCH /api/notifications/:id/read`
- **Auth:** Required (Owner only)
- **Checks:** `400` (invalid UUID), `401`, `404`, `403` (`notification.userId !== req.user.id`).
- **Response `200 OK`:**
```json
{
  "notification": {
    "id": "c7f2a100-1111-4222-8333-444455556666",
    "type": "UPDATE",
    "resumeId": "a1b2c3d4-e5f6-4789-abcd-1234567890ef",
    "message": "Резюме «Backend Node.js Developer» обновлено",
    "isRead": true,
    "createdAt": "2026-11-28T22:15:00.000Z"
  }
}
```

#### `PATCH /api/notifications/read-all`
- **Auth:** Required
- **Behavior:** Marks all unread notifications of `req.user.id` as `isRead = true`.
- **Response `200 OK`:**
```json
{
  "updatedCount": 3
}
```

---

## 6. WebSocket Contract

### 6.1 Connection Endpoints
The WebSocket server (`ws` attached to the Express HTTP server) accepts connections on both paths:
1. **Canonical endpoint:** `WS /ws/notifications/:token` (e.g., `ws://localhost:4000/ws/notifications/<jwt>`)
2. **Compatibility alias:** `WS /ws?token=<jwt>` (e.g., `ws://localhost:4000/ws?token=<jwt>`)

Any other WebSocket upgrade path MUST be rejected / closed (`4000` or socket destroyed).

### 6.2 Handshake Authentication & Lifecycle
1. Extract `<jwt>` from path segment `:token` (or `token` query param on `/ws`).
2. Verify `<jwt>` using `jsonwebtoken.verify(token, process.env.JWT_SECRET)`.
3. **Failure:** If token is missing, malformed, expired, or fails verification, immediately close the socket with close code **`4001`** and reason **`"Unauthorized"`**.
4. **Success:** Register the socket in an in-memory registry `Map<userId, Set<WebSocket>>` (supports multiple concurrent browser tabs per user). Remove socket on `close` / `error`.
5. **Heartbeat:** Server sends WebSocket protocol `ping` frames every `30000` ms and terminates sockets that do not respond with `pong` before the next cycle. Protocol `ping`/`pong` does **not** emit client `message` events.

### 6.3 Server-to-Client Event Payload
Triggered automatically on `POST /api/resumes` (`CREATE`), `PUT /api/resumes/:id` (`UPDATE`), `GET /api/resumes/:id/export-pdf` (`EXPORT_PDF`), and `DELETE /api/resumes/:id` (`DELETE`).

**JSON Text Frame:**
```json
{
  "event": "notification",
  "data": {
    "id": "c7f2a100-1111-4222-8333-444455556666",
    "type": "UPDATE",
    "resumeId": "a1b2c3d4-e5f6-4789-abcd-1234567890ef",
    "message": "Резюме «Backend Node.js Developer» обновлено",
    "isRead": false,
    "createdAt": "2026-11-28T22:15:00.000Z"
  }
}
```

- `data.type`: `"CREATE" | "UPDATE" | "EXPORT_PDF" | "DELETE"`
- `data.resumeId`: `string` (UUID) for `CREATE`, `UPDATE`, `EXPORT_PDF`; `null` for `DELETE`.
- **No extraneous welcome text frames** are sent on connection so both UI listeners and integration tests receive strictly notification frames on `message`.

---

## 7. Environment Variables, Ports & Docker Topology

### 7.1 Service & Port Map

| Service | Dev Port | Docker Internal Port | Docker Host Mapping | Notes |
|---|---|---|---|---|
| **PostgreSQL 16** | `5432` | `5432` | `5432:5432` | Persistent named volume `pgdata` |
| **Backend (Express + WS)** | `4000` | `4000` | `4000:4000` | Exposes `/api/*` and `/ws*` |
| **Frontend (Vite Dev)** | `5173` | — | — | Proxies `/api` -> `http://localhost:4000` and `/ws` -> `ws://localhost:4000` (`ws: true`) |
| **Frontend (Nginx Prod)** | — | `80` | `3000:80` | Serves SPA (`try_files`) + proxies `/api/` and `/ws` to `http://backend:4000` |

### 7.2 Environment Variables (`.env` / `.env.example`)

```env
# PostgreSQL
POSTGRES_USER=postgres
POSTGRES_PASSWORD=postgres
POSTGRES_DB=resume_builder
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/resume_builder?schema=public

# Backend
PORT=4000
NODE_ENV=development
JWT_SECRET=replace-with-secure-random-secret-min-32-chars
JWT_EXPIRES_IN=7d
CORS_ORIGIN=http://localhost:5173,http://localhost:3000
GITHUB_TOKEN=

# Frontend (Vite build/dev)
VITE_API_URL=
VITE_WS_URL=
```

- When `VITE_API_URL` is empty (`""`), frontend uses relative `/api/...` paths (handled seamlessly by Vite dev proxy and Docker Nginx reverse proxy).
- When `VITE_WS_URL` is empty (`""`), frontend derives `${window.location.protocol === 'https:' ? 'wss' : 'ws'}://${window.location.host}/ws/notifications/${token}`.
- In `docker-compose.yml`, the `backend` service overrides `DATABASE_URL` to `postgresql://postgres:postgres@postgres:5432/resume_builder?schema=public`, waits for `postgres` healthcheck (`pg_isready`), runs `npx prisma db push` on startup, and exposes healthcheck on `GET /api/health`.
