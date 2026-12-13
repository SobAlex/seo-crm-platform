"""Проверяемые снимки и восстановление в новую локальную DEV-копию."""
from datetime import datetime, timezone
import hashlib
from pathlib import Path
import secrets
import shutil


def digest(path):
    with path.open("rb") as source:
        sha = hashlib.sha256()
        for block in iter(lambda: source.read(1024 * 1024), b""):
            sha.update(block)
        return sha.hexdigest()


def inventory(root):
    files = {}
    if not root.is_dir() or root.is_symlink():
        raise ValueError(f"Ожидается отдельный обычный каталог: {root}")
    for entry in sorted(root.rglob("*")):
        if entry.is_symlink():
            raise ValueError(f"Символическая ссылка в каталоге вложений: {entry.relative_to(root)}")
        if entry.is_file():
            files[entry.relative_to(root).as_posix()] = digest(entry)
        elif not entry.is_dir():
            raise ValueError("Снимок поддерживает обычные файлы и каталоги.")
    return files


def copy_files(source, destination, files):
    for name in files:
        target = destination / name
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(source / name, target)
    if inventory(destination) != files:
        raise ValueError("Контрольные суммы скопированных вложений не совпали.")


def check_dump(path, env, run):
    run(["pg_restore", "--list", path], env=env, capture=True)


def create_snapshot(profile, run, save, directory, revision, migrations):
    now = datetime.now(timezone.utc)
    name = now.strftime("%Y%m%dT%H%M%SZ") + "-" + secrets.token_hex(4)
    pending_dir = directory / (name + ".partial")
    pending_dir.mkdir(mode=0o700)
    dump = pending_dir / "db.dump"
    run(["pg_dump", "--format=custom", "--no-owner", "--no-acl", "--file", dump],
        env=profile.pg_env(profile.admin))
    check_dump(dump, profile.clean_env(), run)
    files = inventory(profile.uploads)
    uploads = pending_dir / "uploads"
    uploads.mkdir(mode=0o700)
    copy_files(profile.uploads, uploads, files)
    save(pending_dir / "manifest.json", {
        "format": 1, "profile": profile.profile_id, "database": profile.db, "commit": revision,
        "created_at": now.isoformat(), "migrations": migrations, "database_sha256": digest(dump),
        "uploads_sha256": files, "control": profile.database_inventory(),
    })
    target = directory / name
    pending_dir.rename(target)
    return target


def checked_snapshot(path, run, env, load, private_dir):
    # Refuse a partially written or accidentally substituted snapshot before creating any database.
    target = Path(path).expanduser().absolute()
    private_dir(target)
    if target.name.endswith(".partial"):
        raise ValueError("Снимок не завершён.")
    meta = load(target / "manifest.json")
    if not isinstance(meta, dict) or meta.get("format") != 1:
        raise ValueError("Неизвестный формат манифеста.")
    dump = target / "db.dump"
    if not dump.is_file() or dump.is_symlink() or digest(dump) != meta.get("database_sha256"):
        raise ValueError("Контрольная сумма архива БД не совпала.")
    files = inventory(target / "uploads")
    if files != meta.get("uploads_sha256"):
        raise ValueError("Контрольные суммы вложений не совпали.")
    check_dump(dump, env, run)
    return target, meta


def revoke_copied_access(profile):
    # Keep published snapshots and membership history while discarding access credentials and rate limits.
    profile.sql(profile.migrator, """
        BEGIN;
        DELETE FROM "GlobalSession";
        DELETE FROM "AccountEmailToken";
        DELETE FROM "AuthRateLimit";
        UPDATE "Invitation" SET status = 'REVOKED', "revokedAt" = COALESCE("revokedAt", now()), "tokenDigest" = NULL
            WHERE status = 'PENDING';
        UPDATE "ReportPublicationLink" SET "revokedAt" = COALESCE("revokedAt", now());
        UPDATE "ClientBrief"
            SET "linkRevokedAt" = COALESCE("linkRevokedAt", now()), "controlledLink" = true,
                "publicToken" = gen_random_uuid()::text;
        COMMIT;
    """)
