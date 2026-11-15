# SwifTalk: Threat Model и проверка security-плана

## Executive summary

Phase 0 подходит для учебного стенда в локальной сети и уже содержит полезные ограничения: PostgreSQL и Redis не публикуются наружу, `.env` исключается из Git, а backend получает отдельный health endpoint. Главные риски находятся не в самой Docker-топологии, а на стыке будущей HttpOnly-cookie-аутентификации, CORS/CSRF и Socket.IO: текущий код использует JWT в `Authorization` и `handshake.auth.token`, тогда как уточнённая целевая модель предполагает cookie. До выполнения Phase 0 план следует дополнить security-gates для cookie, строгого CORS, согласованного имени JWT-секрета и безопасного Docker runtime.

## Scope and assumptions

- Репозиторий: `C:\Users\romon\OneDrive\Документы\ChatGPT\Web-messenger`.
- Основной проверяемый план: `docs/superpowers/plans/2026-11-14-phase-0-foundation.md`.
- Runtime-компоненты: Next.js frontend, NestJS backend, PostgreSQL, Redis, Prisma и Socket.IO.
- Подтверждённые условия: доступ только из LAN; используются только тестовые аккаунты и фиктивные сообщения; целевая модель авторизации — HttpOnly-cookie.
- Phase 0 не должна добавлять chat UI, загрузку файлов, Presence и бизнес-логику Redis; эти возможности остаются в последующих фазах.
- HTTP без TLS принимается только как ограничение учебного LAN-стенда. Это не считается допустимой моделью для публикации в интернете.
- В scope входят runtime-конфигурация, Docker Compose/Dockerfiles и существующие auth/HTTP/WebSocket entry points, потому что Phase 0 должна их запускать.
- Вне scope: production deployment, публичный интернет, реальные персональные данные, внешнее файловое хранилище, CI/CD-провайдер и полноценная реализация чатов.

Открытые вопросы, которые всё ещё влияют на будущие фазы:

- Будет ли cookie передаваться Socket.IO handshake автоматически через `withCredentials` и серверную проверку cookie, или будет введён отдельный короткоживущий WebSocket-токен.
- Какая CSRF-стратегия будет выбрана: synchronizer token/double-submit token либо строгая проверка `Origin` для JSON state-changing routes.
- Будет ли приложение когда-либо доступно за reverse proxy по HTTPS; при таком переходе оценки для cookie, CORS, rate limiting и headers повышаются.

## System model

### Primary components

- **Next.js/React frontend**: текущий starter в `frontend/app`, production-команда `next build`/`next start` указана в `frontend/package.json`.
- **NestJS backend**: HTTP entry point в `messenger-backend/src/main.ts`; существующие auth, user, chat и messages controllers.
- **Socket.IO gateway**: `messenger-backend/src/chat/chat.gateway.ts`; принимает handshake и события `join_chat`, `send_message`, `read_messages`, `typing_start`, `typing_stop`.
- **PostgreSQL/Prisma**: `messenger-backend/src/prisma.service.ts` и `messenger-backend/prisma/schema.prisma`; хранят пользователей, чаты и сообщения.
- **Redis**: в Phase 0 запускается как private Compose service для будущего Presence и Socket.IO Redis Adapter; бизнес-логика Redis в текущем плане отсутствует.
- **Docker Compose**: планируемая топология из четырёх сервисов описана в плане, строки 5–24 и 73–98.

### Data flows and trust boundaries

- **LAN browser → Next.js frontend**: HTTP по LAN; передаются UI-запросы и пользовательский ввод. В Phase 0 нет TLS, поэтому нельзя использовать реальные секреты или персональные данные.
- **LAN browser → NestJS HTTP API**: HTTP cross-origin между frontend и backend; при cookie-модели будут передаваться session/auth cookies. План предусматривает `credentials: true` в строках 255–264, но пока не описывает CSRF-проверку.
- **LAN browser → Socket.IO gateway**: WebSocket/Socket.IO handshake и события чатов. Текущий код ожидает `client.handshake.auth.token` в `chat.gateway.ts:40–45`, что противоречит выбранной cookie-модели.
- **Backend → PostgreSQL**: private Docker network через `DATABASE_URL`; доступ контролируется сетевой изоляцией Compose и Prisma. TLS внутри локального Compose не задан.
- **Backend → Redis**: private Docker network через `REDIS_URL`; в Phase 0 Redis не публикуется на host/LAN, но отдельная Redis-аутентификация и ACL не описаны.
- **Developer/host → Docker Compose**: оператор управляет `.env`, образами и volumes. `.env` содержит секреты и должен оставаться вне Git и Docker build context.
- **Build context → Docker image**: Dockerfiles копируют package manifests и исходники. План исключает `.env`, но нуждается в запрете всех `.env.*` кроме `.env.example` и в запрете передачи реального database password через Dockerfile build layer.

