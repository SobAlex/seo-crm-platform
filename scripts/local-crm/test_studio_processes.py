"""Process-level tests for the Studio supervisor, with a real nested TCP listener."""
from contextlib import suppress
import os
from pathlib import Path
import signal
import socket
import subprocess
import sys
from tempfile import TemporaryDirectory
import time
import unittest

import launch


FIXTURE = Path(__file__).resolve()
PASSWORD = "synthetic-studio-password"
PYTHON = [sys.executable, "-u", str(FIXTURE)]


def listen(port, ready, interrupted, stubborn):
    stop_at = None

    def request_stop(signum, _frame):
        nonlocal stop_at
        interrupted.write_text(str(signum))
        if not stubborn and stop_at is None:
            stop_at = time.monotonic() + 0.35

    signal.signal(signal.SIGINT, request_stop)
    signal.signal(signal.SIGTERM, request_stop)
    with socket.socket() as listener:
        listener.bind(("127.0.0.1", port))
        listener.listen()
        ready.write_text(f"{os.getpid()} {os.getpgrp()} {listener.getsockname()[1]}")
        while stop_at is None or time.monotonic() < stop_at:
            time.sleep(0.02)


def fixture_main(mode, *args):
    if mode == "listener":
        port, ready, interrupted, stubborn = args
        listen(int(port), Path(ready), Path(interrupted), stubborn == "stubborn")
    elif mode == "leader":
        # The stubborn case leaves the listener behind when its wrapper exits.
        if args[-1] != "stubborn":
            signal.signal(signal.SIGINT, lambda *_: None)
            signal.signal(signal.SIGTERM, lambda *_: None)
        process = subprocess.Popen([*PYTHON, "listener", *args])
        try:
            return process.wait()
        except KeyboardInterrupt:
            return 0
    elif mode == "failure":
        print(f"Prisma could not start using {PASSWORD}", end="", flush=True)
        return 7
    elif mode == "launcher":
        with launch.studio_interrupts() as stop_signal:
            process = subprocess.Popen([*PYTHON, *args], stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                       text=True, start_new_session=True)
            try:
                launch.Profile.wait_studio(process, PASSWORD, stop_signal)
            except launch.LaunchError as error:
                sys.exit(str(error))


class StudioProcessTests(unittest.TestCase):
    def setUp(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)

    def wait_for(self, predicate, message):
        deadline = time.monotonic() + 8
        while time.monotonic() < deadline:
            if predicate():
                return
            time.sleep(0.025)
        self.fail(message)

    def spawn(self, *args):
        process = subprocess.Popen([*PYTHON, *args], stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                   text=True, start_new_session=True)

        def cleanup():
            if process.poll() is None:
                process.terminate()
                try:
                    process.communicate(timeout=8)
                except subprocess.TimeoutExpired:
                    process.kill()
                    process.communicate(timeout=2)
            process.stdout.close()

        self.addCleanup(cleanup)
        return process

    def launch_listener(self, label, port=0, stubborn=False, studio=True):
        ready = self.root / (label + ".ready")
        interrupted = self.root / (label + ".signal")
        mode = ("launcher", "leader") if studio else ("listener",)
        process = self.spawn(*mode, str(port), str(ready), str(interrupted),
                             "stubborn" if stubborn else "graceful")
        self.wait_for(lambda: len(ready.read_text().split()) == 3 if ready.exists() else False,
                      f"{label} did not start")
        pid, group, port = map(int, ready.read_text().split())

        def cleanup_group():
            if self.live(pid):
                with suppress(ProcessLookupError):
                    os.killpg(group, signal.SIGKILL)
        self.addCleanup(cleanup_group)
        return process, pid, port, interrupted

    @staticmethod
    def accepts_connection(port):
        with socket.socket() as peer:
            peer.settimeout(0.2)
            return peer.connect_ex(("127.0.0.1", port)) == 0

    @staticmethod
    def live(pid):
        status = subprocess.run(["ps", "-p", str(pid), "-o", "stat="], capture_output=True, text=True)
        return status.returncode == 0 and not status.stdout.strip().startswith("Z")

    def assert_stopped(self, process, pid, port):
        output, _ = process.communicate(timeout=8)
        self.assertEqual(process.returncode, 0, output)
        self.assertNotIn("Traceback", output)
        self.assertFalse(self.accepts_connection(port))
        self.assertFalse(self.live(pid))

    def test_sigint_stops_listener_and_allows_immediate_restart(self):
        studio, pid, port, interrupted = self.launch_listener("first")
        self.assertTrue(self.accepts_connection(port))
        studio.send_signal(signal.SIGINT)
        self.assert_stopped(studio, pid, port)
        self.assertEqual(interrupted.read_text(), str(signal.SIGINT))

        studio, pid, restarted_port, _ = self.launch_listener("restart", port)
        self.assertEqual(restarted_port, port)
        self.assertTrue(self.accepts_connection(port))
        studio.send_signal(signal.SIGINT)
        self.assert_stopped(studio, pid, port)

    def test_repeated_sigint_during_shutdown_keeps_cleanup_running(self):
        studio, pid, port, interrupted = self.launch_listener("repeat")
        studio.send_signal(signal.SIGINT)
        self.wait_for(interrupted.exists, "Listener did not receive the first SIGINT")
        studio.send_signal(signal.SIGINT)
        self.assert_stopped(studio, pid, port)

    def test_sigterm_stops_studio_and_leaves_other_groups_running(self):
        crm, _, crm_port, crm_signal = self.launch_listener("crm", studio=False)
        db, _, db_port, db_signal = self.launch_listener("database", studio=False)
        studio, pid, port, interrupted = self.launch_listener("term")
        studio.send_signal(signal.SIGTERM)
        self.assert_stopped(studio, pid, port)
        self.assertEqual(interrupted.read_text(), str(signal.SIGTERM))
        for process, listener_port, received in ((crm, crm_port, crm_signal), (db, db_port, db_signal)):
            self.assertIsNone(process.poll())
            self.assertTrue(self.accepts_connection(listener_port))
            self.assertFalse(received.exists())

    def test_unresponsive_orphan_is_stopped_within_deadline(self):
        studio, pid, port, _ = self.launch_listener("orphan", stubborn=True)
        studio.send_signal(signal.SIGINT)
        self.assert_stopped(studio, pid, port)

    def test_startup_failure_keeps_diagnostics_and_hides_password(self):
        studio = self.spawn("launcher", "failure")
        output, _ = studio.communicate(timeout=8)
        self.assertNotEqual(studio.returncode, 0)
        self.assertIn("код 7", output)
        self.assertIn("Prisma could not start using <скрыто>", output)
        self.assertNotIn(PASSWORD, output)
        self.assertNotIn("Traceback", output)


if __name__ == "__main__":
    sys.exit(fixture_main(*sys.argv[1:]))
