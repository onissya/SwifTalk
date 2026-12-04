# SwifTalk

Учебный MVP веб-мессенджера на Next.js, NestJS, PostgreSQL и Redis.

Phase 0 предназначена для локальной разработки и демонстрации на одном компьютере с тестовыми данными. Frontend и backend публикуют порты только на `127.0.0.1`; доступ из LAN и интернета не предусмотрен.

## Требования

- Docker Desktop с Docker Compose;
- Git;
- свободные TCP-порты `3000` и `4000`.

PostgreSQL и Redis работают только во внутренней Docker-сети и не публикуют порты на host. Frontend и backend доступны только с компьютера, на котором работает Docker.

## Локальный запуск

В PowerShell из корня репозитория:

```powershell
Copy-Item .env.example .env
# Generate two independent values and place them in JWT_SECRET and CSRF_SECRET:
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
docker compose up --build -d
docker compose ps
```

Run the command twice; keep `AUTH_COOKIE_SECURE=false` for the local HTTP demo.
Never commit `.env` or reuse the same value for both secrets.

После запуска:

- frontend: `http://localhost:3000`;
- backend health: `http://localhost:4000/health`.
- backend readiness: `http://localhost:4000/health/ready` (PostgreSQL и Redis).

Проверка инфраструктуры:

```powershell
Invoke-WebRequest http://localhost:3000
Invoke-WebRequest http://localhost:4000/health
docker compose exec postgres pg_isready -U swiftalk -d swiftalk
docker compose exec redis redis-cli ping
docker compose exec backend npx prisma migrate status
```

Не удаляйте Docker volumes для применения миграций: `docker compose down -v`
удалит локальные данные. Если Compose сообщает о несовпадении применённой
миграции, остановитесь и сначала сохраните резервную копию базы; историю
применённых миграций нельзя переписывать задним числом.

## Статус и логи

```powershell
docker compose ps
docker compose logs -f backend
docker compose logs -f frontend
```

Остановить стек без удаления данных:

```powershell
docker compose down
```

## Локальный доступ

Откройте `http://localhost:3000` на том же компьютере. Порты контейнеров привязаны к loopback-интерфейсу `127.0.0.1`, поэтому из локальной сети подключиться к приложению нельзя. Параметры `.env` оставьте с `localhost`; входящие правила Windows Firewall не нужны.

## Авторизация и пользователи

Регистрация и вход доступны на `/register` и `/login`. JWT передаётся только в
HttpOnly cookie с `SameSite=Lax`, `Path=/` и сроком действия один час.
Изменяющие запросы получают CSRF-токен через `GET /auth/csrf` и отправляют его
в `X-CSRF-Token`; frontend хранит токен только в памяти. После входа доступны
поиск пользователей, просмотр профиля и настройки аккаунта. Личные чаты и
обмен сообщениями доступны в фазах 3–4.

## Локальные realtime E2E-тесты

Тестовый стенд отдельный от демо: Compose-проект `swiftalk-phase5-test`
создаёт собственные PostgreSQL/Redis-контейнеры и тома, не публикует порты
на host. Фазы 1–5 используют `swiftalk_phase5_test` и Redis DB 1; фаза 6 —
отдельную `swiftalk_phase6_test` и Redis DB 2. Тестовые учётные записи и
сообщения создаются и удаляются E2E-наборами.

В PowerShell из корня репозитория один раз создайте локальный файл с
независимыми тестовыми секретами:

```powershell
if (-not (Test-Path .env.phase4-test)) {
  $bytes = [byte[]]::new(32)
  $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  $rng.GetBytes($bytes)
  $postgresPassword = [Convert]::ToBase64String($bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_')
  $rng.GetBytes($bytes)
  $jwtSecret = [Convert]::ToBase64String($bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_')
  $rng.GetBytes($bytes)
  $csrfSecret = [Convert]::ToBase64String($bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_')
  @("PHASE4_TEST_POSTGRES_USER=swiftalk_test", "PHASE4_TEST_POSTGRES_PASSWORD=$postgresPassword", "PHASE4_TEST_JWT_SECRET=$jwtSecret", "PHASE4_TEST_CSRF_SECRET=$csrfSecret") | Set-Content -Encoding ascii .env.phase4-test
}

$compose = @('--env-file', '.env.phase4-test', '-p', 'swiftalk-phase5-test', '-f', 'docker-compose.phase4-test.yml', '--profile', 'phase4-test')
docker compose @compose up --build -d postgres redis
$databaseExists = docker compose @compose exec -T postgres psql -U swiftalk_test -d postgres -tAc 'SELECT 1 FROM pg_database WHERE datname = $$swiftalk_phase6_test$$'
if (($databaseExists -join '').Trim() -ne '1') {
  docker compose @compose exec -T postgres createdb -U swiftalk_test swiftalk_phase6_test
}
docker compose @compose run --build --rm backend-test sh -c 'npx prisma migrate deploy && DATABASE_URL="$PHASE6_TEST_DATABASE_URL" npx prisma migrate deploy && npm run test:e2e -- --runInBand'
```