#### Diagram

```mermaid
flowchart TD
    subgraph lan[LAN trust zone]
        user["Browser"] --> frontend["Next.js frontend"]
        user --> backend["NestJS API and Socket.IO"]
        frontend --> backend
    end
    subgraph compose[Private Docker network]
        backend --> postgres["PostgreSQL"]
        backend --> redis["Redis"]
    end
    operator["Developer host"] --> composectl["Docker Compose"]
    composectl --> frontend
    composectl --> backend
    composectl --> postgres
    composectl --> redis
```

## Assets and security objectives

| Asset | Why it matters | Security objective (C/I/A) |
|---|---|---|
| HttpOnly auth cookie and JWT signing secret | Компрометация позволяет действовать от имени пользователя или подписывать токены | C/I |
| Password hashes and user records | Содержат учётные записи и идентификаторы пользователей | C/I |
| Chat messages and read statuses | Основная пользовательская информация и целостность переписки | C/I |
| PostgreSQL schema and migrations | Определяют целостность и доступность данных приложения | I/A |
| Redis presence/session state | Влияет на online/offline и будущую маршрутизацию realtime-событий | I/A |
| Docker `.env`, volumes and build artifacts | Содержат конфигурацию, dev credentials и состояние стенда | C/I/A |
| Backend/frontend availability | Нужна для демонстрации MVP и realtime-сценариев | A |

## Attacker model

### Capabilities

- Пользователь или вредоносная страница в той же LAN может отправлять HTTP/WebSocket-запросы к опубликованным frontend/backend-портам.
- Атакующий может подделывать Origin, менять JSON payloads, повторять запросы и пытаться подключаться к Socket.IO напрямую.
- Пользователь может вводить вредоносные строки в username, имя, сообщение и будущие metadata файлов.
- Если одна из машин в LAN уже скомпрометирована, атакующий может наблюдать незашифрованный HTTP-трафик этого стенда.

### Non-capabilities

- Интернет-атакующий не считается находящимся в scope, если firewall и сеть действительно ограничивают порты LAN.
- Реальные персональные данные, production credentials и публичный deployment не считаются текущими активами.
- Атакующий не получает права Docker host автоматически; компрометация host рассматривается как отдельный инфраструктурный инцидент.

## Entry points and attack surfaces

| Surface | How reached | Trust boundary | Notes | Evidence (repo path / symbol) |
|---|---|---|---|---|
| NestJS HTTP server | Планируемый `4000:4000` | LAN → backend | Текущий server слушает `process.env.PORT ?? 3000`; Phase 0 меняет порт и host | `messenger-backend/src/main.ts:5–14`; plan:90–98 |
| Registration/login | `POST /auth/register`, `POST /auth/login` | Browser → auth logic → DB | Registration публичен; login защищён local strategy, rate limit не описан | `messenger-backend/src/auth/auth.controller.ts:14–22` |
| Protected REST routes | `/user`, `/chat`, `/messages` | Browser → JWT guard → service/DB | Есть guards и membership checks, но cookie migration ещё не спроектирована | `user.controller.ts:6–13`, `chat.controller.ts`, `messages.controller.ts` |
| Socket.IO gateway | WebSocket handshake и named events | Browser → gateway → DB/realtime | Payloads gateway имеют тип `any`, origin hardcoded на localhost, handshake ожидает token | `messenger-backend/src/chat/chat.gateway.ts:17–20,40–45,88–100` |
| Frontend browser bundle | HTTP `3000` | LAN → Next.js | `NEXT_PUBLIC_API_URL` является публичной настройкой и не должен содержать секреты | `frontend/package.json`; plan:66–71 |
| Compose environment | `.env` и Docker runtime | Host/operator → containers | Ошибка ignore/build может раскрыть secrets | `.gitignore:1–2`; plan:58–84,171–182 |
| Future photo upload | Planned later feature | Browser → storage/HTTP | Сейчас отсутствует; должен быть отдельным security gate | roadmap; Express/Next upload controls |

