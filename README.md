# Веб-приложение для создания и редактирования резюме (Resume Builder)

Полнофункциональное фуллстек веб-приложение на **TypeScript** для создания, редактирования, поиска, сортировки, публикации и экспорта резюме в **PDF** с аутентификацией пользователей (JWT), интеграцией с **GitHub REST API** и уведомлениями в реальном времени через **WebSocket**.

---

## Содержание

- [Реализованные требования (R1–R5)](#реализованные-требования-r1r5)
- [Архитектура и технологический стек](#архитектура-и-технологический-стек)
- [Структура проекта](#структура-проекта)
- [Запуск приложения](#запуск-приложения)
  - [Вариант A: Docker Compose](#вариант-a-docker-compose)
  - [Вариант B: Локальная разработка](#вариант-b-локальная-разработка)
- [Тестирование и сборка](#тестирование-и-сборка)
- [Документация проекта](#документация-проекта)

---

## Реализованные требования (R1–R5)

- [x] **R1. Фуллстек веб-приложение для создания и редактирования резюме:**
  - Регистрация и вход пользователей (`bcryptjs`, JWT), защита маршрутов и строгая изоляция данных по владельцу (`userId`).
  - Полный CRUD для резюме: хранение заголовка, ФИО, должности, раздела «О себе», контактов (`JSONB`), навыков (`TEXT[]`), опыта работы (`JSONB`), образования (`JSONB`), проектов (`JSONB`) и флага публичности (`isPublic`).
  - Поиск по ключевым словам (название, ФИО, должность, описание, навыки — регистронезависимый) и сортировка (`updatedAt`, `createdAt`, `title`, `fullName` в порядке `asc` / `desc`).
  - Редактор резюме с предпросмотром в реальном времени (`ResumePreview`), поддержкой публичных ссылок (`/public/:id`) и адаптивной вёрсткой (`360px–1920px`).
  - Экспорт резюме в **PDF** (`pdfkit` со встроенным TrueType-шрифтом `Arial.ttf` / `Arial-Bold.ttf` для корректной поддержки кириллицы).
  - Уведомления в реальном времени по **WebSocket** (`ws`) при создании, обновлении, экспорте PDF и удалении резюме, с сохранением истории в PostgreSQL и отображением toast-уведомлений и счётчика непрочитанных сообщений в интерфейсе.
- [x] **R2. Технологический стек и инфраструктура:**
  - **TypeScript**, **Node.js (Express)**, **React (Vite + Tailwind CSS)**, **PostgreSQL 16**, **Prisma ORM**, **Docker / Docker Compose**, **Git**.
  - Единый контракт взаимодействия зафиксирован в [`docs/API_CONTRACT.md`](docs/API_CONTRACT.md).
- [x] **R3. Интеграция со сторонними сервисами:**
  - Интеграция с **GitHub REST API** (`GET /api/integrations/github/:username`): загрузка профиля пользователя и до 10 собственных репозиториев, автоматическое извлечение навыков (языки и `topics`, до 20 уникальных значений) и проектов со звёздами, ссылками и стеком технологий с последующим выборочным применением в редакторе резюме.
- [x] **R4. Документация и отчёт по ГОСТ / СТП 01-2017:**
  - Подготовлен `README.md` в корне репозитория и сгенерирована пояснительная записка к курсовому проекту [`docs/coursework_report.docx`](docs/coursework_report.docx) с использованием `.agents/skills/bsuir-word-docs`.
- [x] **R5. Отчёты для защиты проекта:**
  - Подготовлены отдельные подробные отчёты по серверной части ([`docs/BACKEND_REPORT.md`](docs/BACKEND_REPORT.md)) и клиентской части ([`docs/FRONTEND_REPORT.md`](docs/FRONTEND_REPORT.md)) с описанием архитектуры, взаимодействия модулей и листингами кода.

---

## Архитектура и технологический стек

Приложение построено по клиент-серверной архитектуре с разделением на SPA-фронтенд, REST/WebSocket-бэкенд и реляционную СУБД PostgreSQL:

| Слой | Технологии и библиотеки | Назначение |
|---|---|---|
| **Frontend (SPA)** | React 18, TypeScript, Vite, Tailwind CSS, React Router v6, Lucide React | Маршрутизация, формы авторизации, дашборд с поиском/сортировкой, двухпанельный редактор с live-предпросмотром, модальное окно импорта GitHub, toast-уведомления и колокольчик уведомлений |
| **Backend (API & WS)** | Node.js, TypeScript, Express, Zod, `bcryptjs`, `jsonwebtoken`, `helmet`, `cors`, `ws`, `pdfkit` | REST API (`/api/*`), валидация входных данных (Zod), JWT-аутентификация, генерация PDF с кириллицей, WebSocket-хаб (`NotificationHub`) с heartbeat `ping/pong` (`30 с`) и поддержкой `/ws/notifications/:token` и `/ws?token=<jwt>` |
| **База данных и ORM** | PostgreSQL 16, Prisma ORM (`@prisma/client`) | Таблицы `users`, `resumes`, `notifications` (`UUID`, `TEXT[]`, `JSONB`, `TIMESTAMPTZ`, каскадное удаление резюме и `ON DELETE SET NULL` для сохранения истории уведомлений) |
| **Внешние интеграции** | GitHub REST API v3 (`fetch` с таймаутом `8000 мс`) | Автозаполнение профиля, навыков и репозиториев через `GET /api/integrations/github/:username` |
| **Контейнеризация** | Docker, Docker Compose, Nginx (`nginx:alpine`) | Изолированный запуск PostgreSQL, Express/WS-бэкенда и раздачи статики фронтенда с обратным проксированием `/api/` и `/ws` |
| **Тестирование** | Vitest, Supertest, `@electric-sql/pglite`, `@electric-sql/pglite-socket` | Модульные тесты и сквозные интеграционные тесты REST API, БД, PDF и WebSocket |

### Основные маршруты API

- **Служебные:** `GET /api/health` (проверка соединения с PostgreSQL через `SELECT 1`).
- **Аутентификация:** `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`.
- **Резюме:** `GET /api/resumes` (`search`, `sortBy`, `order`), `POST /api/resumes`, `GET /api/resumes/:id`, `PUT /api/resumes/:id`, `DELETE /api/resumes/:id`, `GET /api/resumes/:id/export-pdf`, `GET /api/public/resumes/:id`.
- **Интеграции:** `GET /api/integrations/github/:username`.
- **Уведомления:** `GET /api/notifications`, `PATCH /api/notifications/:id/read`, `PATCH /api/notifications/read-all`.
- **WebSocket:** `WS /ws/notifications/:token` (канонический) и `WS /ws?token=<jwt>` (алиас совместимости).

---

## Структура проекта

```text
spp_cource_project/
├── .env.example                    # Шаблон переменных окружения
├── .gitignore                      # Исключения Git (node_modules, dist, .env и т.д.)
├── docker-compose.yml              # Оркестрация PostgreSQL 16, backend и frontend (Nginx)
├── README.md                       # Общая документация проекта
├── docs/
│   ├── API_CONTRACT.md             # Единый контракт БД, REST API и WebSocket
│   ├── coursework_report.docx      # Пояснительная записка к курсовому проекту (СТП 01-2017)
│   ├── BACKEND_REPORT.md           # Отчёт по серверной части для защиты
│   └── FRONTEND_REPORT.md          # Отчёт по клиентской части для защиты
├── backend/
│   ├── Dockerfile                  # Многоэтапная сборка backend (Node 20 Alpine + Prisma)
│   ├── package.json
│   ├── tsconfig.json
│   ├── assets/fonts/               # TrueType-шрифты Arial.ttf и Arial-Bold.ttf для PDFKit
│   ├── prisma/
│   │   └── schema.prisma           # Схема БД PostgreSQL (User, Resume, Notification)
│   ├── src/
│   │   ├── app.ts                  # Инициализация Express, helmet, cors и маршрутов
│   │   ├── server.ts               # HTTP-сервер, подключение NotificationHub и graceful shutdown
│   │   ├── config/env.ts           # Загрузка и нормализация переменных окружения
│   │   ├── db/prisma.ts            # Singleton-клиент PrismaClient
│   │   ├── middleware/             # auth.ts (requireAuth / optionalAuth), errorHandler.ts
│   │   ├── routes/                 # auth, health, resumes, publicResumes, integrations, notifications
│   │   ├── services/               # authService, resumeService, pdfService, githubService, notificationService
│   │   ├── types/                  # DTO-интерфейсы и расширение Request.user
│   │   ├── utils/                  # AppError, mappers
│   │   ├── validators/             # Zod-схемы валидации запросов и параметров
│   │   └── ws/notificationHub.ts   # WebSocket-сервер уведомлений с JWT-аутентификацией и ping/pong
│   └── tests/
│       ├── unit.test.ts            # Модульные тесты (Zod, GitHub mapping, PDF, NotificationHub)
│       └── api.test.ts             # Интеграционные тесты API, БД, PDF и WebSocket
└── frontend/
    ├── Dockerfile                  # Сборка Vite SPA + Nginx образ
    ├── nginx.conf                  # Конфигурация SPA fallback и прокси /api/, /ws -> backend:4000
    ├── package.json
    ├── tailwind.config.js
    ├── tsconfig.json
    ├── vite.config.ts              # Настройка Vite dev-сервера и прокси к localhost:4000
    └── src/
        ├── App.tsx                 # Маршруты и обёртки ProtectedRoute / GuestOnlyRoute
        ├── main.tsx
        ├── index.css
        ├── api/                    # HTTP/WS клиент, модули auth, resumes, integrations, notifications
        ├── components/             # Layout, ResumePreview, GitHubImportModal, NotificationBell, ToastContainer, ConfirmModal
        ├── context/                # AuthContext, NotificationContext (WebSocket + переподключение)
        ├── pages/                  # LoginPage, RegisterPage, DashboardPage, ResumeEditorPage, PublicResumePage
        ├── types/api.ts            # Типы DTO на стороне клиента
        └── utils/sanitize.ts       # Форматирование дат и вспомогательные функции
```

---

## Запуск приложения

### Вариант A: Docker Compose

1. Создайте файл `.env` на основе шаблона (при необходимости задайте `JWT_SECRET` и `GITHUB_TOKEN`):

   ```bash
   cp .env.example .env
   ```

   *(В PowerShell: `Copy-Item .env.example .env`)*

2. Соберите и запустите контейнеры:

   ```bash
   docker-compose up --build
   ```

3. После прохождения healthcheck-проверок (`postgres` -> `backend` с автоматическим `npx prisma db push` -> `frontend`) сервисы будут доступны по портам:
   - **Frontend (Nginx SPA):** `http://localhost:3000`
   - **Backend (REST API & WebSocket):** `http://localhost:4000` (healthcheck: `http://localhost:4000/api/health`)
   - **PostgreSQL 16:** `localhost:5432` (БД `resume_builder`)

---

### Вариант B: Локальная разработка

Требуются **Node.js 20+** и запущенный экземпляр **PostgreSQL 16**.

1. Скопируйте `.env.example` в `.env` в корне проекта и укажите актуальный `DATABASE_URL`:

   ```bash
   cp .env.example .env
   ```

2. Запустите серверную часть (`backend/`):

   ```bash
   cd backend
   npm install
   npx prisma generate
   npx prisma db push
   npm run dev
   ```

   Сервер запустится на `http://localhost:4000`.

3. В отдельном терминале запустите клиентскую часть (`frontend/`):

   ```bash
   cd frontend
   npm install
   npm run dev
   ```

   Dev-сервер Vite запустится на `http://localhost:5173` с автоматическим проксированием `/api` и `/ws` на `http://localhost:4000`.

---

## Тестирование и сборка

### Запуск тестов (`backend/`)

```bash
cd backend
npm test
```

Набор тестов включает **28 тестов** в двух файлах:
- `tests/unit.test.ts` (7 модульных тестов): проверка `updateResumeSchema` без перезаписи отсутствующих полей при частичном `PUT`, нормализация пустых строк в Zod, маппинг ответов/ошибок GitHub API, генерация PDF с кириллицей и фильтрацией небезопасных URI (`javascript:`/`data:`, Guardrail #6), аутентификация (закрытие `4001`) и маршруты `NotificationHub`.
- `tests/api.test.ts` (21 интеграционный тест): проверка `/api/health`, регистрации/входа и `bcryptjs`-хеширования, Zod `400 VALIDATION_ERROR`, CRUD резюме, поиска и сортировки, изоляции владельца и публичного доступа, `ON DELETE SET NULL` для уведомлений, экспорта PDF, интеграции с GitHub и доставки реальных WebSocket-уведомлений.

**Механизм подключения к БД в `tests/api.test.ts`:**
1. **Живой PostgreSQL:** при старте тест проверяет TCP-доступность хоста и порта из `DATABASE_URL` (из окружения или `.env`). Если PostgreSQL доступен, выполняется `npx prisma db push --skip-generate`, и тесты работают против реального сервера БД.
2. **Автоматический fallback на `PGlite`:** если локальный PostgreSQL не запущен, тест автоматически поднимает встроенный in-process движок PostgreSQL WASM (`@electric-sql/pglite` + `@electric-sql/pglite-socket`) на свободном порту `127.0.0.1`, применяет SQL-схему, сгенерированную напрямую из `prisma/schema.prisma` (`npx prisma migrate diff --from-empty --to-schema-datamodel prisma/schema.prisma --script`), и выполняет все запросы через `PrismaClient`.

### Проверка production-сборки

- **Backend:**
  ```bash
  cd backend
  npm run build
  ```
- **Frontend:**
  ```bash
  cd frontend
  npm run build
  ```
  *(Выполняет проверку типов `tsc --noEmit` и сборку бандла `vite build` в `frontend/dist/`.)*

---

## Документация проекта

- [`docs/API_CONTRACT.md`](docs/API_CONTRACT.md) — спецификация схемы БД PostgreSQL, REST API, WebSocket-протокола, DTO и кодов ошибок.
- [`docs/coursework_report.docx`](docs/coursework_report.docx) — пояснительная записка к курсовому проекту, оформленная по СТП 01-2017 (ГОСТ 2.105).
- [`docs/BACKEND_REPORT.md`](docs/BACKEND_REPORT.md) — подробный технический отчёт по серверной части для защиты курсового проекта.
- [`docs/FRONTEND_REPORT.md`](docs/FRONTEND_REPORT.md) — подробный технический отчёт по клиентской части для защиты курсового проекта.
