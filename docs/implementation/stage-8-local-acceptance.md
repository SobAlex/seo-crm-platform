# Локальная CRM на MacBook

## Подготовка

Проверьте версии `node --version` (22.12+), `pnpm --version` (10.34.9), `python3 --version` (3.10+), `initdb --version` и `psql --version` (PostgreSQL 17). Для Postgres.app добавьте в PATH каталог его версии 17. Управлять старым сервером Postgres.app для этих команд не требуется. Если `corepack` установлен, команды используют версию pnpm из `packageManager`.

Используйте принятую `main` для ACCEPTANCE и feature-ветку для DEV. Перед переключением остановите запущенный режим. Для диагностики DEV на `main` можно явно передать `--allow-dev-main` командам `init`, `update` и `start`. Снимите экспорт `DATABASE_URL` и других переменных CRM из текущего shell. Команды создают два частных кластера с отдельными паролями приложения и миграций в `.crm-local/`. PostgreSQL слушает только 127.0.0.1 и свой закрытый Unix socket. Существующие кластеры и файлы `.env` остаются на месте. Права каталогов 700 и файлов с секретами 600.

| Режим | Ветка | БД | HTTPS | PostgreSQL |
|---|---|---|---|---|
| ACCEPTANCE | чистая main с upstream origin/main | `seo_crm_acceptance` | `https://crm.test:3443` | 55432 |
| DEV | ветка разработки | `seo_crm_dev` | `https://crm-dev.test:3444` | 55433 |

Сначала выполните `pnpm acceptance:init` или `pnpm dev:init`. Инициализация сохраняет подготовленный профиль при повторном запуске. Если первый запуск оборвался после создания БД, выполните `update` для продолжения. При несовместимой истории миграций сохраните каталог профиля и диагностику. Старый код может требовать отдельную копию схемы.

## HTTPS и имена

Установите локальный CA в macOS по собственному решению, например командой `mkcert -install`. Для ACCEPTANCE выполните в корне:

```sh
umask 077
mkdir -m 700 .crm-local/acceptance/tls
mkcert -cert-file .crm-local/acceptance/tls/cert.pem -key-file .crm-local/acceptance/tls/key.pem crm.test '*.crm.test'
cp "$(mkcert -CAROOT)/rootCA.pem" .crm-local/acceptance/tls/ca.pem
chmod 600 .crm-local/acceptance/tls/key.pem
```

Для DEV используйте папку `.crm-local/dev/tls` и имена `crm-dev.test` и `*.crm-dev.test`. Для обновления сертификата повторите выпуск в той же папке при остановленной CRM. Никому не передавайте приватный ключ CA.

Вручную добавьте локальные имена в `/etc/hosts`. Пример для компании, которую планируете зарегистрировать со slug `my-agency`:

```text
127.0.0.1 crm.test my-agency.crm.test
127.0.0.1 crm-dev.test my-agency.crm-dev.test
```

Для каждой следующей компании добавьте выбранный slug до открытия workspace. Wildcard сертификата покрывает каждый такой поддомен. Chrome должен открывать центральный адрес и workspace без предупреждения TLS. Вход и переход между доменами выполняются через отдельные cookies. Используйте разные профили Chrome для разных пользователей.

## Команды

- `pnpm acceptance:start`, `pnpm acceptance:status`, `pnpm acceptance:stop`. Для DEV замените префикс на `dev:`.
- `pnpm acceptance:update` или `pnpm dev:update` после явной смены версии Git. Сборка привязана к профилю и commit. После переключения между профилями выполните `update` в целевом профиле перед запуском.
- `start` проверяет схему, порты, сертификат и запущенный профиль. `stop` останавливает API, Nuxt, HTTPS и почтовый перехватчик. PostgreSQL продолжает работать локально. При ошибке смотрите соответствующий файл в `.crm-local/<профиль>/logs`. Логи и почтовый перехватчик храните локально.