## Top abuse paths

1. **CSRF against cookie-authenticated API** → пользователь однажды вошёл в SwifTalk → вредоносная страница отправляет state-changing request с автоматически приложенной cookie → создаётся чат, отправляется сообщение или меняется статус.
2. **Origin/CORS misconfiguration** → оператор задаёт слишком широкий `FRONTEND_ORIGIN` или реализация отражает любой Origin → злоумышленник получает credentialed browser access к API → выполняет действия от имени пользователя.
3. **WebSocket auth split-brain** → REST переводится на HttpOnly-cookie, но gateway продолжает принимать только `handshake.auth.token` либо проверяет другой secret → realtime либо ломается, либо в будущем появится обход auth при попытке совместить две модели.
4. **JWT secret configuration drift** → Compose передаёт `JWT_SECRET`, а текущие `JwtModule` и `JwtStrategy` читают `JWT_TOKEN` → backend не стартует или разработчик добавляет небезопасный fallback/дублирование секретов → доступность и целостность auth нарушаются.
5. **Secret leakage through image/build metadata** → реальный database password подставляется в Dockerfile/build command или `.env.*` попадает в context → значение оказывается в layer history, CI logs или образе → компрометация БД и приложения.
6. **LAN traffic interception** → атакующий контролирует Wi-Fi/хост в той же сети → HTTP cookie и сообщения наблюдаются или изменяются → компрометация тестовых сессий; риск ограничен тестовыми данными, но не равен нулю.
7. **Realtime abuse/DoS** → LAN-клиент открывает много Socket.IO соединений или посылает большие/частые payloads → исчерпываются CPU, память, DB connections или event loop → backend становится недоступен.
8. **Unsafe future file handling** → пользователь загружает файл с поддельным расширением или активным содержимым → файл сохраняется в static/public path или отдаётся inline → XSS, path traversal или storage exhaustion.

## Threat model table

