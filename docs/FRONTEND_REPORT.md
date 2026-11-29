# Технический отчёт по клиентской части (Frontend)

**Проект:** Веб-приложение для создания и редактирования резюме (Resume Builder)  
**Стек клиентской части:** React 18.3, TypeScript 5.6, Vite 5.4, Tailwind CSS 3.4, React Router 6, Lucide React, Nginx (Docker)  
**Единый контракт API и БД:** `docs/API_CONTRACT.md`

---

## 1. Назначение и архитектура клиентской части

Клиентская часть (`frontend/`) представляет собой адаптивное одностраничное веб-приложение (SPA), обеспечивающее регистрацию и вход пользователей, управление списком резюме с поиском и сортировкой, интерактивный редактор резюме с мгновенным предпросмотром (Live Preview), импорт профиля, навыков и проектов из GitHub, экспорт резюме в PDF, публичный просмотр резюме по прямой ссылке и отображение уведомлений в реальном времени через WebSocket.

### 1.1 Структура модулей `frontend/src/`

| Слой / каталог | Файлы | Назначение |
|---|---|---|
| **Точка входа и стили** | `src/main.tsx`, `src/index.css` | Монтирование React 18 (`StrictMode`), подключение директив Tailwind CSS, ограничение минимальной ширины (`min-width: 320px; overflow-x: hidden`) и стилизация скроллбаров (`.custom-scrollbar`). |
| **Маршрутизация** | `src/App.tsx` | Конфигурация `BrowserRouter`, иерархия контекстов `AuthProvider` → `NotificationProvider`, маршрутные гарды `ProtectedRoute` и `GuestOnlyRoute`. |
| **Типы контракта** | `src/types/api.ts` | TypeScript-интерфейсы DTO и payload, синхронизированные с `docs/API_CONTRACT.md` и `backend/src/types/dto.ts`. |
| **Слой API** | `src/api/client.ts`, `auth.ts`, `resumes.ts`, `integrations.ts`, `notifications.ts` | Централизованный HTTP-клиент `apiFetch`, класс `ApiError`, скачивание PDF через `Blob`, обёртки над REST-эндпоинтами. |
| **Утилиты** | `src/utils/sanitize.ts` | Очистка необязательных пустых полей перед отправкой на бэкенд (`sanitizeResumePayload`) и локализованное форматирование дат (`Intl.DateTimeFormat('ru-RU')`). |
| **Состояние (Context)** | `src/context/AuthContext.tsx`, `src/context/NotificationContext.tsx` | Глобальное состояние сессии JWT, подключение и переподключение WebSocket, лента уведомлений и очередь toast-уведомлений. |
| **Компоненты UI** | `Layout.tsx`, `NotificationBell.tsx`, `ToastContainer.tsx`, `ResumePreview.tsx`, `GitHubImportModal.tsx`, `ConfirmModal.tsx` | Переиспользуемые интерфейсные блоки: шапка, колокольчик уведомлений, всплывающие тосты, рендер резюме, модальные окна импорта GitHub и подтверждения удаления. |
| **Страницы** | `LoginPage.tsx`, `RegisterPage.tsx`, `DashboardPage.tsx`, `ResumeEditorPage.tsx`, `PublicResumePage.tsx` | Экраны аутентификации, дашборд резюме, split-screen редактор, автономная публичная страница резюме. |

### 1.2 Схема маршрутизации и провайдеров (`App.tsx`)

В `src/App.tsx` настроены три режима доступа к маршрутам:
- **Открытый публичный маршрут:** `/public/:id` (`PublicResumePage`) — рендерится без `Layout` авторизованного пользователя и работает без JWT-токена.
- **Только для гостей (`GuestOnlyRoute`):** `/login`, `/register` — если пользователь уже авторизован, автоматически перенаправляется на `/`.
- **Защищённые маршруты (`ProtectedRoute`):** `/` (`DashboardPage`), `/resumes/new` и `/resumes/:id` (`ResumeEditorPage`) — при отсутствии валидной сессии перенаправляют на `/login` с сохранением исходного пути в `location.state.from`. Пока идёт начальная проверка токена (`isLoading`), отображается `FullscreenLoader`.

