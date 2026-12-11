# Рабочие пространства и локальная приёмка

Маршруты глобального контура живут на `CRM_CENTRAL_ORIGIN`. `/login`, `/register-company`, `/register`, `/forgot-password`, `/reset-password`, `/workspaces` и `/profile` обслуживает одна Nuxt-сборка. У workspace те же пути `/projects`, `/clients`, `/tasks` и `/reports`, компания определяется по домену вида `slug.CRM_WORKSPACE_ZONE`. При одном членстве пользователь переходит сразу, при нескольких или отсутствии доступных компаний остаётся на `/workspaces`. Неизвестные и зарезервированные hosts возвращают нейтральный 404. Действующий slug без доступного членства не даёт сессию. `admin` зарезервирован, прежний `/superadmin` закрыт. [Схема перехода](session-security.md#междоменный-переход)

Reverse proxy принимает TLS для центрального host и wildcard первого уровня. Он передаёт исходный проверенный `Host` в Nuxt и отбрасывает пользовательские `X-Forwarded-*` и внутренние `X-CRM-*`. Заголовок формы `X-CRM-Request` сохраняется. Nest и Nuxt должны иметь одинаковые `CRM_CENTRAL_ORIGIN`, `CRM_WORKSPACE_ZONE` и случайный `CRM_BFF_SECRET` не короче 32 символов. `NUXT_PUBLIC_CENTRAL_ORIGIN` используется в ссылках интерфейса, `NUXT_API_BASE` задаёт закрытый адрес Nest. Тестовый порт, если указан, одинаков у всех hosts. Поддомены должны вести на один и тот же сервер. Для production нужен собственный сертификат и конфигурация среды, в исходниках production-домен отсутствует.

## Локальный стенд

Команды выполняются из корня репозитория. Подготовьте две новые БД в отдельном тестовом экземпляре PostgreSQL, например `stage6_trial_local` и `stage6_internal_local`. Работайте с тестовым каталогом для вложений и отдельным SMTP capture. [Переменные Nest](../../apps/api/.env.example)

```sh
export CRM_CENTRAL_ORIGIN=https://crm.test:3443
export CRM_WORKSPACE_ZONE=crm.test
export NUXT_PUBLIC_CENTRAL_ORIGIN="$CRM_CENTRAL_ORIGIN"
export NUXT_API_BASE=http://127.0.0.1:3001
export CRM_BFF_SECRET="$(openssl rand -hex 32)"
export CRM_DEPLOYMENT=isolated-test
export CRM_REGISTRATION_PLAN=trial
export DATABASE_URL=postgresql://localhost:5432/stage6_trial_local
export CRM_UPLOADS_DIR="$PWD/work/stage6-trial/uploads"
export SMTP_HOST=127.0.0.1 SMTP_PORT=1025 SMTP_SECURE=false SMTP_USER=''
export SMTP_FROM=crm@example.test

mkdir -p work/stage6-trial
pnpm --filter api exec prisma migrate deploy
pnpm --filter api exec prisma generate
pnpm build

openssl req -x509 -newkey rsa:2048 -nodes -days 3 -subj '/CN=crm.test' \
  -addext 'subjectAltName=DNS:crm.test,DNS:*.crm.test' \
  -keyout work/stage6-trial/tls.key -out work/stage6-trial/tls.crt
```

Запустите процессы в отдельных терминалах с одинаковыми экспортами.

```sh
node apps/api/dist/main.js
NITRO_HOST=127.0.0.1 NITRO_PORT=3000 node apps/web/.output/server/index.mjs
python apps/web/test/workspace-local.py \
  --cert work/stage6-trial/tls.crt --key work/stage6-trial/tls.key \
  --inbox work/stage6-trial/mail
```

Тестовый proxy слушает только loopback, SMTP сохраняет письма получателей `.test` в закрытой папке `mail`. Для обычного браузера используйте локальный DNS wildcard либо добавьте `crm.test`, `alpha.crm.test`, `beta.crm.test` и `unknown.crm.test` в локальное разрешение на `127.0.0.1`. Для проверки вручную установите доверие к сертификату только в отдельном тестовом профиле, откройте `https://crm.test:3443/register-company`, укажите email вида `owner@example.test` и доступный slug. Откройте ссылку из `.eml`, завершите регистрацию и проверьте «Настройки → Биллинг». Для второго пространства повторите с другим email. Пригласите первого пользователя во второе пространство и откройте оба в двух вкладках.

Для Internal Test повторите запуск на отдельной БД, с `CRM_REGISTRATION_PLAN=internal-test` и тем же `CRM_DEPLOYMENT=isolated-test`. При одновременном запуске задайте отдельные API-, Nuxt-, HTTPS- и SMTP-порты и измените соответствующие переменные. Сценарий регистрации обычный. В «Биллинг» появится «Внутренний тестовый тариф», без квот по проектам и сотрудникам и без даты окончания. Эту конфигурацию используйте для чистой регистрации на этапе 8 и ручной приёмки на этапе 9.

Проверка через установленный Chromium и Python Playwright использует отдельный профиль и разрешение условной зоны внутри Chromium.

```sh
python apps/web/test/auth-workspaces-browser.py --inbox work/stage6-trial/mail
python apps/web/test/auth-workspaces-browser.py --origin https://crm.test:3444 \
  --expected-plan internal-test --inbox work/stage6-internal/mail
CRM_E2E_ISOLATED=1 pnpm --filter api test:e2e --runInBand
```
