#!/usr/bin/env python3
"""Run project checks on PostgreSQL instances created exclusively by this process."""
import argparse
from contextlib import ExitStack, contextmanager
import http.client
import os
from pathlib import Path
import re
import secrets
import shutil
import socket
import subprocess
import sys
from tempfile import TemporaryDirectory
import time

ROOT = Path(__file__).resolve().parents[2]
API = ROOT / "apps/api"
WEB = ROOT / "apps/web"
PNPM = ["corepack", "pnpm"] if shutil.which("corepack") else ["pnpm"]
MIGRATIONS = sorted(path for path in (API / "prisma/migrations").iterdir() if path.is_dir())
ENV = {
    key: value for key, value in os.environ.items()
    if not key.startswith(("PG", "CRM_", "SMTP_", "NUXT_", "NITRO_", "REDIS_", "DOTENV_"))
    or key == "CRM_CHROMIUM"
}
for name in ("DATABASE_URL", "SHADOW_DATABASE_URL", "DIRECT_URL", "PORT", "HOST", "NODE_OPTIONS"):
    ENV.pop(name, None)
ENV.update(DOTENV_CONFIG_PATH=os.devnull, DOTENV_CONFIG_QUIET="true",
           PYTHONDONTWRITEBYTECODE="1", REDIS_ENABLED="false", NO_COLOR="1")
MIN_UNIT = 40
MIN_API = 33
MIN_SQL = 56


class RegressionError(Exception):
    pass


def run(args, *, env=ENV, cwd=ROOT, capture=False, input=None):
    result = subprocess.run([str(arg) for arg in args], cwd=cwd, env=env, input=input, text=True,
                            stdout=subprocess.PIPE if capture else None, stderr=subprocess.STDOUT if capture else None,
                            stdin=subprocess.DEVNULL if input is None else None)
    if result.returncode:
        if capture:
            # These logs use only synthetic inputs. Keep ephemeral credentials and fragments out of Actions.
            log = result.stdout
            for key in ("PGPASSWORD", "DATABASE_URL", "CRM_BFF_SECRET"):
                if env.get(key):
                    log = log.replace(env[key], "<redacted>")
            log = re.sub(r"(?i)([#?&](?:token|code|state)=)[^\s&'\"]+", r"\1<redacted>", log)
            log = re.sub(r"(/(?:brief-form|public/reports)/)[a-zA-Z0-9_-]{20,}", r"\1<redacted>", log)
            print(log, end="", flush=True)
        raise RegressionError(f"{args[0]} exited with status {result.returncode}")
    return result.stdout if capture else ""


def port_number():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


class Cluster:
    def __init__(self, root):
        self.root = root
        self.socket = root / "sock"
        self.socket.mkdir()
        self.data = root / "pg"
        self.port = port_number()
        self.admin_env = ENV | dict(PGHOST=str(self.socket), PGPORT=str(self.port),
                                    PGUSER="crm_test_admin", PGDATABASE="postgres")
        self.system_id = None

    def sql(self, query, env):
        return run(["psql", "-XAt", "-v", "ON_ERROR_STOP=1"], env=env, input=query, capture=True).strip()

    def database(self, lane):
        name = ("stage6_" if lane in {"api", "trial", "internal"} else "stage5_") + lane
        role = "crm_test_" + lane
        password = secrets.token_hex(24)
        self.sql(f"""
           SET log_min_error_statement = panic;
           CREATE ROLE {role} LOGIN PASSWORD '{password}';
           CREATE DATABASE {name} OWNER {role} TEMPLATE template0;
           REVOKE CONNECT ON DATABASE {name} FROM PUBLIC;
        """, self.admin_env)
        self.sql(f"GRANT EXECUTE ON FUNCTION pg_control_system() TO {role};",
                 self.admin_env | {"PGDATABASE": name})
        upload_dir = self.root / (lane + "-uploads")
        upload_dir.mkdir()
        return ENV | dict(
            DATABASE_URL=f"postgresql://{role}:{password}@127.0.0.1:{self.port}/{name}",
            PGHOST="127.0.0.1", PGPORT=str(self.port), PGUSER=role, PGDATABASE=name,
            PGPASSWORD=password, PGCONNECT_TIMEOUT="3", CRM_UPLOADS_DIR=str(upload_dir),
            CRM_E2E_ISOLATED="1", CRM_TEST_DATABASE=name, CRM_TEST_ROLE=role, CRM_TEST_SYSTEM_ID=self.system_id,
        )