```tsx
// frontend/src/App.tsx (фрагмент)
export const App: React.FC = () => {
  return (
    <BrowserRouter>
      <AuthProvider>
        <NotificationProvider>
          <Routes>
            <Route path="/public/:id" element={<PublicResumePage />} />

            <Route
              path="/login"
              element={
                <GuestOnlyRoute>
                  <Layout>
                    <LoginPage />
                  </Layout>
                </GuestOnlyRoute>
              }
            />
            <Route
              path="/register"
              element={
                <GuestOnlyRoute>
                  <Layout>
                    <RegisterPage />
                  </Layout>
                </GuestOnlyRoute>
              }
            />

            <Route
              path="/"
              element={
                <ProtectedRoute>
                  <Layout>
                    <DashboardPage />
                  </Layout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/resumes/new"
              element={
                <ProtectedRoute>
                  <Layout>
                    <ResumeEditorPage />
                  </Layout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/resumes/:id"
              element={
                <ProtectedRoute>
                  <Layout>
                    <ResumeEditorPage />
                  </Layout>
                </ProtectedRoute>
              }
            />

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </NotificationProvider>
      </AuthProvider>
    </BrowserRouter>
  );
};
```

---

## 2. Типизация DTO и санитизация данных

### 2.1 Синхронизация контракта (`src/types/api.ts`)

Все запросы и ответы строго типизированы в `frontend/src/types/api.ts` в полном соответствии с `docs/API_CONTRACT.md`. Используются единые `camelCase`-имена полей (`fullName`, `isPublic`, `startDate`, `endDate`, `createdAt`, `updatedAt`), типы сортировки (`ResumeSortBy`, `SortOrder`), типы уведомлений (`'CREATE' | 'UPDATE' | 'EXPORT_PDF' | 'DELETE'`) и структура ошибок сервера (`ApiErrorResponse` с массивом `ApiErrorDetail`).

```typescript
// frontend/src/types/api.ts (ключевые типы)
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
  startDate: string;
  endDate?: string | null;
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

export interface ResumePayload {
  title: string;
  fullName: string;
  position: string;
  summary?: string;
  contacts?: ContactsData;
  skills?: string[];
  experience?: ExperienceItem[];
  education?: EducationItem[];
  projects?: ProjectItem[];
  isPublic?: boolean;
}
```

### 2.2 Предобработка и санитизация формы (`src/utils/sanitize.ts`)

В контролируемых `<input>` и `<textarea>` React пустые поля хранятся как пустые строки `""`. Если отправить `contacts: { email: "" }` или `projects: [{ name: "app", url: "" }]` напрямую в `POST`/`PUT`, то строгая валидация на сервере (например, `z.string().email()`) может отклонить запрос, а в `JSONB`-столбцах базы данных накопится «мусор» из пустых ключей.

Функция `sanitizeResumePayload` (вызываемая в `src/api/resumes.ts` перед каждым `createResume` и `updateResume`):
- удаляет пустые необязательные строковые поля (`trimOrUndefined`) в `contacts`, `experience`, `education` и `projects`;
- для опыта работы с флагом `current: true` явно устанавливает `endDate: null`, а при `current: false` удаляет пустой `endDate`;
- дедуплицирует массив `skills` без учёта регистра с сохранением исходного написания;
- очищает массив `technologies` в каждом проекте от пустых строк.

```typescript
// frontend/src/utils/sanitize.ts (ключевые фрагменты)
function trimOrUndefined(value?: string | null): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function sanitizeContacts(contacts?: ContactsData): ContactsData {
  if (!contacts) return {};
  const result: ContactsData = {};
  const fields: (keyof ContactsData)[] = [
    'email',
    'phone',
    'location',
    'website',
    'github',
    'linkedin',
    'telegram',
  ];
  for (const key of fields) {
    const cleaned = trimOrUndefined(contacts[key]);
    if (cleaned !== undefined) {
      result[key] = cleaned;
    }
  }
  return result;
}

export function sanitizeResumePayload(data: ResumePayload): ResumePayload {
  const uniqueSkills: string[] = [];
  const seenSkills = new Set<string>();
  for (const s of data.skills ?? []) {
    const trimmed = s.trim();
    if (trimmed && !seenSkills.has(trimmed.toLowerCase())) {
      seenSkills.add(trimmed.toLowerCase());
      uniqueSkills.push(trimmed);
    }
  }

  return {
    title: data.title.trim(),
    fullName: data.fullName.trim(),
    position: data.position.trim(),
    summary: (data.summary ?? '').trim(),
    contacts: sanitizeContacts(data.contacts),
    skills: uniqueSkills,
    experience: sanitizeExperience(data.experience ?? []),
    education: sanitizeEducation(data.education ?? []),
    projects: sanitizeProjects(data.projects ?? []),
    isPublic: Boolean(data.isPublic),
  };
}
```

---

## 3. HTTP-клиент, авторизация и скачивание PDF

### 3.1 HTTP-клиент `apiFetch` и экспорт PDF через `Blob` (`src/api/client.ts`)

Модуль `src/api/client.ts` инкапсулирует работу с токеном в `localStorage` (`resume_builder_token`), формирование URL для REST и WebSocket (`buildWsUrl`) и обёртку над `fetch`:

