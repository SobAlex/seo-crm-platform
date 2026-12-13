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
import shutil
import signal
import socket
import ssl
import stat
import subprocess
import sys
import time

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
SYSTEM_ENV = {
    "PATH", "HOME", "USER", "LOGNAME", "SHELL", "LANG", "LC_ALL",
    "LD_LIBRARY_PATH", "DYLD_LIBRARY_PATH", "XDG_CACHE_HOME", "COREPACK_HOME",
    "HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY", "https_proxy", "http_proxy", "no_proxy",
    "NODE_USE_ENV_PROXY", "NODE_EXTRA_CA_CERTS", "SSL_CERT_FILE", "SSL_CERT_DIR",
    "NPM_CONFIG_REGISTRY", "npm_config_registry", "CI",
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
    def __init__(self, name):
        self.name = name
        self.zone, self.https, self.api, self.web, self.smtp, self.pg = PROFILES[name]
        self.origin = f"https://{self.zone}:{self.https}"
        self.path = RUNTIME / name
        self.data = self.path / "postgres"
        self.uploads = self.path / "uploads"
        self.db = f"seo_crm_{name}"
        self.admin = f"crm_{name}_admin"
        self.migrator = f"crm_{name}_migrate"
        self.app = f"crm_{name}_app"
        digest = hashlib.sha256(str(self.path).encode()).hexdigest()[:16]
        self.pg_socket = Path("/tmp") / f"seo-crm-{os.getuid()}-{digest}"
        self.config_path = self.path / "profile.json"
        self.process_path = RUNTIME / f"{name}.process.json"
        self.build_path = RUNTIME / "build.json"
        self.config = None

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
        if not self.config or self.config.get("profile") != self.name or self.config.get("database") != self.db:
            raise LaunchError("Конфигурация профиля отсутствует или относится к другой БД.")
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

    def create_database(self):
        if self.path.exists():
            self.verify_database()
            print("Профиль уже подготовлен, БД сохранена.")
            return False
        free_port(self.pg)
        private_dir(self.path, create=True)
        for name in ("tmp", "uploads", "logs", "mail"):
            private_dir(self.path / name, create=True)
        execute(["initdb", "-D", self.data, "--username", self.admin, "--auth-local", "trust",
                 "--auth-host", "scram-sha-256", "--encoding", "UTF8", "--locale", "C"], env=self.clean_env())
        self.start_postgres()
        config = dict(profile=self.name, database=self.db, app_password=secrets.token_hex(32),
                      migration_password=secrets.token_hex(32), bff=secrets.token_hex(32))
        config["system_id"] = self.sql(self.admin, "SELECT system_identifier FROM pg_control_system();", "postgres")
        self.sql(self.admin, f"""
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
        self.verify_database()
        return True

    def env(self, role):
        env = self.clean_env()
        env.update(
            DATABASE_URL=f"postgresql://{role}:{self.password(role)}@127.0.0.1:{self.pg}/{self.db}?schema=public",
            CRM_DEPLOYMENT="isolated-test", CRM_REGISTRATION_PLAN="internal-test",
            CRM_BFF_SECRET=self.config["bff"], CRM_CENTRAL_ORIGIN=self.origin, CRM_WORKSPACE_ZONE=self.zone,
            CRM_UPLOADS_DIR=str(self.uploads), CRM_API_BIND="127.0.0.1", PORT=str(self.api),
            CRM_TRUSTED_PROXY_IPS="127.0.0.1",
            SMTP_HOST="127.0.0.1", SMTP_PORT=str(self.smtp), SMTP_SECURE="false",
            SMTP_USER="", SMTP_PASS="", SMTP_FROM="crm@example.test", REDIS_ENABLED="false",
        )
        return env

    def mail_env(self):
        selected = load_private(self.path / "smtp.json")
        if not selected or selected.get("mode") == "capture":
            return {"CRM_RUNTIME_SMTP_MODE": "capture"}
        recipients = selected.get("recipients")
        address = re.compile(r"[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9]+(?:[.-][A-Za-z0-9]+)*\.[A-Za-z]{2,63}")
        if selected.get("mode") != "real" or not isinstance(recipients, list) or not recipients or any(
            not isinstance(value, str) or not address.fullmatch(value) for value in recipients
        ):
            raise LaunchError("Для настоящей почты укажите список одиночных адресов в smtp.json.")
        parsed = execute(["node", ROOT / "scripts/local-crm/read-smtp.cjs", API / ".env"],
                         cwd=ROOT, env=self.clean_env(), capture=True, check=False)
        if parsed.returncode:
            raise LaunchError("Настройте шесть SMTP-переменных в apps/api/.env по локальной инструкции.")
        env = json.loads(parsed.stdout)
        env.update(CRM_RUNTIME_SMTP_MODE="real", CRM_SMTP_ALLOWED_RECIPIENTS=",".join(recipients))
        return env

    def prisma(self, *args):
        env = self.env(self.migrator)
        # Prisma emits database names and migration diagnostics, never an input URL.
        execute([*self.pnpm, "--filter", "api", "exec", "prisma", *args], env=env)

    def pending(self):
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
        return expected[len(active):]

    def prepare(self, revision):
        pending = self.pending()
        build_env = self.clean_env()
        build_env.update(DATABASE_URL="postgresql://unused:unused@127.0.0.1:1/unused")
        self.build_path.unlink(missing_ok=True)
        execute([*self.pnpm, "install", "--frozen-lockfile", "--store-dir", RUNTIME / "store"], env=build_env)
        self.prisma("validate")
        self.prisma("generate")
        execute([*self.pnpm, "build"], env=build_env)
        if pending:
            self.prisma("migrate", "deploy")
        self.prisma("migrate", "status")
        if self.pending():
            raise LaunchError("В БД остались неприменённые миграции.")
        self.sql(self.admin, f'REVOKE ALL ON TABLE "_prisma_migrations" FROM {self.app};')
        save_private(self.build_path, {"profile": self.name, "revision": revision})

    def active(self):
        data = load_private(self.process_path)
        if not data:
            return None
        if process_signature(data["pid"], data["token"]) != data["started"]:
            return None
        return data

    def check_other(self):
        for name in PROFILES:
            if name != self.name and Profile(name).active():
                raise LaunchError(f"Сначала остановите {name.upper()}: pnpm {name}:stop")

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
        if self.pending():
            raise LaunchError(f"Схема требует обновления: pnpm {self.name}:update")
        if self.active():
            if not self.ready():
                raise LaunchError("Процессы работают, но сервис не готов. Проверьте журналы или остановите CRM.")
            print(f"{self.name.upper()} уже работает: {self.origin}")
            return
        if load_private(self.build_path) != {"profile": self.name, "revision": revision}:
            raise LaunchError(f"Сначала соберите текущий commit: pnpm {self.name}:update")
        self.certificate()
        mail_mode = self.mail_env()["CRM_RUNTIME_SMTP_MODE"]
        for port in (self.api, self.web, self.https, self.smtp):
            free_port(port)
        token = secrets.token_hex(24)
        with (self.path / "logs/supervisor.log").open("ab") as log:
            process = subprocess.Popen([sys.executable, str(Path(__file__).resolve()), self.name, "serve", token],
                                       stdout=log, stderr=log, stdin=subprocess.DEVNULL, start_new_session=True)
        try:
            started = process_signature(process.pid, token)
            if not started:
                raise LaunchError("Процесс запуска завершился.")
            save_private(self.process_path, dict(pid=process.pid, token=token, started=started))
            for _ in range(120):
                if process.poll() is not None:
                    break
                if self.ready():
                    print(f"{self.name.upper()} готов: {self.origin}. SMTP: {mail_mode}.")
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
        print(f"{self.name.upper()}: процессы CRM остановлены.")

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
                       NITRO_HOST="127.0.0.1", NITRO_PORT=str(self.web))
        api_env = self.env(self.app)
        api_env.update(self.mail_env())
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

    def status(self):
        print(f"Ветка: {git('branch', '--show-current')}  Commit: {git('rev-parse', '--short', 'HEAD')}")
        print(f"Профиль: {self.name.upper()}  БД: {self.db}  URL: {self.origin}")
        print(f"CRM: {'работает' if self.active() else 'остановлена'}  HTTPS: {'готов' if self.ready() else 'недоступен'}")
        if not self.config_path.exists():
            print("PostgreSQL: профиль ещё не подготовлен.")
        elif not self.pg_running():
            print("PostgreSQL: личный кластер остановлен, статус миграций недоступен.")
        else:
            self.verify_database(start=False)
            pending = self.pending()
            print(f"Миграции: {'ожидают применения — ' + ', '.join(pending) if pending else 'все применены'}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("profile", choices=PROFILES)
    parser.add_argument("command", choices=("init", "update", "start", "stop", "status", "serve"))
    parser.add_argument("token", nargs="?")
    parser.add_argument("--allow-dev-main", action="store_true")
    args = parser.parse_args()
    os.umask(0o077)
    profile = Profile(args.profile)
    if args.command == "serve":
        return profile.serve(args.token)
    with locked():
        if args.command == "stop":
            return profile.stop()
        if args.command == "status":
            return profile.status()
        conflicts = OVERRIDES.intersection(os.environ)
        if conflicts:
            raise LaunchError("Удалите переменные из текущего shell: " + ", ".join(sorted(conflicts)))
        revision = profile.git_revision(args.allow_dev_main)
        profile.check_other()
        profile.tools()
        if args.command == "start":
            profile.verify_database()
            return profile.start(revision)
        profile.ensure_stopped()
        if args.command == "init":
            if not profile.create_database():
                return
        else:
            profile.verify_database()
        profile.prepare(revision)


if __name__ == "__main__":
    try:
        main()
    except (LaunchError, OSError, ValueError) as error:
        sys.exit(str(error))
