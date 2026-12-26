#!/usr/bin/env python3
"""Verify stage 7 working flows and responsive routes through the local HTTPS stack."""
import argparse
from datetime import datetime, timedelta, timezone
import email
from email import policy
import importlib.util
import os
import re
from pathlib import Path
import time
from urllib.parse import quote
from uuid import uuid4

from playwright.sync_api import expect, sync_playwright

spec = importlib.util.spec_from_file_location("workspace_auth", Path(__file__).with_name("auth-workspaces-browser.py"))
auth = importlib.util.module_from_spec(spec)
spec.loader.exec_module(auth)
WIDTHS = ((1440, 900), (1280, 800), (768, 1024), (390, 844))

def checked(page, url, method="GET", body=None, expect_status=200):
    result = auth.api(page, url, method, body)
    assert result["status"] in ({200, 201} if expect_status in {200, 201} else {expect_status}), (url, result)
    return result["data"]

def fit(page, route, width, height):
    result = page.evaluate("""() => ({
       viewport: document.documentElement.clientWidth,
       content: document.documentElement.scrollWidth,
       heading: document.querySelector('main h1')?.innerText || document.querySelector('h1,h2,h3')?.innerText,
       visible: Array.from(document.querySelectorAll('main button')).filter(el => {
         const rect = el.getBoundingClientRect()
         const style = getComputedStyle(el)
         return rect.width && rect.height && style.visibility !== 'hidden' && rect.left >= 0 && rect.right <= innerWidth
       }).length
    })""")
    if result["content"] > result["viewport"] + 1:
        raise AssertionError((route, width, height, result))
    assert result["heading"], (route, width, height, "heading missing")

def captured_mail(inbox, recipient):
    until = time.monotonic() + 15
    while time.monotonic() < until:
        for path in inbox.glob("*.eml"):
            message = email.message_from_bytes(path.read_bytes(), policy=policy.default)
            if recipient in str(message["To"]):
                return message
        time.sleep(0.1)
    raise AssertionError("Local SMTP did not capture the message")

def invited_page(browser, owner, args, workspace, role, client_id=None):
    address = f"wave-{role.replace('_', '-')}-{uuid4().hex[:12]}@example.test"
    data = {"email": address, "role": role}
    if client_id:
        data["clientId"] = client_id
    checked(owner, "/api/invites", "POST", data)
    context = browser.new_context(ignore_https_errors=True, viewport={"width": 390, "height": 844})
    page = context.new_page()
    page.goto(auth.mail_link(args.inbox, address, "/register", args.origin))
    page.locator("#invite-name").fill("Тест Этапа")
    page.locator("#invite-new-password").fill(auth.PASSWORD)
    page.get_by_role("button", name="Создать пароль и войти").click()
    home = "/portal" if role == "client" else "/tasks/assigned" if role == "contractor" else "/"
    page.wait_for_url(workspace + home)
    user = checked(page, "/api/auth/me")
    assert user["role"] == role, user["role"]
    return page, user