- **Относительные пути по умолчанию:** если `VITE_API_URL` пуст (`""`), `API_BASE_URL` равен `""` — запросы идут на `/api/...` текущего домена, где их прозрачно проксирует Vite в dev-режиме или Nginx в Docker (без проблем CORS).
- **Унификация ошибок (`ApiError`):** при `!response.ok` тело ответа парсится как `ApiErrorResponse` и пробрасывается как `new ApiError(status, message, code, details)`, что позволяет страницам обрабатывать конкретные статусы (`401`, `404`, `409`, `429`, `502`) и ошибки валидации полей.
- **Авторизованное скачивание PDF (`downloadResumePdf`):** обычная HTML-ссылка `<a href="/api/resumes/:id/export-pdf">` не может передать заголовок `Authorization: Bearer <token>`, поэтому для приватных резюме сервер вернул бы `401`. Вместо этого `downloadResumePdf` выполняет `fetch` с Bearer-заголовком, читает бинарный поток в `Blob`, создаёт временный объектный URL через `URL.createObjectURL(blob)`, инициирует загрузку через скрытый `<a download="...pdf">` (с очисткой недопустимых в ОС символов `/[\\/:*?"<>|]+/g`) и освобождает память вызовом `URL.revokeObjectURL(objectUrl)` через 1 секунду.

```typescript
// frontend/src/api/client.ts (ключевые фрагменты)
export async function apiFetch<T>(
  path: string,
  options: ApiFetchOptions = {},
): Promise<T> {
  const { body, auth = true, headers: customHeaders, ...rest } = options;

  const headers = new Headers(customHeaders);
  if (body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  if (auth) {
    const token = getStoredToken();
    if (token && !headers.has('Authorization')) {
      headers.set('Authorization', `Bearer ${token}`);
    }
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...rest,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  if (!response.ok) {
    let errorData: Partial<ApiErrorResponse> | null = null;
    try {
      errorData = (await response.json()) as Partial<ApiErrorResponse>;
    } catch {
      errorData = null;
    }

    const message =
      errorData?.error ||
      `Ошибка запроса (${response.status} ${response.statusText})`;
    const code = errorData?.code || 'HTTP_ERROR';
    throw new ApiError(response.status, message, code, errorData?.details);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

export async function downloadResumePdf(
  resumeId: string,
  title?: string,
): Promise<void> {
  const headers = new Headers();
  const token = getStoredToken();
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const response = await fetch(
    `${API_BASE_URL}/api/resumes/${encodeURIComponent(resumeId)}/export-pdf`,
    {
      method: 'GET',
      headers,
    },
  );

  if (!response.ok) {
    let errorData: Partial<ApiErrorResponse> | null = null;
    try {
      errorData = (await response.json()) as Partial<ApiErrorResponse>;
    } catch {
      errorData = null;
    }
    throw new ApiError(
      response.status,
      errorData?.error || 'Не удалось экспортировать PDF',
      errorData?.code || 'PDF_EXPORT_ERROR',
      errorData?.details,
    );
  }

  const blob = await response.blob();
  const safeBaseName = title
    ? title
        .trim()
        .replace(/[\\/:*?"<>|]+/g, '_')
        .slice(0, 60)
    : '';
  const filename = safeBaseName ? `${safeBaseName}.pdf` : `resume-${resumeId}.pdf`;

  const objectUrl = URL.createObjectURL(blob);
  try {
    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  } finally {
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  }
}
```

### 3.2 Контекст аутентификации и гидратация `/api/auth/me` (`AuthContext.tsx`)

`AuthProvider` при инициализации читает JWT из `localStorage`. Если токен найден, флаг `isLoading` изначально равен `true`, а `useEffect` выполняет запрос `fetchCurrentUser()` (`GET /api/auth/me`):
- При успешном ответе в состояние сохраняется актуальный `UserDTO`.
- При любой ошибке (включая `401 Unauthorized`, если токен истёк или пользователь удалён) токен удаляется из `localStorage` (`setStoredToken(null)`), а `token` и `user` сбрасываются в `null`, после чего `ProtectedRoute` перенаправляет на `/login`.
- Флаг `cancelled` защищает от обновления состояния размонтированного компонента (в том числе при двойном монтировании в React 18 `StrictMode`).