Секреты хранятся только в игнорируемом `.env.phase4-test`. Не запускайте для
этого стенда `down -v`: тестовая база сохраняется между запусками, а обычные
данные демо находятся в другом Compose-проекте и не затрагиваются.

Realtime-клиент проходит Socket.IO handshake с HttpOnly cookie и точным
`Origin`, отправляет события с подтверждением (ack), а сообщения, отметки
прочтения и `lastSeenAt` сохраняются в PostgreSQL. Redis хранит короткие
heartbeat leases: клиент отправляет heartbeat каждые 15 секунд, lease истекает
через 45 секунд, а сервер проверяет просроченные соединения каждые 15 секунд.
Для локального MVP сервер работает в одном экземпляре; Redis Adapter не включён.

## Функции фазы 6

В списке автоматически создаётся закреплённый чат «Избранное» — личное
пространство для сохранения сообщений. В личных чатах отображается статус
«печатает…»; черновик при этом не отправляется. Смайлы ОС сохраняются как
обычный текст. Светлая/тёмная тема и настройка уведомлений хранятся в аккаунте.
Включённые уведомления показывают внутрисайтовое сообщение и короткий звук,
если окно приложения в фокусе. Push и системные уведомления не используются.

Для Phase 6 E2E используется база `swiftalk_phase6_test` и Redis DB 2 внутри
тестового Compose-стенда. После запуска PostgreSQL проверьте базу и создайте
её только при отсутствии:

```powershell
$compose = @('--env-file', '.env.phase4-test', '-p', 'swiftalk-phase5-test', '-f', 'docker-compose.phase4-test.yml', '--profile', 'phase4-test')
$databaseExists = docker compose @compose exec -T postgres psql -U swiftalk_test -d postgres -tAc 'SELECT 1 FROM pg_database WHERE datname = $$swiftalk_phase6_test$$'
if (($databaseExists -join '').Trim() -ne '1') {
  docker compose @compose exec -T postgres createdb -U swiftalk_test swiftalk_phase6_test
}
docker compose @compose run --rm backend-test sh -c 'DATABASE_URL="$PHASE6_TEST_DATABASE_URL" npx prisma migrate deploy'
docker compose @compose run --rm backend-test npm run test:e2e -- --runInBand phase6-extended.e2e-spec.ts
```

E2E guard проверяет точное имя базы и Redis DB 2. Не удаляйте volumes и не
запускайте `down -v`; набор удаляет только аккаунты и чаты, созданные им.

## Фаза 7: фото и аватары

В чат можно отправлять по одному JPEG, PNG или WebP размером до 10 000 000
байт. Фотографии профиля можно загрузить, заменить и удалить из окна профиля.
Файлы хранятся в локальном Docker volume `uploads_data`, а PostgreSQL хранит
только метаданные. Список чатов показывает `Фото` для фото-сообщений. Доступ к
фото чата проверяется по участию в чате; аватар доступен вместе с публичным
профилем. Исходные имена файлов не используются.

Для проверки фазы 7 используется отдельный Compose-проект, база
`swiftalk_phase7_test`, Redis DB 3 и временная директория внутри test-контейнера.
Из корня проекта:

```powershell
$compose = @('--env-file', '.env.phase4-test', '-p', 'swiftalk-phase7', '-f', 'docker-compose.phase7-test.yml', '--profile', 'phase7-test')
docker compose @compose run --build --rm backend-test
```

Команда применяет миграции только к тестовой базе и запускает Phase 7 E2E. Не
запускайте её без `-p swiftalk-phase7`: основной demo использует Compose
проект `web-messenger`. Не удаляйте тестовые или demo volumes через `down -v`.

Фото в demo сохраняются при пересоздании backend-контейнера благодаря
`uploads_data`. Для переноса demo на компьютер защиты экспортируйте этот volume
вместе с PostgreSQL dump; dump не содержит байты изображений.


\n