| Threat ID | Threat source | Prerequisites | Threat action | Impact | Impacted assets | Existing controls (evidence) | Gaps | Recommended mitigations | Detection ideas | Likelihood | Impact severity | Priority |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| TM-001 | Конфигурационная ошибка или злоумышленно изменённый runtime env | Phase 0 запускает существующий AuthModule | Разные имена secrets (`JWT_SECRET` в плане/ gateway и `JWT_TOKEN` в auth) приводят к отказу запуска или небезопасному fallback | Auth routes и realtime не работают либо получают несогласованные ключи | Auth secret, availability, token integrity | `auth.module.ts` использует `JWT_TOKEN`; `jwt.strategy.ts:8–17`; gateway:43; plan:63–68 | План не содержит проверки имени переменной и не решает конфликт | Ввести одно имя `JWT_SECRET` во всех auth-компонентах; добавить startup validation без вывода значения; добавить e2e smoke test auth configuration | Проверять startup logs на отсутствие secret name/value; CI grep на `JWT_TOKEN`/`JWT_SECRET` | high | medium | medium |
| TM-002 | Cross-site attacker | Пользователь имеет действующую HttpOnly-cookie; state-changing routes доступны | Отправить cross-site POST/WS action без явного намерения пользователя | Создание чатов, отправка сообщений, изменение read state от имени пользователя | Cookie, chat messages, integrity | План только включает `credentials: true`, plan:255–264 | Нет CSRF token/origin policy и отрицательных тестов | До включения cookie auth выбрать CSRF strategy; проверять Origin для JSON routes и/или CSRF token; не использовать GET для mutations; Socket.IO отдельно проверять по origin и cookie | E2E: запрос без CSRF/с чужим Origin получает 403; audit log rejected origins | medium | high | high |
| TM-003 | LAN client или неверно заданный operator env | CORS runtime принимает значение из env | Использовать чужой Origin при credentialed CORS | Браузер может отправить cookie и прочитать credentialed responses | Cookie, user/chat data | План требует настраиваемый `FRONTEND_ORIGIN` и проверяет только allow-case, plan:230–236 | Нет теста, что чужой Origin не получает `Access-Control-Allow-Origin`; не зафиксировано, что wildcard запрещён | Строгий exact allowlist; запрет `*` при credentials; добавить allowed и rejected Origin tests; логировать reject без cookies/секретов | Automated test для `evil.example`/чужого LAN origin; runtime header check | medium | high | high |
| TM-004 | Непреднамеренно неаутентифицированный WebSocket-клиент | REST переведён на cookie, gateway остаётся на handshake token; либо secrets различаются | Подключиться к Socket.IO и вызвать `join_chat`/`send_message` с поддельным или отсутствующим identity | Утечка сообщений, отправка сообщений от чужого пользователя или DoS | Messages, user identity, realtime availability | Gateway вызывает `jwt.verify` и проверяет membership: `chat.gateway.ts:40–45,81–83,92–94` | Нет cookie handshake design, schema validation и общего auth guard; origin hardcoded `localhost:3000` | Описать cookie-based handshake; использовать `withCredentials`; проверять origin exact allowlist; централизовать token verification; добавить DTO/schema для каждого event; отвечать ошибкой вместо необязательного disconnect | Integration tests: no cookie, invalid cookie, foreign origin, foreign chat; metrics for rejected handshakes/events | medium | high | high |
| TM-005 | Ошибка оператора, CI или утечка build context | Реальный secret попадает в Dockerfile, `.env.*` или rendered Compose output | Извлечь DB/JWT credentials из image layers, logs или Git | Компрометация БД и подделка auth tokens | DB, JWT secret, build artifacts | План исключает `.env` в `.dockerignore` и проверяет Git tracking, plan:171–182,350–377 | `.gitignore` сейчас содержит typo `ode_modules/`; игнорируется только `.env`; plan:164 встраивает password-like URL в build command | Игнорировать `.env*` с `!.env.example`; не передавать реальные secrets в Docker build; использовать явно фиктивный build-only URL; не печатать `docker compose config` с secrets в CI; добавить secret scanning | `git grep`/secret scanner, `docker history`, CI check for tracked env files; не логировать env dumps | medium | high | high |
| TM-006 | LAN client / abusive user | Gateway accepts arbitrary JSON and no rate/size limits are planned | Открыть много connections или отправлять частые/большие `any` payloads | CPU/memory/DB exhaustion, degraded demo | Backend availability, Redis/PostgreSQL availability | `ValidationPipe` действует на HTTP: `main.ts:7–12`; gateway membership check exists | `payload: any` в gateway; нет Socket.IO limits, rate limiting, message length/connection quotas | Ввести DTO/schema validation для events, max message size, per-user/socket throttling, connection limits and DB timeouts; later add HTTP rate limits to register/login | Metrics for connections, event rate, payload size, DB pool saturation; test burst behavior | medium | medium | medium |
| TM-007 | LAN attacker / passive network observer | Stack uses plain HTTP on LAN and cookie auth | Перехватить cookie или message traffic либо подменить response | Session impersonation and disclosure of test messages | Cookie, messages, confidentiality | Scope explicitly limits use to LAN/test data; plan:379–383 | Нет TLS; `Secure` cookie cannot protect HTTP traffic; no production boundary in runbook beyond warning | Explicitly label HTTP as dev-only; for any public/shared network use HTTPS reverse proxy, `Secure`/`HttpOnly`/`SameSite`; never use real data | Check deployment docs for public exposure; runtime verify HTTPS and cookie flags before production | low-medium | high | medium |
| TM-008 | Malicious user content | Future profile/message/photo features render or serve persisted content | Store active file/HTML or unsafe URL and make another client render it | Stored XSS, phishing, path traversal or storage exhaustion | User sessions, messages, uploads, frontend integrity | Current frontend has no custom HTML/file rendering; roadmap defers uploads | No future upload allowlist, content sniffing, safe storage/serving contract in Phase 0 acceptance gates | Add later-phase gate: size/type/content validation, generated filenames, storage outside `public`, safe `Content-Disposition`, React escaped rendering, no `dangerouslySetInnerHTML` without sanitizer | Upload test corpus, XSS payload tests, content-type/path boundary tests | medium | high | medium |
| TM-009 | Compromised backend or malicious Compose operator | Backend can reach private DB/Redis network | Use backend credentials or Redis access to alter/delete state | Data tampering, presence spoofing, persistence loss | PostgreSQL/Redis data and availability | Plan keeps Postgres/Redis unpublished to host/LAN, plan:73–84 | No service authentication/ACL, network encryption, non-root runtime or least-privilege container requirement | Keep ports private; use Redis ACL/password when it becomes data-bearing; separate DB roles; run app as non-root; set resource limits and backup/restore policy | Monitor failed DB/Redis auth, unexpected commands, volume changes and container privilege | low | high | medium |

