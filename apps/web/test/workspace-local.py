#!/usr/bin/env python3
"""Loopback-only HTTPS reverse proxy and SMTP capture for local acceptance."""
import argparse
import http.client
import os
import re
import socketserver
import ssl
import threading
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HOP_HEADERS = {
    "connection", "keep-alive", "transfer-encoding", "te", "trailer",
    "upgrade", "proxy-authenticate", "proxy-authorization", "content-length",
}
MAX_BODY = 22 * 1024 * 1024


class Proxy(BaseHTTPRequestHandler):
    def log_message(self, *args):
        # Workspace callbacks carry short-lived codes in the query string.
        pass

    def handle_request(self):
        host = self.headers.get("Host", "")
        if not re.fullmatch(r"(?:[a-z0-9-]+\.)?" + re.escape(self.server.zone) + ":" + str(self.server.server_port), host):
            self.send_error(404)
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            self.send_error(400)
            return
        if not 0 <= length <= MAX_BODY or "Transfer-Encoding" in self.headers:
            self.send_error(413)
            return
        body = self.rfile.read(length) if length else None
        headers = {
            key: value for key, value in self.headers.items()
            if key.lower() not in HOP_HEADERS and not key.lower().startswith(("x-forwarded-", "x-crm-"))
        }
        if self.headers.get("x-crm-request") == "1":
            headers["x-crm-request"] = "1"
        upstream = http.client.HTTPConnection("127.0.0.1", self.server.web_port, timeout=30)
        try:
            upstream.request(self.command, self.path, body=body, headers=headers)
            reply = upstream.getresponse()
            data = reply.read()
            self.send_response(reply.status)
            for key, value in reply.getheaders():
                if key.lower() not in HOP_HEADERS:
                    self.send_header(key, value)
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            if self.command != "HEAD":
                self.wfile.write(data)
        except (OSError, http.client.HTTPException):
            self.send_error(502)
        finally:
            upstream.close()

    do_GET = do_HEAD = do_POST = do_PUT = do_PATCH = do_DELETE = do_OPTIONS = handle_request


class HttpsProxy(ThreadingHTTPServer):
    request_queue_size = 128

    def __init__(self, address, tls):
        self.tls = tls
        super().__init__(address, Proxy)

    def get_request(self):
        connection, address = super().get_request()
        try:
            connection.settimeout(30)
            # Handshake on the request thread so a slow client cannot block acceptance.
            return self.tls.wrap_socket(connection, server_side=True, do_handshake_on_connect=False), address
        except OSError:
            connection.close()
            raise


class CaptureServer(socketserver.ThreadingTCPServer):
    allow_reuse_address = True
    daemon_threads = True


class MailCapture(socketserver.StreamRequestHandler):
    def reply(self, text):
        self.wfile.write(text.encode("ascii") + b"\r\n")

    def handle(self):
        self.request.settimeout(15)
        self.reply("220 local-mail.test")
        recipient = None
        while line := self.rfile.readline(8192):
            verb = line.split(b" ", 1)[0].strip().upper()
            if verb in (b"EHLO", b"HELO", b"MAIL", b"NOOP", b"RSET"):
                self.reply("250 OK")
            elif verb == b"RCPT":
                match = re.search(rb"<([^<>]+)>", line)
                recipient = match.group(1).decode("ascii", "replace") if match else None
                if not recipient or not recipient.endswith((".test", "@example.test")):
                    recipient = None
                    self.reply("550 Test recipients only")
                else:
                    self.reply("250 OK")
            elif verb == b"DATA" and recipient:
                self.reply("354 End with a single dot")
                lines = []
                size = 0
                while data := self.rfile.readline(MAX_BODY + 1):
                    if data in (b".\r\n", b".\n"):
                        with (self.server.inbox / (uuid.uuid4().hex + ".eml")).open("xb") as out:
                            out.write(b"".join(lines))
                        self.reply("250 Captured locally")
                        break
                    size += len(data)
                    if size > MAX_BODY:
                        self.reply("552 Message too large")
                        return
                    lines.append(data[1:] if data.startswith(b"..") else data)
            elif verb == b"QUIT":
                self.reply("221 Bye")
                return
            else:
                self.reply("503 Unsupported command or missing recipient")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cert", required=True)
    parser.add_argument("--key", required=True)
    parser.add_argument("--inbox", required=True, type=Path)
    parser.add_argument("--zone", default="crm.test")
    parser.add_argument("--https-port", default=3443, type=int)
    parser.add_argument("--web-port", default=3000, type=int)
    parser.add_argument("--smtp-port", default=1025, type=int)
    args = parser.parse_args()
    os.umask(0o077)
    args.inbox.mkdir(parents=True, exist_ok=True)
    with CaptureServer(("127.0.0.1", args.smtp_port), MailCapture) as smtp:
        smtp.inbox = args.inbox
        threading.Thread(target=smtp.serve_forever, daemon=True).start()
        tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        tls.load_cert_chain(args.cert, args.key)
        with HttpsProxy(("127.0.0.1", args.https_port), tls) as proxy:
            proxy.web_port = args.web_port
            proxy.zone = args.zone
            try:
                proxy.serve_forever()
            finally:
                smtp.shutdown()


if __name__ == "__main__":
    main()