@contextmanager
def temporary_cluster(root):
    cluster = Cluster(root)
    run(["initdb", "-D", cluster.data, "-U", "crm_test_admin", "--auth-local=trust", "--auth-host=scram-sha-256",
         "--encoding=UTF8", "--locale=C", "--locale-provider=builtin", "--builtin-locale=C.UTF-8"], capture=True)
    run(["pg_ctl", "-D", cluster.data, "-l", root / "postgres.log", "-w", "start",
         "-o", f"-h 127.0.0.1 -p {cluster.port} -k {cluster.socket} -c unix_socket_permissions=0700"], capture=True)
    try:
        cluster.system_id = cluster.sql("SELECT system_identifier FROM pg_control_system();", cluster.admin_env)
        cluster.sql("REVOKE CONNECT ON DATABASE postgres, template0, template1 FROM PUBLIC;", cluster.admin_env)
        print(run(["postgres", "--version"], capture=True).strip(), flush=True)
        yield cluster
    finally:
        run(["pg_ctl", "-D", cluster.data, "-m", "fast", "-w", "stop"], capture=True)


def prisma(env, *args):
    run([*PNPM, "--filter", "api", "exec", "prisma", *args], env=env)


def schema_ready(env, cluster):
    prisma(env, "migrate", "status")
    prisma(env, "migrate", "diff", "--from-schema-datasource", "prisma/schema.prisma",
           "--to-schema-datamodel", "prisma/schema.prisma", "--exit-code")
    migrations = cluster.sql('SELECT count(*) FROM "_prisma_migrations" WHERE finished_at IS NOT NULL;', env)
    if int(migrations) != len(MIGRATIONS):
        raise RegressionError(f"Expected {len(MIGRATIONS)} migrations, found {migrations}")
    print(f"PASS {migrations} migrations in {env['PGDATABASE']}", flush=True)


def sql_checks(env):
    output = run(["psql", "-X", "-v", "ON_ERROR_STOP=1", "-v", "crm_database=" + env["CRM_TEST_DATABASE"],
                  "-v", "crm_role=" + env["CRM_TEST_ROLE"], "-v", "crm_system_id=" + env["CRM_TEST_SYSTEM_ID"],
                  "-f", API / "test/schema-unification.sql"], env=env, capture=True)
    lines = [line for line in output.splitlines() if re.search(r"NOTICE:\s+PASS ", line)]
    print("\n".join(lines), flush=True)
    if len(lines) < MIN_SQL:
        raise RegressionError(f"Expected at least {MIN_SQL} SQL checks, found {len(lines)}")
    print(f"PASS {len(lines)} physical SQL checks in {env['PGDATABASE']}", flush=True)


def test_count(output, minimum, label):
    print(output, end="", flush=True)
    lines = [re.sub(r"^[^ ]+:test: ?", "", line) for line in output.splitlines()]
    summaries = [line for line in lines if re.match(r"\s*Tests(?::|\s+\d)", line)]
    if any(re.search(r"skipped|failed|(?:^|\s)0 total", line) for line in summaries):
        raise RegressionError(f"{label} includes skipped or failed tests")
    if any(re.search(r"^(?:#|ℹ) (?:skipped|fail|todo) [1-9]\d*", line) for line in lines):
        raise RegressionError(f"{label} includes unsuccessful TAP tests")
    passed = sum(int(n) for line in summaries for n in re.findall(r"\b(\d+) passed\b", line))
    passed += sum(int(re.fullmatch(r"(?:# pass|ℹ pass) (\d+)", line)[1]) for line in lines if re.fullmatch(r"(?:# pass|ℹ pass) (\d+)", line))
    if passed < minimum:
        raise RegressionError(f"Expected at least {minimum} tests for {label}, found {passed}")
    print(f"PASS {passed} {label} tests", flush=True)


def schema_shape(env):
    dump = run(["pg_dump", "--schema-only", "--no-owner", "--no-privileges"], capture=True, env=env)
    return "\n".join(line for line in dump.splitlines() if not line.startswith(("\\restrict ", "\\unrestrict ")))


