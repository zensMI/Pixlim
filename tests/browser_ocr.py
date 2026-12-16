"""Run with python tests/browser_ocr.py using Playwright and Chromium."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from os import environ
from shutil import which
from threading import Thread
from playwright.sync_api import sync_playwright

handler = partial(SimpleHTTPRequestHandler, directory=environ.get("PIXLIM_TEST_ROOT", str(Path(__file__).resolve().parents[1])))
with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server, sync_playwright() as pw:
    Thread(target=server.serve_forever, daemon=True).start()
    browser = pw.chromium.launch(executable_path=which("chromium"))
    page = browser.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("pageerror", lambda error: print(error, flush=True))
    requests = []
    page.on("request", lambda request: requests.append(request.url))
    page.goto(f"http://127.0.0.1:{server.server_port}/")
    page.wait_for_function("!!navigator.serviceWorker.controller")

    def load_image():
        page.evaluate("""async () => {
            const canvas = document.createElement('canvas');
            canvas.width = 1200;
            canvas.height = 300;
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#fff';
            ctx.fillRect(0,0,1200,300);
            ctx.font = 'bold 72px sans-serif';
            ctx.fillStyle = '#000';
            ctx.fillText('DOCUMENTO EM PORTUGUÊS', 60, 120);
            ctx.fillText('PIXEL TEST 2026', 60, 220);
            const list = new DataTransfer();
            list.items.add(new File([await new Promise(resolve => canvas.toBlob(resolve))], 'doc.png', {type:'image/png'}));
            const input = document.getElementById('file-input');
            input.files = list.files;
            input.dispatchEvent(new Event('change'));
        }""")
        page.wait_for_selector('#download-btn:enabled')
        page.click('.image-analysis > summary')
        page.click('#ocr-panel > summary')

    def cached():
        return page.evaluate("async () => (await (await caches.open('pixlim-ocr-v1')).keys()).length")

    load_image()
    assert not any('/public/ocr/' in url for url in requests)
    for lang, count in [('por', 4), ('eng', 5)]:
        page.select_option('#ocr-language', lang)
        page.click('#ocr-install')
        page.wait_for_selector('#ocr-read:enabled', timeout=10000)
        assert cached() == count
    page.context.set_offline(True)
    page.reload()
    page.context.grant_permissions(["clipboard-read", "clipboard-write"])
    load_image()
    for lang, expected, count in [('por','DOCUMENTO EM PORTUGUÊS',4), ('eng','PIXEL TEST 2026',0)]:
        page.select_option('#ocr-language', lang)
        page.click('#ocr-read')
        page.wait_for_function("() => !document.querySelector('#ocr-read').disabled", timeout=15000)
        value = page.input_value('#ocr-text')
        assert expected in value, (value, page.inner_text('#ocr-status'))
        page.fill('#ocr-text', expected + '!')
        page.click('#ocr-copy')
        page.wait_for_function("() => document.querySelector('#ocr-status').textContent.includes('copiado')")
        assert page.evaluate('navigator.clipboard.readText()') == expected + '!'
        page.click('#ocr-delete')
        page.wait_for_selector('#ocr-install:enabled')
        assert cached() == count
    page.click('#ocr-install')
    page.wait_for_function("() => document.querySelector('#ocr-status').textContent.includes('Falha')")
    assert cached() == 0
    assert page.is_disabled('#ocr-read')
    assert not errors, errors
    assert all(url.startswith(('http://127.0.0.1:', 'blob:', 'data:')) for url in requests)
    browser.close()
    server.shutdown()