def verify_carryover(owner, colleague, workspace, actor_id, colleague_id):
    today = datetime.now(timezone.utc).date()
    previous_day = today.replace(day=1) - timedelta(days=1)
    initial = previous_day.strftime("%Y-%m")
    current = today.strftime("%Y-%m")
    project = checked(owner, "/api/projects", "POST", {"name": "Проверка переходящих задач"})
    base = f"/api/projects/{project['id']}"
    checked(owner, base + "/members", "POST", {"userId": colleague_id, "projectRole": "EXECUTOR"})
    task = checked(owner, "/api/tasks", "POST", {
        "title": "Переходящая рабочая задача", "projectId": project["id"],
        "assigneeId": actor_id, "planMonth": initial, "deadline": str(previous_day), "isInReport": True,
    })
    path = f"/api/tasks/{task['id']}"
    checked(owner, path, "PATCH", {"deadline": str(today)})
    checked(owner, path + "/time", "POST", {"hours": 1.25, "loggedAt": str(previous_day)})
    checked(owner, path + "/time", "POST", {"hours": 2.5, "loggedAt": str(today)})
    for date, amount in [(previous_day, "1200"), (today, "400")]:
        checked(owner, base + "/budget/expenses", "POST", {
            "taskId": task["id"], "amount": amount, "description": "Расход переходящей задачи",
            "category": "DEVELOPMENT", "source": "PROJECT_BUDGET", "incurredOn": str(date),
        })
    comment = checked(owner, path + "/comments", "POST", {"text": "Результат текущего месяца", "audience": "participants"})
    owner.goto(workspace + f"/tasks/{task['id']}")
    note = owner.locator(f"#comment-{comment['id']}")
    note.get_by_role("button", name="В отчёт", exact=True).click()
    expect(note.get_by_text("Помечено для отчёта", exact=True)).to_be_visible()
    note.locator('button[aria-label="Действия комментария"]').click()
    owner.get_by_text("Разрешить текст для клиента", exact=True).click()
    owner.get_by_role("dialog").get_by_role("button", name="Разрешить").click()
    expect(note.get_by_text("Текст разрешён клиенту", exact=True)).to_be_visible()
    owner.reload()
    expect(note.get_by_text("Помечено для отчёта", exact=True)).to_be_visible()
    with owner.expect_response(lambda response: response.url == workspace + path + "/status" and response.request.method == "PATCH") as completed:
        owner.get_by_label("Общий статус задачи").select_option("DONE")
    assert completed.value.ok, completed.value.text()
    expect(owner.get_by_label("Общий статус задачи")).to_have_value("DONE")
    assert checked(owner, path)["actualHours"] == 3.75
    expect(owner.locator("#comments").get_by_text("Расход переходящей задачи", exact=False)).to_have_count(2)
    assert checked(owner, base + f"/budget?month={current}&taskId={task['id']}")["taskExpenses"]["total"]["PROJECT_BUDGET"] == "1600.00"

    owner.goto(workspace + f"/projects/{project['id']}#month")
    period = owner.locator("section").filter(has=owner.get_by_role("heading", name="Задачи на", exact=False)).last
    row = period.locator("tr").filter(has=owner.get_by_role("link", name="Переходящая рабочая задача", exact=True))
    expect(row.get_by_text("Переходящая · с", exact=False)).to_be_visible()
    expect(row.get_by_text("2.5 ч за месяц", exact=True)).to_be_visible()
    expect(period.get_by_text("В плане 0 · переходящих 1 · всего в месяце 1 · завершено в месяце 1", exact=True)).to_be_visible()
    period.get_by_role("button", name="Предыдущий месяц", exact=True).click()
    expect(row.get_by_text("1.25 ч за месяц", exact=True)).to_be_visible()
    expect(row.get_by_text("Переходящая · с", exact=False)).to_have_count(0)
    expect(period.get_by_text("В плане 1 · переходящих 0 · всего в месяце 1 · завершено в месяце 0", exact=True)).to_be_visible()
    assert row.get_by_role("link").get_attribute("href") == f"/tasks/{task['id']}"

    reports = [checked(owner, "/api/reports/generate", "POST", {"projectId": project["id"], "month": month})
        for month in (initial, current)]
    assert [report["snapshot"]["tasks"][0]["spentHours"] for report in reports] == [1.25, 2.5]
    assert reports[0]["snapshot"]["tasks"][0]["completedAt"] is None
    assert reports[1]["snapshot"]["tasks"][0]["completedAt"] is not None
    owner.goto(workspace + f"/reports/{reports[0]['id']}?view=client")
    expect(owner.get_by_role("heading", name="Переходящая рабочая задача", exact=True)).to_be_visible()
    expect(owner.get_by_text("Результат текущего месяца", exact=True)).to_have_count(0)
    owner.goto(workspace + f"/reports/{reports[1]['id']}?view=client")
    expect(owner.get_by_text("Результат текущего месяца", exact=True).first).to_be_visible()

    delegated = checked(owner, "/api/tasks", "POST", {"title": "Задача с другим исполнителем",
        "projectId": project["id"], "assigneeId": actor_id})
    delegated_path = f"/api/tasks/{delegated['id']}"
    checked(owner, delegated_path + "/transition", "POST", {"action": "start"})
    checked(owner, delegated_path + "/participants", "PATCH", {"reporterId": colleague_id})
    owner.goto(workspace + f"/tasks/{delegated['id']}")
    for status in ("ON_REVIEW", "REWORK", "DONE", "IN_PROGRESS"):
        with owner.expect_response(lambda response: response.url == workspace + delegated_path + "/status" and response.request.method == "PATCH") as changed:
            owner.get_by_label("Общий статус задачи").select_option(status)
        assert changed.value.ok, changed.value.text()
        expect(owner.get_by_label("Общий статус задачи")).to_have_value(status)
        assert checked(owner, delegated_path)["lifecycleStatus"] == status
    owner.goto(workspace + "/tasks?view=board&projectId=" + project["id"])
    card = owner.locator(f'[data-card="{delegated["id"]}"]')
    for column, status in (("done", "DONE"), ("progress", "IN_PROGRESS")):
        with owner.expect_response(lambda response: response.url == workspace + delegated_path + "/status" and response.request.method == "PATCH") as moved:
            card.dispatch_event("dragstart")
            owner.locator(f'[data-drop="{column}"]').dispatch_event("drop")
        assert moved.value.ok, moved.value.text()
        assert checked(owner, delegated_path)["lifecycleStatus"] == status
    legacy = checked(owner, "/api/tasks", "POST", {"title": "История приёмки", "projectId": project["id"], "assigneeId": actor_id})
    legacy_path = f"/api/tasks/{legacy['id']}"
    for action in ("start", "submit"):
        checked(owner, legacy_path + "/transition", "POST", {"action": action})
    checked(owner, legacy_path + "/participants", "PATCH", {"reporterId": colleague_id})
    checked(colleague, legacy_path + "/rework", "POST", {"text": "Историческое замечание", "requestId": str(uuid4())})
    remarks = [row for row in checked(owner, legacy_path)["comments"] if row["remark"]]
    assert len(remarks) == 1
    href = f"/tasks/{legacy['id']}#comment-{remarks[0]['id']}"
    owner.goto(workspace + href)
    expect(owner.locator(f"#comment-{remarks[0]['id']}")).to_contain_text("Историческое замечание")
    print("PASS carryover months, dated report notes, task expenses and direct/delegated completion at 390 px", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--origin", default="https://crm.test:3443")
    parser.add_argument("--inbox", required=True, type=Path)
    parser.add_argument("--screenshots", type=Path)
    args = parser.parse_args()
    if args.screenshots:
        args.screenshots.mkdir(parents=True, exist_ok=True)

    def screenshot(page, name):
        if args.screenshots:
            page.screenshot(path=args.screenshots / (name + ".png"), animations="disabled")
    with sync_playwright() as session:
        chromium = session.chromium.launch(executable_path=os.environ.get("CRM_CHROMIUM"),
            args=["--no-proxy-server", "--host-resolver-rules=MAP crm.test 127.0.0.1,MAP *.crm.test 127.0.0.1"])
        context = chromium.new_context(ignore_https_errors=True, viewport={"width": 1280, "height": 800})
        owner, owner_email, workspace = auth.register(context, args, "stage-seven-" + uuid4().hex[:9], "Команда проверки этапа")
        page_error = []
        owner.on("pageerror", lambda error: page_error.append(str(error)))
        actor = checked(owner, "/api/auth/me")
        long_name = "Проект проверки широкого заголовка, параметров интерфейса и длинного имени рабочей карточки"
        client = checked(owner, "/api/clients", "POST", {"name": "Клиент с длинным названием для проверки адаптивного интерфейса", "contactPerson": "Контакт",
            "email": "contact@example.test"}, 201)
        project = checked(owner, "/api/projects", "POST", {"name": long_name, "clientId": client["id"], "pmId": actor["id"], "budgetMonthly": 60000, "ratePerHour": 1500}, 201)
        task = checked(owner, "/api/tasks", "POST", {"title": "Длинная задача с названием для проверки таблицы, быстрых действий и карточки участника",
            "projectId": project["id"], "assigneeId": actor["id"], "deadline": "2026-12-28T13:00:00.000Z"}, 201)
        report = checked(owner, "/api/reports/generate", "POST", {"projectId": project["id"], "month": "2026-12"}, 201)
        checked(owner, f"/api/reports/{report['id']}/status", "PUT", {"status": "ON_REVIEW"})
        pub = checked(owner, f"/api/reports/{report['id']}/publications", "POST", expect_status=201)
        approver, client_user = invited_page(chromium, owner, args, workspace, "client", client["id"])
        contractor, contractor_user = invited_page(chromium, owner, args, workspace, "contractor")
        colleague, colleague_user = invited_page(chromium, owner, args, workspace, "seo_specialist")
        for action in ("start", "submit"):
            checked(owner, f"/api/tasks/{task['id']}/transition", "POST", {"action": action})
        approval_path = f"/api/projects/{project['id']}/approvals"
        approval = checked(owner, approval_path, "POST", {"title": "Согласование для проверки интерфейса", "taskId": task["id"]})
        checked(owner, f"{approval_path}/{approval['id']}/ready", "POST")
        checked(owner, f"{approval_path}/{approval['id']}/send", "POST", {"recipientUserId": client_user["id"]})

        for index in range(11):
            checked(owner, "/api/clients", "POST", {"name": f"Проверочный клиент {index:02}", "contactPerson": "Контакт", "email": f"contact-{index}@example.test"}, 201)
        owner.goto(workspace + "/clients")
        expect(owner.get_by_role("button", name="Вид реестра")).to_be_enabled()
        expect(owner.get_by_role("button", name="Следующая страница")).to_be_enabled()
        owner.get_by_role("button", name="Следующая страница").click()
        expect(owner.get_by_label("Страница", exact=True)).to_have_text("2 / 2")
        owner.get_by_role("button", name="Вид реестра").click()
        expect(owner.get_by_role("heading", name="Вид реестра")).to_be_visible()
        owner.get_by_role("checkbox", name="Контакт", exact=True).uncheck()
        owner.get_by_role("button", name="Сохранить", exact=True).click()
        expect(owner.get_by_role("heading", name="Вид реестра")).to_have_count(0)
        expect(owner.get_by_role("columnheader", name="Контакт", exact=True)).to_have_count(0)
        owner.reload()
        expect(owner.get_by_role("button", name="Вид реестра")).to_be_enabled()
        expect(owner.get_by_role("columnheader", name="Контакт", exact=True)).to_have_count(0)
        checked(owner, "/api/preferences/registry/tasks", "PUT", {"mode": "list", "pageSize": 20})
        owner.goto(workspace + "/tasks")
        expect(owner.get_by_role("table")).to_be_visible()
        owner.goto(workspace + "/tasks?view=board")
        expect(owner.get_by_role("table")).to_have_count(0)
        assert checked(owner, "/api/preferences/registry/tasks")["settings"]["mode"] == "list"
        print("PASS server settings, actual pagination, reload and URL priority", flush=True)

        stages = ["Входные данные", "Исследование", "Проверка", "Коррекция", "Внедрение", "Контроль", "Результат"]
        workflow = checked(owner, "/api/templates/workflows", "POST", {"name": "Контроль SEO", "statuses": stages})
        checked(owner, f"/api/tasks/{task['id']}", "PATCH", {"categoryId": workflow["id"]})
        sub = checked(owner, "/api/tasks", "POST", {"title": "Проверить исходные данные", "projectId": project["id"], "parentId": task["id"]})
        owner.goto(workspace + f"/tasks?view=board&processId={workflow['id']}")
        board = owner.locator("[data-task-board]")
        expect(board.locator("section")).to_have_count(7)
        assert board.locator("section").evaluate_all("cols => new Set(cols.map(col => col.offsetTop)).size") == 1
        assert board.evaluate("el => el.scrollWidth > el.clientWidth")
        expect(board.locator(f"[data-card='{task['id']}']")).to_be_visible()
        screenshot(owner, "01-kanban-workflow")
        owner.goto(workspace + f"/tasks?view=list&projectId={project['id']}")
        expect(owner.locator(f"[data-row='{sub['id']}']")).to_have_count(1)
        owner.locator("button").filter(has_text=re.compile(r"^Фильтры(?:\s*\d+)?$")).click()
        expect(owner.get_by_label("Общий статус", exact=True)).to_be_visible()
        screenshot(owner, "02-task-filters")
        owner.goto(workspace + f"/tasks/{task['id']}")
        expect(owner.get_by_role("heading", name="Участники", exact=True)).to_be_visible()
        expect(owner.get_by_role("link", name="До завершения задачи закройте согласование")).to_be_visible()
        screenshot(owner, "03-task-detail")
        print("PASS shared filters, one-row seven-stage board, no duplicate subtasks and approval guard", flush=True)

        manager_review = checked(owner, approval_path, "POST", {"title": "Решение ответственного менеджера", "taskId": task["id"]})
        checked(owner, approval_path + f"/{manager_review['id']}/ready", "POST")
        owner.reload()
        owner.get_by_role("button", name="Согласовать", exact=True).click()
        decision = owner.get_by_role("dialog")
        expect(decision.get_by_role("button", name="Сохранить", exact=True)).to_be_disabled()
        decision.get_by_role("textbox").fill("Материалы проверены. Пояснение сохранено.")
        screenshot(owner, "14-manager-decision")
        decision.get_by_role("button", name="Сохранить", exact=True).click()
        expect(owner.get_by_text("Материалы проверены. Пояснение сохранено.", exact=True)).to_be_visible()
        print("PASS manager decision requires and displays an explanation", flush=True)

        pdf = owner.evaluate("""async url => { const response = await fetch(url); return [response.status, (await response.text()).slice(0,4)] }""", f"/api/reports/{report['id']}/publications/{pub['id']}/pdf")
        assert pdf == [200, "%PDF"], pdf
        recipients = {channel: f"report-{channel.lower()}-{uuid4().hex[:10]}@example.test" for channel in ("LINK", "PDF")}
        for channel, recipient in recipients.items():
            checked(owner, f"/api/reports/{report['id']}/send", "POST",
                {"publicationId": pub["id"], "channel": channel, "email": recipient, "requestId": str(uuid4())})
        link_mail = captured_mail(args.inbox, recipients["LINK"])
        assert "/public/reports/" in link_mail.get_body(preferencelist=("plain",)).get_content()
        pdf_mail = captured_mail(args.inbox, recipients["PDF"])
        assert any(part.get_payload(decode=True).startswith(b"%PDF") for part in pdf_mail.iter_attachments())
        print("PASS actual SMTP report link and PDF attachment", flush=True)
        owner.goto(workspace + "/calendar")
        expect(owner.get_by_role("button", name="Событие")).to_be_enabled()
        owner.get_by_role("button", name="Событие").click()
        modal = owner.get_by_role("dialog")
        expect(modal.get_by_role("heading", name="Новое событие")).to_be_visible()
        modal.get_by_role("textbox").first.fill("Встреча по проверке календаря")
        modal.get_by_role("button", name="Сохранить", exact=True).click()
        expect(modal).to_have_count(0)
        expect(owner.get_by_role("button", name="Встреча по проверке календаря")).to_be_visible()
        print("PASS manual calendar event and authenticated PDF", flush=True)

        brief_template = checked(owner, "/api/templates/briefs", "POST", {"title": "Бриф приёмки",
            "questions": [{"fieldType": "TEXT", "question": "Цель проекта", "isRequired": True}]})
        owner.goto(workspace + "/clients?search=" + quote(client["name"]))
        owner.locator("tbody tr").filter(has_text=client["name"]).get_by_role("button", name="Создать ссылку", exact=True).click()
        brief_dialog = owner.get_by_role("dialog")
        brief_dialog.get_by_role("button", name="Выдать ссылку", exact=True).click()
        expect(brief_dialog.get_by_label("Действующая ссылка")).to_be_visible()
        brief_url = brief_dialog.get_by_label("Действующая ссылка").input_value()
        assert brief_url.startswith(args.origin + "/brief-form/"), brief_url
        brief_page = context.new_page()
        brief_page.goto(brief_url)
        expect(brief_page.get_by_text("Цель проекта").first).to_be_visible()
        brief_page.close()
        brief_dialog.get_by_role("button", name="Закрыть", exact=True).first.click()
        print("PASS brief issue from the registry and real public questionnaire", flush=True)

        project_path = f"/api/projects/{project['id']}"
        brief = checked(owner, f"/api/clients/{client['id']}")["brief"]
        checked(owner, f"/api/lifecycle/{brief_template['id']}", "POST", {"kind": "brief-template", "operation": "archive"})
        for kind, record in (("project", project), ("brief", brief)):
            checked(owner, f"/api/lifecycle/{record['id']}", "POST", {"kind": kind, "operation": "trash"})
        owner.goto(workspace + "/lifecycle?kind=brief-template&state=archive")
        template_name = owner.get_by_role("heading", name="Бриф приёмки", exact=True)
        expect(template_name).to_be_visible()
        expect(owner.get_by_label("Тип объектов").locator("option[value='project']")).to_have_count(0)
        owner.reload()
        expect(template_name).to_be_visible()
        screenshot(owner, "08-archive-brief-template")
        owner.get_by_role("button", name="Корзина", exact=True).click()
        owner.get_by_label("Тип объектов").select_option("project")
        owner.wait_for_url("**/lifecycle?kind=project&state=trash")
        expect(owner.get_by_role("heading", name=long_name, exact=True)).to_be_visible()
        owner.reload()
        expect(owner.get_by_role("button", name="Корзина", exact=True)).to_have_attribute("aria-pressed", "true")
        expect(owner.get_by_label("Тип объектов")).to_have_value("project")
        screenshot(owner, "11-working-project-trash")
        for kind, record in (("project", project), ("brief", brief), ("brief-template", brief_template)):
            checked(owner, f"/api/lifecycle/{record['id']}", "POST", {"kind": kind, "operation": "restore"})
        checked(owner, project_path + "/members", "POST", {"userId": colleague_user["id"], "projectRole": "EXECUTOR"})
        colleague.goto(workspace + f"/projects/{project['id']}")
        expect(colleague.get_by_role("heading", name=long_name, level=2, exact=True)).to_be_visible()
        expect(colleague.get_by_role("button", name=re.compile("Настройки"))).to_have_count(0)
        colleague.goto(workspace + f"/clients/{client['id']}")
        expect(colleague.get_by_role("heading", name=client["name"], exact=True)).to_be_visible()
        screenshot(colleague, "09-client-card-executor")
        print("PASS archive filter and reload, restoration, and scoped client card without project settings", flush=True)

        work_type = checked(owner, "/api/templates/types", "POST", {"name": "Тип проекта для проверки аккордеонов"})
        for path, fragment, tab, title, extra in [
            ("roadmaps", "roadmap", "Дорожные карты", "Карта проверки аккордеона", {}),
            ("plans", "month", "Месячные планы", "План проверки аккордеона", {"items": [{"title": "Проверить план"}]}),
        ]:
            checked(owner, f"/api/templates/{path}", "POST", {"projectTypeId": work_type["id"], "name": title, **extra})
            owner.goto(workspace + "/templates?view=" + fragment + "#" + fragment)
            expect(owner.get_by_role("button", name=tab, exact=True)).to_have_attribute("aria-pressed", "true")
            accordion = owner.locator("details").filter(has=owner.locator("summary").get_by_text(title, exact=True))
            expect(accordion).to_be_visible()
            assert not accordion.evaluate("(el) => el.open")
            accordion.locator("summary").click()
            expect(accordion).to_have_attribute("open", "")
            owner.wait_for_function("""(section) => Object.keys(localStorage).some(
                key => key.startsWith('crm:accordion:') && key.endsWith(section) && JSON.parse(localStorage[key]).length > 0
            )""", arg="templates-roadmap" if path == "roadmaps" else "templates-plan")
            owner.reload()
            expect(accordion).to_have_attribute("open", "")
            accordion.locator("summary").click()
            expect(accordion).not_to_have_attribute("open", "")
            screenshot(owner, f"10-collapsed-{path}")
        print("PASS roadmap and monthly plan accordions remain collapsed by default and remember user choices", flush=True)

        paths = ["/", "/projects", f"/projects/{project['id']}", f"/projects/{project['id']}#budget",
            f"/projects/{project['id']}#approvals", "/clients", f"/clients/{client['id']}", "/executors", "/tasks",
            f"/tasks/{task['id']}", "/tasks/new", "/calendar", "/chat", "/reports", f"/reports/{report['id']}", "/templates", "/lifecycle", "/settings"]
        layout_errors = []
        for width, height in WIDTHS:
            owner.set_viewport_size({"width": width, "height": height})
            for route in paths:
                response = owner.goto(workspace + route, wait_until="domcontentloaded")
                if response:
                    assert response.ok, (route, response.status)
                owner.locator("#__nuxt").wait_for(state="visible")
                owner.wait_for_function("""() => Boolean(document.querySelector('main h1')?.innerText
                    || document.querySelector('h1,h2,h3')?.innerText)""")
                owner.evaluate("""() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))""")
                try:
                    fit(owner, route, width, height)
                except AssertionError as error:
                    print(f"FAIL layout {error}", flush=True)
                    layout_errors.append(str(error))
            print(f"PASS owner viewports {width}×{height} on {len(paths)} routes", flush=True)
        assert not layout_errors, layout_errors

        owner.set_viewport_size({"width": 390, "height": 844})
        owner.goto(workspace + "/")
        owner.get_by_role("button", name="Открыть меню").click()
        owner.get_by_role("button", name="Уведомления", exact=True).click()
        expect(owner.get_by_text("Уведомления", exact=True).last).to_be_visible()
        owner.goto(workspace + f"/projects/{project['id']}#month")
        owner.get_by_role("link", name="Добавить задачу", exact=True).click()
        owner.wait_for_function("""id => {
            const query = new URLSearchParams(location.search)
            return query.get('project') === id && query.has('planMonth')
        }""", arg=project["id"])
        form = owner.locator("#task-form")
        expect(form.locator("#new-task-project")).to_have_text(long_name)
        expect(form.locator("select#new-task-project")).to_have_count(0)
        expect(form.get_by_text("Месяц плана", exact=True)).to_be_visible()
        month = form.get_by_text(re.compile(r"^\d{4}-\d{2}$")).inner_text()
        for label in ("Пункт дорожной карты", "Родительская задача", "Роль"):
            expect(form.get_by_text(label, exact=True)).to_have_count(0)
        form.locator("button").filter(has_text="Выберите сотрудников").first.click()
        owner.get_by_role("listbox").get_by_role("option", name="Тест Этапа", exact=True).first.click()
        owner.keyboard.press("Escape")
        expect(form.locator("button").filter(has_text="Тест Этапа")).to_be_visible()
        screenshot(owner, "12-free-task-from-month")
        form.get_by_placeholder("Кратко и по делу").fill("Задача с мобильной ширины")
        with owner.expect_response(lambda response: response.url == workspace + "/api/tasks" and response.request.method == "POST") as created:
            form.get_by_role("button", name="Создать", exact=True).click()
        created_response = created.value
        assert created_response.ok, created_response.text()
        created_id = created_response.json()["id"]
        free_task = checked(owner, f"/api/tasks/{created_id}")
        assert free_task["planMonth"] == month and free_task["monthlyPlanId"]
        assert free_task["roadmapStageId"] is None and free_task["roadmapItemId"] is None
        owner.wait_for_url(workspace + f"/tasks/{created_id}", wait_until="domcontentloaded")
        expect(owner.get_by_role("button", name="Редактировать")).to_be_visible()
        owner.get_by_role("button", name="Редактировать").click()
        editing = owner.get_by_role("dialog")
        editing.locator("input[required]").first.fill("Изменена на мобильной ширине")
        editing.get_by_role("button", name="Сохранить", exact=True).click()
        expect(editing).to_have_count(0)
        assert checked(owner, f"/api/tasks/{created_id}")["title"] == "Изменена на мобильной ширине"
        def add_draft(button, amount, description=None):
            owner.get_by_role("button", name=button, exact=True).click()
            editor = owner.get_by_role("dialog")
            if description:
                editor.locator("input[required]").nth(0).fill(description)
                editor.locator("input[required]").nth(1).fill(amount)
            else:
                editor.get_by_role("spinbutton").fill(amount)
            editor.get_by_role("button", name="Сохранить", exact=True).click()
            expect(editor).to_have_count(0)

        history = owner.get_by_role("list", name="История обсуждения")
        box = owner.get_by_role("textbox", name="Текст сообщения")
        add_draft("Время", "10")
        add_draft("Расход", "999", "Черновик к отмене")
        owner.get_by_role("button", name="Отменить черновик").click()
        expect(owner.get_by_text("Черновик к отмене", exact=False)).to_have_count(0)
        path = f"/api/tasks/{created_id}"
        assert checked(owner, path + "/time") == []
        assert checked(owner, project_path + f"/budget?taskId={created_id}")["taskEntries"] == []
        add_draft("Время", "1.25")
        add_draft("Время", "0.75")
        add_draft("Расход", "1500", "Расход с мобильной ширины")
        add_draft("Расход", "600", "Материалы по задаче")
        expect(owner.get_by_text("К черновику комментария", exact=True)).to_be_visible()
        assert checked(owner, path)["actualHours"] == 0
        screenshot(owner, "13-comment-activity-draft")
        first = "Результат работы для обсуждения"
        for index in range(6):
            box.fill(f"{first} {index + 1}")
            owner.get_by_role("button", name="Отправить", exact=True).click()
            expect(history.get_by_text(f"{first} {index + 1}", exact=True)).to_have_count(1)
        with_activity = history.locator("li[data-msg]").filter(has_text=f"{first} 1")
        expect(with_activity.get_by_text("Затраченное время ·", exact=False)).to_have_count(2)
        expect(with_activity.get_by_text("Расход с мобильной ширины", exact=False)).to_be_visible()
        expect(with_activity.get_by_text("Материалы по задаче", exact=False)).to_be_visible()
        assert history.get_by_text(f"{first} 1", exact=True).evaluate("(first, last) => Boolean(first.compareDocumentPosition(last) & 4)",
            history.get_by_text(f"{first} 6", exact=True).element_handle())
        owner.wait_for_function("""() => {
            const list = document.querySelector('[aria-label="История обсуждения"]')
            return list.scrollHeight > list.clientHeight && list.scrollHeight - list.clientHeight - list.scrollTop < 2
        }""")
        comment = history.locator("li[data-msg]").filter(has_text=f"{first} 6")
        for label, amount in (("Добавить время к комментарию", "0.5"), ("Добавить расход к комментарию", "700")):
            comment.locator('button[aria-label="Действия комментария"]').click()
            owner.get_by_text(label, exact=True).click()
            editor = owner.get_by_role("dialog")
            if amount == "700":
                editor.locator("input[required]").nth(0).fill("Работа из обсуждения")
                editor.locator("input[required]").nth(1).fill(amount)
            else:
                editor.get_by_role("spinbutton").fill(amount)
            editor.get_by_role("button", name="Сохранить", exact=True).click()
            expect(editor).to_have_count(0)
        expect(comment.get_by_text("Затраченное время ·", exact=False)).to_contain_text("0,5 ч")
        expect(comment.get_by_text("Работа из обсуждения", exact=False)).to_be_visible()
        assert checked(owner, f"/api/tasks/{created_id}")["actualHours"] == 2.5
        with_activity.scroll_into_view_if_needed()
        screenshot(owner, "04-task-discussion-mobile")
        owner.goto(workspace + f"/projects/{project['id']}#budget")
        expect(owner.get_by_role("heading", name="Бюджет и расходы", exact=True)).to_be_visible()
        expect(owner.get_by_role("button", name="Добавить расход")).to_have_count(0)
        checked(owner, f"/api/tasks/{created_id}", "PUT", {"assigneeId": contractor_user["id"]})
        contractor.goto(workspace + f"/tasks/assigned?task={created_id}")
        expect(contractor.get_by_role("heading", name="Изменена на мобильной ширине")).to_be_visible()
        assert auth.api(contractor, f"/api/tasks/{created_id}")["status"] == 403
        contractor.get_by_role("button", name="Время", exact=True).click()
        contractor_time = contractor.get_by_role("dialog")
        contractor_time.get_by_role("spinbutton").fill("0.5")
        contractor_time.get_by_role("button", name="Сохранить", exact=True).click()
        contractor.get_by_role("textbox", name="Текст сообщения").fill("Работа подрядчика")
        contractor.get_by_role("button", name="Отправить", exact=True).click()
        expect(contractor.get_by_text("Время · 0,5 ч", exact=True)).to_be_visible()
        print("PASS mobile menu, notification center, task create/edit, time, expense and contractor", flush=True)

        owner.goto(workspace + f"/tasks/{created_id}")
        owner.get_by_role("link", name="Добавить", exact=True).click()
        child_form = owner.locator("#task-form")
        expect(child_form.get_by_text("Изменена на мобильной ширине", exact=True)).to_be_visible()
        expect(child_form.locator("select#new-task-project")).to_have_count(0)
        child_form.get_by_placeholder("Кратко и по делу").fill("Подзадача из родительской карточки")
        with owner.expect_response(lambda response: response.url == workspace + "/api/tasks" and response.request.method == "POST") as child:
            child_form.get_by_role("button", name="Создать", exact=True).click()
        assert child.value.ok, child.value.text()
        child_detail = checked(owner, f"/api/tasks/{child.value.json()['id']}")
        assert child_detail["parent"]["id"] == created_id and child_detail["projectId"] == project["id"]
        print("PASS subtask inherits its parent and project", flush=True)

        verify_carryover(owner, colleague, workspace, actor["id"], colleague_user["id"])

        room = checked(owner, "/api/chat/rooms/direct", "POST", {"targetUserId": colleague_user["id"]})
        owner.goto(workspace + f"/chat?room={room['id']}")
        composer = owner.get_by_role("textbox", name="Текст сообщения")
        composer.fill("Переписка этапа 7")
        with owner.expect_response(lambda response: response.url.endswith(f"/api/chat/rooms/{room['id']}/messages")
                                   and response.request.method == "POST") as sent:
            composer.press("Enter")
        assert sent.value.ok, sent.value.text()
        colleague.goto(workspace + f"/chat?room={room['id']}")
        expect(colleague.get_by_text("Переписка этапа 7", exact=True).last).to_be_visible()
        incoming = colleague.locator("li[data-msg]").filter(has_text="Переписка этапа 7")
        outgoing = owner.locator("li[data-msg]").filter(has_text="Переписка этапа 7")
        expect(incoming).to_have_class(re.compile(r"\bmr-auto\b"))
        expect(outgoing).to_have_class(re.compile(r"\bml-auto\b"))
        reply_box = colleague.get_by_role("textbox", name="Текст сообщения")
        reply_box.fill("Ответ в общей переписке")
        reply_box.press("Enter")
        expect(owner.locator("li[data-msg]").filter(has_text="Ответ в общей переписке")).to_be_visible()
        screenshot(owner, "05-chat-fullscreen")
        owner.goto(workspace + "/")
        owner.get_by_role("button", name="Открыть чат команды").click()
        floating = owner.locator('section[aria-label="Чат команды"]')
        floating.get_by_text("Тест Этапа", exact=False).first.click()
        expect(floating.locator("li[data-msg]").filter(has_text="Переписка этапа 7")).to_have_class(re.compile(r"\bml-auto\b"))
        expect(floating.locator("li[data-msg]").filter(has_text="Ответ в общей переписке")).to_have_class(re.compile(r"\bmr-auto\b"))
        screenshot(owner, "06-chat-floating")
        owner.goto(workspace + f"/chat?room={room['id']}")
        owner.get_by_role("button", name="Удалить", exact=True).first.click()
        owner.get_by_role("dialog").get_by_role("button", name="Удалить", exact=True).click()
        expect(colleague.get_by_text("Сообщение удалено", exact=True).last).to_be_visible()
        expect(colleague.get_by_text("Переписка этапа 7", exact=True)).to_have_count(0)
        print("PASS chat send, polling and deletion across mobile viewport participants", flush=True)

        owner.set_viewport_size({"width": 1280, "height": 800})
        owner.goto(workspace + "/executors")
        owner.get_by_role("button", name="Тест Этапа", exact=False).first.click()
        profile = owner.get_by_role("dialog")
        expect(profile.get_by_text("Отдел", exact=True)).to_be_visible()
        expect(profile.get_by_text("Загрузка в работе", exact=True)).to_have_count(0)
        expect(profile.get_by_text("Проекты", exact=True)).to_have_count(0)
        screenshot(owner, "07-staff-profile")
        profile.get_by_role("button", name="Редактировать", exact=True).click()
        expect(profile.get_by_text("Роль в компании", exact=True)).to_be_visible()
        print("PASS staff mini-profile and explicit edit action", flush=True)

        approver.goto(workspace + "/portal")
        for width, height in WIDTHS:
            approver.set_viewport_size({"width": width, "height": height})
            expect(approver.get_by_role("heading", name="Портал клиента")).to_be_visible()
            fit(approver, "/portal", width, height)
        expect(approver.get_by_text("Работ в последнем отчёте", exact=True)).to_be_visible()
        approver.get_by_role("button", name="Принять", exact=True).click()
        expect(approver.get_by_text("Ответ сохранён", exact=True)).to_be_visible()
        expect(approver.get_by_text("Принято", exact=True)).to_be_visible()
        assert checked(owner, f"/api/tasks/{task['id']}")["lifecycleStatus"] == "ON_REVIEW"
        client_pdf = approver.evaluate("""async url => { const response = await fetch(url); return [response.status, (await response.text()).slice(0, 4)] }""",
            f"/api/portal/publications/{pub['id']}/pdf")
        assert client_pdf == [200, "%PDF"], client_pdf
        assert not page_error, page_error
        print("PASS scoped portal, mobile approval and published PDF", flush=True)
        chromium.close()

if __name__ == "__main__":
    main()
