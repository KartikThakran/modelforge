"""Exercise only a fresh, isolated Compose project on port 3089."""

import secrets

from playwright.sync_api import expect, sync_playwright

with sync_playwright() as playwright:
    browser = playwright.chromium.launch()
    page = browser.new_page(viewport={"width": 1440, "height": 960})
    page.set_default_timeout(9000)
    errors = []
    page.on("pageerror", lambda error: (print(str(error)), errors.append(str(error))))
    page.on(
        "console", lambda msg: print(msg.text[:150]) if msg.type == "error" else None
    )

    def button(name):
        page.get_by_role("button", name=name, exact=True).click()

    def shot(name):
        page.screenshot(path="docs/" + name + ".png", full_page=True)

    page.goto("http://127.0.0.1:3089")
    expect(page.get_by_text("The first account", exact=False)).to_be_visible()
    page.evaluate("document.fonts.ready")
    shot("setup")
    password = secrets.token_urlsafe(24)

    def fill():
        page.get_by_label("Email address").fill("operator@example.org")
        page.get_by_label("Password").fill(password)

    fill()
    button("Create account")
    expect(page.get_by_role("heading", name="Workspace overview")).to_be_visible()
    page.wait_for_selector(".recharts-bar-rectangle")
    page.wait_for_timeout(1300)
    shot("overview")
    button("Switch theme")
    page.set_viewport_size({"width": 390, "height": 844})
    page.wait_for_timeout(500)
    assert page.evaluate("document.body.scrollWidth<=innerWidth")
    shot("mobile")
    button("Switch theme")
    page.set_viewport_size({"width": 1440, "height": 960})
    button("Register model")
    page.get_by_label("Model name").fill("renewal-score")
    page.get_by_label("Description").fill("Probability of renewal")
    with page.expect_download() as info:
        button("Download example")
    page.locator("input[type=file]").set_input_files(info.value.path())
    button("Save version")
    button("Deploy")
    button("Open playground")
    button("Run prediction")
    expect(page.locator("pre")).to_contain_text("prediction")
    button("Batch mode")
    button("Run batch")
    expect(page.locator("pre")).to_contain_text('"done"')
    button("Deployments")
    button("Add version")
    page.locator("input[type=file]").set_input_files(info.value.path())
    button("Save version")
    button("Deploy")
    expect(page.get_by_text("Deployed v2")).to_be_visible()
    button("Roll back")
    expect(page.get_by_text("Deployed v1")).to_have_count(2)
    button("Compare")
    expect(page.get_by_role("table")).to_be_visible()
    button("Monitoring")
    expect(page.get_by_text("Prediction history")).to_be_visible()
    button("Data drift")
    page.get_by_label("Choose model").select_option("credit-risk")
    button("Run analysis")
    expect(page.get_by_text("Shift detected").first).to_be_visible(timeout=30000)
    shot("drift")
    button("Settings")
    button("Sign out")
    expect(page.get_by_text("Welcome back")).to_be_visible()
    fill()
    button("Sign in")
    expect(page.get_by_role("heading", name="Workspace overview")).to_be_visible()
    assert not errors, errors
    print("PASS browser lifecycle")
    browser.close()