```tsx
// frontend/src/context/AuthContext.tsx (фрагмент)
export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [user, setUser] = useState<UserDTO | null>(null);
  const [token, setToken] = useState<string | null>(() => getStoredToken());
  const [isLoading, setIsLoading] = useState<boolean>(() => Boolean(getStoredToken()));

  useEffect(() => {
    let cancelled = false;
    const stored = getStoredToken();

    if (!stored) {
      setIsLoading(false);
      return;
    }

    (async () => {
      try {
        const res = await fetchCurrentUser();
        if (!cancelled) {
          setUser(res.user);
          setToken(stored);
        }
      } catch {
        if (!cancelled) {
          setStoredToken(null);
          setToken(null);
          setUser(null);
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);
```

---

## 4. Real-time WebSocket-уведомления и Toast UI

### 4.1 Подключение WebSocket, защита от `4001` и экспоненциальный backoff (`NotificationContext.tsx`)

`NotificationProvider` управляет как историей уведомлений через REST API, так и постоянным WebSocket-каналом:

1. **Синхронизация REST + WebSocket:** как только пользователь авторизован (`isAuthenticated && token`), вызывается `refreshNotifications()` (`GET /api/notifications?limit=30&unreadOnly=false`) и открывается WebSocket по адресу `buildWsUrl(token)` — по умолчанию `${protocol}://${window.location.host}/ws/notifications/${encodedToken}`.
2. **Дедупликация при слиянии:** при получении фрейма `{ event: 'notification', data }` в `socket.onmessage` проверяется наличие `notif.id` в массиве `notifications`. Это исключает дублирование, если уведомление уже пришло в начальной REST-выборке.
3. **Защита от цикла переподключений (`4001`) и Backoff:**
   - При закрытии соединения с кодом **`4001`** (отказ сервера в аутентификации JWT) переподключение **прекращается** (`if (closeEvent.code === 4001) return;`).
   - При сетевых обрывах выполняется повторное подключение с экспоненциальной задержкой `Math.min(10000, 1000 * Math.pow(2, attempt))` (1 с → 2 с → 4 с → 8 с → 10 с). После успешного `onopen` счётчик `attempt` сбрасывается в `0`.
4. **Оптимистичное обновление статусов:** `markAsRead` и `markAllAsRead` мгновенно обновляют UI и счётчик `unreadCount`, а в случае сетевой ошибки откатывают состояние вызовом `refreshNotifications()`.
5. **Очередь тостов:** `pushToast` хранит до 5 активных уведомлений и автоматически удаляет каждое через `5000` мс с очисткой всех таймеров при размонтировании.

```tsx
// frontend/src/context/NotificationContext.tsx (фрагмент жизненного цикла WebSocket)
  useEffect(() => {
    if (!isAuthenticated || !token) {
      setNotifications([]);
      setUnreadCount(0);
      setWsStatus('disconnected');
      return;
    }

    void refreshNotifications();

    let isDisposed = false;
    let socket: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let attempt = 0;

    const connect = () => {
      if (isDisposed) return;
      setWsStatus('connecting');

      try {
        socket = new WebSocket(buildWsUrl(token));
      } catch {
        setWsStatus('disconnected');
        return;
      }

      socket.onopen = () => {
        if (isDisposed) return;
        attempt = 0;
        setWsStatus('connected');
      };

      socket.onmessage = (event) => {
        if (isDisposed) return;
        try {
          const parsed = JSON.parse(
            String(event.data),
          ) as Partial<WebSocketNotificationMessage>;
          if (parsed?.event === 'notification' && parsed.data) {
            const notif = parsed.data;
            setNotifications((prev) => {
              if (prev.some((existing) => existing.id === notif.id)) {
                return prev;
              }
              return [notif, ...prev].slice(0, 50);
            });
            if (!notif.isRead) {
              setUnreadCount((prev) => prev + 1);
            }
            pushToast(
              notif.type,
              NOTIFICATION_TITLES[notif.type] ?? 'Уведомление',
              notif.message,
            );
          }
        } catch {
          // Ignore non-JSON or malformed frames
        }
      };

      socket.onclose = (closeEvent) => {
        if (isDisposed) return;
        setWsStatus('disconnected');
        // Do not reconnect if server rejected auth with 4001
        if (closeEvent.code === 4001) return;

        const delayMs = Math.min(10000, 1000 * Math.pow(2, attempt));
        attempt += 1;
        reconnectTimer = window.setTimeout(connect, delayMs);
      };

      socket.onerror = () => {
        // onclose handles reconnect
      };
    };

    connect();

    return () => {
      isDisposed = true;
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
      }
      if (socket && socket.readyState <= WebSocket.OPEN) {
        socket.close();
      }
    };
  }, [isAuthenticated, token, pushToast, refreshNotifications]);
```

### 4.2 `NotificationBell.tsx` и `ToastContainer.tsx`