## Criticality calibration

- **Critical**: удалённый или LAN-доступный путь к подделке auth identity, полной утечке данных или RCE без существенных дополнительных условий. Примеры: cookie/JWT compromise с доступом ко всем чатам; публичный backend с bypass authorization; выполнение загруженного файла.
- **High**: реалистичная потеря контроля над аккаунтом/чатиками или массовая утечка при обычной ошибке конфигурации. Примеры: credentialed CORS с чужим Origin; CSRF на отправку сообщений; WebSocket authorization bypass.
- **Medium**: существенная деградация доступности, утечка ограниченных тестовых данных или риск, который становится high при публичном deployment. Примеры: отсутствие rate limits, plaintext LAN traffic, secrets в image metadata, Redis без ACL после добавления data-bearing Presence.
- **Low**: малый информационный leak или сценарий, требующий уже скомпрометированного host и не дающий самостоятельного доступа к пользовательским данным. Пример: неидеальная security header конфигурация на закрытом учебном starter frontend.

Наиболее сильно приоритеты зависят от трёх подтверждённых условий: LAN-only снижает remote likelihood; тестовые данные снижают ущерб; HttpOnly-cookie повышает важность CSRF и точной cookie/CORS policy. При публикации в интернет TM-002, TM-003, TM-005 и TM-007 нужно повысить как минимум на один уровень.

## Focus paths for security review

| Path | Why it matters | Related Threat IDs |
|---|---|---|
| `docs/superpowers/plans/2026-11-14-phase-0-foundation.md` | Содержит Compose, secrets, CORS, cookie assumptions и acceptance tests | TM-001–TM-009 |
| `messenger-backend/src/main.ts` | Глобальная validation, host/port, будущие CORS/security headers | TM-002, TM-003, TM-006, TM-007 |
| `messenger-backend/src/auth/` | JWT secret, login flow и будущая cookie session policy | TM-001, TM-002, TM-004, TM-005 |
| `messenger-backend/src/chat/chat.gateway.ts` | WebSocket handshake, origin, event payloads и membership authorization | TM-002, TM-003, TM-004, TM-006 |
| `messenger-backend/src/chat/`, `src/messages/` | Resource authorization и безопасная обработка chat/message identifiers | TM-004, TM-006, TM-008 |
| `messenger-backend/src/prisma.service.ts` | DB connection, error handling и credential boundary | TM-005, TM-009 |
| `docker-compose.yml`, `.env.example`, `.gitignore` | Secret injection, private ports, health checks и network exposure | TM-001, TM-005, TM-007, TM-009 |
| `frontend/next.config.ts`, `frontend/app/` | Security headers, cookie requests, safe rendering and future uploads | TM-002, TM-007, TM-008 |
| `messenger-backend/prisma/schema.prisma` | Data model, password/message storage and future retention constraints | TM-001, TM-008, TM-009 |

## Notes on use

До начала реализации Phase 0 план рекомендуется изменить в следующем порядке:

1. **Обязательное исправление:** унифицировать `JWT_SECRET` во всех auth-компонентах и добавить startup validation без вывода значения секрета. Текущая связка `JWT_TOKEN`/`JWT_SECRET` является несовместимой.
2. **Обязательное исправление:** добавить в план security-gate для HttpOnly-cookie: `HttpOnly`, `SameSite`, production-only `Secure`, точный `Origin` allowlist и CSRF-защиту для всех state-changing HTTP routes.
3. **Обязательное исправление:** добавить отрицательные CORS-тесты и запрет `origin: '*'` при `credentials: true`.
4. **Обязательное исправление:** описать Socket.IO cookie handshake и тесты на отсутствие cookie, неверную cookie, чужой origin и доступ к чужому chat. Нельзя оставлять одновременно неоговорённые cookie и `handshake.auth.token` модели.
5. **Обязательное исправление:** заменить ignore rule на `.env*` с исключением `.env.example`; не передавать реальные secrets в Docker build и не встраивать production credentials в image layers.
6. **Желательное hardening-исправление:** запускать runtime images от non-root пользователя, выставлять `NODE_ENV=production`, ограничить body/event sizes и добавить базовые security headers в следующей frontend/backend фазе.
7. **Для будущих файлов:** до реализации photo upload добавить отдельный implementation plan с allowlist MIME/content validation, size limits, generated filenames, storage outside `public` и безопасной выдачей.

