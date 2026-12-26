#!/usr/bin/env python3
"""Exercise auth through Chromium, the HTTPS BFF and local SMTP."""
import argparse
import email
import http.client
from email import policy
import os
from pathlib import Path
import re
import ssl
import time
from urllib.parse import urlparse
from uuid import uuid4

from playwright.sync_api import expect, sync_playwright

PASSWORD = "Stage6-browser-local-pass"


def mail_link(inbox, address, path, origin, sender_name=None):
    match_link = re.compile(re.escape(origin + path) + r"#token=[A-Za-z0-9_-]{43}")
    timeout = time.monotonic() + 15
    while time.monotonic() < timeout:
        for file in sorted(inbox.glob("*.eml"), key=lambda p: p.stat().st_mtime_ns, reverse=True):
            msg = email.message_from_bytes(file.read_bytes(), policy=policy.default)
            if address in str(msg["To"]):
                match = match_link.search(msg.get_body(preferencelist=("plain",)).get_content())
                if match:
                    if sender_name:
                        assert msg["From"].addresses[0].display_name == sender_name
                    return match.group(0)
        time.sleep(0.1)
    raise AssertionError("Expected test message was not captured")


def api(page, path, method="GET", body=None, headers=None):
    return page.evaluate(
        """async ({ path, method, body, headers }) => {
          const response = await fetch(path, { method, credentials: 'include',
            headers: { 'x-crm-request': '1', ...(body ? { 'content-type': 'application/json' } : {}), ...headers },
            body: body ? JSON.stringify(body) : undefined });
          return { status: response.status, data: await response.json() };
        }""",
        {"path": path, "method": method, "body": body, "headers": headers},
    )