- **`NotificationBell.tsx`:** отображает кнопку с колокольчиком, бейдж количества непрочитанных (`99+` при >99) и цветной индикатор состояния WebSocket (`Live` зелёный, `connecting` янтарный, `Offline` серый). Выпадающий список уведомлений адаптирован под узкие экраны: на мобильных используется `fixed inset-x-3 top-16`, а на `sm:` — `sm:absolute sm:right-0 sm:w-96`. Закрытие панели происходит по клику вне элемента (`mousedown` на `document`).
- **`ToastContainer.tsx`:** контейнер с `aria-live="polite"` в правом нижнем углу (`w-[calc(100vw-2rem)] max-w-sm`), который сопоставляет каждому типу события (`CREATE`, `UPDATE`, `EXPORT_PDF`, `DELETE`, `SUCCESS`, `ERROR`, `INFO`) свою рамку и иконку из `lucide-react`.

---

## 5. Адаптивный UI (360px–1920px), редактор с Live Preview и импорт из GitHub

Адаптивность на всём диапазоне разрешений от `360px` до `1920px` обеспечена мобильно-ориентированной сеткой Tailwind CSS, базовым правилом `min-width: 320px; overflow-x: hidden` в `index.css` и использованием `min-w-0`, `truncate`, `break-words` внутри flex-контейнеров.

### 5.1 Дашборд (`DashboardPage.tsx`)

`DashboardPage.tsx` реализует управление списком резюме:
- **Debounced-поиск (300 мс):** ввод в строку поиска обновляет `searchInput`, а `debouncedSearch` обновляется через `window.setTimeout(..., 300)` с очисткой таймера, предотвращая лишние запросы на каждое нажатие клавиши.
- **Сортировка:** `<select>` по полям `updatedAt`, `createdAt`, `title`, `fullName` и кнопка переключения порядка `desc`/`asc`.
- **Адаптивная сетка карточек:** `grid-cols-1 md:grid-cols-2 xl:grid-cols-3` — 1 колонка на мобильных, 2 на планшетах и 3 на широких экранах. На каждой карточке доступны редактирование, скачивание PDF (с индикатором загрузки для конкретной карточки `exportingId`), дублирование (`handleDuplicate`), копирование и открытие публичной ссылки (если `isPublic === true`) и удаление через `ConfirmModal`.

```tsx
// frontend/src/pages/DashboardPage.tsx (debounce и загрузка списка)
  // Debounce search input
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const loadResumes = useCallback(async () => {
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const data = await listResumes({
        search: debouncedSearch,
        sortBy,
        order,
      });
      setResumes(data.resumes);
      setTotal(data.total);
    } catch (err) {
      if (err instanceof ApiError) {
        setErrorMessage(err.message);
      } else {
        setErrorMessage('Не удалось загрузить список резюме');
      }
    } finally {
      setIsLoading(false);
    }
  }, [debouncedSearch, sortBy, order]);
```

### 5.2 Редактор с Live Preview (`ResumeEditorPage.tsx`)

`ResumeEditorPage.tsx` объединяет создание (`/resumes/new`) и редактирование (`/resumes/:id`) резюме:
- **Desktop Split-Screen vs Mobile Tabs:** на экранах `lg:` (`>= 1024px`) используется двухколоночная сетка `lg:grid-cols-2 lg:items-start`, где правая панель `<aside>` закреплена (`lg:sticky lg:top-20`) и имеет собственный скролл (`lg:max-h-[calc(100vh-7rem)]`). На экранах `< lg` (от `360px` до планшетов) отображается двухкнопочный переключатель вкладок `Редактор` / `Предпросмотр` (`lg:hidden`), а неактивная панель скрывается классом `hidden lg:block`.
- **Фикс сжатия flex-контейнеров на узких экранах (`360px`):** у поля ввода навыков и заголовков в шапке заданы классы `min-w-0 flex-1` (строка 847 `ResumeEditorPage.tsx`, строка 538 `ResumeEditorPage.tsx`), благодаря чему кнопка «Добавить» не выталкивает `<input>` за пределы экрана на ширине 360px.
- **Умный экспорт PDF (`handleExportPdf`):** если резюме ещё не сохранено (`isNew`) или изменено (`isDirty`), перед скачиванием PDF автоматически вызывается `saveResumeInternal()`, чтобы в PDF попали самые свежие данные.
- **Безопасное слияние данных GitHub (`handleApplyGitHub`):** добавляет только отсутствующие навыки (без учёта регистра, до лимита 50), добавляет только новые проекты по имени и заполняет `fullName`, `summary`, `location`, `website` лишь в том случае, если соответствующие поля формы были пустыми.