### Security-best-practices findings

| ID | Severity | Location | Evidence | Impact | Fix | Mitigation | False positive notes |
|---|---|---|---|---|---|---|---|
| SBP-001 | High | `docs/superpowers/plans/2026-11-14-phase-0-foundation.md:255–264` | План включает `credentials: true` для будущего HttpOnly-cookie flow, но не включает CSRF control | Cross-site запрос может изменить состояние пользователя | Добавить CSRF strategy и negative tests до включения cookie-auth mutations | Временно оставить auth mutations вне Phase 0 и использовать только тестовые данные | Если auth в итоге останется на `Authorization` header, CSRF risk для этих routes изменится; это не отменяет необходимости явно выбрать модель |
| SBP-002 | High | `docs/superpowers/plans/2026-11-14-phase-0-foundation.md:230–236` | Есть тест разрешённого Origin, но нет теста чужого Origin и запрета wildcard при credentials | Ошибка CORS может дать credentialed cross-origin доступ | Тестировать allow/deny exact origin; запретить `*` и reflection | Ограничить стенд LAN firewall и не использовать реальные данные | Это finding плана, а не доказательство, что будущая реализация обязательно будет уязвимой |
| SBP-003 | High | `messenger-backend/src/auth/auth.module.ts`, `jwt.strategy.ts:8–17`, `chat.gateway.ts:43`; plan:63–68 | В коде одновременно используются `JWT_TOKEN` и `JWT_SECRET`, план задаёт только `JWT_SECRET` | Сервис не стартует или разработчик создаёт опасную совместимость с разными ключами | Унифицировать имя и валидировать env при старте без логирования значения | Запретить production startup с placeholder secret | Текущий код может быть незапускаемым только в средах, где `JWT_TOKEN` задан снаружи; это нужно проверить при реализации |
| SBP-004 | High | `docs/superpowers/plans/2026-11-14-phase-0-foundation.md:156–169` | Build command содержит database URL с password-like значением | Реальный secret может попасть в image layer/history или CI output | Не передавать реальные secrets на build; использовать build-only dummy URL и runtime secret injection | Проверять `docker history`, `.dockerignore` и Git tracking | Для учебного dummy password непосредственная утечка ограничена, но шаблон опасен при копировании в production |
| SBP-005 | Medium | `.gitignore:1–2`, plan:100–102,171–182 | Текущий ignore rule написан как `ode_modules/`; игнорируется только `.env` | `.env.local`/`.env.production` или node_modules могут попасть в Git/context | Использовать `.env*` с `!.env.example` и `node_modules/` | Перед commit запускать tracked-file и secret scan | Если репозиторий никогда не использует другие `.env.*`, риск ниже, но правило всё равно хрупкое |
| SBP-006 | Medium | `messenger-backend/src/chat/chat.gateway.ts:77–143` и будущие upload-фазы | Gateway принимает `payload: any`; roadmap включает фото, но не задаёт file controls | Большие/вредоносные payloads могут вызвать DoS, XSS или unsafe file serving | DTO/schema validation, size/rate limits; для файлов — MIME/content validation, generated names и storage вне `public` | LAN-only scope и тестовые данные снижают ущерб | В Phase 0 эти функции формально out of scope; finding является обязательным gate для соответствующих следующих фаз |

### Quality check

- HTTP, WebSocket, frontend, Compose environment, PostgreSQL и Redis entry points перечислены.
- Каждая выявленная trust boundary отражена минимум в одном threat path.
- Runtime, Docker/build и development-only ограничения разделены.
- Уточнения пользователя учтены: LAN-only, тестовые данные, HttpOnly-cookie.
- Неопределённости по cookie-based Socket.IO handshake и CSRF strategy явно отмечены.
- Отчёт не содержит реальных secret values; приведены только имена переменных и пути к коду.
