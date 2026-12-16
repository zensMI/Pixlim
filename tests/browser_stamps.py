"""Run with python tests/browser_stamps.py using Playwright and Chromium."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from io import BytesIO
from zipfile import ZipFile
import cv2
import numpy as np
from shutil import which
from threading import Thread
from playwright.sync_api import sync_playwright

handler = partial(SimpleHTTPRequestHandler, directory=str(Path(__file__).resolve().parents[1]))
with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server, sync_playwright() as pw:
    Thread(target=server.serve_forever, daemon=True).start()
    browser = pw.chromium.launch(executable_path=which("chromium"))
    page = browser.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("pageerror", lambda error: print(error, flush=True))
    page.goto(f"http://127.0.0.1:{server.server_port}/")
    page.wait_for_function("!!navigator.serviceWorker.controller")
    page.context.set_offline(True)
    def upload(count=1):
        image = np.full((512, 768, 3), 190, np.uint8)
        data = cv2.imencode('.png', image)[1].tobytes()
        page.set_input_files('#file-input', [
            {'name': f'foto{i}.png', 'mimeType': 'image/png', 'buffer': data}
            for i in range(count)
        ])
        page.wait_for_selector('#download-zip-btn:enabled' if count > 1 else '#download-btn:enabled')

    def download(button):
        with page.expect_download(timeout=8000) as event:
            page.click(button)
        return ZipFile(BytesIO(event.value.path().read_bytes()))

    def read(archive, suffix):
        name = next(name for name in archive.namelist() if name.endswith(suffix))
        return cv2.imdecode(np.frombuffer(archive.read(name), dtype=np.uint8), cv2.IMREAD_COLOR)

    upload()
    page.select_option('#output-format', 'image/png')
    page.click('#stamp-editor summary')
    page.fill('#watermark-text', '© {nome} {seq}')
    page.select_option('[data-stamp=position]', '1')
    page.fill('#stamp-name', 'Créditos')
    page.click('#stamp-save')
    page.click('[data-remove]')
    page.click('#stamp-load')
    assert page.input_value('#watermark-text') == '© {nome} {seq}'
    font = next(Path('/usr/share/fonts').rglob('*.ttf'), None)
    if font:
        page.set_input_files('[data-stamp=fontFile]', font)
    page.click('#stamp-add')
    logo = page.locator('.stamp-layer').nth(1)
    logo.locator('[data-stamp=kind]').select_option('logo')
    logo.locator('[data-stamp=position]').select_option('6')
    logo.locator('[data-stamp=opacity]').fill('100')
    logo.locator('[data-stamp=logo]').set_input_files({
        'name': 'red.svg', 'mimeType': 'image/svg+xml',
        'buffer': b'<svg xmlns="http://www.w3.org/2000/svg" width="150" height="75"><rect width="150" height="75" fill="red"/></svg>'
    })
    page.click('#stamp-add')
    code = page.locator('.stamp-layer').nth(2)
    code.locator('[data-stamp=kind]').select_option('qr')
    code.locator('[data-stamp=text]').fill('https://pixlim.local')
    page.check('#stamp-dual')
    page.wait_for_function("""() => document.querySelector('#download-btn').textContent.includes('duas') &&
        !document.querySelector('#compress-btn').disabled""", timeout=8000)
    with download('#download-btn') as pair:
        assert len(pair.namelist()) == 2
        marked = read(pair, '-com-marca.png')
        clean = read(pair, '-sem-marca.png')
        assert np.all(clean == 190)
        assert np.any(marked[:90] != 190)
        assert list(marked[450, 90]) == [0, 0, 255]
        assert cv2.QRCodeDetector().detectAndDecode(marked)[0] == 'https://pixlim.local'
    page.click('#annotation-panel summary')
    canvas = page.locator('#annotation-canvas')
    page.wait_for_function("document.querySelector('#annotation-canvas').width === 768")
    canvas.click(position={'x': 140, 'y': 140})
    page.select_option('#annotation-tool', 'box')
    canvas.scroll_into_view_if_needed()
    bounds = canvas.bounding_box()
    page.mouse.move(bounds['x'] + 40, bounds['y'] + 40)
    page.mouse.down()
    page.mouse.move(bounds['x'] + 100, bounds['y'] + 100)
    page.mouse.up()
    assert '2' in page.inner_text('#annotation-count')
    page.click('#compress-btn')
    page.wait_for_selector('#compress-btn:enabled')
    with download('#download-btn') as pair:
        plain = read(pair, '-sem-marca.png')
        assert np.count_nonzero(plain[:,:,2] > 200) > 100
    page.click('#signature-panel summary')
    page.fill('#signature-text', 'Lúcia © 2026')
    with page.expect_download() as event:
        page.click('#signature-write')
    signed = event.value.path().read_bytes()
    assert signed.startswith(b'\x89PNG')
    page.set_input_files('#file-input', {'name': 'signed.png', 'mimeType': 'image/png', 'buffer': signed})
    page.wait_for_selector('#compress-btn:enabled')
    page.click('#signature-read')
    page.wait_for_function("document.querySelector('#signature-result').textContent === 'Lúcia © 2026'", timeout=5000)
    upload(2)
    with download('#download-zip-btn') as archive:
        assert len(archive.namelist()) == 4, archive.namelist()
        assert len([n for n in archive.namelist() if '-sem-marca' in n]) == 2
        assert not archive.testzip()
    assert not errors, errors
    browser.close()
    server.shutdown()