def restored_regression(cluster, source, empty):
    dump = cluster.root / "api.dump"
    run(["pg_dump", "-Fc", "--file", dump], env=source)
    run(["pg_restore", "--list", dump], env=source, capture=True)
    target = cluster.database("restored")
    run(["pg_restore", "--exit-on-error", "--single-transaction", "--no-owner", "--no-privileges",
         "--dbname", target["PGDATABASE"], dump], env=target)
    prisma(target, "migrate", "deploy")
    schema_ready(target, cluster)
    sql_checks(target)
    if schema_shape(target) != schema_shape(empty):
        raise RegressionError("Physical schema of restored database differs from clean deployment")
    for table, fields in (
        ("Company", "id"), ("Project", "id"), ("Task", 'id, "monthlyPlanId", "planMonth", deadline, "actualHours"'),
        ("TaskTimeLog", 'id, "taskId", hours'), ("ProjectExpense", "id, amount"),
        ("ReportPublicationPdf", '"publicationId", sha256(bytes)'),
    ):
        query = f'SELECT {fields} FROM "{table}" ORDER BY 1;'
        original = cluster.sql(query, source)
        if not original or cluster.sql(query, target) != original:
            raise RegressionError(f"Restored fixture mismatch in {table}")
    print("PASS physical schema and restored IDs, plans, time, expenses, and PDF checksums", flush=True)


def predecessor_replay(cluster):
    # Replay the previous schema in a scratch directory, with no edits to the tracked migrations.
    previous = cluster.database("previous")
    schema = cluster.root / "previous" / "schema.prisma"
    schema.parent.mkdir()
    shutil.copyfile(API / "prisma/schema.prisma", schema)
    migration_dir = schema.parent / "migrations"
    migration_dir.mkdir()
    shutil.copyfile(API / "prisma/migrations/migration_lock.toml", migration_dir / "migration_lock.toml")
    carryover_migration = "20261213063000_preserve_task_plan_origin"
    for migration in MIGRATIONS:
        if migration.name == carryover_migration:
            break
        shutil.copytree(migration, migration_dir / migration.name)
    run([API / "node_modules/.bin/prisma", "migrate", "deploy", "--schema", schema],
        cwd=schema.parent, env=previous)
    cluster.sql("""
        INSERT INTO "Company" (id, name, "updatedAt") VALUES ('stage8-company', 'Test', now());
        INSERT INTO "User" (id, email, "passwordHash", "firstName", "lastName")
            VALUES ('stage8-user', 'restore@example.test', 'fixture', 'Test', 'User');
        INSERT INTO "CompanyMember" (id, "companyId", "userId", role)
            VALUES ('stage8-member', 'stage8-company', 'stage8-user', 'owner');
        INSERT INTO "Project" (id, "companyId", name) VALUES ('stage8-project', 'stage8-company', 'Test project');
        INSERT INTO "ProjectMonthlyPlan" (id, "projectId", name, "monthIndex", "periodMonth")
            VALUES ('stage8-plan', 'stage8-project', 'January', 1, DATE '2026-01-01');
        INSERT INTO "Task" (id, "projectId", "creatorId", title, "updatedAt",
                            "monthlyPlanId", "planMonth", "planSourceKey", deadline)
            VALUES ('stage8-task', 'stage8-project', 'stage8-user', 'Carryover', now(),
                    'stage8-plan', '2026-02', 'fixture', TIMESTAMP '2026-02-03');
        INSERT INTO "TaskTimeLog" (id, "taskId", "userId", hours, "loggedAt")
            VALUES ('stage8-hours', 'stage8-task', 'stage8-user', 2, TIMESTAMP '2026-02-03');
        UPDATE "Task" SET "assigneeId" = 'stage8-user', "lifecycleStatus" = 'DONE' WHERE id = 'stage8-task';
        INSERT INTO "TaskComment" (id, "taskId", "authorId", text)
            VALUES ('stage8-comment', 'stage8-task', 'stage8-user', 'Historic remark');
        INSERT INTO "TaskStatusHistory" (id, "taskId", "changedById", "oldStatus", "newStatus", reason)
            VALUES ('stage8-review', 'stage8-task', 'stage8-user', 'ON_REVIEW', 'DONE', 'Historic acceptance');
        INSERT INTO "ProjectBudgetPeriod" ("companyId", "projectId", "periodMonth")
            VALUES ('stage8-company', 'stage8-project', DATE '2026-02-01');
        INSERT INTO "ProjectExpense" (id, "companyId", "projectId", "periodMonth", "incurredOn", category, source,
                                     description, amount, "authorId")
            VALUES ('00000000-0000-4000-8000-000000000001', 'stage8-company', 'stage8-project', DATE '2026-02-01',
                    DATE '2026-02-03', 'DEVELOPMENT', 'PROJECT_BUDGET', 'Legacy expense', 12, 'stage8-user');
        INSERT INTO "Invitation" (id, "companyId", email, role, "expiresAt", "tokenDigest", "issuedById")
            VALUES ('stage8-invite', 'stage8-company', 'invited@example.test', 'contractor',
                    TIMESTAMP '2027-02-03', repeat('a', 64), 'stage8-user');
    """, previous)
    dump = cluster.root / "previous.dump"
    run(["pg_dump", "-Fc", "--file", dump], env=previous)
    target = cluster.database("upgraded")
    run(["pg_restore", "--exit-on-error", "--single-transaction", "--no-owner", "--no-privileges",
         "--dbname", target["PGDATABASE"], dump], env=target)
    for migration in MIGRATIONS:
        if migration.name == "20261224120000_task_status_tracking":
            break
        if not (migration_dir / migration.name).exists():
            shutil.copytree(migration, migration_dir / migration.name)
    run([API / "node_modules/.bin/prisma", "migrate", "deploy", "--schema", schema],
        cwd=schema.parent, env=target)
    cluster.sql("""UPDATE "TaskStatusHistory" SET "commentId" = 'stage8-comment' WHERE id = 'stage8-review';""", target)
    prisma(target, "migrate", "deploy")
    schema_ready(target, cluster)
    retained = cluster.sql("""
        SELECT t.id, t."monthlyPlanId", t."planMonth", t.deadline::date, l.id, l.hours
        FROM "Task" t JOIN "TaskTimeLog" l ON l."taskId" = t.id
        WHERE t.id = 'stage8-task';
    """, target)
    if retained != "stage8-task|stage8-plan|2026-01|2026-02-03|stage8-hours|2.00":
        raise RegressionError("Migration of restored predecessor failed to repair the plan month or preserve task history")
    print("PASS upgrade from restored previous schema, original plan month repaired and time retained", flush=True)
    legacy_task = cluster.sql("""
        SELECT t."lifecycleStatus", h."changedById", h.reason, c.text, l."commentId" IS NULL
        FROM "Task" t JOIN "TaskStatusHistory" h ON h."taskId" = t.id
        JOIN "TaskComment" c ON c.id = h."commentId"
        JOIN "TaskTimeLog" l ON l."taskId" = t.id
        WHERE h.id = 'stage8-review';
    """, target)
    legacy_expense = cluster.sql("""
        SELECT amount, "taskId" IS NULL, "commentId" IS NULL
        FROM "ProjectExpense" WHERE id = '00000000-0000-4000-8000-000000000001';
    """, target)
    if legacy_task != "DONE|stage8-user|Historic acceptance|Historic remark|t" or legacy_expense != "12.00|t|t":
        raise RegressionError("Migration changed existing review history or created links for unlinked finances")
    print("PASS existing acceptance, remark and unlinked finances retained", flush=True)
    retained_invite = cluster.sql("""
        SELECT id, status, email, "tokenDigest" = repeat('a', 64), "requestId" IS NULL,
               NOT EXISTS (SELECT 1 FROM "InvitationDeliveryAttempt" a WHERE a."invitationId" = i.id)
        FROM "Invitation" i WHERE id = 'stage8-invite';
    """, target)
    if retained_invite != "stage8-invite|PENDING|invited@example.test|t|t|t":
        raise RegressionError("Queue migration changed a legacy invitation or scheduled an unsolicited email")
    print("PASS legacy invitation and token digest retained without scheduling delivery", flush=True)


