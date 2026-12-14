#!/usr/bin/env python3
"""Управление изолированной локальной CRM. Python 3.10+, macOS/Linux."""
import argparse
from contextlib import contextmanager
import fcntl
import hashlib
import http.client
import json
import os
from pathlib import Path
import re
import secrets
import selectors
import shutil
import signal
import socket
import ssl
import stat
import subprocess
import sys
import time

from backup import checked_snapshot, copy_files, create_snapshot, revoke_copied_access

ROOT = Path(__file__).resolve().parents[2]
RUNTIME = ROOT / ".crm-local"
API = ROOT / "apps/api"
WEB = ROOT / "apps/web"
MIGRATIONS = API / "prisma/migrations"
PROXY = WEB / "test/workspace-local.py"
PROFILES = {
    "acceptance": ("crm.test", 3443, 3411, 3412, 3425, 55432),
    "dev": ("crm-dev.test", 3444, 3511, 3512, 3525, 55433),
}
STUDIO_PORTS = {"acceptance": 5555, "dev": 5556}
SMTP_MODE = "CRM_RUNTIME_SMTP_MODE"
SMTP_RECIPIENTS = "CRM_SMTP_ALLOWED_RECIPIENTS"
SYSTEM_ENV = {
    "PATH", "HOME", "USER", "LOGNAME", "SHELL", "LANG", "LC_ALL",
    "LD_LIBRARY_PATH", "DYLD_LIBRARY_PATH", "XDG_CACHE_HOME", "COREPACK_HOME",
    "HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY", "https_proxy", "http_proxy", "no_proxy",
    "NODE_USE_ENV_PROXY", "NODE_EXTRA_CA_CERTS", "SSL_CERT_FILE", "SSL_CERT_DIR",
    "NPM_CONFIG_REGISTRY", "npm_config_registry", "CI", "GITHUB_ACTIONS",
}
OVERRIDES = {
    "DATABASE_URL", "DIRECT_URL", "SHADOW_DATABASE_URL", "CRM_PROFILE", "CRM_UPLOADS_DIR",
    "CRM_DEPLOYMENT", "CRM_BFF_SECRET", "CRM_CENTRAL_ORIGIN", "CRM_WORKSPACE_ZONE",
}


class LaunchError(Exception):
    pass


def execute(args, *, cwd=ROOT, env=None, capture=False, input=None, check=True):
    result = subprocess.run(
        [str(arg) for arg in args], cwd=cwd, env=env, text=True,
        input=input, capture_output=capture, stdin=None if input is not None else subprocess.DEVNULL,
    )
    if check and result.returncode:
        raise LaunchError(f"Команда {args[0]} завершилась с кодом {result.returncode}.")
    return result.stdout.strip() if capture and check else result


def git(*args):
    return execute(["git", *args], capture=True)


def private_dir(path, create=False):
    if create:
        path.mkdir(mode=0o700, exist_ok=True)
    info = path.lstat()
    if not stat.S_ISDIR(info.st_mode) or info.st_uid != os.getuid() or info.st_mode & 0o077:
        raise LaunchError(f"Нужен собственный каталог с правами 700: {path}")
    return path


def load_private(path):
    if not path.exists() and not path.is_symlink():
        return None
    info = path.lstat()
    if not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid() or info.st_mode & 0o077:
        raise LaunchError(f"Ожидается собственный файл с правами 600: {path}")
    return json.loads(path.read_text())


def save_private(path, value):
    temp = path.with_name(path.name + "." + secrets.token_hex(6))
    with temp.open("x") as output:
        json.dump(value, output)
    temp.replace(path)


@contextmanager
def locked():
    private_dir(RUNTIME, create=True)
    fd = os.open(RUNTIME / "lock", os.O_RDWR | os.O_CREAT | os.O_NOFOLLOW, 0o600)
    with os.fdopen(fd, "w") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        yield


@contextmanager
def studio_interrupts():
    requested = None

    def request_stop(signum, _frame):
        nonlocal requested
        if requested is None:
            requested = signum

    signals = (signal.SIGINT, signal.SIGTERM)
    previous = {signum: signal.signal(signum, request_stop) for signum in signals}
    try:
        yield lambda: requested
    finally:
        for signum, handler in previous.items():
            signal.signal(signum, handler)


def free_port(port):
    with socket.socket() as listener:
        listener.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try:
            listener.bind(("127.0.0.1", port))
        except OSError as error:
            raise LaunchError(f"Порт 127.0.0.1:{port} занят. Освободите его своим приложением.") from error


def absolute_tool(tool):
    path = shutil.which(tool)
    if not path:
        raise LaunchError(f"Команда {tool} отсутствует в PATH.")
    return path


