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
docker compose up --build -d
docker compose ps
```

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

## Граница авторизации Phase 0

Phase 0 не выдаёт и не обрабатывает auth cookies. `credentials: true` только резервирует CORS-контракт для следующей фазы.

Перед включением HttpOnly-cookie авторизация должна получить:

- `HttpOnly`;
- `SameSite=Lax` или более строгое значение;
- `Secure` только для production HTTPS;
- точную проверку `Origin`;
- CSRF-защиту всех изменяющих состояние запросов;
- отдельную документированную политику cookie-handshake для Socket.IO.