def core(cluster):
    run([sys.executable, "-m", "unittest", "discover", "-s", "scripts/local-crm", "-p", "test_*.py", "-v"])
    empty = cluster.database("empty")
    prisma(empty, "validate")
    prisma(empty, "generate")
    run([*PNPM, "typecheck"], env=empty)
    test_count(run([*PNPM, "test", "--force"], env=empty, capture=True), MIN_UNIT, "unit")
    run(["node", "--test", API / "test/seed-guard.test.cjs"])
    prisma(empty, "migrate", "deploy")
    schema_ready(empty, cluster)
    sql_checks(empty)
    api = cluster.database("api")
    prisma(api, "migrate", "deploy")
    test_count(run([*PNPM, "--filter", "api", "test:e2e", "--runInBand"], env=api, capture=True), MIN_API, "API e2e")
    restored_regression(cluster, api, empty)
    predecessor_replay(cluster)
    run([*PNPM, "build"], env=empty)


def wait_http(port, path):
    for _ in range(150):
        link = http.client.HTTPConnection("127.0.0.1", port, timeout=1)
        try:
            link.request("GET", path)
            if link.getresponse().status == 200:
                return
        except OSError:
            pass
        finally:
            link.close()
        time.sleep(0.2)
    raise RegressionError(f"Local process on port {port} did not become ready")


