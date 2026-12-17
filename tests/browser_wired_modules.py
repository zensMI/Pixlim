"""Run with python3 tests/browser_wired_modules.py using Playwright and Chromium."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from os import environ
from pathlib import Path
from shutil import which
from threading import Thread
from playwright.sync_api import sync_playwright

root = Path(environ.get("PIXLIM_TEST_ROOT", str(Path(__file__).resolve().parents[1] / "dist")))
assert (root / "index.html").is_file(), f"Missing built dist/index.html at {root}"

handler = partial(SimpleHTTPRequestHandler, directory=str(root))
with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server, sync_playwright() as pw:
    Thread(target=server.serve_forever, daemon=True).start()
    browser = pw.chromium.launch(executable_path=which("chromium"))
    page = browser.new_page()
    page.set_default_timeout(10000)

    page_errors = []
    console_errors = []
    page.on("pageerror", lambda err: page_errors.append(str(err)))
    page.on("console", lambda msg: console_errors.append(msg.text) if msg.type == "error" else None)

    url = f"http://127.0.0.1:{server.server_port}/"
    page.goto(url)
    page.wait_for_selector("#theme-mode")
    page.wait_for_function("!!navigator.serviceWorker.controller")

    # 1. Offline reload check
    page.context.set_offline(True)
    page.reload()
    page.wait_for_selector("#theme-mode")
    assert not page_errors, f"Page errors after offline reload: {page_errors}"
    assert not console_errors, f"Console errors after offline reload: {console_errors}"

    # 2. Header controls: theme & locale
    page.select_option("#theme-mode", "oled")
    assert page.evaluate("document.documentElement.dataset.theme") == "oled"

    page.select_option("#locale-select", "ar")
    assert page.evaluate("document.documentElement.dir") == "rtl"

    page.select_option("#locale-select", "pt-BR")
    assert page.evaluate("document.documentElement.dir") == "ltr"
    assert page.evaluate("document.documentElement.lang") == "pt-BR"

    # 3. Load sample image via #ux-sample-load
    page.click("#ux-pro-panel summary")
    page.click("#ux-sample-load")
    page.wait_for_selector("#download-btn:enabled")
    assert page.is_visible("#workspace")

    # 4. AI Local tools in #ai-local-panel
    page.click("#ai-local-panel summary")

    page.click("#ai-colorize-btn")
    page.wait_for_function(
        "() => (document.getElementById('ai-local-status')?.textContent || '').includes('Colorização')"
    )
    page.wait_for_selector("#download-btn:enabled")

    page.click("#ai-denoise-btn")
    page.wait_for_function(
        "() => (document.getElementById('ai-local-status')?.textContent || '').includes('Redução de ruído noturno')"
    )
    page.wait_for_selector("#download-btn:enabled")

    page.click("#ai-plate-detect-btn")
    page.wait_for_function(
        "() => (document.getElementById('ai-local-status')?.textContent || '').toLowerCase().includes('placa')"
    )

    # 5. Ecosystem diagnostics & benchmark in #ecosystem-panel
    page.click("#ecosystem-panel summary")

    page.click("#pwa-diagnostics-btn")
    page.wait_for_selector("#pwa-diagnostics-output:not([hidden])")
    diag_text = page.inner_text("#pwa-diagnostics-output")
    assert "Modo:" in diag_text and "Armazenamento PWA:" in diag_text, diag_text

    page.click("#eco-benchmark-btn")
    page.wait_for_selector("#eco-benchmark-output:not([hidden])")
    page.wait_for_function(
        "() => { const t = document.getElementById('eco-benchmark-output')?.textContent || ''; return t.length > 0 && !t.includes('Executando'); }"
    )
    bench_text = page.inner_text("#eco-benchmark-output")
    assert len(bench_text.strip()) > 0, bench_text

    assert not page_errors, f"Page errors: {page_errors}"
    assert not console_errors, f"Console errors: {console_errors}"
    print("OK: browser_wired_modules passed (0 pageerrors, 0 console errors)")

    browser.close()
    server.shutdown()