```tsx
// frontend/src/pages/ResumeEditorPage.tsx (адаптивные вкладки и split-screen, строки 623-660 и 1288-1303)
      {/* Mobile/Tablet Tabs (< lg) */}
      <div className="mb-4 grid grid-cols-2 gap-1.5 rounded-xl border border-slate-200 bg-white p-1 lg:hidden">
        <button
          type="button"
          onClick={() => setMobileTab('editor')}
          className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-sm font-semibold transition ${
            mobileTab === 'editor'
              ? 'bg-indigo-600 text-white shadow-sm'
              : 'text-slate-600 hover:bg-slate-50'
          }`}
        >
          <PenLine className="h-4 w-4" />
          Редактор
        </button>
        <button
          type="button"
          onClick={() => setMobileTab('preview')}
          className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-sm font-semibold transition ${
            mobileTab === 'preview'
              ? 'bg-indigo-600 text-white shadow-sm'
              : 'text-slate-600 hover:bg-slate-50'
          }`}
        >
          <Eye className="h-4 w-4" />
          Предпросмотр
        </button>
      </div>

      {/* Split Screen (Desktop lg:) / Tabbed (Mobile/Tablet) */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 lg:items-start">
        {/* Left: Form */}
        <form
          id="resume-editor-form"
          onSubmit={handleSave}
          className={`space-y-6 ${
            mobileTab === 'editor' ? 'block' : 'hidden lg:block'
          }`}
        >
          {/* ... секции формы ... */}
        </form>

        {/* Right: Live Preview */}
        <aside
          className={`lg:sticky lg:top-20 ${
            mobileTab === 'preview' ? 'block' : 'hidden lg:block'
          }`}
        >
          <div className="mb-2 hidden items-center justify-between px-1 lg:flex">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Предпросмотр в реальном времени
            </span>
          </div>
          <div className="custom-scrollbar lg:max-h-[calc(100vh-7rem)] lg:overflow-y-auto lg:pr-1">
            <ResumePreview data={form} />
          </div>
        </aside>
      </div>
```

### 5.3 Предпросмотр резюме и защита от XSS-ссылок (`ResumePreview.tsx`)

Компонент `ResumePreview.tsx` используется одновременно в двух местах: в реальном времени справа от формы в `ResumeEditorPage` и на публичной странице `PublicResumePage`. Для защиты от XSS через схемы `javascript:` или `data:` в полях ссылок (`website`, `github`, `linkedin`, `projects[].url`) используется функция `normalizeUrl`: любая строка, не начинающаяся с `http://` или `https://`, принудительно преобразуется к виду `https://${trimmed}`, обезвреживая исполняемые URI-схемы.

```tsx
// frontend/src/components/ResumePreview.tsx (строки 22-27)
function normalizeUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}
```

### 5.4 Модальное окно импорта из GitHub (`GitHubImportModal.tsx`) и публичная страница (`PublicResumePage.tsx`)

- **`GitHubImportModal.tsx`:** принимает имя пользователя GitHub (очищая ведущий символ `@`), запрашивает `GET /api/integrations/github/:username`, обрабатывает ошибки `404` (пользователь не найден), `429` (превышен лимит GitHub API) и `502` (проблема связи с GitHub). Позволяет выборочно включать/снимать навыки (`Set<string>`) и репозитории (`Set<number>`), а также управлять чекбоксом заполнения пустых полей профиля (`importProfileFields`).
- **`PublicResumePage.tsx`:** загружает публичное резюме через `getPublicResumeById(id)` (`GET /api/public/resumes/:id`). Важная UX-деталь: ошибка скачивания PDF хранится в отдельном состоянии `pdfError` и выводится в закрываемом alert-баннере над резюме, не скрывая само содержимое резюме (в отличие от `errorMessage`, который отображается только при недоступности или приватности резюме).

```tsx
// frontend/src/pages/PublicResumePage.tsx (разделение errorMessage и pdfError, строки 66-83 и 151-170)
  const handleDownloadPdf = async () => {
    if (!resume) return;
    setIsExporting(true);
    setPdfError(null);
    try {
      await downloadResumePdf(resume.id, resume.title);
    } catch (err) {
      if (err instanceof ApiError) {
        setPdfError(err.message || 'Не удалось скачать PDF');
      } else {
        setPdfError(
          'Не удалось скачать PDF. Проверьте подключение и попробуйте снова.',
        );
      }
    } finally {
      setIsExporting(false);
    }
  };
```