def process_signature(pid, token):
    result = execute(["ps", "-ww", "-p", pid, "-o", "stat=", "-o", "lstart=", "-o", "args="],
                     capture=True, check=False)
    line = result.stdout.strip()
    expected = f"{Path(__file__).resolve()}"
    if result.returncode or not line or line.startswith("Z") or expected not in line or not line.endswith(" " + token):
        return None
    return " ".join(line.split()[1:6])


class Profile:
    def __init__(self, name, copy_name=None):
        self.name = name
        self.copy_name = copy_name
        self.profile_id = f"dev-copy-{copy_name}" if copy_name else name
        self.zone, self.https, self.api, self.web, self.smtp, self.pg = PROFILES[name]
        self.origin = f"https://{self.zone}:{self.https}"
        self.path = RUNTIME / self.profile_id
        self.data = self.path / "postgres"
        self.uploads = self.path / "uploads"
        self.db = f"seo_crm_{name}"
        if copy_name:
            self.db = f"seo_crm_copy_{copy_name}"
        prefix = self.profile_id.replace("-", "_")
        self.admin = f"crm_{prefix}_admin"
        self.migrator = f"crm_{prefix}_migrate"
        self.app = f"crm_{prefix}_app"
        digest = hashlib.sha256(str(self.path).encode()).hexdigest()[:16]
        self.pg_socket = Path("/tmp") / f"seo-crm-{os.getuid()}-{digest}"
        self.config_path = self.path / "profile.json"
        self.process_path = RUNTIME / f"{self.profile_id}.process.json"
        self.build_path = RUNTIME / "build.json"
        self.release_path = self.path / "release.json"
        self.config = None

    def choose_copy_port(self):
        used = set()
        for path in RUNTIME.glob("dev-copy-*/profile.json"):
            private_dir(path.parent)
            data = load_private(path)
            if data:
                used.add(data.get("port"))
        for port in range(55440, 55490):
            if port not in used:
                try:
                    free_port(port)
                except LaunchError:
                    continue
                self.pg = port
                return
        raise LaunchError("В диапазоне 55440–55489 нет свободного порта для копии.")

    def tools(self):
        node = execute([absolute_tool("node"), "--version"], capture=True)
        if tuple(map(int, node.removeprefix("v").split("."))) < (22, 12, 0):
            raise LaunchError("Нужен Node.js 22.12 или новее.")
        if shutil.which("corepack"):
            self.pnpm = ["corepack", "pnpm"]
        else:
            self.pnpm = [absolute_tool("pnpm")]
        if execute([*self.pnpm, "--version"], capture=True) != "10.34.9":
            raise LaunchError("Нужен pnpm 10.34.9 из packageManager.")
        for tool in ("initdb", "pg_ctl", "psql", "pg_dump", "pg_restore"):
            absolute_tool(tool)
        if not re.search(r"\b17\.", execute(["initdb", "--version"], capture=True)):
            raise LaunchError("Добавьте в PATH бинарники PostgreSQL 17.")

    def git_revision(self, allow_dev_main=False):
        branch = git("branch", "--show-current")
        revision = git("rev-parse", "HEAD")
        if git("status", "--porcelain", "--untracked-files=no"):
            raise LaunchError("Сначала сохраните изменения отслеживаемых файлов в Git.")
        if self.name == "acceptance":
            if branch != "main":
                raise LaunchError("ACCEPTANCE разрешён только на принятой main.")
            upstream = git("rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{upstream}")
            remote = git("remote", "get-url", "origin")
            if upstream != "origin/main" or remote not in {
                "https://github.com/SobAlex/seo-crm-platform.git",
                "https://github.com/SobAlex/seo-crm-platform",
                "git@github.com:SobAlex/seo-crm-platform.git",
            }:
                raise LaunchError("ACCEPTANCE требует main с upstream origin/main репозитория SobAlex.")
            if revision != git("rev-parse", "refs/remotes/origin/main"):
                raise LaunchError("ACCEPTANCE требует принятого commit. Сверьте origin/main через git fetch.")
        elif not branch or (branch == "main" and not allow_dev_main):
            raise LaunchError("DEV требует ветку разработки. Для проверки на main укажите --allow-dev-main.")
        return revision

    def clean_env(self):
        env = {key: value for key, value in os.environ.items() if key in SYSTEM_ENV}
        env.update(
            DOTENV_CONFIG_PATH=os.devnull, DOTENV_CONFIG_QUIET="true",
            TMPDIR=str(self.path / "tmp"), PYTHONDONTWRITEBYTECODE="1",
        )
        return env

    def verify_paths(self):
        private_dir(self.path)
        private_dir(self.data)
        for name in ("uploads", "tmp", "logs", "mail"):
            private_dir(self.path / name)

    def load(self):
        self.verify_paths()
        self.config = load_private(self.config_path)
        if not self.config or self.config.get("profile") != self.profile_id or self.config.get("database") != self.db:
            raise LaunchError("Конфигурация профиля отсутствует или относится к другой БД.")
        if self.copy_name:
            port = self.config.get("port")
            if not isinstance(port, int) or not 55440 <= port < 55490:
                raise LaunchError("Некорректный порт изолированной копии.")
            self.pg = port
        for key in ("app_password", "migration_password", "bff"):
            if not re.fullmatch(r"[0-9a-f]{64}", self.config.get(key, "")):
                raise LaunchError("Некорректный секрет в профиле.")
        if not re.fullmatch(r"[0-9]+", self.config.get("system_id", "")):
            raise LaunchError("Некорректный идентификатор кластера.")

    def pg_running(self):
        return execute(["pg_ctl", "-D", self.data, "status"], env=self.clean_env(),
                       capture=True, check=False).returncode == 0

    def start_postgres(self):
        private_dir(self.pg_socket, create=True)
        if not self.pg_running():
            free_port(self.pg)
            execute(["pg_ctl", "-D", self.data, "-l", self.path / "logs/postgres.log", "-w", "start",
                     "-o", f"-h 127.0.0.1 -p {self.pg} -k {self.pg_socket} -c unix_socket_permissions=0700"],
                    env=self.clean_env())

    def pg_env(self, role, database=None):
        env = self.clean_env()
        env.update(PGPORT=str(self.pg), PGDATABASE=database or self.db, PGUSER=role, PGCONNECT_TIMEOUT="3")
        if role == self.admin:
            env["PGHOST"] = str(self.pg_socket)
        else:
            env["PGHOST"] = "127.0.0.1"
            env["PGPASSWORD"] = self.password(role)
        return env

    def password(self, role):
        return self.config["app_password" if role == self.app else "migration_password"]

    def sql(self, role, query, database=None):
        result = execute(["psql", "-XAt", "-v", "ON_ERROR_STOP=1"], input=query,
                         env=self.pg_env(role, database), capture=True, check=False)
        if result.returncode:
            raise LaunchError(f"PostgreSQL отклонила операцию ({self.name}, {role}). Проверьте профиль и журнал PostgreSQL.")
        return result.stdout.strip()

    def verify_database(self, start=True):
        self.load()
        if start:
            self.start_postgres()
        private_dir(self.pg_socket)
        server = self.sql(
            self.admin, "SELECT current_database(), current_user, system_identifier, current_setting('data_directory') FROM pg_control_system();",
        ).split("|")
        if len(server) != 4 or server[:3] != [self.db, self.admin, self.config["system_id"]] or Path(server[3]).resolve() != self.data:
            raise LaunchError("Фактический кластер PostgreSQL отличается от профиля.")
        for role in (self.app, self.migrator):
            actual = self.sql(role, """
                SELECT current_database(), current_user, system_identifier, inet_server_addr(), inet_server_port()
                FROM pg_control_system();
            """)
            if actual != f"{self.db}|{role}|{self.config['system_id']}|127.0.0.1|{self.pg}":
                raise LaunchError("Фактическая роль или БД PostgreSQL отличается от профиля.")
        return self

    def verify_locale(self):
        if self.sql(self.admin, "SELECT lower('ТЕСТ') = 'тест';") != "t":
            raise LaunchError("Кластер не поддерживает сравнение кириллицы. Для переноса данных нужна отдельная копия.")

    def create_database(self):
        if self.path.exists() or self.path.is_symlink():
            self.verify_database().verify_locale()
            print("Профиль уже подготовлен, БД сохранена.")
            return False
        if self.copy_name:
            self.choose_copy_port()
        free_port(self.pg)
        private_dir(self.path, create=True)
        for name in ("tmp", "uploads", "logs", "mail"):
            private_dir(self.path / name, create=True)
        execute(["initdb", "-D", self.data, "--username", self.admin, "--auth-local", "trust",
                 "--auth-host", "scram-sha-256", "--encoding", "UTF8", "--locale", "C",
                 "--locale-provider=builtin", "--builtin-locale=C.UTF-8"], env=self.clean_env())
        self.start_postgres()
        config = dict(profile=self.profile_id, database=self.db, port=self.pg, app_password=secrets.token_hex(32),
                      migration_password=secrets.token_hex(32), bff=secrets.token_hex(32))
        config["system_id"] = self.sql(self.admin, "SELECT system_identifier FROM pg_control_system();", "postgres")
        self.sql(self.admin, f"""
            SET log_min_error_statement = panic;
            CREATE ROLE {self.app} LOGIN PASSWORD '{config['app_password']}';
            CREATE ROLE {self.migrator} LOGIN PASSWORD '{config['migration_password']}';
            CREATE DATABASE {self.db} OWNER {self.migrator} TEMPLATE template0;
            REVOKE CONNECT ON DATABASE {self.db}, postgres, template0, template1 FROM PUBLIC;
            GRANT CONNECT ON DATABASE {self.db} TO {self.app};
        """, "postgres")
        self.sql(self.admin, f"""
            REVOKE ALL ON SCHEMA public FROM PUBLIC;
            GRANT USAGE ON SCHEMA public TO {self.app};
            GRANT EXECUTE ON FUNCTION pg_control_system() TO {self.app}, {self.migrator};
            ALTER DEFAULT PRIVILEGES FOR ROLE {self.migrator} IN SCHEMA public
                GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO {self.app};
            ALTER DEFAULT PRIVILEGES FOR ROLE {self.migrator} IN SCHEMA public
                GRANT USAGE, SELECT ON SEQUENCES TO {self.app};
        """)
        save_private(self.config_path, config)
        self.verify_database().verify_locale()
        return True

    def database_url(self, role):
        return f"postgresql://{role}:{self.password(role)}@127.0.0.1:{self.pg}/{self.db}?schema=public"

    def env(self, role):
        env = self.clean_env()
        env.update(
            DATABASE_URL=self.database_url(role),
            CRM_DEPLOYMENT="isolated-test", CRM_REGISTRATION_PLAN="internal-test",
            CRM_BFF_SECRET=self.config["bff"], CRM_CENTRAL_ORIGIN=self.origin, CRM_WORKSPACE_ZONE=self.zone,
            CRM_UPLOADS_DIR=str(self.uploads), CRM_API_BIND="127.0.0.1", PORT=str(self.api),
            CRM_TRUSTED_PROXY_IPS="127.0.0.1",
            SMTP_HOST="127.0.0.1", SMTP_PORT=str(self.smtp), SMTP_SECURE="false",
            SMTP_USER="", SMTP_PASS="", SMTP_FROM="crm@example.test", REDIS_ENABLED="false",
        )
        return env

    def mail_settings(self):
        path = self.path / "smtp.json"
        if self.copy_name or not (path.exists() or path.is_symlink()):
            return {SMTP_MODE: "capture"}
        try:
            selected = load_private(path)
        except ValueError as error:
            raise LaunchError("Некорректный JSON в smtp.json.") from error
        if selected == {"mode": "capture"}:
            return {SMTP_MODE: "capture"}
        if not isinstance(selected, dict) or selected.get("mode") != "real" or selected.keys() - {"mode", "recipients"}:
            raise LaunchError("Некорректный профиль SMTP. Проверьте mode и recipients в smtp.json.")
        settings = {SMTP_MODE: "real"}
        if "recipients" not in selected and self.name == "acceptance":
            return settings
        recipients = selected.get("recipients")
        address = re.compile(
            r"[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*@"
            r"(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,63}"
        )
        if not isinstance(recipients, list) or not recipients or any(
            not isinstance(value, str) or not address.fullmatch(value) or len(value) > 254
            or len(value.partition("@")[0]) > 64 for value in recipients
        ):
            raise LaunchError("В smtp.json требуется непустой список корректных одиночных адресов.")
        settings[SMTP_RECIPIENTS] = ",".join(recipients)
        return settings

    def mail_env(self):
        settings = self.mail_settings()
        if settings[SMTP_MODE] == "capture":
            return settings
        if (sys.platform != "darwin" or os.environ.get("CI") or os.environ.get("GITHUB_ACTIONS")
                or os.environ.get("NODE_ENV") == "test"):
            raise LaunchError("Реальный SMTP доступен только при ручном запуске на macOS.")
        parsed = execute(["node", ROOT / "scripts/local-crm/read-smtp.cjs", API / ".env"],
                         env=self.clean_env(), capture=True, check=False)
        if parsed.returncode:
            raise LaunchError("Настройте шесть SMTP-переменных в apps/api/.env по локальной инструкции.")
        return json.loads(parsed.stdout) | settings

    def prisma(self, *args):
        env = self.env(self.migrator)
        # Prisma emits database names and migration diagnostics, never an input URL.
        execute([*self.pnpm, "--filter", "api", "exec", "prisma", *args], env=env)

    def migration_history(self):
        local = {entry.parent.name: hashlib.sha256(entry.read_bytes()).hexdigest()
                 for entry in MIGRATIONS.glob("*/migration.sql")}
        if not local:
            raise LaunchError("Миграции в рабочем дереве отсутствуют.")
        exists = self.sql(self.migrator, "SELECT to_regclass('public._prisma_migrations') IS NOT NULL;")
        rows = self.sql(self.migrator, """
            SELECT migration_name, checksum, finished_at IS NOT NULL
            FROM "_prisma_migrations" WHERE rolled_back_at IS NULL ORDER BY migration_name;
        """).splitlines() if exists == "t" else []
        expected = sorted(local)
        active = []
        for row in rows:
            name, checksum, finished = row.split("|")
            if local.get(name) != checksum or finished != "t":
                raise LaunchError(f"Несовместимая миграция {name}. Используйте подходящую ветку или отдельное восстановление.")
            active.append(name)
        if active != expected[:len(active)]:
            raise LaunchError("История миграций расходится с веткой.")
        return active, expected[len(active):]

    def pending(self):
        return self.migration_history()[1]

    def validate_schema(self):
        self.prisma("migrate", "status")
        self.prisma("migrate", "diff", "--from-schema-datasource", "prisma/schema.prisma",
                    "--to-schema-datamodel", "prisma/schema.prisma", "--exit-code")
        if self.pending():
            raise LaunchError("В БД остались неприменённые миграции.")

    def database_inventory(self):
        # Contents of reports/PDF remain in the dump; the manifest records only aggregate checks.
        return self.sql(self.migrator, """
            SELECT json_build_object(
                'companies', (SELECT count(*) FROM "Company"),
                'users', (SELECT count(*) FROM "User"),
                'types', (SELECT count(*) FROM "ProjectType"),
                'projects', (SELECT count(*) FROM "Project"),
                'tasks', (SELECT count(*) FROM "Task"),
                'hours', (SELECT count(*) FROM "TaskTimeLog"),
                'expenses', (SELECT count(*) FROM "ProjectExpense"),
                'publications', (SELECT count(*) FROM "ReportPublication"),
                'pdf_bytes', (SELECT COALESCE(sum(octet_length(bytes)), 0) FROM "ReportPublicationPdf")
            );
        """)

    def backup(self, revision, migrations):
        if not migrations:
            raise LaunchError("Сначала примените миграции и подготовьте профиль.")
        release = load_private(self.release_path) or {}
        revision = release.get("revision", revision)
        backups = private_dir(self.path / "backups", create=True)
        path = create_snapshot(self, execute, save_private, backups, revision, migrations)
        print(f"Резервная копия: {path}")
        return path

    def restore(self, source):
        if self.path.exists() or self.path.is_symlink():
            raise LaunchError("Имя копии занято. Выберите новое имя, существующая БД сохранена.")
        snapshot, metadata = checked_snapshot(source, execute, self.clean_env(), load_private, private_dir)
        if not re.fullmatch(r"(?:acceptance|dev|dev-copy-[a-z][a-z0-9_]{0,19})", metadata.get("profile", "")):
            raise LaunchError("Ожидается снимок профиля ACCEPTANCE или DEV.")
        if not re.fullmatch(r"[a-f0-9]{40}", metadata.get("commit", "")):
            raise LaunchError("В манифесте отсутствует commit.")
        active = metadata.get("migrations")
        local = sorted(path.parent.name for path in MIGRATIONS.glob("*/migration.sql"))
        if not isinstance(active, list) or not active or active != local[:len(active)]:
            raise LaunchError("История миграций снимка не соответствует этой ветке.")
        if not self.create_database():
            raise LaunchError("Для восстановления требуется новая БД.")
        execute(["pg_restore", "--exit-on-error", "--single-transaction", "--no-owner",
                 "--no-privileges", "--dbname", self.db, snapshot / "db.dump"],
                env=self.pg_env(self.migrator))
        active, _ = self.migration_history()
        if active != metadata.get("migrations") or self.database_inventory() != metadata.get("control"):
            raise LaunchError("Контрольный состав восстановленной БД расходится с манифестом.")
        copy_files(snapshot / "uploads", self.uploads, metadata["uploads_sha256"])
        revoke_copied_access(self)
        self.sql(self.admin, f'REVOKE ALL ON TABLE "_prisma_migrations" FROM {self.app};')
        save_private(self.release_path, {"revision": metadata["commit"]})
        save_private(self.path / "restored.json", {"migrations": active})
        print(f"DEV-копия {self.copy_name} восстановлена. Выполните pnpm dev:update --copy {self.copy_name}")

    def verify_restored(self):
        if self.copy_name and not load_private(self.path / "restored.json"):
            raise LaunchError("Копия не восстановлена полностью. Выберите новое имя для восстановления.")

    def prepare(self, revision):
        self.verify_locale()
        active, pending = self.migration_history()
        if pending and active:
            self.backup(revision, active)
        build_env = self.clean_env()
        build_env.update(DATABASE_URL="postgresql://unused:unused@127.0.0.1:1/unused")
        self.build_path.unlink(missing_ok=True)
        # pnpm can replace its generated modules directory without a prompt in CI mode.
        execute([*self.pnpm, "install", "--frozen-lockfile", "--store-dir", RUNTIME / "store"],
                env=build_env | {"CI": "true"})
        self.prisma("validate")
        self.prisma("generate")
        execute([*self.pnpm, "build"], env=build_env)
        if pending:
            self.prisma("migrate", "deploy")
        self.validate_schema()
        self.sql(self.admin, f'REVOKE ALL ON TABLE "_prisma_migrations" FROM {self.app};')
        save_private(self.release_path, {"revision": revision})
        save_private(self.build_path, {"profile": self.profile_id, "revision": revision})

    @staticmethod
    def active_at(path):
        data = load_private(path)
        if data and process_signature(data["pid"], data["token"]) == data["started"]:
            return data
        return None

    def active(self):
        return self.active_at(self.process_path)

    def check_other(self):
        for path in RUNTIME.glob("*.process.json"):
            if path != self.process_path and self.active_at(path):
                other = path.name.removesuffix(".process.json")
                stop = f"pnpm dev:stop --copy {other.removeprefix('dev-copy-')}" if other.startswith("dev-copy-") else f"pnpm {other}:stop"
                raise LaunchError(f"Сначала остановите {other.upper()}: {stop}")

    def ensure_stopped(self):
        self.check_other()
        if self.active():
            raise LaunchError(f"Сначала остановите CRM: pnpm {self.name}:stop")

    def certificate(self):
        tls = private_dir(self.path / "tls")
        cert, key, ca = (tls / name for name in ("cert.pem", "key.pem", "ca.pem"))
        if not all(path.is_file() and not path.is_symlink() for path in (cert, key, ca)) or key.stat().st_mode & 0o077:
            raise LaunchError("Подготовьте cert.pem, key.pem (600) и ca.pem по локальной инструкции.")
        return cert, key, ca

    def ready(self):
        try:
            api = http.client.HTTPConnection("127.0.0.1", self.api, timeout=1)
            try:
                api.request("GET", "/api/health")
                if api.getresponse().status != 200:
                    return False
            finally:
                api.close()
            _, _, ca = self.certificate()
            context = ssl.create_default_context(cafile=str(ca))
            with socket.create_connection(("127.0.0.1", self.https), timeout=1) as conn:
                with context.wrap_socket(conn, server_hostname=self.zone) as tls:
                    tls.sendall(f"GET /api/auth/context HTTP/1.1\r\nHost: {self.zone}:{self.https}\r\nConnection: close\r\n\r\n".encode())
                    reply = http.client.HTTPResponse(tls)
                    reply.begin()
                    return reply.status == 200
        except (OSError, LaunchError, http.client.HTTPException):
            return False

    def start(self, revision):
        self.verify_locale()
        if self.pending():
            raise LaunchError(f"Схема требует обновления: pnpm {self.name}:update")
        if self.active():
            if not self.ready():
                raise LaunchError("Процессы работают, но сервис не готов. Проверьте журналы или остановите CRM.")
            print(f"{self.profile_id.upper()} уже работает: {self.origin}")
            return
        if load_private(self.build_path) != {"profile": self.profile_id, "revision": revision}:
            raise LaunchError(f"Сначала соберите текущий commit: pnpm {self.name}:update")
        self.certificate()
        mail = self.mail_env()
        for port in (self.api, self.web, self.https, self.smtp):
            free_port(port)
        token = secrets.token_hex(24)
        with (self.path / "logs/supervisor.log").open("ab") as log:
            process = subprocess.Popen([sys.executable, str(Path(__file__).resolve()), self.name, "serve", *(["--copy", self.copy_name] if self.copy_name else []), "--token", token],
                                       stdout=log, stderr=log, stdin=subprocess.DEVNULL, start_new_session=True,
                                       env=self.clean_env() | mail)
        try:
            started = process_signature(process.pid, token)
            if not started:
                raise LaunchError("Процесс запуска завершился.")
            save_private(self.process_path, dict(pid=process.pid, token=token, started=started,
                                                 smtp_mode=mail[SMTP_MODE], smtp_limited=SMTP_RECIPIENTS in mail))
            for _ in range(120):
                if process.poll() is not None:
                    break
                if self.ready():
                    print(f"{self.profile_id.upper()} готов: {self.origin}. SMTP: {mail[SMTP_MODE]}.")
                    return
                time.sleep(0.25)
            raise LaunchError(f"CRM не запустилась. Проверьте журналы {self.path / 'logs'}.")
        except BaseException:
            if process.poll() is None:
                process.terminate()
                process.wait(timeout=15)
            self.process_path.unlink(missing_ok=True)
            raise

    def stop(self):
        process = self.active()
        if process:
            os.kill(process["pid"], signal.SIGTERM)
            for _ in range(120):
                if not self.active():
                    break
                time.sleep(0.1)
            else:
                raise LaunchError("CRM ещё завершает работу. Повторите stop после проверки журналов.")
        self.process_path.unlink(missing_ok=True)
        print(f"{self.profile_id.upper()}: процессы CRM остановлены.")

    def serve(self, token):
        # Only the parent can register this supervisor while holding the command lock.
        for _ in range(30):
            data = load_private(self.process_path)
            if data and data["pid"] == os.getpid() and data["token"] == token:
                break
            time.sleep(0.1)
        else:
            raise LaunchError("Запускайте CRM командой start.")
        self.load()
        cert, key, _ = self.certificate()
        web_env = self.clean_env()
        web_env.update(CRM_CENTRAL_ORIGIN=self.origin, CRM_WORKSPACE_ZONE=self.zone,
                       CRM_BFF_SECRET=self.config["bff"], NUXT_API_BASE=f"http://127.0.0.1:{self.api}",
                       NUXT_PUBLIC_CENTRAL_ORIGIN=self.origin,
                       NITRO_HOST="127.0.0.1", NITRO_PORT=str(self.web))
        api_env = self.env(self.app)
        # Use the snapshot selected by start. Editing smtp.json takes effect on restart.
        api_env.update({key: value for key, value in os.environ.items()
                        if key.startswith("SMTP_") or key in {SMTP_MODE, SMTP_RECIPIENTS}})
        commands = (
            ("api", ["node", API / "dist/main.js"], API, api_env),
            ("web", ["node", WEB / ".output/server/index.mjs"], WEB, web_env),
            ("proxy", [sys.executable, PROXY, "--cert", cert, "--key", key, "--inbox", self.path / "mail",
                       "--zone", self.zone, "--https-port", self.https, "--web-port", self.web,
                       "--smtp-port", self.smtp], ROOT, self.clean_env()),
        )
        processes = []
        stopping = False

        def stop_requested(*_):
            nonlocal stopping
            stopping = True

        signal.signal(signal.SIGTERM, stop_requested)
        signal.signal(signal.SIGINT, stop_requested)
        try:
            for name, args, cwd, env in commands:
                with (self.path / f"logs/{name}.log").open("ab") as log:
                    processes.append(subprocess.Popen([str(arg) for arg in args], cwd=cwd, env=env,
                                                      stdout=log, stderr=log, stdin=subprocess.DEVNULL))
            while not stopping and all(proc.poll() is None for proc in processes):
                time.sleep(0.2)
        finally:
            for proc in processes:
                if proc.poll() is None:
                    proc.terminate()
            for proc in processes:
                try:
                    proc.wait(timeout=3)
                except subprocess.TimeoutExpired:
                    proc.kill()
                    proc.wait()

    def print_mail_status(self, running):
        if running:
            mode = running.get("smtp_mode")
            if mode not in {"real", "capture"}:
                print("SMTP (работает): режим неизвестен до перезапуска CRM.")
                return
            label = "работает"
            limited = running.get("smtp_limited") is True
        else:
            try:
                settings = self.mail_settings()
            except (LaunchError, OSError):
                print("SMTP (настроено): ошибка в smtp.json.")
                return
            mode = settings[SMTP_MODE]
            label = "настроено"
            limited = SMTP_RECIPIENTS in settings
        suffix = " (список получателей задан)" if limited else ""
        print(f"SMTP ({label}): {mode}{suffix}")

    def open_studio(self):
        if not self.config_path.exists():
            raise LaunchError(f"БД профиля отсутствует. Сначала подготовьте {self.profile_id.upper()}.")
        self.load()
        if not self.pg_running():
            raise LaunchError(f"Кластер {self.profile_id.upper()} остановлен. Запустите профиль перед Studio.")
        self.verify_database(start=False)
        if self.pending():
            raise LaunchError("Схема БД требует обновления. Примените штатную команду update перед Studio.")
        port = STUDIO_PORTS[self.name]
        free_port(port)
        command = [*self.pnpm, "--filter", "api", "exec", "prisma"]
        env = self.clean_env() | {"DATABASE_URL": self.database_url(self.app)}
        diff = execute([*command, "migrate", "diff", "--from-schema-datasource", "prisma/schema.prisma",
                        "--to-schema-datamodel", "prisma/schema.prisma", "--exit-code"],
                       env=env, capture=True, check=False)
        if diff.returncode:
            raise LaunchError("Studio: не подтверждена совместимость схемы. Проверьте статус БД профиля.")
        print(f"Prisma Studio: {self.db}, http://127.0.0.1:{port}. Остановка: Control+C.", flush=True)
        process = subprocess.Popen([*command, "studio", "--hostname", "127.0.0.1", "--port", str(port),
                                    "--browser", "none"], cwd=ROOT, env=env, stdin=subprocess.DEVNULL,
                                   stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, start_new_session=True)
        return process, self.password(self.app)

    @staticmethod
    def stop_studio(process, first_signal):
        # The launcher starts Studio in its own session. The pnpm process can
        # exit before Prisma's listeners and workers leave the process group.
        group = process.pid
        stages = [(first_signal, 2), (signal.SIGKILL, 2)]
        if first_signal != signal.SIGTERM:
            stages.insert(1, (signal.SIGTERM, 2))
        try:
            for signum, grace in stages:
                os.killpg(group, signum)
                deadline = time.monotonic() + grace
                while time.monotonic() < deadline:
                    process.poll()
                    os.killpg(group, 0)
                    time.sleep(0.05)
        except ProcessLookupError:
            pass
        else:
            # A killed orphan may still appear as a zombie until it is reaped.
            processes = execute(["ps", "-axo", "pgid=,stat="], capture=True)
            for line in processes.splitlines():
                pgid, state = line.split()
                if pgid == str(group) and not state.startswith("Z"):
                    raise LaunchError("Не удалось завершить группу процессов Prisma Studio.")
        try:
            process.wait(timeout=1)
        except subprocess.TimeoutExpired as error:
            raise LaunchError("Не удалось завершить процесс Prisma Studio.") from error

    @staticmethod
    def wait_studio(process, password, stop_signal):
        with process.stdout as output, selectors.DefaultSelector() as reader:
            fd = output.fileno()
            reader.register(fd, selectors.EVENT_READ)
            pending = b""
            try:
                while not stop_signal():
                    if reader.select(timeout=0.1):
                        chunk = os.read(fd, 65536)
                        if not chunk:
                            reader.unregister(fd)
                            continue
                        *lines, pending = (pending + chunk).split(b"\n")
                        for line in lines:
                            print(line.decode(output.encoding, errors="replace").replace(password, "<скрыто>"),
                                  flush=True)
                    elif process.poll() is not None:
                        break
                if pending and not stop_signal():
                    print(pending.decode(output.encoding, errors="replace").replace(password, "<скрыто>"),
                          end="", flush=True)
            finally:
                Profile.stop_studio(process, stop_signal() or signal.SIGTERM)
        if not stop_signal() and process.returncode:
            raise LaunchError(f"Prisma Studio завершилась с ошибкой (код {process.returncode}).")

    def status(self):
        print(f"Ветка: {git('branch', '--show-current')}  Commit: {git('rev-parse', '--short', 'HEAD')}")
        print(f"Профиль: {self.profile_id.upper()}  БД: {self.db}  URL: {self.origin}")
        running = self.active()
        print(f"CRM: {'работает' if running else 'остановлена'}  HTTPS: {'готов' if self.ready() else 'недоступен'}")
        self.print_mail_status(running)
        if not self.config_path.exists():
            print("PostgreSQL: профиль ещё не подготовлен.")
            return
        self.load()
        if not self.pg_running():
            print("PostgreSQL: личный кластер остановлен, статус миграций недоступен.")
        else:
            self.verify_database(start=False)
            pending = self.pending()
            print(f"Миграции: {'ожидают применения — ' + ', '.join(pending) if pending else 'все применены'}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("profile", choices=PROFILES)
    parser.add_argument("command", choices=("init", "update", "start", "stop", "status", "backup", "restore", "studio", "serve"))
    parser.add_argument("source", nargs="?")
    parser.add_argument("copy_target", nargs="?")
    parser.add_argument("--copy")
    parser.add_argument("--token")
    parser.add_argument("--allow-dev-main", action="store_true")
    args = parser.parse_intermixed_args()
    copy_name = args.copy_target if args.command == "restore" else args.copy
    if args.command == "restore" and (not args.source or not copy_name or args.copy):
        parser.error("Использование: pnpm dev:restore /путь/к/снимку имя_копии")
    if args.command != "restore" and (args.source or args.copy_target):
        parser.error("Лишние аргументы.")
    if copy_name and (args.profile != "dev" or not re.fullmatch(r"[a-z][a-z0-9_]{0,19}", copy_name)):
        parser.error("Имя DEV-копии: от 1 до 20 латинских строчных букв, цифр и _, начиная с буквы.")
    if copy_name and args.command == "init":
        parser.error("Копию создаёт команда dev:restore.")
    os.umask(0o077)
    profile = Profile(args.profile, copy_name)
    if args.command == "serve":
        return profile.serve(args.token)

    def verify_command():
        conflicts = OVERRIDES.intersection(os.environ)
        if conflicts:
            raise LaunchError("Удалите переменные из текущего shell: " + ", ".join(sorted(conflicts)))
        revision = profile.git_revision(args.allow_dev_main)
        profile.check_other()
        profile.tools()
        return revision

    if args.command == "studio":
        with studio_interrupts() as stop_signal:
            try:
                with locked():
                    verify_command()
                    profile.verify_restored()
                    if stop_signal():
                        return
                    process, password = profile.open_studio()
            except LaunchError:
                if stop_signal():
                    return
                raise
            return profile.wait_studio(process, password, stop_signal)

    with locked():
        if args.command == "stop":
            return profile.stop()
        if args.command == "status":
            return profile.status()
        revision = verify_command()
        if args.command == "restore":
            profile.ensure_stopped()
            return profile.restore(args.source)
        profile.verify_restored()
        if args.command == "start":
            profile.verify_database()
            return profile.start(revision)
        profile.ensure_stopped()
        if args.command == "init":
            if not profile.create_database():
                return
        else:
            profile.verify_database()
        if args.command == "backup":
            active, _ = profile.migration_history()
            return profile.backup(revision, active)
        profile.prepare(revision)


if __name__ == "__main__":
    try:
        main()
    except (LaunchError, OSError, ValueError) as error:
        sys.exit(str(error))
