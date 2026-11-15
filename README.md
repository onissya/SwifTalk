# SwifTalk

Учебный MVP веб-мессенджера на Next.js, NestJS, PostgreSQL и Redis.

Phase 0 предназначена только для локальной разработки и демонстрации в доверенной LAN с тестовыми данными. Публикация этого стенда в интернет не поддерживается.

## Требования

- Docker Desktop с Docker Compose;
- Git;
- свободные TCP-порты `3000` и `4000`.

PostgreSQL и Redis работают только во внутренней Docker-сети и не публикуют порты на host/LAN.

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

Проверка инфраструктуры:

```powershell
Invoke-WebRequest http://localhost:3000
Invoke-WebRequest http://localhost:4000/health
docker compose exec postgres pg_isready -U swiftalk -d swiftalk
docker compose exec redis redis-cli ping
docker compose exec backend npx prisma migrate status
```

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

## Доступ из локальной сети

1. Узнайте IPv4-адрес компьютера, на котором запущен Docker Desktop.
2. В `.env` замените `localhost` в `FRONTEND_ORIGIN` и `NEXT_PUBLIC_API_URL` на этот адрес. Например:

```dotenv
FRONTEND_ORIGIN=http://192.168.1.10:3000
NEXT_PUBLIC_API_URL=http://192.168.1.10:4000
```

3. Пересоберите стек, потому что `NEXT_PUBLIC_API_URL` встраивается в frontend во время build:

```powershell
docker compose up --build -d
```

4. Откройте `http://192.168.1.10:3000` на другом устройстве в той же сети.

Если соединение блокирует Windows Firewall, разрешите входящие TCP-подключения только к портам `3000` и `4000` для частной сети. Не публикуйте порты PostgreSQL `5432` и Redis `6379`.

## Граница авторизации Phase 0

Phase 0 не выдаёт и не обрабатывает auth cookies. `credentials: true` только резервирует CORS-контракт для следующей фазы.

Перед включением HttpOnly-cookie авторизация должна получить:

- `HttpOnly`;
- `SameSite=Lax` или более строгое значение;
- `Secure` только для production HTTPS;
- точную проверку `Origin`;
- CSRF-защиту всех изменяющих состояние запросов;
- отдельную документированную политику cookie-handshake для Socket.IO.