```tsx
// Отображение баннера pdfError над ResumePreview (PublicResumePage.tsx, строки 151-170)
{pdfError && (
  <div
    role="alert"
    className="mb-4 flex items-start justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-sm text-rose-700"
  >
    <div className="flex min-w-0 items-start gap-2.5">
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
      <span className="min-w-0 break-words">{pdfError}</span>
    </div>
    <button
      type="button"
      onClick={() => setPdfError(null)}
      aria-label="Закрыть сообщение об ошибке"
      className="shrink-0 rounded-lg p-1 text-rose-500 transition hover:bg-rose-100 hover:text-rose-800"
    >
      <X className="h-4 w-4" />
    </button>
  </div>
)}
<ResumePreview data={resume} />
```

---

## 6. Сборка Vite, Nginx reverse proxy и Docker

### 6.1 Dev-прокси в `frontend/vite.config.ts`

В режиме разработки (`npm run dev`) Vite-сервер слушает порт `5173` и проксирует `/api` на `http://localhost:4000`, а `/ws` — на `ws://localhost:4000` с включённым `ws: true`. Благодаря этому фронтенд и бэкенд работают под единым origin без CORS-префлайтов и без жёсткой привязки к домену.

```typescript
// frontend/vite.config.ts
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    host: true,
    proxy: {
      '/api': {
        target: 'http://localhost:4000',
        changeOrigin: true,
      },
      '/ws': {
        target: 'ws://localhost:4000',
        ws: true,
        changeOrigin: true,
      },
    },
  },
});
```

### 6.2 Продакшн-конфигурация Nginx (`frontend/nginx.conf`) и `frontend/Dockerfile`

В Docker-сборке `frontend/Dockerfile` используется двухэтапный образ:
1. На этапе `builder` (`node:20-alpine`) пробрасываются build-аргументы `VITE_API_URL=""` и `VITE_WS_URL=""`, после чего выполняется `npm run build` (`tsc --noEmit && vite build`), который одновременно проверяет строгую типизацию TypeScript и собирает оптимизированный бандл в `dist/`.
2. На этапе `nginx:alpine` статический бандл копируется в `/usr/share/nginx/html`, а `nginx.conf` настраивает:
   - gzip-сжатие статики и JSON;
   - `location /api/` → проксирование HTTP-запросов на сервис `http://backend:4000` во внутренней Docker-сети;
   - `location /ws` (**без завершающего слэша `/`** — чтобы корректно матчить как `/ws/notifications/<token>`, так и `/ws?token=<jwt>`) с заголовками `Upgrade $http_upgrade`, `Connection "upgrade"`, `proxy_http_version 1.1` и увеличенным таймаутом `proxy_read_timeout 86400s` (иначе Nginx закрывал бы простаивающие WebSocket-соединения каждые 60 секунд);
   - `location / { try_files $uri $uri/ /index.html; }` — поддержка клиентского роутинга React Router при прямом открытии вложенных URL вроде `/resumes/<id>` или `/public/<id>`.

```nginx
# frontend/nginx.conf
server {
    listen 80;
    server_name _;

    root /usr/share/nginx/html;
    index index.html;

    gzip on;
    gzip_types text/plain text/css application/json application/javascript text/xml application/xml application/xml+rss text/javascript;

    location /api/ {
        proxy_pass http://backend:4000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    location /ws {
        proxy_pass http://backend:4000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 86400s;
    }

    location / {
        try_files $uri $uri/ /index.html;
    }
}
```

```dockerfile
# frontend/Dockerfile
FROM node:20-alpine AS builder

WORKDIR /app

COPY package*.json ./
RUN npm install

COPY . .

ARG VITE_API_URL=""
ARG VITE_WS_URL=""
ENV VITE_API_URL=$VITE_API_URL
ENV VITE_WS_URL=$VITE_WS_URL

RUN npm run build

FROM nginx:alpine

COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/dist /usr/share/nginx/html

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
```

---

## 7. Вопросы преподавателя на защите и готовые ответы

1. **Зачем перед отправкой формы на сервер используется `sanitizeResumePayload`, если на бэкенде уже есть Zod-валидация?**  
   **Ответ:** Форма в React хранит пустые поля как `""`. Во-первых, если не очистить пустые необязательные поля и дубликаты навыков на клиенте, в `JSONB`-столбцах окажутся пустые ключи вроде `url: ""`, а поля вроде `contacts.email: ""` могут требовать дополнительной нормализации. Санитизация на клиенте гарантирует чистый минимальный payload (и корректный `endDate: null` при `current: true`), а серверная Zod-схема (`emptyToUndefined`) служит независимым рубежом защиты для любых внешних HTTP-клиентов.