def child(stack, args, env, log):
    output = stack.enter_context(log.open("w"))
    process = subprocess.Popen([str(arg) for arg in args], cwd=ROOT, env=env,
                               stdout=output, stderr=output, stdin=subprocess.DEVNULL)

    def stop():
        if process.poll() is None:
            process.terminate()
            try:
                process.wait(timeout=8)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait()
    stack.callback(stop)


def browser_lane(cluster, lane, plan, full, screenshots):
    env = cluster.database(lane)
    prisma(env, "migrate", "deploy")
    ports = set()
    while len(ports) < 4:
        ports.add(port_number())
    https, api, web, smtp = sorted(ports)
    origin = f"https://crm.test:{https}"
    inbox = cluster.root / (lane + "-inbox")
    certificate = cluster.root / "browser.pem"
    key = cluster.root / "browser-key.pem"
    env.update(CRM_BFF_SECRET=secrets.token_hex(32), CRM_DEPLOYMENT="isolated-test",
               CRM_REGISTRATION_PLAN=plan, CRM_CENTRAL_ORIGIN=origin, CRM_WORKSPACE_ZONE="crm.test",
               CRM_API_BIND="127.0.0.1", PORT=str(api), CRM_RUNTIME_SMTP_MODE="capture", SMTP_HOST="127.0.0.1",
               SMTP_PORT=str(smtp), SMTP_SECURE="false", SMTP_FROM="crm@example.test",
               NITRO_HOST="127.0.0.1", NITRO_PORT=str(web), NUXT_API_BASE=f"http://127.0.0.1:{api}",
               NUXT_PUBLIC_CENTRAL_ORIGIN=origin)
    with ExitStack() as stack:
        child(stack, ["node", API / "dist/main.js"], env, cluster.root / (lane + "-api.log"))
        child(stack, ["node", WEB / ".output/server/index.mjs"], env, cluster.root / (lane + "-web.log"))
        child(stack, [sys.executable, WEB / "test/workspace-local.py", "--cert", certificate, "--key", key,
                      "--https-port", https, "--web-port", web, "--smtp-port", smtp, "--inbox", inbox],
              env, cluster.root / (lane + "-proxy.log"))
        wait_http(api, "/api/health")
        browser_args = ["--origin", origin, "--inbox", inbox]
        auth_browser_args = [*browser_args, "--expected-plan", plan]
        if screenshots:
            auth_browser_args.extend(["--screenshots", screenshots / lane])
        output = run([sys.executable, WEB / "test/auth-workspaces-browser.py", *auth_browser_args], capture=True)
        print(output, end="", flush=True)
        if full:
            stage_args = [*browser_args]
            if screenshots:
                stage_args.extend(["--screenshots", screenshots / "stage-b"])
            output = run([sys.executable, WEB / "test/stage-7-browser.py", *stage_args], capture=True)
            print(output, end="", flush=True)
            if len(re.findall(r"PASS owner viewports .* on 18 routes", output)) != 4:
                raise RegressionError("Expected 18 routes at all four viewport widths")


def browser(cluster, screenshots):
    build = cluster.database("browser_build")
    prisma(build, "generate")
    run([*PNPM, "build"], env=build)
    run(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-sha256", "-days", "2",
         "-subj", "/CN=crm.test", "-addext", "subjectAltName=DNS:crm.test,DNS:*.crm.test",
         "-keyout", cluster.root / "browser-key.pem", "-out", cluster.root / "browser.pem"], capture=True)
    browser_lane(cluster, "trial", "trial", full=True, screenshots=screenshots)
    browser_lane(cluster, "internal", "internal-test", full=False, screenshots=screenshots)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("suite", choices=("core", "browser"))
    parser.add_argument("--screenshots", type=Path, help="save invitation and access screenshots from the browser suite")
    args = parser.parse_args()
    if args.screenshots and args.suite != "browser":
        parser.error("--screenshots requires the browser suite")
    os.umask(0o077)
    print(run(["node", "--version"], capture=True).strip(), flush=True)
    print("pnpm " + run([*PNPM, "--version"], capture=True).strip(), flush=True)
    with TemporaryDirectory(prefix="crm-reg-", dir="/tmp") as path:
        with temporary_cluster(Path(path)) as cluster:
            if args.suite == "core":
                core(cluster)
            else:
                browser(cluster, args.screenshots)


if __name__ == "__main__":
    try:
        main()
    except (RegressionError, OSError) as error:
        sys.exit(str(error))