def register(context, args, slug, title):
    page = context.new_page()
    address = f"{slug}@example.test"
    page.goto(args.origin + "/register-company")
    page.locator("#company-name").fill(title)
    page.locator("#company-slug").fill(slug)
    page.locator("#first-name").fill("Анна")
    page.locator("#last-name").fill("Тест")
    page.locator("#register-email").fill(address)
    page.get_by_role("button", name="Подтвердить адрес по email").click()
    expect(page.get_by_role("status")).to_contain_text("Проверьте почту")
    link = mail_link(args.inbox, address, "/register-company", args.origin)
    # Opening from another tab exercises a real navigation, without page state from the form.
    verify = context.new_page()
    verify.goto(link)
    verify.locator("#new-password").fill(PASSWORD)
    verify.locator("#repeat-password").fill(PASSWORD)
    verify.get_by_role("button", name="Создать компанию").click()
    workspace = args.origin.replace("crm.test", slug + ".crm.test")
    verify.wait_for_url(workspace + "/")
    expect(verify.get_by_text(title, exact=True).first).to_be_attached()
    assert api(verify, "/api/auth/me")["data"]["role"] == "owner"
    assert "#" not in verify.url and "code=" not in verify.url
    page.close()
    print(f"PASS registration, actual SMTP, callback and SSR for {title}", flush=True)
    return verify, address, workspace


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--origin", default="https://crm.test:3443")
    parser.add_argument("--inbox", required=True, type=Path)
    parser.add_argument("--expected-plan", choices=("trial", "internal-test"), default="trial")
    parser.add_argument("--screenshots", type=Path)
    args = parser.parse_args()
    if args.screenshots:
        args.screenshots.mkdir(parents=True, exist_ok=True)

    def capture(page, name, full_page=False):
        if args.screenshots:
            page.screenshot(path=str(args.screenshots / f"{name}.png"),
                            animations="disabled", full_page=full_page)
    url = urlparse(args.origin)
    assert url.scheme == "https" and url.hostname == "crm.test" and not url.path
    suffix = uuid4().hex[:10]
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            executable_path=os.environ.get("CRM_CHROMIUM"),
            args=["--no-proxy-server", "--host-resolver-rules=MAP crm.test 127.0.0.1,MAP *.crm.test 127.0.0.1"],
        )
        ctx = browser.new_context(ignore_https_errors=True)
        a, a_email, host_a = register(ctx, args, "alpha-" + suffix, "Альфа SEO")
        billing = api(a, "/api/billing/current")["data"]
        assert billing["planCode"] == args.expected_plan
        if args.expected_plan == "internal-test":
            assert billing["maxProjects"] is None and billing["maxMembers"] is None and billing["expiresAt"] is None
            a.goto(host_a + "/settings#billing")
            expect(a.get_by_role("heading", name="Внутренний тестовый тариф")).to_be_visible()
            print("PASS isolated Internal Test UI is unlimited and has no expiry", flush=True)
        else:
            assert billing["maxProjects"] == 100 and billing["maxMembers"] == 100 and billing["expiresAt"]
            print("PASS Trial contract", flush=True)

        other = browser.new_context(ignore_https_errors=True)
        b, b_email, host_b = register(other, args, "beta-" + suffix, "Бета CRM")
        denied = ctx.new_page()
        denied.goto(host_b + "/projects")
        denied.wait_for_url(args.origin + "/workspaces?unavailable=1")
        expect(denied.get_by_role("alert")).to_contain_text("Переход недоступен")
        missing = args.origin.replace("crm.test", "unknown-" + suffix + ".crm.test")
        assert denied.goto(missing + "/projects").status == 404
        print("PASS unrelated and unknown workspace routes", flush=True)

        opened = api(b, "/api/invites", "POST", {"email": a_email, "role": "account_manager"})
        assert opened["status"] == 200 and opened["data"]["delivery"] == "queued"
        link = mail_link(args.inbox, a_email, "/register", args.origin, sender_name="Бета CRM")
        wrong_account = other.new_page()
        wrong_account.goto(link)
        expect(wrong_account.get_by_role("button", name="Выйти и продолжить")).to_be_visible()
        capture(wrong_account, "invitation-other-session")
        assert api(b, "/api/auth/me")["data"]["role"] == "owner"
        wrong_account.close()
        accept = ctx.new_page()
        accept.goto(link)
        accept.get_by_role("button", name="Принять приглашение").click()
        accept.wait_for_url(host_b + "/")
        assert api(accept, "/api/auth/me")["data"]["role"] == "account_manager"
        used = ctx.new_page()
        used.goto(link)
        used.get_by_role("button", name="Перейти в рабочее пространство").click()
        used.wait_for_url(host_b + "/")
        used.close()
        invitations = other.new_page()
        invitations.goto(host_b + "/executors")
        invitations.get_by_role("button", name="Приглашения", exact=True).click()
        expect(invitations.get_by_text("Принято SMTP", exact=True)).to_be_visible()
        capture(invitations, "invitation-delivery-status")
        invitations.close()

        directory_project = "Проект вне команды"
        created = api(b, "/api/projects", "POST", {"name": directory_project, "domain": "example.test"})
        assert created["status"] == 201
        project = created["data"]
        directory = ctx.new_page()
        directory.goto(host_b + "/projects")
        expect(directory.get_by_text(directory_project, exact=True)).to_be_visible()
        expect(directory.get_by_role("link", name=directory_project, exact=True)).to_have_count(0)
        capture(directory, "all-projects", full_page=True)
        directory.get_by_role("button", name="Мои", exact=True).click()
        expect(directory.get_by_text(directory_project, exact=True)).to_have_count(0)
        manager = api(accept, "/api/auth/me")["data"]
        assert api(b, f"/api/projects/{project['id']}/members", "POST", {
            "userId": manager["id"], "projectRole": "PM"
        })["status"] == 200
        directory.get_by_role("button", name="Уведомления", exact=True).click()
        notice = directory.get_by_role("button", name=re.compile("Назначение на проект"))
        expect(notice).to_contain_text(f"«{directory_project}» · Менеджер проекта · Инициатор —")
        notice.click()
        directory.wait_for_url(f"{host_b}/projects/{project['slug']}")
        print("PASS project assignment notice and link", flush=True)
        directory.close()
        assert api(a, "/api/auth/me")["data"]["role"] == "owner"
        assert api(a, "/api/auth/me", headers={"x-forwarded-host": urlparse(host_b).netloc})["data"]["role"] == "owner"

        select = ctx.new_page()
        select.goto(host_a + "/projects")
        select.get_by_role("link", name="Сменить рабочее пространство").click()
        select.wait_for_url(args.origin + "/workspaces")
        for title in ("Альфа SEO", "Бета CRM"):
            expect(select.get_by_text(title, exact=True)).to_be_visible()
        select.get_by_role("listitem").filter(has_text="Бета CRM").get_by_role("link", name="Открыть").click()
        select.wait_for_url(host_b + "/")
        assert api(select, "/api/auth/me")["data"]["role"] == "account_manager"
        assert api(a, "/api/auth/me")["data"]["role"] == "owner"
        for cookie in [x for x in ctx.cookies() if x["name"].startswith("__Host-crm-")]:
            assert cookie["httpOnly"] and cookie["secure"] and cookie["sameSite"] == "Lax" and cookie["path"] == "/"
            assert not cookie["domain"].startswith(".")
        print("PASS two workspaces, independent role tabs, switcher and host-only cookies", flush=True)

        refused = a.evaluate(
            """url => fetch(url, { method: 'POST', credentials: 'include', body: 'test' })
                .then(() => false).catch(() => true)""",
            host_b + "/api/auth/logout",
        )
        assert refused
        # Chromium hides the status of a cross-origin response. Inspect the HTTPS
        # response independently while keeping the same Host and Origin.
        target = urlparse(host_b)
        connection = http.client.HTTPSConnection("127.0.0.1", target.port, context=ssl._create_unverified_context())
        connection.request("POST", "/api/auth/logout", b"test", {
            "Host": target.netloc, "Origin": host_a, "Sec-Fetch-Site": "same-site", "x-crm-request": "1",
        })
        assert connection.getresponse().status == 403
        connection.close()
        assert api(select, "/api/auth/me")["status"] == 200
        print("PASS sibling origin denied before cookie mutation", flush=True)

        upload = a.evaluate("""async () => {
          const form = new FormData();
          form.append('file', new File(['stage-6'], 'sample.txt', { type: 'text/plain' }));
          const result = await fetch('/api/files/upload', { method: 'POST', body: form, headers: { 'x-crm-request': '1' } });
          return { status: result.status, data: await result.json() };
        }""")
        assert upload["status"] == 200, upload["status"]
        link_path = upload["data"]["url"]
        assert a.evaluate("url => fetch(url).then(r => r.text())", link_path) == "stage-6"
        assert select.evaluate("url => fetch(url).then(r => r.status)", link_path) == 404
        print("PASS same-origin file upload/read and cross-company denial", flush=True)

        assert api(b, "/api/clients", "POST", {
            "name": "Другая карточка клиента", "contactPerson": "Другой контакт",
            "email": f"other-card-{suffix}@example.test"
        })["status"] == 201
        client_email = f"client-{suffix}@example.test"
        card = api(b, "/api/clients", "POST", {
            "name": "Клиент браузерного теста", "contactPerson": "Тестовый контакт", "email": client_email
        })
        assert card["status"] == 201, card["data"]
        client_admin = other.new_page()
        client_admin.goto(f"{host_b}/clients/{card['data']['id']}")
        client_admin.get_by_role("button", name="Пригласить в портал", exact=True).click()
        invitation_form = client_admin.get_by_role("dialog")
        expect(invitation_form.get_by_text("Клиент браузерного теста", exact=True)).to_be_visible()
        expect(invitation_form.get_by_role("combobox")).to_have_count(0)
        expect(invitation_form.get_by_role("textbox", name="Email контакта")).to_have_value(client_email)
        expect(invitation_form.get_by_role("textbox", name="Имя контакта")).to_have_value("Тестовый контакт")
        invitation_form.get_by_role("button", name="Отправить приглашение", exact=True).click()
        expect(invitation_form).to_have_count(0)
        client_admin.close()
        print("PASS client invitation binds the open card and prefills its contact", flush=True)
        for role, path, title in (
            ("client", "/portal", "Портал клиента"),
            ("contractor", "/tasks/assigned", "Назначенные задачи"),
        ):
            address = f"{role}-{suffix}@example.test"
            if role == "contractor":
                assert api(b, "/api/invites", "POST", {"email": address, "role": role})["data"]["delivery"] == "queued"
            outsider = browser.new_context(ignore_https_errors=True)
            page = outsider.new_page()
            page.goto(mail_link(args.inbox, address, "/register", args.origin))
            expect(page.get_by_role("button", name="Создать пароль и войти")).to_be_visible()
            if role == "client":
                page.set_viewport_size({"width": 390, "height": 844})
                capture(page, "invitation-new-client")
            page.locator("#invite-name").fill("Тест")
            page.locator("#invite-new-password").fill(PASSWORD)
            page.get_by_role("button", name="Создать пароль и войти").click()
            page.wait_for_url(host_b + path)
            expect(page.get_by_role("heading", name=title)).to_be_visible()
            if role == "client":
                expect(page.get_by_text("Клиент браузерного теста", exact=True)).to_be_visible()
                capture(page, "client-portal")
            assert api(page, "/api/auth/me")["data"]["role"] == role
            assert api(page, "/api/projects")["status"] == 403
            if role == "client":
                page.get_by_role("link", name="Мой профиль", exact=True).click()
                page.wait_for_url(args.origin + "/profile")
                page.get_by_role("link", name="Портал клиента · Бета CRM").click()
                page.wait_for_url(host_b + "/portal")
            outsider.close()
        print("PASS new client and contractor accepting and reaching separate restricted views", flush=True)

        device = browser.new_context(ignore_https_errors=True)
        single = device.new_page()
        single.goto(args.origin + "/login")
        single.wait_for_function("Boolean(document.querySelector('#__nuxt')?.__vue_app__)")
        single.locator("#login-email").fill(b_email)
        single.locator("#login-password").fill(PASSWORD)
        single.locator("#login-password").press("Enter")
        single.wait_for_url(host_b + "/")
        assert api(single, "/api/auth/me")["data"]["role"] == "owner"

        assert api(a, "/api/invites", "POST", {"email": b_email, "role": "account_manager"})["data"]["delivery"] == "queued"
        signed_out = browser.new_context(ignore_https_errors=True)
        existing = signed_out.new_page()
        existing.goto(mail_link(args.inbox, b_email, "/register", args.origin))
        expect(existing.get_by_role("button", name="Войти и принять")).to_be_visible()
        expect(existing.locator("#invite-new-password")).to_have_count(0)
        capture(existing, "invitation-existing-account")
        existing.locator("#invite-password").fill(PASSWORD)
        existing.get_by_role("button", name="Войти и принять").click()
        existing.wait_for_url(host_a + "/")
        assert api(existing, "/api/auth/me")["data"]["role"] == "account_manager"
        signed_out.close()
        print("PASS signed-out existing invitee", flush=True)

        assert api(select, "/api/auth/logout", "POST")["status"] == 200
        assert api(a, "/api/auth/me")["status"] == 401
        assert api(select, "/api/auth/me")["status"] == 401
        assert api(single, "/api/auth/me")["status"] == 200
        assert select.goto(host_b + "/superadmin").status == 404
        print("PASS automatic single-workspace login, logout revocation and independent browser session", flush=True)

        profile = device.new_page()
        profile.goto(args.origin + "/profile")
        expect(profile.get_by_role("heading", name="Активные сеансы")).to_be_visible()
        expect(profile.get_by_text("Текущий сеанс", exact=False)).to_be_visible()
        profile.locator("#profile-first").fill("Проверка профиля")
        with profile.expect_response(lambda response: response.url == args.origin + "/api/auth/profile"
                                     and response.request.method == "PUT") as saved:
            profile.get_by_role("button", name="Сохранить", exact=True).click()
        assert saved.value.ok and saved.value.json()["firstName"] == "Проверка профиля", saved.value.text()
        expect(profile.get_by_text("Профиль сохранён", exact=True)).to_be_visible()
        assert api(single, "/api/auth/me")["data"]["firstName"] == "Проверка профиля"
        recovery = browser.new_context(ignore_https_errors=True)
        recovery_page = recovery.new_page()
        recovery_page.goto(args.origin + "/forgot-password")
        recovery_page.locator("#recovery-email").fill(b_email)
        recovery_page.get_by_role("button", name="Запросить ссылку").click()
        expect(recovery_page.get_by_role("status")).to_contain_text("Если для этого адреса")
        recovery_page.goto(mail_link(args.inbox, b_email, "/reset-password", args.origin))
        recovery_page.locator("#reset-password").fill(PASSWORD + "-new")
        recovery_page.locator("#reset-repeat").fill(PASSWORD + "-new")
        recovery_page.get_by_role("button", name="Сохранить пароль").click()
        expect(recovery_page.get_by_role("status")).to_contain_text("Пароль изменён")
        assert api(single, "/api/auth/me")["status"] == 401
        print("PASS central profile, real recovery email and workspace revocation after reset", flush=True)


if __name__ == "__main__":
    main()