2. **Почему для скачивания PDF используется `fetch` + `Blob` + `URL.createObjectURL`, а не обычная ссылка `<a href="/api/resumes/:id/export-pdf" download>`?**  
   **Ответ:** Приватные резюме требуют авторизации через заголовок `Authorization: Bearer <jwt>`. Обычный переход по `<a>` или `window.open` выполняется браузером как навигационный GET-запрос и не позволяет прикрепить кастомный заголовок `Authorization`. Через `fetch` мы передаём токен в заголовке, получаем бинарный поток в `Blob`, создаём временный объектный URL, программно запускаем скачивание и затем освобождаем память через `URL.revokeObjectURL`.

3. **Как реализована работа WebSocket-клиента при обрывах сети и при протухшем JWT?**  
   **Ответ:** В `NotificationContext.tsx` при сетевом разрыве включается переподключение с экспоненциальной задержкой (`1s, 2s, 4s, 8s, 10s`), которая сбрасывается после успешного `onopen`. Однако если сервер закрывает соединение с кодом `4001` (`Unauthorized`), клиент немедленно прекращает попытки реконнекта (`if (closeEvent.code === 4001) return;`), чтобы не создавать бесконечный цикл бесполезных подключений с невалидным токеном.

4. **Как предотвращается дублирование уведомлений в колокольчике при одновременной загрузке по REST и приходе события по WebSocket?**  
   **Ответ:** При установке сессии `NotificationContext` запрашивает последние уведомления по `GET /api/notifications` и параллельно подписывается на WebSocket. В обработчике `socket.onmessage` перед добавлением нового уведомления в массив выполняется проверка `prev.some((existing) => existing.id === notif.id)`. Благодаря уникальному UUID уведомления дубликаты гарантированно отсекаются.

5. **Как устроена адаптация редактора резюме для узких экранов (`360px`) и широких мониторов (`1920px`)?**  
   **Ответ:** На широких экранах (`lg: >= 1024px`) применяется двухколоночная сетка `lg:grid-cols-2` со sticky-блоком предпросмотра (`lg:sticky lg:top-20`) и независимым скроллом. На экранах меньше `1024px` сетка превращается в одноколоночную с переключателем вкладок `Редактор` / `Предпросмотр`. Дополнительно в `index.css` запрещён горизонтальный скролл (`overflow-x: hidden`), а в flex-строках (например, ввод навыков и шапка редактора) выставлен `min-w-0 flex-1`, чтобы элементы не выходили за ширину 360px.

6. **Каким образом в предпросмотре резюме обеспечивается защита от XSS-инъекций в ссылках?**  
   **Ответ:** Во-первых, React по умолчанию экранирует весь текстовый контент (имя, описание, опыт). Во-вторых, для атрибутов `href` в `ResumePreview.tsx` используется функция `normalizeUrl`: если ссылка не начинается с `http://` или `https://`, к ней принудительно дописывается префикс `https://`. Таким образом, ввод `javascript:alert(1)` превращается в безопасный URL `https://javascript:alert(1)` и не выполняется браузером при клике. Дополнительно на внешние ссылки ставятся `target="_blank" rel="noreferrer"`.

7. **Почему в `frontend/nginx.conf` для проксирования WebSocket указано `location /ws` без слэша на конце и зачем там `proxy_read_timeout 86400s`?**  
   **Ответ:** В Nginx правило `location /ws` без завершающего слэша сопоставляет как канонический путь `/ws/notifications/<jwt>`, так и алиас `/ws?token=<jwt>`. Заголовки `Upgrade` и `Connection "upgrade"` переводят HTTP/1.1 соединение в полнодуплексный WebSocket-канал, а `proxy_read_timeout 86400s` увеличивает таймаут чтения со стороны Nginx с дефолтных 60 секунд до 24 часов, чтобы долгоживущее WebSocket-подключение не обрывалось в простое.

8. **Как работает импорт из GitHub, чтобы не перезаписать данные, которые пользователь уже ввёл вручную?**  
   **Ответ:** В `ResumeEditorPage.tsx` обработчик `handleApplyGitHub` выполняет слияние: навыки и проекты добавляются только если их ещё нет в текущем резюме (сравнение без учёта регистра), а поля профиля (`fullName`, `summary`, `location`, `website`, `github`) заполняются только в том случае, если текущее значение в форме пустое (`!prev.fullName.trim()`). Кроме того, пользователь в модальном окне `GitHubImportModal` может заранее снять галочки с ненужных навыков и репозиториев.

9. **Почему в `DashboardPage.tsx` используется debounce `300 мс` для строки поиска, и что происходит на бэкенде при каждом срабатывании?**  
   **Ответ:** Без задержки каждый введённый символ порождал бы отдельный HTTP-запрос `GET /api/resumes?search=...`, создавая гонки ответов и лишнюю нагрузку на Express и PostgreSQL. Таймер `300 мс` с очисткой в `useEffect` отправляет запрос только после небольшой паузы в наборе текста.
