"""Checks for local SMTP selection, Studio and non-interactive preparation."""
from contextlib import ExitStack, redirect_stdout
from io import StringIO
import json
from pathlib import Path
from subprocess import CompletedProcess
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import Mock, patch

import launch


class LauncherTests(unittest.TestCase):
    def setUp(self):
        stack = ExitStack()
        self.addCleanup(stack.close)
        tmp = stack.enter_context(TemporaryDirectory())
        stack.enter_context(patch.object(launch, "RUNTIME", Path(tmp)))
        self.acceptance = launch.Profile("acceptance")
        self.dev = launch.Profile("dev")
        self.copy = launch.Profile("dev", "sample")
        for profile in (self.acceptance, self.dev, self.copy):
            profile.path.mkdir(mode=0o700)
            profile.config = {"app_password": "a" * 64, "migration_password": "b" * 64, "bff": "c" * 64}
            profile.pnpm = ["pnpm"]

    def select(self, profile, selection):
        path = profile.path / "smtp.json"
        path.write_text(json.dumps(selection))
        path.chmod(0o600)

    def test_capture_defaults_and_copy_cannot_select_real_send(self):
        self.select(self.copy, {"mode": "real", "recipients": ["owner@example.test"]})
        for profile in (self.acceptance, self.dev, self.copy):
            self.assertEqual(profile.mail_env(), {launch.SMTP_MODE: "capture"})

    def test_real_acceptance_reads_only_the_legacy_smtp_fields(self):
        self.select(self.acceptance, {"mode": "real"})
        with TemporaryDirectory() as root, patch.object(launch, "API", Path(root)), \
                patch.object(launch.sys, "platform", "darwin"), \
                patch.dict(launch.os.environ, {"PATH": launch.os.environ["PATH"]}, clear=True):
            legacy = Path(root) / ".env"
            content = ('DATABASE_URL=postgresql://old:masked@db.example.test/seo_crm\n'
                       'SMTP_HOST=smtp.example.test\nSMTP_PORT=587\nSMTP_SECURE=false\n'
                       'SMTP_USER=fixture\nSMTP_PASS="synthetic # value"\nSMTP_FROM=fixture@example.test\n')
            legacy.write_text(content)
            config = self.acceptance.mail_env()
            self.assertEqual(config[launch.SMTP_MODE], "real")
            self.assertEqual(config["SMTP_PASS"], "synthetic # value")
            self.assertNotIn("DATABASE_URL", config)
            self.assertNotIn(launch.SMTP_RECIPIENTS, config)
            self.assertEqual(legacy.read_text(), content)

    def test_invalid_configurations_and_dev_without_allowlist_fail(self):
        for settings in ({}, None, [], {"mode": "unknown"}, {"mode": "real", "recipients": None},
                         {"mode": "real", "recipients": []}, {"mode": "real", "recipients": ["a..b@example.test"]},
                         {"mode": "real", "recipients": ["a@example.test, b@example.test"]}):
            self.select(self.acceptance, settings)
            with self.subTest(settings=settings), self.assertRaises(launch.LaunchError):
                self.acceptance.mail_settings()
        self.select(self.dev, {"mode": "real"})
        with self.assertRaises(launch.LaunchError):
            self.dev.mail_settings()
        self.select(self.dev, {"mode": "real", "recipients": ["owner@example.test"]})
        self.assertEqual(self.dev.mail_settings()[launch.SMTP_RECIPIENTS], "owner@example.test")

    def test_cloud_and_ci_refuse_to_load_legacy_smtp(self):
        self.select(self.acceptance, {"mode": "real"})
        for platform, variables in (("linux", {}), ("darwin", {"CI": "true"}), ("darwin", {"GITHUB_ACTIONS": "true"})):
            with patch.object(launch.sys, "platform", platform), patch.dict(launch.os.environ, variables, clear=True), \
                    patch.object(launch, "execute") as execute, self.assertRaises(launch.LaunchError):
                self.acceptance.mail_env()
            execute.assert_not_called()

    def test_node_env_test_blocks_real_smtp_before_reading_credentials(self):
        self.select(self.acceptance, {"mode": "real"})
        with patch.object(launch.sys, "platform", "darwin"), \
                patch.dict(launch.os.environ, {"NODE_ENV": "test"}, clear=True), \
                patch.object(launch, "execute", side_effect=AssertionError("SMTP loader was called")), \
                self.assertRaisesRegex(launch.LaunchError, "только при ручном запуске"):
            self.acceptance.mail_env()

    def test_status_uses_runtime_snapshot_and_never_prints_addresses(self):
        self.select(self.acceptance, {"mode": "real", "recipients": ["owner@example.test"]})
        with redirect_stdout(StringIO()) as output:
            self.acceptance.print_mail_status({"smtp_mode": "capture", "smtp_limited": False})
            self.acceptance.print_mail_status({"smtp_mode": "real", "smtp_limited": True})
            self.acceptance.print_mail_status({"pid": 1})
            self.acceptance.print_mail_status(None)
        self.assertIn("SMTP (работает): capture", output.getvalue())
        self.assertIn("SMTP (работает): real (список получателей задан)", output.getvalue())
        self.assertIn("режим неизвестен", output.getvalue())
        self.assertIn("SMTP (настроено): real (список получателей задан)", output.getvalue())
        self.assertNotIn("owner@example.test", output.getvalue())

    def test_install_uses_ci_only_for_frozen_install(self):
        p = self.acceptance
        with patch.dict(launch.os.environ, {}, clear=True), patch.object(p, "verify_locale"), \
                patch.object(p, "migration_history", return_value=([], [])), patch.object(p, "prisma"), \
                patch.object(p, "sql"), patch.object(p, "validate_schema"), patch.object(launch, "execute") as execute:
            p.prepare("test-sha")
        install, build = execute.call_args_list
        self.assertIn("--frozen-lockfile", install.args[0])
        self.assertEqual(install.kwargs["env"]["CI"], "true")
        self.assertNotIn("CI", build.kwargs["env"])

    def test_studio_uses_app_login_and_the_profile_port(self):
        for profile, port in ((self.acceptance, 5555), (self.dev, 5556), (self.copy, 5556)):
            profile.config_path.touch()
            with patch.object(profile, "load"), patch.object(profile, "pg_running", return_value=True), \
                    patch.object(profile, "verify_database") as verify, patch.object(profile, "pending", return_value=[]), \
                    patch.object(launch, "free_port") as check_port, \
                    patch.object(launch, "execute", return_value=CompletedProcess([], 0)), \
                    patch.object(launch.subprocess, "Popen") as start, redirect_stdout(StringIO()) as output:
                profile.open_studio()
            verify.assert_called_once_with(start=False)
            check_port.assert_called_once_with(port)
            command = start.call_args.args[0]
            self.assertEqual(command[-6:], ["--hostname", "127.0.0.1", "--port", str(port), "--browser", "none"])
            studio_env = start.call_args.kwargs["env"]
            self.assertNotIn("CRM_BFF_SECRET", studio_env)
            self.assertNotIn("SMTP_PASS", studio_env)
            db_url = studio_env["DATABASE_URL"]
            self.assertIn(profile.app + ":", db_url)
            self.assertIn(f":{profile.pg}/{profile.db}?", db_url)
            self.assertNotIn(profile.password(profile.app), output.getvalue())

    def test_studio_refuses_missing_database_unverified_identity_and_drift(self):
        p = self.dev
        with self.assertRaisesRegex(launch.LaunchError, "отсутствует"):
            p.open_studio()
        p.config_path.touch()
        with patch.object(p, "load"), patch.object(p, "pg_running", return_value=True), \
                patch.object(p, "verify_database", side_effect=launch.LaunchError("другая БД")), \
                patch.object(launch.subprocess, "Popen") as start, self.assertRaisesRegex(launch.LaunchError, "другая БД"):
            p.open_studio()
        start.assert_not_called()
        with patch.object(p, "load"), patch.object(p, "pg_running", return_value=True), \
                patch.object(p, "verify_database"), patch.object(p, "pending", return_value=[]), \
                patch.object(launch, "free_port"), patch.object(launch, "execute", return_value=CompletedProcess([], 2)), \
                patch.object(launch.subprocess, "Popen") as start, self.assertRaisesRegex(launch.LaunchError, "совместимость"):
            p.open_studio()
        start.assert_not_called()

    def test_studio_output_hides_connection_password(self):
        password = self.acceptance.password(self.acceptance.app)
        child = Mock(stdout=StringIO("Connection contained " + password), wait=Mock(return_value=0))
        with redirect_stdout(StringIO()) as output:
            self.acceptance.wait_studio(child, password)
        self.assertNotIn(password, output.getvalue())
        self.assertIn("<скрыто>", output.getvalue())
